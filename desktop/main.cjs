// Dimed Salary — Windows ilova (Electron asosiy jarayoni).
// Ma'lumotlar kompyuterda saqlanadi; turniketga ISAPI orqali shu yerdan ulanadi.
const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell, Menu } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { createFileStore } = require('./fileStore.cjs')
const { createAuthStore } = require('./authStore.cjs')
const isapi = require('./isapi.cjs')
const notify = require('./notify.cjs')
const onec = require('./onec.cjs')
const updater = require('./updater.cjs')
const { createLanServer, localAddresses } = require('./lanServer.cjs')
const { createLanUsers } = require('./lanUsers.cjs')
const { createMcpEndpoint, newToken } = require('./mcpEndpoint.cjs')
const { createOnecPushServer } = require('./onecPush.cjs')

if (!app.requestSingleInstanceLock()) app.quit()

let win = null
let store = null
let auth = null

const readJson = (name) => {
  try {
    const text = store.read(name)
    return text ? JSON.parse(text) : null
  } catch (e) {
    return null
  }
}
const writeJson = (name, value) => store.write(name, JSON.stringify(value))

// ---------- Terminal (ISAPI) sozlamalari; parol OS shifrlashi bilan saqlanadi ----------
function encryptSecret(text) {
  if (!text) return null
  if (safeStorage.isEncryptionAvailable()) return { enc: safeStorage.encryptString(text).toString('base64') }
  return { plain: text }
}
function decryptSecret(secret) {
  if (!secret) return ''
  if (secret.enc) {
    try { return safeStorage.decryptString(Buffer.from(secret.enc, 'base64')) } catch (e) { return '' }
  }
  return secret.plain || ''
}

const ISAPI_DEFAULTS = { scheme: 'http', host: '', port: '', username: 'admin', timezone: '+05:00', pageSize: 30, verifyTls: false }

function loadIsapiConfig() {
  const saved = readJson('isapi') || {}
  return { ...ISAPI_DEFAULTS, ...saved, password: decryptSecret(saved.secret) }
}

function publicIsapiConfig() {
  const { password, ...rest } = loadIsapiConfig()
  return { ...rest, hasPassword: Boolean(password) }
}

function saveIsapiConfig(input) {
  const cur = readJson('isapi') || {}
  const next = { ...ISAPI_DEFAULTS, ...cur }
  for (const k of Object.keys(ISAPI_DEFAULTS)) if (input[k] !== undefined) next[k] = input[k]
  next.host = String(next.host || '').trim()
  next.port = next.port === '' || next.port == null ? '' : Number(next.port) || ''
  next.pageSize = Math.min(200, Math.max(1, Number(next.pageSize) || 30))
  next.verifyTls = Boolean(next.verifyTls)
  if (input.password) next.secret = encryptSecret(input.password) // bo'sh bo'lsa eskisi qoladi
  delete next.password
  writeJson('isapi', next)
}

function effectiveConfig(input) {
  const merged = { ...loadIsapiConfig(), ...(input || {}) }
  if (!merged.password) merged.password = loadIsapiConfig().password
  return merged
}

function describeError(e) {
  const map = { ECONNREFUSED: 'Terminal ulanishni rad etdi (IP yoki port noto\'g\'ri)', ETIMEDOUT: 'Terminal javob bermadi (IP noto\'g\'ri yoki tarmoqda emas)', EHOSTUNREACH: 'Terminalga yo\'l topilmadi (IP yoki tarmoq)', ENOTFOUND: 'Manzil topilmadi (IP/host xato)', ECONNRESET: 'Ulanish uzildi (http/https turini tekshiring)' }
  return map[e.code] || e.message || String(e)
}

// Renderer o'qiy/yoza oladigan fayllar: asosiy baza va oy xom punchlari
const STORE_NAME_RE = /^(db|punches-\d{4}-\d{2})$/

// ---------- Qo'shimcha zaxira (ikkinchi disk / fleshka) ----------
function loadBackupConfig() {
  return { extraDir: '', last: null, ...(readJson('backup') || {}) }
}
/** Kuniga bir marta (force — darrov) qo'shimcha papkaga zaxira; natija holatga yoziladi */
function runExtraBackup(force = false) {
  const cfg = loadBackupConfig()
  if (!cfg.extraDir) return { ok: false, error: 'Qo\'shimcha zaxira papkasi tanlanmagan' }
  let last
  try {
    const r = store.backupTo(cfg.extraDir, new Date(), { force })
    last = { at: new Date().toISOString(), ok: true, path: r.path }
    if (r.skipped && cfg.last?.ok) return { ok: true, ...cfg.last } // bugun allaqachon olingan
  } catch (e) {
    last = { at: new Date().toISOString(), ok: false, error: e.message }
  }
  writeJson('backup', { ...cfg, last })
  return last
}

// ---------- Avtomatik olish (23) va Telegram (28); bot tokeni shifrlangan ----------
const loadAuto = () => readJson('auto') || {}
const autoToken = (input) => (input?.token ? String(input.token).trim() : decryptSecret(loadAuto().tgSecret))

// ---------- 1C (MedHisob) avanslari (20) ----------
const loadOnec = () => readJson('onec') || {}

// ---------- Lokal tarmoq (16, 37): HTTP server + ilova (renderer) ko'prigi ----------
const LAN_DEFAULTS = { enabled: false, port: 8787 }
const loadLanConfig = () => ({ ...LAN_DEFAULTS, ...(readJson('lan') || {}) })
let lanUsers = null
let lan = null
let lanState = { running: false, error: null }
let lanSeq = 0
const lanPending = new Map()

/** LAN so'rovini ilova oynasidagi ma'lumot qatlamiga yuboradi (bitta yozuvchi). Oyna yo'q/javob yo'q — 503 */
function bridgeToRenderer(kind, payload, user) {
  return new Promise((resolve, reject) => {
    if (!win || win.isDestroyed()) return reject(Object.assign(new Error('Dastur oynasi yopiq'), { status: 503 }))
    const id = ++lanSeq
    const timer = setTimeout(() => { lanPending.delete(id); reject(Object.assign(new Error('Dastur javob bermadi'), { status: 503 })) }, 60e3)
    lanPending.set(id, { resolve, reject, timer })
    win.webContents.send('lan:request', { id, kind, payload, user: { id: user.id, role: user.role, name: user.name, employee_id: user.employee_id } })
  })
}

async function stopLan() {
  if (lan) { const s = lan; lan = null; await s.close().catch(() => {}) }
  lanState = { running: false, error: null }
}
async function startLan() {
  await stopLan()
  const cfg = loadLanConfig()
  if (!cfg.enabled) return
  const server = createLanServer({ staticDir: path.join(__dirname, '..', 'dist-desktop'), users: lanUsers, bridge: bridgeToRenderer })
  try {
    await server.listen(cfg.port)
    lan = server
    lanState = { running: true, error: null }
  } catch (e) {
    lanState = { running: false, error: e.code === 'EADDRINUSE' ? `Port ${cfg.port} band — boshqa port tanlang` : e.message }
  }
}
const lanStatus = () => ({ ...loadLanConfig(), ...lanState, addresses: localAddresses() })
const lanTry = (fn) => { try { return { ok: true, result: fn() } } catch (e) { return { ok: false, error: e.message } } }

// ---------- AI (MCP) ulanishi (15): localhost endpoint, token `data/mcp.json` da ----------
const MCP_DEFAULTS = { enabled: false, port: 8788 }
const loadMcp = () => ({ ...MCP_DEFAULTS, ...(readJson('mcp') || {}) })
let mcp = null
let mcpState = { running: false, error: null }
async function stopMcp() {
  if (mcp) { const s = mcp; mcp = null; await s.close().catch(() => {}) }
  mcpState = { running: false, error: null }
}
async function startMcp() {
  await stopMcp()
  const cfg = loadMcp()
  if (!cfg.enabled) return
  if (!cfg.token) { cfg.token = newToken(); writeJson('mcp', cfg) }
  const ep = createMcpEndpoint({ token: cfg.token, bridge: bridgeToRenderer })
  try {
    await ep.listen(cfg.port)
    mcp = ep
    mcpState = { running: true, error: null }
  } catch (e) {
    mcpState = { running: false, error: e.code === 'EADDRINUSE' ? `Port ${cfg.port} band — boshqa port tanlang` : e.message }
  }
}
// ---------- 1C → ilova (push, 20): 1C o'zi yuboradi; token `onec.json` da shifrlangan, kutish ro'yxati `onec-inbox.json` ----------
const ONEC_USER = { id: 'onec', role: 'onec', name: '1C' }
let onecPush = null
let onecPushState = { running: false, error: null }
const onecCfg = () => ({ ...onec.ONEC_DEFAULTS, ...loadOnec() })
const loadInbox = () => readJson('onec-inbox') || []

/** 1C dan kelgan hujjat: ilova oynasida yoziladi; qo'lda tanlash kerak bo'lsa — kutish ro'yxatiga */
async function handleOnecPush(item) {
  const cfg = onecCfg()
  const result = await bridgeToRenderer('onec.push', { item, cfg: { matchBy: cfg.matchBy, mapping: cfg.mapping } }, ONEC_USER)
  const at = new Date().toISOString()
  writeJson('onec-inbox', onec.inboxApply(loadInbox(), item, result, at))
  writeJson('onec', {
    ...loadOnec(),
    pushLast: { at, action: item.action, doc_id: item.doc_id, doc_number: item.doc_number || '', status: result?.status || '', message: result?.message || '' },
  })
  return result
}

async function stopOnecPush() {
  if (onecPush) { const s = onecPush; onecPush = null; await s.close().catch(() => {}) }
  onecPushState = { running: false, error: null }
}
async function startOnecPush() {
  await stopOnecPush()
  const cfg = onecCfg()
  if (cfg.mode !== 'push') return
  let token = decryptSecret(cfg.pushSecret)
  if (!token) {
    token = newToken()
    writeJson('onec', { ...loadOnec(), pushSecret: encryptSecret(token) })
  }
  const srv = createOnecPushServer({ token, handle: handleOnecPush, info: { version: app.getVersion() } })
  try {
    await srv.listen(cfg.pushPort)
    onecPush = srv
    onecPushState = { running: true, error: null }
  } catch (e) {
    onecPushState = { running: false, error: e.code === 'EADDRINUSE' ? `Port ${cfg.pushPort} band — boshqa port tanlang` : e.message }
  }
}
/** Sozlamalar uchun: holat, 1C ga kiritiladigan manzil va token */
function onecPushStatus() {
  const cfg = onecCfg()
  return {
    mode: cfg.mode, port: cfg.pushPort, ...onecPushState,
    token: cfg.mode === 'push' ? decryptSecret(cfg.pushSecret) : '',
    addresses: localAddresses(),
    inboxCount: loadInbox().length,
    last: cfg.pushLast || null,
  }
}

/** Claude Desktop uchun config (haqiqiy yo'llar bilan): exe Node rejimida MCP serverni ishga tushiradi */
function mcpStatus() {
  const { token, ...cfg } = loadMcp()
  const script = path.join(__dirname, 'mcp', 'server.cjs').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)
  return {
    ...cfg, ...mcpState, hasToken: !!token,
    claudeConfig: { mcpServers: { 'dimed-salary': { command: process.execPath, args: [script], env: { ELECTRON_RUN_AS_NODE: '1', DIMED_DATA_DIR: store.dir } } } },
  }
}

function registerIpc() {
  ipcMain.on('store:read', (e, name) => {
    try {
      e.returnValue = STORE_NAME_RE.test(String(name)) ? store.read(name) : null
    } catch (err) {
      e.returnValue = { ok: false, error: err.message } // fayl band yoki o'qilmadi — bo'sh baza deb olinmasin
    }
  })
  ipcMain.on('store:write', (e, name, text) => {
    try {
      if (!STORE_NAME_RE.test(String(name))) throw new Error('Noma\'lum ombor')
      store.write(name, text)
      e.returnValue = { ok: true }
    } catch (err) {
      e.returnValue = { ok: false, error: err.message }
    }
  })
  ipcMain.on('app:info', (e) => { e.returnValue = { version: app.getVersion(), dataDir: store.dir } })

  ipcMain.handle('auth:status', () => auth.status())
  ipcMain.handle('auth:setup', (_e, pw) => auth.setup(pw))
  ipcMain.handle('auth:verify', (_e, pw) => auth.verify(pw))
  ipcMain.handle('auth:change', (_e, oldPw, newPw) => auth.change(oldPw, newPw))

  ipcMain.handle('isapi:getConfig', () => publicIsapiConfig())
  ipcMain.handle('isapi:setConfig', (_e, cfg) => { saveIsapiConfig(cfg || {}); return { ok: true } })
  ipcMain.handle('isapi:test', async (_e, cfg) => {
    const c = effectiveConfig(cfg)
    if (!c.host) return { ok: false, error: 'Terminal IP manzili kiritilmagan' }
    try {
      return { ok: true, ...(await isapi.testConnection(c)) }
    } catch (err) {
      return { ok: false, error: describeError(err) }
    }
  })
  ipcMain.handle('isapi:fetchMonth', async (e, month) => {
    const c = effectiveConfig()
    if (!c.host) return { ok: false, error: 'Avval Sozlamalarda terminal IP manzili va parolini kiriting' }
    if (!/^\d{4}-\d{2}$/.test(String(month))) return { ok: false, error: 'Oy noto\'g\'ri' }
    try {
      const res = await isapi.fetchMonthReport(c, month, {
        onProgress: (p) => e.sender.send('isapi:progress', p),
      })
      return { ok: true, ...res }
    } catch (err) {
      return { ok: false, error: describeError(err) }
    }
  })

  ipcMain.handle('auto:getConfig', () => {
    const saved = loadAuto()
    return { ...notify.publicAutoConfig(saved, decryptSecret(saved.tgSecret)), last: saved.last || null, lastAutoDate: saved.lastAutoDate || null }
  })
  ipcMain.handle('auto:setConfig', (_e, input) => {
    try {
      const { last, lastAutoDate } = loadAuto()
      writeJson('auto', { ...notify.mergeAutoConfig(loadAuto(), input, encryptSecret), last, lastAutoDate })
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })
  ipcMain.handle('auto:setLast', (_e, patch) => {
    const next = { ...loadAuto() }
    if (patch?.last !== undefined) next.last = patch.last
    if (patch?.lastAutoDate !== undefined) next.lastAutoDate = String(patch.lastAutoDate)
    writeJson('auto', next)
    return { ok: true }
  })
  ipcMain.handle('onec:getConfig', () => {
    const saved = loadOnec()
    return { ...onec.publicOnecConfig(saved, !!decryptSecret(saved.secret)), last: saved.last || null, lastAutoDate: saved.lastAutoDate || null, inboxCount: loadInbox().length }
  })
  ipcMain.handle('onec:setConfig', async (_e, input) => {
    try {
      const before = onecCfg()
      writeJson('onec', onec.mergeOnecConfig(loadOnec(), input, encryptSecret))
      const after = onecCfg()
      // push serveri faqat usul yoki port o'zgarganda qayta ishga tushadi (moslash saqlanganda — yo'q)
      if (before.mode !== after.mode || before.pushPort !== after.pushPort || (after.mode === 'push' && !onecPush)) await startOnecPush()
      return after.mode === 'push' && onecPushState.error ? { ok: false, error: onecPushState.error } : { ok: true }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })
  ipcMain.handle('onec:pushStatus', () => onecPushStatus())
  ipcMain.handle('onec:newPushToken', async () => {
    writeJson('onec', { ...loadOnec(), pushSecret: encryptSecret(newToken()) })
    await startOnecPush()
    return onecPushStatus()
  })
  ipcMain.handle('onec:inboxRemove', (_e, docIds) => {
    const drop = new Set((Array.isArray(docIds) ? docIds : []).map(String))
    const next = loadInbox().filter((x) => !drop.has(String(x.doc_id)))
    writeJson('onec-inbox', next)
    return { ok: true, inboxCount: next.length }
  })
  ipcMain.handle('onec:setLast', (_e, patch) => {
    const next = { ...loadOnec() }
    if (patch?.last !== undefined) next.last = patch.last
    if (patch?.lastAutoDate !== undefined) next.lastAutoDate = String(patch.lastAutoDate)
    writeJson('onec', next)
    return { ok: true }
  })
  // input: sinov uchun saqlanmagan sozlama (parol bo'sh bo'lsa saqlangani)
  ipcMain.handle('onec:fetch', async (_e, month, input) => {
    try {
      const saved = loadOnec()
      // push: 1C o'zi yuboradi — «1C dan olish» oynasida faqat qo'lda tanlash kutayotganlar
      if ((input?.mode || saved.mode) === 'push') {
        onec.monthRange(String(month))
        return { ok: true, items: onec.inboxForMonth(loadInbox(), String(month)), errors: [] }
      }
      const cfg = input ? onec.mergeOnecConfig(saved, { ...input, password: undefined }, encryptSecret) : { ...onec.ONEC_DEFAULTS, ...saved }
      const password = input?.password || decryptSecret(saved.secret)
      return { ok: true, ...(await onec.fetchOnecAdvances(cfg, password, String(month))) }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })
  ipcMain.handle('telegram:send', async (_e, messages) => {
    try {
      return { ok: true, results: await notify.sendMessages(autoToken(), Array.isArray(messages) ? messages.slice(0, 200) : []) }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })
  ipcMain.handle('telegram:chats', async (_e, input) => {
    try { return { ok: true, chats: await notify.recentChats(autoToken(input)) } } catch (err) { return { ok: false, error: err.message } }
  })
  ipcMain.handle('telegram:test', async (_e, input) => {
    const ids = notify.parseChatIds(input?.managerChatIds ?? loadAuto().managerChatIds)
    if (!ids.length) return { ok: false, error: 'Rahbar chat ID kiritilmagan' }
    try {
      const results = await notify.sendMessages(autoToken(input), ids.map((chatId) => ({ chatId, text: '✅ Dimed Salary: Telegram bildirishnoma ulandi.' })))
      const bad = results.find((r) => !r.ok)
      return bad ? { ok: false, error: bad.error, results } : { ok: true, results }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  // LAN: javoblar ko'prikdan; parollar FAQAT shu yerda (IPC) boshqariladi — HTTP orqali emas
  ipcMain.on('lan:response', (_e, id, reply) => {
    const p = lanPending.get(id)
    if (!p) return
    lanPending.delete(id)
    clearTimeout(p.timer)
    if (reply?.ok) p.resolve(reply.result)
    else p.reject(new Error(reply?.error || 'Xatolik'))
  })
  ipcMain.handle('mcp:getStatus', () => mcpStatus())
  ipcMain.handle('mcp:setConfig', async (_e, input) => {
    const port = Number(input?.port)
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return { ok: false, error: 'Port 1024–65535 oralig\'ida bo\'lsin' }
    writeJson('mcp', { ...loadMcp(), enabled: !!input.enabled, port, ...(input.newToken ? { token: newToken() } : {}) })
    await startMcp()
    return { ok: !mcpState.error, error: mcpState.error, status: mcpStatus() }
  })
  ipcMain.handle('lan:getStatus', () => lanStatus())
  ipcMain.handle('lan:setConfig', async (_e, input) => {
    const port = Number(input?.port)
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return { ok: false, error: 'Port 1024–65535 oralig\'ida bo\'lsin' }
    writeJson('lan', { enabled: !!input.enabled, port })
    await startLan()
    return { ok: !lanState.error, error: lanState.error, status: lanStatus() }
  })
  ipcMain.handle('lan:listUsers', () => lanUsers.list())
  ipcMain.handle('lan:addUser', (_e, input) => lanTry(() => lanUsers.add(input || {})))
  ipcMain.handle('lan:addEmployeesBulk', (_e, list) => lanTry(() => lanUsers.addEmployeesBulk(list)))
  ipcMain.handle('lan:setPassword', (_e, id, pw) => lanTry(() => { lanUsers.setPassword(id, pw); lan?.dropUser(id) }))
  ipcMain.handle('lan:removeUser', (_e, id) => lanTry(() => { lanUsers.remove(id); lan?.dropUser(id) }))
  ipcMain.handle('lan:generatePassword', () => lanUsers.generatePassword())

  ipcMain.handle('backup:getExtra', () => loadBackupConfig())
  ipcMain.handle('backup:chooseExtra', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Qo\'shimcha zaxira papkasi (ikkinchi disk yoki fleshka)', properties: ['openDirectory', 'createDirectory'],
    })
    if (canceled || !filePaths[0]) return { ok: false, canceled: true }
    writeJson('backup', { ...loadBackupConfig(), extraDir: filePaths[0], last: null })
    return runExtraBackup(true)
  })
  ipcMain.handle('backup:clearExtra', () => { writeJson('backup', { extraDir: '', last: null }); return { ok: true } })
  ipcMain.handle('backup:runExtra', () => runExtraBackup(true))

  ipcMain.handle('backup:save', async () => {
    const stamp = new Date().toISOString().slice(0, 10)
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Zaxira nusxani saqlash', defaultPath: `dimed-zaxira-${stamp}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (canceled || !filePath) return { ok: false, canceled: true }
    fs.writeFileSync(filePath, store.read('db') || '{}', 'utf8')
    return { ok: true, path: filePath }
  })
  ipcMain.handle('backup:restore', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Zaxira nusxani tiklash', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (canceled || !filePaths[0]) return { ok: false, canceled: true }
    const text = fs.readFileSync(filePaths[0], 'utf8')
    let parsed
    try { parsed = JSON.parse(text) } catch (e) { return { ok: false, error: 'Fayl JSON emas' } }
    if (!parsed || !Array.isArray(parsed.employees) || !Array.isArray(parsed.monthly_reports)) {
      return { ok: false, error: 'Bu Dimed Salary zaxira fayli emas' }
    }
    const current = path.join(store.dir, 'db.json')
    if (fs.existsSync(current)) { // joriy holatni ham saqlab qo'yamiz
      fs.copyFileSync(current, path.join(store.dir, `db-tiklashdan-oldin-${Date.now()}.json`))
    }
    store.write('db', text)
    return { ok: true }
  })
}

// ---------- Avtomatik yangilanish (30) ----------
let updateState = { checking: false, available: false, current: app.getVersion(), latest: null, release: null, error: null, checkedAt: null, downloaded: null }
const sendUpdate = () => { if (win && !win.isDestroyed()) win.webContents.send('update:status', publicUpdate()) }
const publicUpdate = () => {
  const { release, ...rest } = updateState
  return { ...rest, notes: release?.notes || '', size: release?.size || 0, publishedAt: release?.publishedAt || null }
}
async function checkUpdate() {
  if (!app.isPackaged) return { ...publicUpdate(), error: 'Yangilanish faqat o\'rnatilgan (exe) ilovada ishlaydi' }
  updateState = { ...updateState, checking: true, error: null }
  try {
    const r = await updater.checkForUpdate(app.getVersion())
    updateState = { ...updateState, checking: false, available: r.available, latest: r.latest, release: r.release, checkedAt: new Date().toISOString() }
  } catch (e) {
    updateState = { ...updateState, checking: false, error: e.message || String(e), checkedAt: new Date().toISOString() }
  }
  sendUpdate()
  return publicUpdate()
}

function registerUpdateIpc() {
  ipcMain.handle('update:status', () => publicUpdate())
  ipcMain.handle('update:check', () => checkUpdate())
  ipcMain.handle('update:download', async () => {
    if (!updateState.available || !updateState.release) return { ok: false, error: 'Yangi versiya yo\'q' }
    try {
      const dir = path.join(app.getPath('userData'), 'updates')
      const r = await updater.downloadUpdate(updateState.release, dir, {
        onProgress: (p) => { if (win && !win.isDestroyed()) win.webContents.send('update:progress', p) },
      })
      updateState = { ...updateState, downloaded: r.path }
      sendUpdate()
      return { ok: true, verified: r.verified || 'cached' }
    } catch (e) {
      return { ok: false, error: e.message || String(e) }
    }
  })
  ipcMain.handle('update:install', async () => {
    const file = updateState.downloaded
    if (!file || !fs.existsSync(file)) return { ok: false, error: 'Avval yangilanishni yuklab oling' }
    // Yangilashdan oldin majburiy zaxira: lokal nusxa + (sozlangan bo'lsa) ikkinchi disk/fleshka
    let backup
    try {
      backup = store.snapshot(`yangilanish-${app.getVersion()}`)
    } catch (e) {
      return { ok: false, error: `Zaxira olinmadi, yangilash to'xtatildi: ${e.message}` }
    }
    const extra = loadBackupConfig().extraDir ? runExtraBackup(true) : null
    const { spawn } = require('node:child_process')
    spawn(file, updater.INSTALL_ARGS, { detached: true, stdio: 'ignore' }).unref()
    setTimeout(() => app.quit(), 500)
    return { ok: true, backup: backup.path, extra }
  })
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 1000, minHeight: 640,
    title: 'Dimed Salary',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false, // yig'ilgan oynada ham 23:00 dagi avtomatik olish o'z vaqtida ishlasin
    },
  })
  win.loadFile(path.join(__dirname, '..', 'dist-desktop', 'index.html'))
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) e.preventDefault() })
}

app.whenReady().then(() => {
  store = createFileStore(path.join(app.getPath('userData'), 'data'))
  auth = createAuthStore({
    read: () => readJson('auth'),
    write: (rec) => writeJson('auth', rec),
  })
  lanUsers = createLanUsers({
    read: () => readJson('lan-users'),
    write: (v) => writeJson('lan-users', v),
    encrypt: encryptSecret,
    decrypt: decryptSecret,
  })
  try { store.dailyBackup('db') } catch (e) { /* zaxira muhim, lekin ilovani to'xtatmasin */ }
  // qo'shimcha zaxira: ishga tushganda va ilova ochiq qolsa har soatda (kuniga bir marta nusxa)
  const extraTick = () => { try { if (loadBackupConfig().extraDir) runExtraBackup(false) } catch (e) { /* e'tiborsiz */ } }
  extraTick()
  setInterval(extraTick, 3600e3)
  registerIpc()
  registerUpdateIpc()
  Menu.setApplicationMenu(null)
  createWindow()
  startLan().catch(() => {}) // yoqilgan bo'lsa — lokal tarmoq serveri
  startMcp().catch(() => {}) // yoqilgan bo'lsa — AI (MCP) ulanishi
  startOnecPush().catch(() => {}) // 1C usuli «push» bo'lsa — 1C dan avans qabul qilish
  // yangi versiyani tekshirish: ishga tushgandan 20 soniya keyin va har 6 soatda
  if (app.isPackaged) {
    setTimeout(() => { checkUpdate().catch(() => {}) }, 20e3)
    setInterval(() => { checkUpdate().catch(() => {}) }, 6 * 3600e3)
  }
})
app.on('before-quit', () => { stopLan(); stopMcp(); stopOnecPush() })

app.on('second-instance', () => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus() }
})
app.on('window-all-closed', () => app.quit())
