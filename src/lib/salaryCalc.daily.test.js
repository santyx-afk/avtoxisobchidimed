// 1.3.0: kunbay — har smena o'z stavkasida (11.12.2026 patchidagi xatti-harakat), eski maydonlar, fix ortiqcha smena
import { describe, it, expect } from 'vitest'
import { calcEmployeeSalary, shiftRateOf, shiftRatesOf, hasShiftRates, clearedShiftRate } from './salaryCalc'
import { withTermsHistory, termsForMonth, termsChanged } from './termsHistory'
import { computeReport, saveReport, recalculateMonth } from './runCalculation'
import * as db from './db'

const settings = { late_penalty_per_min: 0, grace_period_min: 30, overtime_multiplier: 1.5, weekend_multiplier: 2, weekend_days: [0] }
const M = '2026-11' // 01.11 — yakshanba, 25 ish kuni
const d = (n) => (n === 31 ? '2026-12-01' : `${M}-${String(n).padStart(2, '0')}`)
const p = (n, time, state) => ({ date: d(n), time: `${time}:00`, state })
const dayS = (n, a = '07:45', b = '17:50') => [p(n, a, 'in'), p(n, b, 'out')]
const nightS = (n) => [p(n, '16:50', 'in'), p(n + 1, '08:40', 'out')]
const sutka = (n) => [p(n, '08:00', 'in'), p(n + 1, '08:05', 'out')]
const calc = (employee, records, opt = {}) => calcEmployeeSalary({ employee, records, settings, month: M, today: '2026-12-11', ...opt })
const daily = { id: 'k', calc_type: 'daily', daily_rate: 160000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60 }

describe('kunbay: har ishlangan kun bitta stavkada', () => {
  it('8 kun (6 ish kuni + 2 yakshanba), 07:45–17:50: 960 000, overtime va dam olish kuni puli yo\'q', () => {
    const { summary } = calc({ ...daily, daily_rate: 120000 }, [2, 3, 4, 5, 6, 7, 8, 15].flatMap((n) => dayS(n)))
    expect(summary).toMatchObject({ net_salary: 960000, calculated_salary: 960000, overtime_pay: 0, weekend_pay: 0, shift_day: 8 })
    expect(summary.notes).toContain("Smenalar: kunduzgi 8 × 120,000 = 960,000 so'm")
    expect(summary.notes).not.toContain('overtime')
    expect(summary.notes).not.toContain('Dam olish kuni ishlagan')
  })

  const mixed = [...[2, 3, 4].flatMap((n) => dayS(n)), ...[9, 11, 16, 18].flatMap(nightS)] // 3 kunduz + 4 tun
  it('3 kunduz + 4 tun (16:50 → ertasi 08:40), 160k / 170k / 300k: 1 160 000', () => {
    const { summary, days } = calc({ ...daily, shift_rate_night: 170000, shift_rate_sutka: 300000 }, mixed)
    expect(summary).toMatchObject({ net_salary: 1160000, shift_day: 3, shift_night: 4, shift_sutka: 0 })
    expect(summary.notes).toContain("Smenalar: kunduzgi 3 × 160,000, tungi 4 × 170,000 = 1,160,000 so'm")
    expect(days.find((x) => x.date === d(9)).shift_type).toBe('night')
  })
  it('tungi va sutka bo\'sh — hammasi kunduzgi stavkada: 1 120 000', () => {
    expect(calc(daily, mixed).summary.net_salary).toBe(1120000)
  })
  it('eski patch maydonlari (night_rate / duty_rate): 1 160 000', () => {
    expect(calc({ ...daily, night_rate: 170000, duty_rate: 300000 }, mixed).summary.net_salary).toBe(1160000)
  })

  const duty = { ...daily, work_end: '08:00', duty_24h: true, duty_days: 10, shift_rate_night: 170000 }
  const dutyRecs = [...sutka(2), ...sutka(5), ...nightS(9)]
  it('sutkalik: 2 sutka + 1 tun, 160k / 170k / 300k: 770 000; sutka narxi bo\'sh: 830 000', () => {
    const res = calc({ ...duty, shift_rate_sutka: 300000 }, dutyRecs)
    expect(res.summary).toMatchObject({ net_salary: 770000, shift_sutka: 2, shift_night: 1 })
    expect(res.summary.base_salary).toBe(3000000) // kutilgan 10 sutka × 300 000
    expect(calc(duty, dutyRecs).summary.net_salary).toBe(830000)
    expect(calc({ ...duty, shift_rate_night: null, night_rate: 170000, duty_rate: 300000 }, dutyRecs).summary.net_salary).toBe(770000)
  })

  it('ikki xil smenali: normadan oshgan smena ham o\'z stavkasida, ortiqcha smena narxi qo\'llanmaydi', () => {
    const e = { ...daily, two_shifts: true, duty_days: 2, extra_shift_rate: 999999, shift_rate_night: 170000 }
    const { summary } = calc(e, [...mixed, ...sutka(22)])
    expect(summary.calculated_salary).toBe(1160000 + 330000)
    expect(summary).toMatchObject({ work_days: 9, extra_shifts: 0, extra_shift_pay: 0 }) // sutka = 2 smena
    expect(summary.notes).toContain('Ikki xil smena: 9 smena ishladi (kutilgan 2)')
    expect(summary.notes).not.toContain('ortiqcha')
  })

  it('pullik sababli kun va hali o\'tmagan ish kunlari — kunduzgi stavkada', () => {
    const dayOverrides = [{ date: d(5), excuse: 'sick' }, { date: d(6), excuse: 'leave' }] // kasallik pullik, ruxsat pulsiz
    const { summary } = calc({ ...daily, shift_rate_night: 170000 }, [...dayS(2), ...nightS(3)], { dayOverrides, today: d(26) })
    // ishlagan 160 000 + 170 000; pullik 1; oldinda 26, 27, 28, 30-noyabr — 4 ish kuni
    expect(summary.calculated_salary).toBe(330000 + 160000 * (1 + 4))
  })

  it('Punch Report (holatsiz) formatida ham kunbay bitta stavkada', () => {
    const rec = (n) => ({ date: d(n), firstIn: '08:00:00', lastOut: '20:00:00' })
    const { summary } = calc(daily, [rec(1), rec(2)]) // yakshanba + dushanba, 12 soatdan
    expect(summary).toMatchObject({ net_salary: 320000, overtime_pay: 0, weekend_pay: 0, shift_day: 2 })
  })
})

describe('stavka maydonlari: yangi nom asosiy, eski patch maydoni — zaxira', () => {
  const legacy = { daily_rate: 160000, night_rate: 170000, duty_rate: 300000 }
  it('bo\'sh bo\'lsa eskisi, kiritilgan bo\'lsa yangisi, aniq 0 — tozalangan', () => {
    expect(shiftRatesOf(legacy)).toEqual({ day: 160000, night: 170000, sutka: 300000 })
    expect(shiftRatesOf({ ...legacy, shift_rate_night: '', shift_rate_sutka: null })).toEqual({ day: 160000, night: 170000, sutka: 300000 })
    expect(shiftRatesOf({ ...legacy, shift_rate_night: 180000 }).night).toBe(180000)
    expect(shiftRatesOf({ ...legacy, shift_rate_night: 0, shift_rate_sutka: 0 })).toEqual({ day: 160000, night: 160000, sutka: 320000 })
    expect(shiftRateOf({}, 'shift_rate_night')).toBe(0)
  })
  it('hasShiftRates eski maydonni ham ko\'radi; tozalash qiymati eski maydon bo\'lsa 0, bo\'lmasa null', () => {
    expect(hasShiftRates({ daily_rate: 1 })).toBe(false)
    expect(hasShiftRates({ night_rate: 170000 })).toBe(true)
    expect(hasShiftRates({ shift_rate_sutka: 300000 })).toBe(true)
    expect(clearedShiftRate(legacy, 'shift_rate_night')).toBe(0)
    expect(clearedShiftRate({ night_rate: null }, 'shift_rate_night')).toBe(null)
    expect(clearedShiftRate(null, 'shift_rate_day')).toBe(null)
  })
})

describe('fix smenali: ortiqcha smena to\'lanadi', () => {
  const two = { id: 'f', calc_type: 'fix', monthly_salary: 3000000, work_start: '08:00', work_end: '08:00', two_shifts: true, duty_days: 10 }
  const recs12 = Array.from({ length: 12 }, (_, i) => dayS(i + 1)).flat()
  it('12 smena / 10: narx bo\'sh — 3 600 000; 250 000 kiritilgan — 3 500 000', () => {
    expect(calc(two, recs12).summary.net_salary).toBe(3600000)
    expect(calc({ ...two, extra_shift_rate: 250000 }, recs12).summary.net_salary).toBe(3500000)
  })
  it('duty_days 27: 7 oddiy + 10 sutka = 27 smena, 3 000 000', () => {
    const recs = [...Array.from({ length: 10 }, (_, i) => sutka(1 + i * 2)).flat(), ...[21, 22, 23, 24, 25, 26, 27].flatMap((n) => dayS(n))]
    const { summary } = calc({ ...two, duty_days: 27 }, recs)
    expect(summary).toMatchObject({ work_days: 27, net_salary: 3000000, extra_shifts: 0, shift_sutka: 10 })
    expect(summary.notes).toContain('Ikki xil smena: 27 smena ishladi (kutilgan 27)')
  })
})

describe('oddiy fix xodim — 1.2.1 bilan bir xil', () => {
  const fix = { id: 'o', calc_type: 'fix', monthly_salary: 5000000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60 }
  // Kutilgan sonlar v1.2.1 kodida hisoblangan
  it('to\'liq oy, 08:00–17:00', () => {
    const recs = Array.from({ length: 30 }, (_, i) => i + 1).filter((n) => ![1, 8, 15, 22, 29].includes(n)).flatMap((n) => dayS(n, '08:00', '17:00'))
    expect(calc(fix, recs).summary).toMatchObject({ net_salary: 5000000, overtime_pay: 0, weekend_pay: 0, difference: 0, work_days: 25 })
  })
  it('overtime, dam olish kuni va kelmagan kunlar o\'zgarmagan', () => {
    const { summary } = calc(fix, [...dayS(2, '08:00', '19:00'), ...dayS(8, '08:00', '12:00'), ...sutka(10)])
    expect(summary).toMatchObject({ overtime_pay: 75000, weekend_pay: 200000, calculated_salary: 200000, net_salary: 475000, shift_day: 0, shift_sutka: 0 })
    expect(summary.notes).toContain('2 soat overtime')
    expect(summary.notes).toContain('Dam olish kuni ishlagan (08.11)')
  })
})

describe('smena stavkalari va oylik tarixi', () => {
  const now = new Date('2026-12-12T10:00:00Z')
  const emp = { ...daily, shift_rate_night: 170000 }
  it('stavka o\'zgarishi tarixga yozilmaydi — o\'tgan oyga ham yangi stavka', () => {
    expect(termsChanged(emp, { shift_rate_night: 180000, shift_rate_sutka: 300000 })).toBe(false)
    expect(withTermsHistory(emp, { shift_rate_night: 180000 }, '2026-12', now)).toEqual({ shift_rate_night: 180000 })
    // boshqa shart (daily_rate) o'zgargan: o'tgan oyda eski kunduzgi summa, lekin hozirgi tungi stavka
    let e = { ...emp, ...withTermsHistory(emp, { daily_rate: 200000 }, '2026-12', now) }
    e = { ...e, shift_rate_night: 190000 }
    expect(shiftRatesOf(termsForMonth(e, '2026-11'))).toEqual({ day: 160000, night: 190000, sutka: 350000 })
    expect(shiftRatesOf(termsForMonth(e, '2026-12'))).toEqual({ day: 200000, night: 190000, sutka: 390000 })
  })
  it('kunbaydan fixga o\'tkazilsa — o\'tgan kunbay oylar oxirgi stavkalar bilan qoladi (eski maydonlar ham)', () => {
    let e = { ...emp, ...withTermsHistory(emp, { daily_rate: 165000 }, '2026-11', now) }
    e = { ...e, shift_rate_night: 190000 } // keyin tungi stavka o'zgargan (tarixsiz)
    e = { ...e, ...withTermsHistory(e, { calc_type: 'fix', monthly_salary: 3000000, daily_rate: null, shift_rate_night: null }, '2026-12', now) }
    expect(termsForMonth(e, '2026-12').calc_type).toBe('fix')
    expect(termsForMonth(e, '2026-11')).toMatchObject({ calc_type: 'daily', daily_rate: 165000, shift_rate_night: 190000 })
    const old = { ...daily, night_rate: 170000 }
    const o = { ...old, ...withTermsHistory(old, { calc_type: 'fix', monthly_salary: 3000000, daily_rate: null, shift_rate_night: 0 }, '2026-12', now) }
    expect(shiftRatesOf(termsForMonth(o, '2026-11')).night).toBe(170000)
  })

  it('hisobot orqali: «Qayta hisoblash» yangi stavkani oladi; avans qayta hisobi hisob paytidagi stavkani saqlaydi', async () => {
    const e = await db.createEmployee({ ...daily, id: undefined, name: 'Kunbay Tarix', shift_rate_night: 170000, is_active: true })
    const s = { ...(await db.getSettings()), late_penalty_per_min: 0 }
    const records = nightS(3).map((r) => ({ ...r, name: 'Kunbay Tarix' }))
    const run = computeReport({ records, month: M, employees: [e], settings: s })
    await saveReport({ month: M, fileName: 'x', source: 'manual', allDays: run.allDays, allSummaries: run.allSummaries, settings: s, rawRecords: records })
    const pay = async () => (await db.getCalculationsByMonth(M)).find((c) => c.employee_id === e.id).calculated_salary
    const extra = (await pay()) - 170000 // hali o'tmagan kunlar (test sanasiga bog'liq)
    await db.updateEmployee(e.id, withTermsHistory(e, { shift_rate_night: 180000 }))
    await recalculateMonth(M)
    expect(await pay()).toBe(170000 + extra)
    await recalculateMonth(M, { useCurrent: true })
    expect(await pay()).toBe(180000 + extra)
  })
})
