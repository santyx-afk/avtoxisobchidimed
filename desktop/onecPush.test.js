// B11 (20, push): 1C o'zi yuboradi — qabul serveri, tekshiruv, token, javob kodlari, kutish ro'yxati
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { createOnecPushServer, parsePushBody } = require('./onecPush.cjs')
const onec = require('./onec.cjs')

const TOKEN = 'a'.repeat(48)
const POST = { action: 'post', doc_id: 'u-1', doc_number: 'KX-7', date: '2026-12-10', amount: 500000, employee: { ivms_id: '1001', name: 'Narimbetov Ali' }, comment: 'Kassa: Asosiy' }

describe('1C so\'rov tanasi', () => {
  it('post: normallashtiriladi (oy sanadan), delete: faqat doc_id', () => {
    expect(parsePushBody(POST)).toEqual({
      action: 'post', doc_id: 'u-1', doc_number: 'KX-7', date: '2026-12-10', month: '2026-12', amount: 500000,
      employee_ivms_id: '1001', employee_name: 'Narimbetov Ali', comment: 'Kassa: Asosiy',
    })
    expect(parsePushBody({ ...POST, action: undefined, date: '2026-12-10T09:30:00', amount: '1 000,4' })).toMatchObject({ action: 'post', date: '2026-12-10', amount: 1000 })
    expect(parsePushBody({ action: 'delete', doc_id: ' u-9 ' })).toEqual({ action: 'delete', doc_id: 'u-9' })
  })
  it('noto\'g\'ri — 400 va tushunarli sabab', () => {
    const err = (b) => { try { parsePushBody(b); return null } catch (e) { return { status: e.status, message: e.message } } }
    expect(err([1])).toMatchObject({ status: 400 })
    expect(err({ ...POST, action: 'update' })).toMatchObject({ status: 400, message: expect.stringMatching(/action/) })
    expect(err({ ...POST, doc_id: '' })).toMatchObject({ message: "doc_id yo'q" })
    expect(err({ ...POST, amount: 0 })).toEqual({ status: 400, message: "summa noto'g'ri" })
    expect(err({ ...POST, date: '10.12.2026' })).toEqual({ status: 400, message: "sana noto'g'ri" })
    expect(err({ ...POST, employee: {} })).toEqual({ status: 400, message: "xodim ko'rsatilmagan" })
  })
})

describe('kutish ro\'yxati (qo\'lda tanlash)', () => {
  it('pending — qo\'shiladi (eskisi almashadi), boshqasi — olinadi; oy bo\'yicha olish', () => {
    const item = parsePushBody(POST)
    let inbox = onec.inboxApply([], item, { status: 'pending', reason: 'unmatched' }, 't1')
    expect(inbox).toEqual([{
      doc_id: 'u-1', doc_number: 'KX-7', date: '2026-12-10', month: '2026-12', amount: 500000, employee_ivms_id: '1001',
      employee_name: 'Narimbetov Ali', comment: 'Kassa: Asosiy', reason: 'unmatched', received_at: 't1',
    }])
    inbox = onec.inboxApply(inbox, { ...item, amount: 7 }, { status: 'pending', reason: 'locked' }, 't2')
    expect(inbox).toHaveLength(1)
    expect(inbox[0]).toMatchObject({ amount: 7, reason: 'locked' })
    expect(onec.inboxForMonth(inbox, '2026-12')).toEqual([{ doc_id: 'u-1', doc_number: 'KX-7', date: '2026-12-10', month: '2026-12', amount: 7, employee_ivms_id: '1001', employee_name: 'Narimbetov Ali', comment: 'Kassa: Asosiy' }])
    expect(onec.inboxForMonth(inbox, '2026-11')).toEqual([])
    expect(onec.inboxApply(inbox, item, { status: 'created' })).toEqual([])
    expect(onec.inboxApply(inbox, { action: 'delete', doc_id: 'u-1' }, { status: 'pending' })).toEqual([])
  })
  it('sozlama: push usuli, port; token tashqariga chiqmaydi; push da avtomatik olish uchun manzil shart emas', () => {
    const cfg = onec.mergeOnecConfig({ pushSecret: { plain: 'tok' } }, { mode: 'push', pushPort: '8790', autoEnabled: true }, (t) => ({ plain: t }))
    expect(cfg).toMatchObject({ mode: 'push', pushPort: 8790, pushSecret: { plain: 'tok' } })
    expect(() => onec.mergeOnecConfig({}, { pushPort: 80 }, (t) => t)).toThrow(/Port/)
    expect(() => onec.mergeOnecConfig({}, { mode: 'ftp' }, (t) => t)).toThrow(/Usul/)
    expect(onec.publicOnecConfig(cfg, false).pushSecret).toBeUndefined()
  })
})

describe('1C qabul serveri', () => {
  let srv
  let base
  let now = 0
  const handle = vi.fn(async (item) => {
    if (item.doc_id === 'closed') throw Object.assign(new Error('Dastur oynasi yopiq'), { status: 503 })
    if (item.doc_id === 'boom') throw new Error('kutilmagan')
    if (item.doc_id === 'p') return { status: 'pending', reason: 'unmatched', message: 'xodim topilmadi' }
    if (item.doc_id === 'l') return { status: 'locked', message: 'oy yopilgan' }
    if (item.doc_id.startsWith('slow')) await new Promise((r) => setTimeout(r, 30))
    return { status: item.action === 'delete' ? 'deleted' : 'created', message: 'ok' }
  })

  beforeAll(async () => {
    srv = createOnecPushServer({ token: TOKEN, handle, info: { version: '9.9.9' }, now: () => now })
    const addr = await srv.listen(0, '127.0.0.1')
    base = `http://127.0.0.1:${addr.port}`
  })
  afterAll(() => srv.close())

  const auth = (t = TOKEN) => ({ authorization: `Bearer ${t}` })
  const post = (body, headers = auth()) => fetch(`${base}/onec/advance`, {
    method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

  it('ping: token bilan — ilova va versiya; noto\'g\'ri yo\'l — 404', async () => {
    const r = await fetch(`${base}/onec/ping`, { headers: auth() })
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ok: true, app: 'dimed-salary', version: '9.9.9' })
    expect((await fetch(`${base}/api/db`, { headers: auth() })).status).toBe(404)
  })

  it('avans: 200 yozildi, 202 qo\'lda tanlash, 409 yopiq oy; GET — 405; BOM va noto\'g\'ri JSON', async () => {
    let r = await post(POST)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ok: true, status: 'created', message: 'ok' })
    expect(handle).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'post', doc_id: 'u-1', amount: 500000, employee_ivms_id: '1001', month: '2026-12' }))

    r = await post('\uFEFF' + JSON.stringify({ action: 'delete', doc_id: 'u-1' }))
    expect(await r.json()).toMatchObject({ ok: true, status: 'deleted' })

    r = await post({ ...POST, doc_id: 'p' })
    expect(r.status).toBe(202)
    expect(await r.json()).toMatchObject({ ok: true, status: 'pending', reason: 'unmatched' })

    r = await post({ ...POST, doc_id: 'l' })
    expect(r.status).toBe(409)
    expect((await r.json()).ok).toBe(false)

    expect((await post('{bu json emas')).status).toBe(400)
    expect((await post({ ...POST, amount: -1 })).status).toBe(400)
    expect((await fetch(`${base}/onec/advance`, { headers: auth() })).status).toBe(405)
  })

  it('dastur oynasi yopiq — 503 (1C keyin qayta yuboradi); kutilmagan xato — 500', async () => {
    let r = await post({ ...POST, doc_id: 'closed' })
    expect(r.status).toBe(503)
    expect(await r.json()).toEqual({ ok: false, error: 'Dastur oynasi yopiq' })
    r = await post({ ...POST, doc_id: 'boom' })
    expect(r.status).toBe(500)
  })

  it('so\'rovlar navbat bilan bajariladi (bir vaqtda ikkitasi ham)', async () => {
    const order = []
    const slow = async (item) => { order.push(`start ${item.doc_id}`); await new Promise((r) => setTimeout(r, 40)); order.push(`end ${item.doc_id}`); return { status: 'created' } }
    handle.mockImplementationOnce(slow).mockImplementationOnce(slow)
    await Promise.all([post({ ...POST, doc_id: 'a' }), post({ ...POST, doc_id: 'b' })])
    // qaysi biri birinchi kelishi tarmoqqa bog'liq; muhimi — bir-biriga aralashmaydi
    expect(order).toHaveLength(4)
    expect(order[1]).toBe(order[0].replace('start', 'end'))
    expect(order[3]).toBe(order[2].replace('start', 'end'))
  })

  it('token yo\'q/noto\'g\'ri — 401; 5 marta — 429, 5 daqiqadan keyin ochiladi', async () => {
    handle.mockClear()
    expect((await post(POST, {})).status).toBe(401)
    for (let i = 0; i < 4; i++) expect((await post(POST, auth('b'.repeat(48)))).status).toBe(401)
    expect((await post(POST)).status).toBe(429) // to'g'ri token bilan ham — blok
    expect(handle).not.toHaveBeenCalled()
    now += 5 * 60e3 + 1
    expect((await post(POST)).status).toBe(200)
  })
})
