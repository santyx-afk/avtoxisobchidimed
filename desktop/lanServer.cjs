// Lokal tarmoq HTTP serveri (16, 37-band): ilova sahifasini brauzerga beradi va ma'lumotni ilova orqali uzatadi.
// - faqat lokal tarmoq IP manzillari (10/8, 172.16/12, 192.168/16, 127/8, 169.254/16, ::1, fc00::/7, fe80::/10);
// - kirish faqat parol bilan; sessiya — HttpOnly cookie; 5 marta xato parol — shu IP 5 daqiqaga bloklanadi;
// - boshqaruvchi: db funksiyalari (ilova ro'yxati); xodim: faqat o'z ma'lumoti (`/api/me`);
// - parol boshqaruvi HTTP da YO'Q (faqat Windows ilovada).
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const SESSION_TTL = 12 * 3600e3
const MAX_FAILS = 5
const BLOCK_MS = 5 * 60e3
const MAX_BODY = 25 * 1024 * 1024
const COOKIE = 'dimed_lan'
const ME_KINDS = ['months', 'month', 'createRequest']

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json',
}

/** Lokal (xususiy) tarmoq manzilimi */
function isPrivateIp(addr) {
  let ip = String(addr || '').toLowerCase()
  if (ip.startsWith('::ffff:')) ip = ip.slice(7)
  const v4 = ip.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
  }
  return ip === '::1' || /^f[cd][0-9a-f]{2}:/.test(ip) || /^fe[89ab][0-9a-f]:/.test(ip)
}

/** IP bo'yicha xato urinishlar: 5 marta — 5 daqiqa blok */
function createLimiter({ now = () => Date.now() } = {}) {
  const map = new Map()
  return {
    blockedFor(ip) {
      const r = map.get(ip)
      if (!r?.until) return 0
      const left = r.until - now()
      if (left <= 0) { map.delete(ip); return 0 }
      return left
    },
    fail(ip) {
      const r = map.get(ip) || { count: 0, until: 0 }
      r.count += 1
      if (r.count >= MAX_FAILS) { r.until = now() + BLOCK_MS; r.count = 0 }
      map.set(ip, r)
    },
    success(ip) { map.delete(ip) },
  }
}

function parseCookies(header) {
  const out = {}
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return out
}

/**
 * @param {{ staticDir: string, users: { verify }, bridge: (kind, payload, user) => Promise, dbFunctions: string[], now?: () => number }} opts
 */
function createLanServer({ staticDir, users, bridge, dbFunctions = null, now = () => Date.now() }) {
  const sessions = new Map() // token -> { user, exp }
  const limiter = createLimiter({ now })
  const dbSet = dbFunctions ? new Set(dbFunctions) : null // asosiy ro'yxat ilova (renderer) ko'prigida

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
      'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', ...headers,
    })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }
  const fail = (res, status, error) => send(res, status, { ok: false, error })

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0
      const chunks = []
      req.on('data', (c) => {
        size += c.length
        if (size > MAX_BODY) { reject(Object.assign(new Error('So\'rov juda katta'), { status: 413 })); req.destroy() } else chunks.push(c)
      })
      req.on('end', () => {
        try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}) } catch (e) { reject(Object.assign(new Error('JSON noto\'g\'ri'), { status: 400 })) }
      })
      req.on('error', reject)
    })
  }

  function sessionOf(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE]
    const s = token && sessions.get(token)
    if (!s) return null
    if (s.exp < now()) { sessions.delete(token); return null }
    s.exp = now() + SESSION_TTL // faol bo'lsa uzaytiriladi
    return { token, user: s.user }
  }

  /** Paroli o'zgargan/o'chirilgan foydalanuvchining sessiyalari yopiladi */
  function dropUser(userId) {
    for (const [t, s] of sessions) if (!userId || s.user.id === userId) sessions.delete(t)
  }

  function serveStatic(req, res) {
    const url = new URL(req.url, 'http://x')
    let rel = decodeURIComponent(url.pathname)
    if (rel === '/' || rel === '') rel = '/index.html'
    const file = path.normalize(path.join(staticDir, rel))
    if (!file.startsWith(path.normalize(staticDir + path.sep))) return fail(res, 403, 'Taqiqlangan')
    let data
    try { data = fs.readFileSync(file) } catch (e) {
      // SPA: noma'lum yo'l — bosh sahifa (HashRouter ishlatiladi, lekin baribir)
      if (path.extname(rel)) return fail(res, 404, 'Topilmadi')
      return serveStatic({ url: '/' }, res)
    }
    const ext = path.extname(file).toLowerCase()
    if (ext === '.html') {
      // brauzer LAN rejimini bilishi uchun belgi
      data = Buffer.from(String(data).replace('<head>', '<head><script>window.__DIMED_LAN__=true</script>'))
    }
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'cache-control': ext === '.html' ? 'no-store' : 'public, max-age=86400',
      'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
    })
    res.end(data)
  }

  async function handleApi(req, res, ip) {
    const url = new URL(req.url, 'http://x')
    const route = url.pathname
    if (req.method === 'GET' && route === '/api/session') {
      const s = sessionOf(req)
      return send(res, 200, { ok: true, result: s ? publicUser(s.user) : null })
    }
    if (req.method !== 'POST') return fail(res, 405, 'Usul noto\'g\'ri')
    // CSRF: faqat ilova sahifasidan (JSON + maxsus sarlavha)
    if (req.headers['x-dimed'] !== '1' || !String(req.headers['content-type'] || '').includes('application/json')) {
      return fail(res, 403, 'Ruxsat yo\'q')
    }
    const body = await readBody(req)

    if (route === '/api/login') {
      const left = limiter.blockedFor(ip)
      if (left) return fail(res, 429, `Ko'p marta xato parol. ${Math.ceil(left / 60e3)} daqiqadan keyin urinib ko'ring`)
      let user = users.verify(String(body.password || ''))
      if (user && user.role === 'employee') {
        const profile = await bridge('me.profile', {}, user).catch(() => null)
        if (!profile?.active) user = null
        else user = { ...user, name: profile.name || user.name }
      }
      if (!user) { limiter.fail(ip); return fail(res, 401, "Parol noto'g'ri") }
      limiter.success(ip)
      const token = crypto.randomBytes(32).toString('hex')
      sessions.set(token, { user, exp: now() + SESSION_TTL })
      return send(res, 200, { ok: true, result: publicUser(user) }, {
        'set-cookie': `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL / 1000}`,
      })
    }
    const s = sessionOf(req)
    if (route === '/api/logout') {
      if (s) sessions.delete(s.token)
      return send(res, 200, { ok: true, result: null }, { 'set-cookie': `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` })
    }
    if (!s) return fail(res, 401, 'Avval kiring')
    if (route === '/api/db') {
      if (s.user.role !== 'manager') return fail(res, 403, 'Ruxsat yo\'q')
      if (typeof body.fn !== 'string' || (dbSet && !dbSet.has(body.fn))) return fail(res, 400, 'Noma\'lum amal')
      return send(res, 200, { ok: true, result: await bridge('db', { fn: body.fn, args: Array.isArray(body.args) ? body.args : [] }, s.user) })
    }
    if (route === '/api/me') {
      if (s.user.role !== 'employee') return fail(res, 403, 'Bu sahifa xodimlar uchun')
      if (!ME_KINDS.includes(body.kind)) return fail(res, 400, 'Noma\'lum so\'rov')
      return send(res, 200, { ok: true, result: await bridge(`me.${body.kind}`, body.payload || {}, s.user) })
    }
    return fail(res, 404, 'Topilmadi')
  }

  const server = http.createServer(async (req, res) => {
    const ip = req.socket.remoteAddress
    if (!isPrivateIp(ip)) return fail(res, 403, 'Faqat lokal tarmoqdan')
    try {
      if (String(req.url).startsWith('/api/')) await handleApi(req, res, ip)
      else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res)
      else fail(res, 405, 'Usul noto\'g\'ri')
    } catch (e) {
      if (!res.headersSent) fail(res, e.status || 500, e.message || 'Xatolik')
    }
  })

  return {
    server,
    dropUser,
    listen(port, host = '0.0.0.0') {
      return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, () => { server.off('error', reject); resolve(server.address()) })
      })
    },
    close() {
      sessions.clear()
      return new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections?.() })
    },
  }
}

const publicUser = (u) => ({ name: u.name, role: u.role, employee_id: u.employee_id || null })

/** Kompyuterning lokal tarmoq manzillari (Sozlamalarda ko'rsatish uchun) */
function localAddresses() {
  const out = []
  for (const list of Object.values(require('node:os').networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal && isPrivateIp(a.address)) out.push(a.address)
  }
  return out
}

module.exports = { createLanServer, createLimiter, isPrivateIp, parseCookies, localAddresses, MAX_FAILS, BLOCK_MS }
