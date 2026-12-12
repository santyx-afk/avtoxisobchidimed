import { describe, it, expect } from 'vitest'
import { calcEmployeeSalary, classifyShift, buildShiftsFromPunches, shiftRatesOf } from './salaryCalc'

// Smena hisobi (11.12.2026): sutka = 2 smena, ortiqcha smena narxi, smena turi narxlari, Уход'siz kun
const settings = { late_penalty_per_min: 0, grace_period_min: 30, overtime_multiplier: 1.5, weekend_multiplier: 2, weekend_days: [0] }
const p = (date, time, state) => ({ date, time, state })
const M = '2026-11'
const d = (n) => `2026-11-${String(n).padStart(2, '0')}`
const next = (n) => (n === 30 ? '2026-12-01' : d(n + 1))
const calc = (employee, records, s = settings) => calcEmployeeSalary({ employee, settings: s, month: M, records, today: '2026-12-11' })
const two = { id: 't', calc_type: 'fix', monthly_salary: 3000000, work_start: '08:00', work_end: '17:00', two_shifts: true, duty_days: 15 }

const sutka = (n) => [p(d(n), '08:00:00', 'in'), p(next(n), '08:00:00', 'out')]
const dayShift = (n) => [p(d(n), '08:00:00', 'in'), p(d(n), '20:00:00', 'out')]
const nightShift = (n) => [p(d(n), '20:00:00', 'in'), p(next(n), '08:00:00', 'out')]

describe('smena turi avtomatik aniqlanadi', () => {
  it('kunduzgi / tungi / sutka', () => {
    expect(classifyShift(480, 1200, 720)).toBe('day')
    expect(classifyShift(1200, 1440 + 480, 720)).toBe('night')
    expect(classifyShift(1020, 1440 + 500, 923)).toBe('night') // 17:00 – ertasi 08:20
    expect(classifyShift(480, 1440 + 480, 1440)).toBe('sutka')
    expect(classifyShift(480, 1440 + 300, 1260, 1200)).toBe('sutka') // 21 soat ≥ 20
  })
})

describe('sutka = 2 smena', () => {
  // 17 kun: 10 sutka + 7 kunduzgi = 27 smena
  const recs = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19].flatMap(sutka).concat([21, 22, 23, 24, 25, 26, 27].flatMap(dayShift))
  it('17 kun, ulardan 10 tasi sutka — 27 smena', () => {
    const res = calc(two, recs)
    expect(res.summary.work_days).toBe(27)
    expect(res.summary.shift_sutka).toBe(10)
    expect(res.summary.shift_day).toBe(7)
    expect(res.summary.notes).toContain('Ikki xil smena: 27 smena ishladi (kutilgan 15)')
    expect(res.summary.notes).toContain('sutka = 2 smena, jami 27 smena')
    expect(res.days.find((x) => x.date === d(1)).shift_type).toBe('sutka')
  })
  it("sutkalik xodimda birlik — sutka: 12 soatlik smena 0.5 sutka", () => {
    const duty = { id: 'd', calc_type: 'fix', monthly_salary: 3000000, work_start: '08:00', work_end: '08:00', duty_24h: true, duty_days: 10 }
    const res = calc(duty, [...sutka(2), ...sutka(4), ...dayShift(6)])
    expect(res.summary.work_days).toBe(2.5)
    expect(res.summary.calculated_salary).toBe(750000) // 3 000 000 / 10 × 2.5
  })
})

describe('ortiqcha smenalar (normadan oshgani)', () => {
  const recs17 = Array.from({ length: 17 }, (_, i) => dayShift(i + 1)).flat() // 17 kunduzgi smena, norma 15
  it("ortiqcha smena narxi 0 / kiritilmagan — oylik / kutilgan narxida to'lanadi", () => {
    for (const e of [two, { ...two, extra_shift_rate: 0 }, { ...two, extra_shift_rate: '' }]) {
      const res = calc(e, recs17, { ...settings, extra_shift_rate: 0 })
      expect(res.summary.calculated_salary).toBe(3400000) // 3 000 000 + 2 × (3 000 000 / 15)
      expect(res.summary.extra_shifts).toBe(2)
      expect(res.summary.extra_shift_pay).toBe(400000)
      expect(res.summary.notes).toContain("2 ta ortiqcha smena to'landi (kutilgan 15): 2 smena × 200,000 = +400,000 so'm")
      expect(res.summary.notes).not.toContain("to'lanmadi")
    }
  })
  it("xodimda narx kiritilgan — har ortiqcha smena shu narxda to'lanadi", () => {
    const res = calc({ ...two, extra_shift_rate: 250000 }, recs17)
    expect(res.summary.extra_shift_pay).toBe(500000)
    expect(res.summary.calculated_salary).toBe(3500000)
    expect(res.summary.notes).toContain("2 ta ortiqcha smena to'landi")
  })
  it('Sozlamalardagi umumiy narx ishlaydi; xodimdagi 0 — kiritilmagan degani (Sozlamalardagi olinadi)', () => {
    expect(calc(two, recs17, { ...settings, extra_shift_rate: 100000 }).summary.calculated_salary).toBe(3200000)
    expect(calc({ ...two, extra_shift_rate: 0 }, recs17, { ...settings, extra_shift_rate: 100000 }).summary.calculated_salary).toBe(3200000)
  })
  it('normani kesib o\'tgan sutka: bir smenasi normada, biri ortiqcha', () => {
    const recs = Array.from({ length: 14 }, (_, i) => dayShift(i + 1)).flat().concat(sutka(20)) // 14 + 2 = 16 smena
    const res = calc({ ...two, extra_shift_rate: 250000 }, recs)
    expect(res.summary.work_days).toBe(16)
    expect(res.summary.calculated_salary).toBe(3000000 + 250000)
  })
  it('sutkalik fix: ortiqcha yarim sutka — sutka narxining yarmi', () => {
    const duty = { id: 'd', calc_type: 'fix', monthly_salary: 3000000, work_start: '08:00', work_end: '08:00', duty_24h: true, duty_days: 2 }
    const res = calc(duty, [...sutka(2), ...sutka(4), ...dayShift(6)]) // 2.5 sutka, kutilgan 2
    expect(res.summary.extra_shift_pay).toBe(750000)
    expect(res.summary.calculated_salary).toBe(3750000)
  })
  it("normadan kam bo'lsa — ortiqcha yo'q", () => {
    const res = calc({ ...two, extra_shift_rate: 250000 }, recs17.slice(0, 20))
    expect(res.summary.extra_shifts).toBe(0)
    expect(res.summary.calculated_salary).toBe(2000000)
  })
})

describe('smena turi narxlari (kunbay smenali)', () => {
  const kb = { ...two, calc_type: 'daily', daily_rate: 200000, monthly_salary: null, shift_rate_day: 200000, shift_rate_night: 250000 }
  it("kunduzgi, tungi va sutka (kiritilmasa kunduzgi + tungi) narxlari", () => {
    const res = calc(kb, [...dayShift(2), ...nightShift(3), ...sutka(5)])
    expect(res.summary.calculated_salary).toBe(200000 + 250000 + 450000)
    expect(res.summary.notes).toContain("Smenalar: kunduzgi 1 × 200,000, tungi 1 × 250,000, sutka 1 × 450,000 = 900,000 so'm")
  })
  it('sutka narxi alohida kiritilsa — shu', () => {
    const res = calc({ ...kb, shift_rate_sutka: 400000 }, sutka(5))
    expect(res.summary.calculated_salary).toBe(400000)
  })
  it("narxlar kiritilmagan kunbay: smena × kunlik, sutka × 2", () => {
    const res = calc({ ...two, calc_type: 'daily', daily_rate: 200000 }, [...dayShift(2), ...sutka(5)])
    expect(res.summary.calculated_salary).toBe(600000)
  })
  it('shiftRatesOf: kunduzgi — daily_rate; tungi bo\'sh — kunduzgi; sutka bo\'sh — kunduzgi + tungi', () => {
    expect(shiftRatesOf({ daily_rate: 200000 })).toEqual({ day: 200000, night: 200000, sutka: 400000 })
    expect(shiftRatesOf({ daily_rate: 200000, shift_rate_night: 250000 })).toEqual({ day: 200000, night: 250000, sutka: 450000 })
    expect(shiftRatesOf({ daily_rate: 200000, shift_rate_day: 180000, shift_rate_sutka: 300000 })).toEqual({ day: 180000, night: 180000, sutka: 300000 })
  })
})

describe("Уход bosilmagan kun hisoblanmaydi (ertasi kungi Приход bilan yopilmaydi)", () => {
  it('ikki xil smena: 02 Приход (Уход yo\'q), 03 Приход 08:00 + Уход 20:00 — faqat 03 hisoblanadi', () => {
    const res = calc(two, [p(d(2), '08:00:00', 'in'), ...dayShift(3)])
    const day2 = res.days.find((x) => x.date === d(2))
    const day3 = res.days.find((x) => x.date === d(3))
    expect(day2.sessions).toEqual([])
    expect(day2.issues[0].type).toBe('unclosed_in')
    expect(day3.sessions).toEqual([{ in: 480, out: 1200 }])
    expect(res.summary.work_days).toBe(1)
  })
  it('xato tugma darrov tuzatilgan (Приход 18:01:47, Уход 18:01:52) — kun yo\'qolmaydi', () => {
    const recs = [p(d(5), '08:09:12', 'in'), p(d(5), '18:01:47', 'in'), p(d(5), '18:01:52', 'out')]
    const shifts = buildShiftsFromPunches(recs, { workStart: 480, workEnd: 1020 })
    expect(shifts).toHaveLength(1)
    expect(shifts[0]).toMatchObject({ date: d(5), sessions: [{ in: 489, out: 1081 }], issues: [] })
    // sutkadan keyin ham: ertasi 08:00 adashib Приход, 2 daqiqadan keyin Уход
    const s = buildShiftsFromPunches([p(d(5), '08:00:00', 'in'), p(d(6), '08:00:00', 'in'), p(d(6), '08:02:00', 'out')], { workStart: 480, workEnd: 1020, free: true })
    expect(s[0].sessions).toEqual([{ in: 480, out: 1440 + 482 }])
  })
  it('xato tugma (keyin Уход kelmasa) — oldingidek chiqish deb olinadi', () => {
    const shifts = buildShiftsFromPunches([p(d(3), '08:00:00', 'in'), p(d(3), '17:05:00', 'in')], { workStart: 480, workEnd: 1020 })
    expect(shifts[0].sessions).toEqual([{ in: 480, out: 1025 }])
  })
})
