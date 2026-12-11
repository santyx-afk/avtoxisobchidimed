// Windows ilova (Electron) ko'prigi: preload.cjs bergan `window.dimed` ustidagi yupqa qatlam.
// Brauzerda (sayt) `window.dimed` yo'q — bu funksiyalar chaqirilmaydi.

const api = () => (typeof window !== 'undefined' ? window.dimed : null)

/** Fayl o'qilmasa (band, ruxsat yo'q) main jarayon { ok: false, error } qaytaradi — bo'sh baza deb olinmasin */
function readOrThrow(name) {
  const res = api().store.read(name)
  if (res && typeof res === 'object' && res.ok === false) throw new Error(res.error || "Faylni o'qib bo'lmadi")
  return res
}

/** mockDb uchun saqlash adapteri: ma'lumot diskdagi faylga yoziladi (sinxron — yarim yozilib qolmaydi) */
export const desktopStorage = {
  read: () => readOrThrow('db'),
  write: (text) => {
    const res = api().store.write('db', text)
    if (res && res.ok === false) throw new Error(res.error || 'Diskka yozib bo\'lmadi')
  },
  // qo'shimcha fayllar (oy xom punchlari: punches-YYYY-MM) — db.json dan alohida
  readFile: (name) => readOrThrow(name),
  writeFile: (name, text) => api().store.write(name, text),
}

export const desktopAuth = {
  status: () => api().auth.status(), // { hasPassword }
  setup: (password) => api().auth.setup(password), // { ok, error? }
  verify: (password) => api().auth.verify(password),
  change: (oldPassword, newPassword) => api().auth.change(oldPassword, newPassword),
}

// AI (MCP) ulanishi: localhost endpoint holati va Claude Desktop config namunasi
export const desktopMcp = {
  getStatus: () => api().mcp.getStatus(), // { enabled, port, running, error, claudeConfig }
  setConfig: (cfg) => api().mcp.setConfig(cfg), // { enabled, port, newToken? }
}

// Lokal tarmoq (LAN): server sozlamasi, parollar (faqat shu ilovada), LAN so'rovlari ko'prigi
export const desktopLan = {
  onRequest: (cb) => api().lan.onRequest(cb), // unsubscribe qaytaradi
  respond: (id, reply) => api().lan.respond(id, reply),
  getStatus: () => api().lan.getStatus(), // { enabled, port, running, error, addresses }
  setConfig: (cfg) => api().lan.setConfig(cfg),
  listUsers: () => api().lan.listUsers(), // [{ id, role, name, employee_id }]
  addUser: (u) => api().lan.addUser(u), // { ok, result | error }
  addEmployeesBulk: (list) => api().lan.addEmployeesBulk(list), // { ok, result: [{ employee_id, name, password }] | error }
  setPassword: (id, pw) => api().lan.setPassword(id, pw),
  removeUser: (id) => api().lan.removeUser(id),
  generatePassword: () => api().lan.generatePassword(),
}

// Avtomatik olish jadvali va Telegram (token main jarayonda shifrlangan, bu yerga qaytmaydi)
export const desktopAuto = {
  getConfig: () => api().auto.getConfig(), // { fetchEnabled, fetchTime, tgEnabled, managerChatIds, notifyEmployees, hasToken, last, lastAutoDate }
  setConfig: (cfg) => api().auto.setConfig(cfg), // { ok, error? }
  setLast: (patch) => api().auto.setLast(patch),
}
export const desktopOnec = {
  getConfig: () => api().onec.getConfig(), // { mode, url, pushPort, username, matchBy, autoEnabled, autoTime, odata*, mapping, hasPassword, last, lastAutoDate, inboxCount, pushLast }
  setConfig: (cfg) => api().onec.setConfig(cfg), // { ok, error? }
  setLast: (patch) => api().onec.setLast(patch),
  fetch: (month, input) => api().onec.fetch(month, input), // { ok, items, errors } | { ok:false, error }; push — kutayotganlar
  // push (1C o'zi yuboradi): { mode, port, running, error, token, addresses, inboxCount, last }
  pushStatus: () => api().onec.pushStatus(),
  newPushToken: () => api().onec.newPushToken(),
  inboxRemove: (docIds) => api().onec.inboxRemove(docIds), // { ok, inboxCount }
}
export const desktopTelegram = {
  send: (messages) => api().telegram.send(messages), // [{chatId, text}] -> { ok, results:[{chatId, ok, error?}] }
  chats: (input) => api().telegram.chats(input), // { ok, chats:[{id, name, type}] }
  test: (input) => api().telegram.test(input),
}

export const desktopIsapi = {
  getConfig: () => api().isapi.getConfig(),
  setConfig: (cfg) => api().isapi.setConfig(cfg),
  test: (cfg) => api().isapi.test(cfg),
  fetchMonth: (month) => api().isapi.fetchMonth(month), // { ok, html, fileName, total, stateful, error? }
  onProgress: (cb) => api().isapi.onProgress(cb), // unsubscribe qaytaradi
}

export const desktopBackup = {
  save: () => api().backup.save(), // { ok, path?, canceled? }
  restore: () => api().backup.restore(),
  getExtra: () => api().backup.getExtra(), // { extraDir, last: { at, ok, path?, error? } }
  chooseExtra: () => api().backup.chooseExtra(),
  clearExtra: () => api().backup.clearExtra(),
  runExtra: () => api().backup.runExtra(),
}

// Avtomatik yangilanish (30): status → { available, current, latest, checking, error, downloaded, notes, size }
export const desktopUpdate = {
  status: () => api().update.status(),
  check: () => api().update.check(),
  download: () => api().update.download(), // { ok, verified?, error? }
  install: () => api().update.install(), // { ok, backup?, error? } — ok bo'lsa ilova yopiladi
  onStatus: (cb) => api().update.onStatus(cb),
  onProgress: (cb) => api().update.onProgress(cb),
}

export const desktopInfo = () => ({ version: api()?.version || '', dataDir: api()?.dataDir || '' })
