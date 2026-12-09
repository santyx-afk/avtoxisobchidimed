// B7 (16, 37): LAN HTTP server — faqat lokal tarmoq, parol bilan kirish, rollar, blok, statik fayllar
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'

const require = createRequire(import.meta.url)
const { createLanServer, isPrivateIp, createLimiter } = require('./lanServer.cjs')

const USERS = {
  'rahbar-123': { id: 'm1', role: 'manager', name: 'Direktor' },
  'xodim-777': { id: 'u1', role: 'employee', name: 'Zohid', employee_id: 'e1' },
  'ketgan-000': { id: 'u2', role: 'employee', name: 'Ketgan', employee_id: 'e2' },
}

let srv, base
const bridge = vi.fn(async (kind, payload, user) => {
  if (kind === 'me.profile') return { active: user.employee_id === 'e1', name: 'Zohid Axmedov' }
  return { kind, payload, who: user.id }
})

beforeAll(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lan-'))
  fs.writeFileSync(path.join(dir, 'index.html'), '<html><head><title>x</title></head><body></body></html>')
  fs.mkdirSync(path.join(dir, 'assets'))
  fs.writeFileSync(path.join(dir, 'assets', 'app.js'), 'console.log(1)')
  srv = createLanServer({ staticDir: dir, users: { verify: (pw) => USERS[pw] || null }, bridge, dbFunctions: ['listEmployees'] })
  const addr = await srv.listen(0, '127.0.0.1')
  base = `http://127.0.0.1:${addr.port}`
})
afterAll(() => srv.close())

const post = (p, body, cookie = '', headers = {}) => fetch(base + p, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-dimed': '1', ...(cookie ? { cookie } : {}), ...headers },
  body: JSON.stringify(body),
})
async function login(pw) {
  const r = await post('/api/login', { password: pw })
  return { r, cookie: (r.headers.get('set-cookie') || '').split(';')[0], body: await r.json() }
}

describe('LAN server', () => {
  it('lokal manzillar', () => {
    for (const ip of ['192.168.1.5', '10.0.0.1', '172.20.1.1', '127.0.0.1', '::1', '::ffff:192.168.0.10', 'fe80::1', 'fd12::1']) expect(isPrivateIp(ip)).toBe(true)
    for (const ip of ['8.8.8.8', '172.32.0.1', '::ffff:1.2.3.4', '2001:db8::1', '']) expect(isPrivateIp(ip)).toBe(false)
  })
  it('sahifa LAN belgisi bilan beriladi; papkadan tashqariga chiqib bo\'lmaydi', async () => {
    const html = await (await fetch(base + '/')).text()
    expect(html).toContain('window.__DIMED_LAN__=true')
    expect((await fetch(base + '/assets/app.js')).status).toBe(200)
    // xom yo'l (fetch normallashtirmasin): ../../etc/hosts
    const raw = await new Promise((resolve) => http.get(base + '/%2e%2e%2f%2e%2e%2f%2e%2e%2fetc%2fhosts', (res) => {
      let b = ''
      res.on('data', (c) => { b += c })
      res.on('end', () => resolve({ status: res.statusCode, body: b }))
    }))
    expect(raw.status).toBe(403)
    expect(raw.body).not.toContain('localhost')
    expect((await fetch(base + '/yoq.js')).status).toBe(404)
  })
  it('boshqaruvchi: db so\'rovi ilova ko\'prigiga boradi; parol boshqaruvi yo\'q', async () => {
    const { r, cookie, body } = await login('rahbar-123')
    expect(r.status).toBe(200)
    expect(body.result).toEqual({ name: 'Direktor', role: 'manager', employee_id: null })
    expect(r.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Strict/)
    const res = await (await post('/api/db', { fn: 'listEmployees', args: [] }, cookie)).json()
    expect(res.result).toMatchObject({ kind: 'db', payload: { fn: 'listEmployees' }, who: 'm1' })
    expect((await post('/api/db', { fn: 'resetDemoData' }, cookie)).status).toBe(400)
    expect((await post('/api/me', { kind: 'months' }, cookie)).status).toBe(403)
    expect((await post('/api/password', { password: 'x' }, cookie)).status).toBe(404)
    expect((await (await fetch(base + '/api/session', { headers: { cookie } })).json()).result.role).toBe('manager')
  })
  it('xodim: faqat /api/me; nofaol xodim kira olmaydi', async () => {
    const { cookie, body } = await login('xodim-777')
    expect(body.result).toMatchObject({ role: 'employee', name: 'Zohid Axmedov', employee_id: 'e1' })
    expect((await post('/api/db', { fn: 'listEmployees' }, cookie)).status).toBe(403)
    const me = await (await post('/api/me', { kind: 'month', payload: { month: '2026-11' } }, cookie)).json()
    expect(me.result).toMatchObject({ kind: 'me.month', payload: { month: '2026-11' }, who: 'u1' })
    expect((await post('/api/me', { kind: 'createRequest', payload: {} }, cookie)).status).toBe(200)
    expect((await post('/api/me', { kind: 'db' }, cookie)).status).toBe(400)
    expect((await login('ketgan-000')).r.status).toBe(401)
  })
  it('sessiyasiz va CSRF sarlavhasiz so\'rovlar rad etiladi; chiqish sessiyani yopadi', async () => {
    expect((await post('/api/db', { fn: 'listEmployees' })).status).toBe(401)
    const { cookie } = await login('rahbar-123')
    expect((await post('/api/db', { fn: 'listEmployees' }, cookie, { 'x-dimed': '' })).status).toBe(403)
    await post('/api/logout', {}, cookie)
    expect((await post('/api/db', { fn: 'listEmployees' }, cookie)).status).toBe(401)
  })
  it('foydalanuvchi o\'chirilsa/paroli o\'zgarsa sessiyasi yopiladi', async () => {
    const { cookie } = await login('rahbar-123')
    srv.dropUser('m1')
    expect((await post('/api/db', { fn: 'listEmployees' }, cookie)).status).toBe(401)
  })
})

describe('xato parol bloki', () => {
  it('5 marta xato — 5 daqiqa blok, keyin ochiladi', () => {
    let t = 0
    const l = createLimiter({ now: () => t })
    for (let i = 0; i < 4; i++) l.fail('ip')
    expect(l.blockedFor('ip')).toBe(0)
    l.fail('ip')
    expect(l.blockedFor('ip')).toBe(5 * 60e3)
    t += 5 * 60e3
    expect(l.blockedFor('ip')).toBe(0)
  })
  it('serverda: 5 xato urinishdan keyin to\'g\'ri parol ham 429', async () => {
    for (let i = 0; i < 5; i++) await login('notogri-' + i)
    const { r, body } = await login('rahbar-123')
    expect(r.status).toBe(429)
    expect(body.error).toMatch(/daqiqadan keyin/)
  })
})
