// B8 (15): MCP server — protokol, o'qish (dastur yopiq: db.json), yozish (dastur ochiq: localhost + token), tasdiq
import { describe, it, expect, vi, afterAll } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const { createServer } = require('./server.cjs')
const { createFileSource, pickSource } = require('./sources.cjs')
const { resolveEmployee } = require('./tools.cjs')
const { createMcpEndpoint } = require('../mcpEndpoint.cjs')
const { createFileStore } = require('../fileStore.cjs')

const M = '2026-11'
const DB = {
  employees: [
    { id: 'e1', name: 'Narimbetov Alisher', ivms_person_id: '1001', calc_type: 'fix', monthly_salary: 3000000, is_active: true, work_start: '08:00', work_end: '17:00' },
    { id: 'e2', name: 'Zohid Axmedov', ivms_person_id: '1002', calc_type: 'fix', monthly_salary: 2500000, is_active: true },
    { id: 'e3', name: 'Zohid Karimov', calc_type: 'daily', daily_rate: 150000, is_active: false },
  ],
  monthly_reports: [{ id: 'r1', month: M, uploaded_at: '2026-12-01T10:00:00Z' }],
  salary_calculations: [
    { report_id: 'r1', employee_id: 'e1', work_days: 5, expected_work_days: 25, net_salary: 600000, base_salary: 3000000, advance_deduction: 0, total_late_minutes: 12, notes: '20 kun kelmagan\nKetaman bosilmagan: 03.11 07:47' },
    { report_id: 'r1', employee_id: 'e2', work_days: 1, expected_work_days: 26, net_salary: 96154, base_salary: 2500000, advance_deduction: 100000 },
  ],
  attendance_records: [
    { report_id: 'r1', employee_id: 'e1', date: `${M}-02`, sessions: [{ in: 480, out: 1020 }], issues: [] },
    { report_id: 'r1', employee_id: 'e1', date: `${M}-03`, sessions: [], issues: [{ type: 'unclosed_in', at: 467 }] },
    { report_id: 'r1', employee_id: 'e2', date: `${M}-05`, sessions: [], issues: [{ type: 'orphan_out', at: 1088 }] },
  ],
  advances: [{ id: 'a1', employee_id: 'e2', month: M, amount: 100000, date: `${M}-10`, reason: 'oldindan' }],
  settings: { locked_months: [] },
}
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-'))
function dataDir(db = DB, mcp = null) {
  const dir = tmpDir()
  fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify(db))
  if (mcp) fs.writeFileSync(path.join(dir, 'mcp.json'), JSON.stringify(mcp))
  return dir
}
const parse = (r) => JSON.parse(r.content[0].text.split('\n\n(')[0])

describe('MCP protokol (stdio JSON-RPC)', () => {
  const out = []
  const srv = createServer({ dataDir: dataDir(), write: (m) => out.push(m) })
  it('initialize: versiya kelishuvi, tools capability, ko\'rsatma', async () => {
    await srv.onLine(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't' } } }))
    const init = out.pop().result
    expect(init).toMatchObject({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'dimed-salary' } })
    expect(init.instructions).toContain('(fix_day, add_advance, update_employee, recalculate_month)')
    await srv.onLine(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }))
    expect(out.pop().result.protocolVersion).toBe('2025-06-18')
  })
  it('tools/list — 5 o\'qish va 4 yozish tool\'i; xabarnomaga javob yo\'q; noma\'lum metod/JSON', async () => {
    await srv.onLine(JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' }))
    const tools = out.pop().result.tools
    expect(tools.map((t) => t.name)).toEqual(['list_employees', 'get_month_report', 'get_employee_salary', 'list_day_issues', 'list_advances', 'fix_day', 'add_advance', 'update_employee', 'recalculate_month'])
    expect(tools.filter((t) => t.annotations.readOnlyHint).length).toBe(5)
    const n = out.length
    await srv.onLine(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }))
    expect(out.length).toBe(n)
    await srv.onLine(JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'resources/list' }))
    expect(out.pop().error.code).toBe(-32601)
    await srv.onLine('{buzuq')
    expect(out.pop().error.code).toBe(-32700)
  })
})

describe('Dastur yopiq — db.json dan faqat o\'qish', () => {
  const srv = createServer({ dataDir: dataDir(), write: () => {} })
  it('oy hisoboti, xodim oyligi, muammoli kunlar, avanslar, xodimlar', async () => {
    const rep = parse(await srv.callTool('get_month_report', { month: M }))
    expect(rep.jami).toMatchObject({ net_fond: 696154, muammoli_kun: 2 })
    expect(rep.royxat[0]).toMatchObject({ ism: 'Narimbetov Alisher', kelgan_kun: 5, muammoli_kun: 1 })
    const sal = parse(await srv.callTool('get_employee_salary', { month: M, employee: 'narimbetov' }))
    expect(sal).toMatchObject({ ism: 'Narimbetov Alisher', net_oylik: 600000, kutilgan_kun: 25 })
    expect(sal.izohlar).toHaveLength(2)
    expect(sal.kunlar[1]).toEqual({ sana: `${M}-03`, holat: 'Приход 07:47 — Уход bosilmagan', muammo: true })
    const iss = parse(await srv.callTool('list_day_issues', { month: M }))
    expect(iss.kunlar.map((x) => x.muammo)).toEqual(['Приход 07:47 — Уход bosilmagan', 'Уход 18:08 — oldidan Приход yo\'q'])
    expect(parse(await srv.callTool('list_advances', { month: M }))).toMatchObject({ soni: 1, jami: 100000 })
    const emps = parse(await srv.callTool('list_employees', {}))
    expect(emps.jami).toBe(2)
    expect(emps.employees.map((e) => e.ism)).toEqual(['Narimbetov Alisher', 'Zohid Axmedov'])
    expect(parse(await srv.callTool('list_employees', { include_inactive: true })).employees).toHaveLength(3)
  })
  it('structuredContent har doim obyekt (massiv emas) — barcha o\'qish tool\'lari', async () => {
    const calls = [
      ['list_employees', {}], ['list_employees', { include_inactive: true }], ['get_month_report', { month: M }],
      ['get_employee_salary', { month: M, employee: 'narimbetov' }], ['list_day_issues', { month: M }], ['list_advances', { month: M }],
      ['fix_day', { employee: '1001', date: `${M}-03`, in: '07:47', out: '17:00', note: 'x' }],
    ]
    for (const [name, args] of calls) {
      const r = await srv.callTool(name, args)
      expect(r.isError, name).toBeFalsy()
      expect(r.structuredContent !== null && typeof r.structuredContent === 'object' && !Array.isArray(r.structuredContent), name).toBe(true)
      expect(JSON.parse(r.content[0].text.split('\n\n(Dastur')[0]), name).toEqual(r.structuredContent)
    }
  })
  it('yozish: tasdiqsiz — faqat ko\'rsatadi; tasdiq bilan — dastur yopiqligi haqida xato, fayl o\'zgarmaydi', async () => {
    const dir = dataDir()
    const s = createServer({ dataDir: dir, write: () => {} })
    const pre = parse(await s.callTool('fix_day', { employee: '1001', date: `${M}-03`, in: '07:47', out: '17:00', note: 'unutgan' }))
    expect(pre).toMatchObject({ tasdiq_kerak: true, ozgarish: { xodim: 'Narimbetov Alisher', hozir: 'Приход 07:47 — Уход bosilmagan', keyin: '07:47–17:00' } })
    const r = await s.callTool('fix_day', { employee: '1001', date: `${M}-03`, in: '07:47', out: '17:00', note: 'unutgan', confirm: true })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/dasturi yopiq/)
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8'))).toEqual(DB)
  })
  it('xato kiritishlar: oy formati, noaniq ism, yopilgan oy', async () => {
    expect((await srv.callTool('get_month_report', { month: '11.2026' })).isError).toBe(true)
    const amb = await srv.callTool('get_employee_salary', { month: M, employee: 'zohid' })
    expect(amb.content[0].text).toMatch(/Bir nechta xodim.*Zohid Axmedov.*Zohid Karimov/)
    const locked = createServer({ dataDir: dataDir({ ...DB, settings: { locked_months: [M] } }), write: () => {} })
    expect((await locked.callTool('recalculate_month', { month: M })).content[0].text).toMatch(/yopilgan/)
    expect((await srv.callTool('nimadir', {})).isError).toBe(true)
  })
  it('xodimni topish: id, IVMS ID, to\'liq ism, so\'zlar bo\'yicha', () => {
    expect(resolveEmployee(DB.employees, 'e2').name).toBe('Zohid Axmedov')
    expect(resolveEmployee(DB.employees, '1001').name).toBe('Narimbetov Alisher')
    expect(resolveEmployee(DB.employees, 'axmedov zohid').name).toBe('Zohid Axmedov')
    expect(() => resolveEmployee(DB.employees, 'Yo\'qov')).toThrow(/topilmadi/)
  })
})

describe('Dastur ochiq — localhost endpoint orqali (token bilan)', () => {
  const calls = []
  const bridge = vi.fn(async (kind, payload, user) => {
    calls.push({ kind, payload, user })
    if (kind === 'mcp.db') return createFileSource(appDir).read(payload.fn, ...payload.args)
    if (kind === 'mcp.fixDay') return { ok: true }
    if (kind === 'mcp.addAdvance') return { advance: {}, recalculated: true, warnings: [] }
    if (kind === 'mcp.recalculate') return { ok: true, warnings: ['ogoh'] }
    throw new Error('?')
  })
  const appDir = dataDir()
  const ep = createMcpEndpoint({ token: 'tok-123', bridge })
  let port
  afterAll(() => ep.close())

  it('tasdiq bilan yozish ilova ko\'prigiga boradi (user: AI (MCP))', async () => {
    port = (await ep.listen(0)).port
    fs.writeFileSync(path.join(appDir, 'mcp.json'), JSON.stringify({ enabled: true, port, token: 'tok-123' }))
    const srv = createServer({ dataDir: appDir, write: () => {} })
    expect((await pickSource(appDir)).mode).toBe('app')
    const pre = parse(await srv.callTool('add_advance', { employee: 'Zohid Axmedov', amount: 200000, date: `${M}-15` }))
    expect(pre.ozgarish).toMatchObject({ shu_oy_avanslari_hozir: 100000, keyin: 300000 })
    expect(calls.some((c) => c.kind === 'mcp.addAdvance')).toBe(false)
    const done = parse(await srv.callTool('add_advance', { employee: 'Zohid Axmedov', amount: 200000, date: `${M}-15`, confirm: true }))
    expect(done).toMatchObject({ bajarildi: true, qayta_hisoblandi: true })
    const w = calls.find((c) => c.kind === 'mcp.addAdvance')
    expect(w.payload).toEqual({ employee_id: 'e2', amount: 200000, date: `${M}-15`, reason: null })
    expect(w.user).toMatchObject({ role: 'mcp', name: 'AI (MCP)' })
    await srv.callTool('fix_day', { employee: 'narimbetov', date: `${M}-03`, in: '20:00', out: '08:00', note: 'tungi', confirm: true })
    expect(calls.find((c) => c.kind === 'mcp.fixDay').payload).toMatchObject({ employee_id: 'e1', in: '20:00', out: '08:00' })
    expect(parse(await srv.callTool('recalculate_month', { month: M, confirm: true })).ogohlantirish).toEqual(['ogoh'])
  })
  it('noto\'g\'ri token — aniq xato; dastur o\'chgan bo\'lsa — o\'qish rejimiga o\'tadi', async () => {
    fs.writeFileSync(path.join(appDir, 'mcp.json'), JSON.stringify({ enabled: true, port, token: 'boshqa' }))
    const r = await createServer({ dataDir: appDir, write: () => {} }).callTool('list_employees', {})
    expect(r.content[0].text).toMatch(/token mos emas/)
    fs.writeFileSync(path.join(appDir, 'mcp.json'), JSON.stringify({ enabled: true, port: 1, token: 'tok-123' }))
    expect((await pickSource(appDir)).mode).toBe('file')
  })
})

describe('update_employee va smena stavkalari', () => {
  const EMPS = [
    { id: 'k1', name: 'Yangi Kunbay', calc_type: 'daily', daily_rate: 160000, shift_rate_night: 170000, two_shifts: true, duty_days: 12, work_start: '08:00', work_end: '08:00' },
    { id: 'k2', name: 'Eski Kunbay', calc_type: 'daily', daily_rate: 120000, night_rate: 130000, duty_rate: 240000, two_shifts: true, duty_days: 26 },
    { id: 'k3', name: 'Oddiy Kunbay', calc_type: 'daily', daily_rate: 100000, duty_days: 10, night_rate: 110000, shift_rate_night: 0 },
    { id: 'f1', name: 'Fix Xodim', calc_type: 'fix', monthly_salary: 3000000, duty_24h: true, duty_days: 10 },
  ]
  const writes = []
  let reply = { ok: true, before: { x: 1 }, after: { x: 2 } }
  const src = { read: async (fn) => ({ listEmployees: EMPS })[fn], write: async (kind, payload) => { writes.push({ kind, payload }); return reply } }
  const srv = createServer({ getSource: async () => src, write: () => {} })
  const call = async (args) => { const r = await srv.callTool('update_employee', args); return r.isError ? r.content[0].text : parse(r) }

  it('list_employees: kunduzgi / tungi / sutka (eski maydonlardan ham), kutilgan_smena faqat smenalida', async () => {
    const { employees } = parse(await srv.callTool('list_employees', {}))
    const of = (id) => { const { kunduzgi, tungi, sutka, kutilgan_smena } = employees.find((e) => e.id === id); return [kunduzgi, tungi, sutka, kutilgan_smena] }
    expect(of('k1')).toEqual([160000, 170000, null, 12])
    expect(of('k2')).toEqual([120000, 130000, 240000, 26])
    expect(of('k3')).toEqual([100000, null, null, null]) // 0 — tozalangan; smenasiz
    expect(of('f1')).toEqual([null, null, null, 10])
  })
  it('tasdiqsiz — { hozir, keyin }, hech narsa yozilmaydi', async () => {
    const pre = await call({ employee: 'eski kunbay', daily_rate: 125000, shift_rate_night: 140000 })
    expect(pre).toMatchObject({ tasdiq_kerak: true, ozgarish: { xodim: 'Eski Kunbay', hozir: { daily_rate: 120000, shift_rate_night: 130000 }, keyin: { daily_rate: 125000, shift_rate_night: 140000 } } })
    expect(writes).toHaveLength(0)
  })
  it('hisob turi almashsa yoki smena turi o\'zgarsa — nima tozalanishi oldindan ko\'rinadi', async () => {
    const toFix = await call({ employee: 'k2', calc_type: 'fix', monthly_salary: 3000000 })
    expect(toFix.ozgarish.hozir).toEqual({ calc_type: 'daily', monthly_salary: null, daily_rate: 120000, shift_rate_night: 130000, shift_rate_sutka: 240000 })
    expect(toFix.ozgarish.keyin).toEqual({ calc_type: 'fix', monthly_salary: 3000000, daily_rate: null, shift_rate_night: null, shift_rate_sutka: null })
    const toDaily = await call({ employee: 'f1', calc_type: 'daily', daily_rate: 150000, two_shifts: true })
    expect(toDaily.ozgarish.keyin).toEqual({ calc_type: 'daily', daily_rate: 150000, two_shifts: true, monthly_salary: null, duty_24h: false })
  })
  it('tasdiq bilan — dasturga faqat berilgan maydonlar boradi, eski nomlar yangisiga aylanadi', async () => {
    reply = { ok: true, before: { shift_rate_night: 130000 }, after: { shift_rate_night: 135000 } }
    const done = await call({ employee: 'k2', night_rate: 135000, duty_rate: '', two_shifts: false, confirm: true })
    expect(writes).toEqual([{ kind: 'updateEmployee', payload: { employee_id: 'k2', patch: { shift_rate_night: 135000, shift_rate_sutka: '', two_shifts: false } } }])
    expect(done).toMatchObject({ bajarildi: true, xodim: 'Eski Kunbay', oldin: { shift_rate_night: 130000 }, keyin: { shift_rate_night: 135000 } })
    expect(done.eslatma).toContain('recalculate_month')
  })
  it('xatolar: maydon berilmagan, xodim topilmagan, dastur yopiq', async () => {
    expect(await call({ employee: 'k1' })).toMatch(/Hech bo'lmasa bitta maydon/)
    expect(await call({ employee: 'Yo\'qov', daily_rate: 1 })).toMatch(/topilmadi/)
    const closed = createServer({ dataDir: dataDir(), write: () => {} })
    const r = await closed.callTool('update_employee', { employee: '1001', monthly_salary: 1, confirm: true })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/dasturi yopiq/)
  })
  it('endpoint orqali: mcp.updateEmployee ko\'prikka boradi, dasturdagi validatsiya xatosi qaytadi', async () => {
    const seen = []
    const dir = dataDir()
    const ep = createMcpEndpoint({ token: 't', bridge: async (kind, payload) => {
      if (kind === 'mcp.db') return createFileSource(dir).read(payload.fn, ...payload.args)
      seen.push({ kind, payload })
      throw new Error('Fix oylik uchun monthly_salary kerak')
    } })
    fs.writeFileSync(path.join(dir, 'mcp.json'), JSON.stringify({ enabled: true, port: (await ep.listen(0)).port, token: 't' }))
    const r = await createServer({ dataDir: dir, write: () => {} }).callTool('update_employee', { employee: '1001', monthly_salary: 0, confirm: true })
    await ep.close()
    expect(seen).toEqual([{ kind: 'mcp.updateEmployee', payload: { employee_id: 'e1', patch: { monthly_salary: 0 } } }])
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toContain('monthly_salary kerak')
  })
})

describe('fayl qulfi', () => {
  it('yozishda qulf olinadi va bo\'shatiladi; eskirgan qulf olib tashlanadi', () => {
    const dir = tmpDir()
    const s = createFileStore(dir)
    const lock = path.join(dir, 'db.json.lock')
    fs.writeFileSync(lock, '')
    const old = new Date(Date.now() - 60e3)
    fs.utimesSync(lock, old, old)
    s.write('db', '{"a":1}')
    expect(fs.existsSync(lock)).toBe(false)
    expect(fs.readFileSync(path.join(dir, 'db.json'), 'utf8')).toBe('{"a":1}')
  })
})
