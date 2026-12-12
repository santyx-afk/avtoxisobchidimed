// 1.3.0: MCP update_employee — ilova tomoni (mcp.updateEmployee): validatsiya, tozalash, tarix, audit
import { describe, it, expect } from 'vitest'
import { handleMcpRequest, MCP_ACTOR } from './mcpBridge'
import { shiftRatesOf } from './salaryCalc'
import { currentMonth } from './termsHistory'
import { processIvmsFile } from './runCalculation'
import { rawHtml } from './__fixtures__/rawHtml'
import * as db from './db'

let n = 0
const make = (data) => db.createEmployee({ name: `Mcp Up ${++n}`, is_active: true, work_start: '08:00', work_end: '17:00', lunch_minutes: 60, ...data })
const fix = () => make({ calc_type: 'fix', monthly_salary: 3000000 })
const daily = (x = {}) => make({ calc_type: 'daily', daily_rate: 160000, ...x })
const upd = (e, patch) => handleMcpRequest('mcp.updateEmployee', { employee_id: e.id, patch })
const card = async (e) => (await db.listEmployees()).find((x) => x.id === e.id)

describe('mcp.updateEmployee', () => {
  it('saqlaydi, before/after qaytaradi, audit yozadi, tarixga joriy oydan qo\'shadi', async () => {
    const e = await daily()
    const r = await upd(e, { daily_rate: '170000', shift_rate_night: 180000, position: '  Hamshira ' })
    expect(r).toMatchObject({ ok: true, before: { daily_rate: 160000, shift_rate_night: null, position: null }, after: { daily_rate: 170000, shift_rate_night: 180000, position: 'Hamshira' } })
    expect(r.employee).toMatchObject({ id: e.id, daily_rate: 170000, shift_rate_night: 180000, position: 'Hamshira' })
    expect(r.employee.terms_history.map((h) => [h.from, h.terms.daily_rate])).toEqual([['0000-00', 160000], [currentMonth(), 170000]])
    const log = (await db.listAudit({ limit: 1 }))[0]
    expect(log).toMatchObject({ action: 'employee_update', by: MCP_ACTOR, employee_id: e.id, employee_name: e.name })
    expect(JSON.parse(log.before)).toEqual(r.before)
    expect(JSON.parse(log.after)).toEqual(r.after)
  })
  it('faqat smena stavkasi o\'zgarsa — oylik tarixi yozilmaydi', async () => {
    const r = await upd(await daily(), { shift_rate_sutka: 300000 })
    expect(r.employee.terms_history).toBeUndefined()
    expect(shiftRatesOf(r.employee).sutka).toBe(300000)
  })
  it('eski nomlar yangi maydonga yoziladi; eski maydon o\'chirilmaydi; tozalash ishlaydi', async () => {
    const e = await daily({ night_rate: 170000, duty_rate: 300000 })
    const r = await upd(e, { night_rate: 175000 })
    expect(r).toMatchObject({ before: { shift_rate_night: 170000 }, after: { shift_rate_night: 175000 } })
    expect(await card(e)).toMatchObject({ shift_rate_night: 175000, night_rate: 170000, duty_rate: 300000 })
    const cleared = await upd(e, { shift_rate_night: '', duty_rate: null })
    expect(cleared.after).toEqual({ shift_rate_night: null, shift_rate_sutka: null })
    expect(shiftRatesOf(await card(e))).toEqual({ day: 160000, night: 160000, sutka: 320000 }) // eski qiymat qaytib chiqmaydi
    expect(await card(e)).toMatchObject({ night_rate: 170000, duty_rate: 300000 })
  })
  it('fix → kunbay: monthly_salary tozalanadi; kunbay → fix: daily_rate va shift_rate_* tozalanadi', async () => {
    const f = await fix()
    const a = await upd(f, { calc_type: 'daily', daily_rate: 120000, shift_rate_night: 130000 })
    expect(a.after).toEqual({ calc_type: 'daily', daily_rate: 120000, shift_rate_night: 130000, monthly_salary: null })
    expect((await card(f)).monthly_salary).toBe(null)
    const b = await upd(f, { calc_type: 'fix', monthly_salary: 3500000 })
    expect(b.after).toEqual({ calc_type: 'fix', monthly_salary: 3500000, daily_rate: null, shift_rate_night: null })
    expect(await card(f)).toMatchObject({ daily_rate: null, shift_rate_night: null })
    // eski patch stavkalari bilan: kunbayga qaytsa eski narx tirilib qolmaydi
    const old = await daily({ night_rate: 170000 })
    await upd(old, { calc_type: 'fix', monthly_salary: 3000000 })
    const back = await upd(old, { calc_type: 'daily', daily_rate: 160000 })
    expect(shiftRatesOf(back.employee).night).toBe(160000)
  })
  it('smenali: two_shifts va duty_24h bir-birini o\'chiradi', async () => {
    const e = await fix()
    expect((await upd(e, { two_shifts: true, duty_days: 26, extra_shift_rate: 100000 })).employee).toMatchObject({ two_shifts: true, duty_days: 26, extra_shift_rate: 100000 })
    expect((await upd(e, { duty_24h: true })).after).toEqual({ duty_24h: true, two_shifts: false })
    await expect(upd(e, { duty_24h: true, two_shifts: true })).rejects.toThrow(/faqat bittasi/)
  })
  it('xatolar — hech narsa saqlanmaydi', async () => {
    const f = await fix()
    const k = await daily()
    const cases = [
      [f, {}, /O'zgartirish berilmagan/], [f, undefined, /O'zgartirish berilmagan/],
      [f, { calc_type: 'hourly' }, /fix yoki daily/],
      [f, { calc_type: 'daily' }, /daily_rate/], [k, { daily_rate: '' }, /daily_rate/], [k, { daily_rate: 0 }, /daily_rate/],
      [k, { calc_type: 'fix' }, /monthly_salary/], [f, { monthly_salary: null }, /monthly_salary/],
      [f, { two_shifts: true }, /duty_days/], [f, { duty_24h: true, duty_days: 0 }, /duty_days/],
      [f, { monthly_salary: -1 }, /butun son/], [f, { monthly_salary: 1e9 + 1 }, /butun son/], [f, { monthly_salary: 1000.5 }, /butun son/],
      [f, { monthly_salary: 'uch million' }, /butun son/], [f, { monthly_salary: true }, /butun son/],
      [f, { two_shifts: 'false' }, /true yoki false/], [f, { position: 'x'.repeat(81) }, /80/],
      [f, { is_active: false }, /O'zgartirib bo'lmaydigan maydon: is_active/], [f, { name: 'X' }, /name/],
    ]
    for (const [e, patch, re] of cases) await expect(upd(e, patch), JSON.stringify(patch)).rejects.toThrow(re)
    expect(await card(f)).toEqual(f)
    expect(await card(k)).toEqual(k)
    await expect(handleMcpRequest('mcp.updateEmployee', { employee_id: 'yoq', patch: { daily_rate: 1 } })).rejects.toThrow(/topilmadi/)
  })
  it('stavka o\'zgartirilgach recalculate oyga yangi stavkani qo\'llaydi (update_employee o\'zi qayta hisoblamaydi)', async () => {
    const M = '2093-03'
    const e = await daily({ ivms_person_id: '9931', two_shifts: true, duty_days: 10 })
    await processIvmsFile({ html: rawHtml([['9931', e.name, `${M}-03 20:00:00`, 'in'], ['9931', e.name, `${M}-04 08:00:00`, 'out']]), fileName: 'm.xls', source: 'isapi' })
    const pay = async () => (await db.getCalculationsByMonth(M)).find((c) => c.employee_id === e.id).calculated_salary
    expect(await pay()).toBe(160000)
    await upd(e, { shift_rate_night: 175000 })
    expect(await pay()).toBe(160000)
    await handleMcpRequest('mcp.recalculate', { month: M })
    expect(await pay()).toBe(175000)
  })
  it('smenasizga o\'tkazish: kartada ish tugashi vaqti bo\'lmasa rad etiladi', async () => {
    const e = await daily({ two_shifts: true, duty_days: 10, work_end: '08:00' })
    await expect(upd(e, { two_shifts: false })).rejects.toThrow(/ish tugashi/)
    const ok = await daily({ two_shifts: true, duty_days: 10 })
    expect((await upd(ok, { two_shifts: false })).employee.two_shifts).toBe(false)
  })
})
