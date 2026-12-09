// B7 (37): xodim sahifasi, tuzatish so'rovlari, LAN ko'prigi va LAN ma'lumot qatlami
import { describe, it, expect, vi } from 'vitest'
import { processIvmsFile } from './runCalculation'
import { rawHtml } from './__fixtures__/rawHtml'
import { meMonths, meMonth, meCreateRequest, approveFixRequest, rejectFixRequest } from './fixRequests'
import { handleLanRequest, toPlain } from './lanBridge'
import { makeLanDb, DB_FUNCTIONS } from './lanDb'
import { setMonthLocked } from './monthLock'
import * as db from './db'

const M = '2096-05' // 2096-05-02 — Chorshanba
const NOW = new Date(2096, 5, 1)
const rows = (id, name) => [
  [id, name, `${M}-02 08:00:00`, 'in'], [id, name, `${M}-02 17:00:00`, 'out'],
  [id, name, `${M}-03 08:10:00`, 'in'], // Уход bosilmagan
]

async function setup() {
  const a = await db.createEmployee({ name: 'Lan Bir', ivms_person_id: '9101', calc_type: 'fix', monthly_salary: 2600000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60, is_active: true })
  const b = await db.createEmployee({ name: 'Lan Ikki', ivms_person_id: '9102', calc_type: 'fix', monthly_salary: 2600000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60, is_active: true })
  await processIvmsFile({ html: rawHtml([...rows('9101', 'Lan Bir'), ...rows('9102', 'Lan Ikki')]), fileName: 'lan.xls', source: 'isapi' })
  return { a, b }
}

describe('37 — xodim o\'z davomatini ko\'radi va so\'rov yuboradi', () => {
  it('faqat o\'z oylari va kunlari; boshqalarniki ko\'rinmaydi', async () => {
    const { a } = await setup()
    expect(await meMonths(a.id)).toContain(M)
    const view = await meMonth(a.id, M)
    expect(view.employee.name).toBe('Lan Bir')
    expect(view.days.every((d) => d.employee_id === a.id)).toBe(true)
    expect(view.days.length).toBeGreaterThan(0)
    expect(view.summary.employee_id).toBe(a.id)
    expect(view.summary.employee_snapshot).toBeUndefined()
    await expect(meMonth(a.id, 'yomon')).rejects.toThrow()
  })

  it('so\'rov → tasdiqlash: day_overrides ga yoziladi, oy qayta hisoblanadi, audit', async () => {
    const a = (await db.listEmployees()).find((e) => e.name === 'Lan Bir')
    const before = (await db.getCalculationsByMonth(M)).find((c) => c.employee_id === a.id).work_days
    await expect(meCreateRequest({ employeeId: a.id }, { date: `${M}-03`, in: '08:10', out: '17:00', note: '' }, NOW)).rejects.toThrow(/Izoh/)
    await expect(meCreateRequest({ employeeId: a.id }, { date: '2096-07-01', in: '08:00', out: '17:00', note: 'x' }, NOW)).rejects.toThrow(/Kelajak/)
    await expect(meCreateRequest({ employeeId: a.id }, { date: `${M}-03`, in: '25:00', out: '17:00', note: 'x' }, NOW)).rejects.toThrow()
    await meCreateRequest({ employeeId: a.id, employeeName: 'Lan Bir' }, { date: `${M}-03`, in: '08:10', out: '16:00', note: 'birinchi' }, NOW)
    const req = await meCreateRequest({ employeeId: a.id, employeeName: 'Lan Bir' }, { date: `${M}-03`, in: '08:10', out: '17:00', note: 'Уход esdan chiqdi' }, NOW)
    const pending = await db.listFixRequests({ employeeId: a.id, status: 'pending' })
    expect(pending).toHaveLength(1) // shu kun uchun eski so'rov almashtirildi
    expect(pending[0]).toMatchObject({ month: M, date: `${M}-03`, in: '08:10', out: '17:00', status: 'pending' })

    await approveFixRequest(req, { actor: 'Direktor' })
    expect((await db.getCalculationsByMonth(M)).find((c) => c.employee_id === a.id).work_days).toBe(before + 1)
    expect((await db.getDayOverrides(M)).find((o) => o.employee_id === a.id && o.date === `${M}-03`)).toBeTruthy()
    expect((await db.listFixRequests({ employeeId: a.id }))[0]).toMatchObject({ status: 'approved', decided_by: 'Direktor' })
    expect((await db.listAudit({ limit: 3 })).some((x) => x.action === 'day_fix' && x.by === 'Direktor')).toBe(true)
    await expect(approveFixRequest({ ...req, status: 'approved' }, { actor: 'X' })).rejects.toThrow(/allaqachon/)
  })

  it('rad etish sababi bilan; yopilgan oyga so\'rov qabul qilinmaydi', async () => {
    const b = (await db.listEmployees()).find((e) => e.name === 'Lan Ikki')
    const req = await meCreateRequest({ employeeId: b.id, employeeName: 'Lan Ikki' }, { date: `${M}-03`, in: '', out: '', note: 'kelmaganman' }, NOW)
    await rejectFixRequest(req, { actor: 'Direktor', reason: 'jurnalda bor' })
    expect((await db.listFixRequests({ employeeId: b.id }))[0]).toMatchObject({ status: 'rejected', reason: 'jurnalda bor' })
    await setMonthLocked(M, true)
    await expect(meCreateRequest({ employeeId: b.id }, { date: `${M}-02`, in: '08:00', out: '17:00', note: 'x' }, NOW)).rejects.toThrow(/yopilgan/)
    await setMonthLocked(M, false)
  })
})

describe('LAN ko\'prigi (Windows ilova tomoni)', () => {
  it('db — faqat boshqaruvchi va faqat ro\'yxatdagi funksiyalar', async () => {
    const list = await handleLanRequest({ kind: 'db', payload: { fn: 'listEmployees', args: [] }, user: { role: 'manager' } })
    expect(Array.isArray(list)).toBe(true)
    await expect(handleLanRequest({ kind: 'db', payload: { fn: 'listEmployees' }, user: { role: 'employee', employee_id: 'x' } })).rejects.toThrow(/Ruxsat/)
    await expect(handleLanRequest({ kind: 'db', payload: { fn: 'resetDemoData' }, user: { role: 'manager' } })).rejects.toThrow(/Noma'lum/)
    expect(DB_FUNCTIONS).not.toContain('resetDemoData')
    await handleLanRequest({ kind: 'db', payload: { fn: 'createAdvance', args: [{ employee_id: 'x', month: M, amount: 1000 }] }, user: { role: 'manager', name: 'Direktor' } })
    expect((await db.listAudit({ limit: 1 }))[0]).toMatchObject({ by: 'Direktor (LAN)', action: 'lan:createAdvance', note: M })
  })
  it('me.* — employee_id sessiyadan; nofaol xodim profili', async () => {
    const a = (await db.listEmployees()).find((e) => e.name === 'Lan Bir')
    expect(await handleLanRequest({ kind: 'me.profile', user: { role: 'employee', employee_id: a.id } })).toEqual({ active: true, name: 'Lan Bir' })
    const months = await handleLanRequest({ kind: 'me.months', user: { role: 'employee', employee_id: a.id } })
    expect(months).toContain(M)
    await expect(handleLanRequest({ kind: 'me.months', user: { role: 'manager' } })).rejects.toThrow(/Ruxsat/)
    await expect(handleLanRequest({ kind: 'me.boshqa', user: { role: 'employee', employee_id: a.id } })).rejects.toThrow()
    expect(toPlain({ a: undefined, d: 1 })).toEqual({ d: 1 })
  })
})

describe('LAN ma\'lumot qatlami (brauzer tomoni)', () => {
  it('har db funksiyasi /api/db ga {fn, args} bilan boradi', async () => {
    const call = vi.fn(async () => ['ok'])
    const lan = makeLanDb(call)
    expect(await lan.getCalculationsByMonth('2026-11')).toEqual(['ok'])
    expect(call).toHaveBeenCalledWith('/api/db', { fn: 'getCalculationsByMonth', args: ['2026-11'] })
    expect(lan.seedIfEmpty()).toBeUndefined()
    await expect(lan.resetDemoData()).rejects.toThrow()
  })
})
