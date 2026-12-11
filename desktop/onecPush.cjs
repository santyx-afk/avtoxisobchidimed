// 1C → ilova (push, 20-band): 1C (MedHisob) da «Kassadan xarajat» (Document.CashExpense) o'tkazilganda avansni 1C
// o'zi yuboradi — HTTPConnector (vbondarevsky/Connector) bilan shu serverga POST. 1C da HTTP-servisni veb-serverda
// nashr qilish shart emas. 1C tomoni: 1c/DimedSync.bsl va 1C-TODO.md («Variant C»).
//
//   POST /onec/advance  { action: 'post' | 'delete', doc_id, doc_number, date, amount, employee: { ivms_id, name }, comment }
//   GET  /onec/ping     — ulanish va tokenni tekshirish
//
// - faqat lokal tarmoq IP manzillari; `Authorization: Bearer <token>` (timing-safe); 5 marta xato token — IP 5 daqiqaga blok;
// - so'rovlar navbat bilan (bittadan) bajariladi — bir hujjat ikki marta yaratilmaydi;
// - bu modul faqat qabul qiladi va tekshiradi; yozish — ilova oynasidagi ma'lumot qatlamida (handle → bridge).
//
// Javob kodlari (1C navbati: 2xx — yetkazildi, navbatdan olinadi; boshqasi — keyinroq qayta yuboriladi):
//   200 created | updated | unchanged | deleted | not_found
//   202 pending  — qabul qilindi, lekin ilovada qo'lda tanlash kerak (xodim topilmadi yoki oy yopilgan)
//   400 ma'lumot noto'g'ri · 401 token · 409 locked (avans yopilgan oyda) · 429 blok · 503 dastur oynasi yopiq
const http = require('node:http')
const { isPrivateIp, createLimiter } = require('./lanServer.cjs')
const { tokenOk } = require('./mcpEndpoint.cjs')
const { normalizeOnec } = require('./onec.cjs')

const MAX_BODY = 64 * 1024
const PUSH_PATH = '/onec/advance'
const PING_PATH = '/onec/ping'
const STATUS_CODE = { pending: 202, locked: 409 }

const badRequest = (message) => Object.assign(new Error(message), { status: 400 })
const cut = (s, n) => String(s ?? '').trim().slice(0, n)

/** 1C so'rov tanasi → { action, doc_id, doc_number, date, month, amount, employee_ivms_id, employee_name, comment } */
function parsePushBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('JSON obyekt kutilgan')
  const action = body.action == null || body.action === '' ? 'post' : String(body.action)
  if (action !== 'post' && action !== 'delete') throw badRequest('action "post" yoki "delete" bo\'lsin')
  const docId = cut(body.doc_id, 200)
  if (!docId) throw badRequest('doc_id yo\'q')
  if (docId.length > 100) throw badRequest('doc_id juda uzun (100 belgigacha)')
  if (action === 'delete') return { action, doc_id: docId }
  const { items, errors } = normalizeOnec({ items: [body] }, { mode: 'http' })
  if (!items.length) throw badRequest(String(errors[0] || 'Ma\'lumot noto\'g\'ri').replace(`1-qator (${docId}): `, ''))
  const it = items[0]
  return {
    action, ...it,
    doc_number: cut(it.doc_number, 50),
    employee_ivms_id: cut(it.employee_ivms_id, 50),
    employee_name: cut(it.employee_name, 200),
    comment: cut(it.comment, 300),
  }
}

/**
 * @param {{ token: string, handle: (item) => Promise<{status: string, message?: string}>, info?: object, now?: () => number }} opts
 */
function createOnecPushServer({ token, handle, info = {}, now = () => Date.now() }) {
  const limiter = createLimiter({ now })
  let chain = Promise.resolve()
  const serial = (fn) => {
    const run = chain.then(fn, fn)
    chain = run.catch(() => {})
    return run
  }

  const send = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
    res.end(JSON.stringify(body))
  }

  function readJson(req) {
    return new Promise((resolve, reject) => {
      let size = 0
      const chunks = []
      req.on('data', (c) => {
        size += c.length
        if (size > MAX_BODY) { reject(Object.assign(new Error('So\'rov juda katta'), { status: 413 })); req.destroy() } else chunks.push(c)
      })
      req.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '') || 'null')) } catch (e) { reject(badRequest('JSON noto\'g\'ri')) }
      })
      req.on('error', reject)
    })
  }

  const server = http.createServer(async (req, res) => {
    const ip = req.socket.remoteAddress
    try {
      if (!isPrivateIp(ip)) return send(res, 403, { ok: false, error: 'Faqat lokal tarmoqdan' })
      const route = new URL(req.url, 'http://x').pathname.replace(/\/+$/, '')
      if (route !== PUSH_PATH && route !== PING_PATH) return send(res, 404, { ok: false, error: 'Topilmadi' })
      const left = limiter.blockedFor(ip)
      if (left) return send(res, 429, { ok: false, error: `Ko'p marta xato token. ${Math.ceil(left / 60e3)} daqiqadan keyin urinib ko'ring` })
      if (!tokenOk(req.headers.authorization, token)) {
        limiter.fail(ip)
        return send(res, 401, { ok: false, error: 'Token noto\'g\'ri' })
      }
      limiter.success(ip)
      if (route === PING_PATH) return send(res, 200, { ok: true, app: 'dimed-salary', ...info })
      if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Faqat POST' })
      const item = parsePushBody(await readJson(req))
      const result = (await serial(() => handle(item))) || {}
      const code = STATUS_CODE[result.status] || 200
      return send(res, code, { ok: code < 300, ...result })
    } catch (e) {
      if (!res.headersSent) send(res, e.status || 500, { ok: false, error: e.message || 'Xatolik' })
    }
  })

  return {
    server,
    listen(port, host = '0.0.0.0') {
      return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, host, () => { server.off('error', reject); resolve(server.address()) })
      })
    },
    close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections?.() }),
  }
}

module.exports = { createOnecPushServer, parsePushBody, PUSH_PATH, PING_PATH }
