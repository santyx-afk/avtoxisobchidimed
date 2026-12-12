import { describe, it, expect } from 'vitest'
import { calcEmployeeSalary, buildShiftsFromPunches, recordKind } from './salaryCalc'

// B1: hisob dvigateli tuzatishlari (audit 09.12.2026)
const settings = {
  late_penalty_per_min: 0, grace_period_min: 30, overtime_multiplier: 1.5, weekend_multiplier: 2, weekend_days: [0],
}
const p = (date, time, state) => ({ date, time, state })
const M = '2026-11'
const calc = (employee, records, s = settings, extra = {}) =>
  calcEmployeeSalary({ employee, settings: s, month: M, records, ...extra })
const day = (res, date) => res.days.find((d) => d.date === date)
const fix = { id: 'f', calc_type: 'fix', monthly_salary: 2500000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60 }
const two = { id: 't', calc_type: 'fix', monthly_salary: 3000000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60, two_shifts: true, duty_days: 10 }

describe('2-band: ikki xil smena — 26 soatgacha juftlik', () => {
  it('24 soatlik smena (Приход 08:31, Уход ertasi 08:20) — bitta smena', () => {
    const res = calc(two, [p('2026-11-01', '08:31:00', 'in'), p('2026-11-02', '08:20:00', 'out')])
    expect(day(res, '2026-11-01').sessions).toEqual([{ in: 511, out: 1440 + 500 }])
    expect(res.summary.work_days).toBe(2) // sutka = 2 smena (11.12.2026)
    expect(res.summary.shift_sutka).toBe(1)
    expect(res.summary.notes).not.toContain('Ketaman bosilmagan')
  })
  it("26 soatdan uzun bo'lsa — yopilmagan + Приход'siz Уход", () => {
    const res = calc(two, [p('2026-11-01', '08:00:00', 'in'), p('2026-11-02', '10:30:00', 'out')])
    expect(res.summary.work_days).toBe(0)
    expect(res.summary.notes).toContain('Ketaman bosilmagan')
  })
})

describe('3-band: chiqishda xato tugma (Приход o\'rniga Приход)', () => {
  it('ochiq smenada ≥4 soatdan keyingi Приход chiqish deb olinadi (ikki xil smena, ertasi kuni)', () => {
    const res = calc(two, [p('2026-11-01', '08:21:00', 'in'), p('2026-11-02', '08:32:00', 'in')])
    expect(day(res, '2026-11-01').sessions).toEqual([{ in: 501, out: 1440 + 512 }])
    expect(day(res, '2026-11-02')).toBeUndefined()
    expect(res.summary.work_days).toBe(2) // 24 soat — sutka = 2 smena
  })
  it('kunduzgi xodim: 08:00 Приход, 17:05 Приход — smena 08:00–17:05', () => {
    const res = calc(fix, [p('2026-11-03', '08:00:00', 'in'), p('2026-11-03', '17:05:00', 'in')])
    expect(day(res, '2026-11-03').sessions).toEqual([{ in: 480, out: 1025 }])
  })
  it("4 soatdan oldingi ikkinchi Приход — chiqish emas (yopilmagan qoladi)", () => {
    const res = calc(fix, [p('2026-11-03', '08:00:00', 'in'), p('2026-11-03', '11:00:00', 'in')])
    expect(day(res, '2026-11-03').sessions).toEqual([])
    expect(day(res, '2026-11-03').issues[0]).toMatchObject({ type: 'unclosed_in', at: 480 })
  })
  it("cap dan uzoq (kunduzgi 16 soat) Приход — yangi smena, eski yopilmagan", () => {
    const res = calc(fix, [p('2026-11-03', '08:00:00', 'in'), p('2026-11-04', '08:00:00', 'in'), p('2026-11-04', '17:00:00', 'out')])
    expect(day(res, '2026-11-03').issues[0].type).toBe('unclosed_in')
    expect(day(res, '2026-11-04').sessions).toEqual([{ in: 480, out: 1020 }])
  })
})

describe('4-band: takror punchlar (60 soniya)', () => {
  it('bir xil holat 60 soniya ichida — bitta (faqat «Нет» kunda soni ham takrorsiz)', () => {
    const shifts = buildShiftsFromPunches([
      p('2026-11-03', '09:00:00', 'none'), p('2026-11-03', '09:00:30', 'none'), p('2026-11-03', '09:02:00', 'none'),
    ], { workStart: 480, workEnd: 1020 })
    expect(shifts[0].issues[0]).toMatchObject({ type: 'only_none', count: 2 })
  })
  it("takror Приход 4 soatlik qoidani buzmaydi", () => {
    const res = calc(fix, [
      p('2026-11-03', '08:00:00', 'in'), p('2026-11-03', '08:00:40', 'in'), p('2026-11-03', '17:00:00', 'out'), p('2026-11-03', '17:00:30', 'out'),
    ])
    expect(day(res, '2026-11-03').sessions).toEqual([{ in: 480, out: 1020 }])
    expect(day(res, '2026-11-03').issues).toEqual([])
  })
})

describe('5-band: minimal smena (min_shift_minutes, standart 60)', () => {
  const recs = [p('2026-11-24', '08:00:00', 'in'), p('2026-11-24', '08:43:00', 'out'), p('2026-11-25', '08:00:00', 'in'), p('2026-11-25', '09:57:00', 'out')]
  it('43 daqiqalik kun hisoblanmaydi, izoh qoladi; 1 s 57 daq — hisoblanadi', () => {
    const res = calc(fix, recs)
    expect(day(res, '2026-11-24')).toMatchObject({ sessions: [], check_in: null, worked_minutes: 0 })
    expect(day(res, '2026-11-24').issues[0]).toMatchObject({ type: 'short', at: 480, last: 523, minutes: 43 })
    expect(day(res, '2026-11-25').sessions).toHaveLength(1)
    expect(res.summary.work_days).toBe(1)
    expect(res.summary.notes).toContain('60 daqiqadan qisqa smena — kun hisoblanmadi: 24.11 08:00–08:43')
  })
  it("sozlamada 30 daqiqa bo'lsa 43 daqiqalik kun hisoblanadi; 0 — o'chirilgan", () => {
    expect(calc(fix, recs, { ...settings, min_shift_minutes: 30 }).summary.work_days).toBe(2)
    expect(calc(fix, [p('2026-11-22', '08:10:00', 'in'), p('2026-11-22', '08:11:00', 'out')], { ...settings, min_shift_minutes: 0 }).summary.work_days).toBe(1)
  })
  it("qo'lda tuzatilgan qisqa kun hisoblanadi", () => {
    const res = calc(fix, recs, settings, { dayOverrides: [{ date: '2026-11-24', sessions: [{ in: 480, out: 510 }] }] })
    expect(res.summary.work_days).toBe(2)
    expect(day(res, '2026-11-24').issues[0].type).toBe('manual')
  })
  it('ikki xil smenada 1 daqiqalik juftlik smena emas', () => {
    const res = calc(two, [p('2026-11-22', '08:10:00', 'in'), p('2026-11-22', '08:11:00', 'out')])
    expect(res.summary.work_days).toBe(0)
  })
})

describe("6-band: yozuvsiz xodimda ham sutkalik / ikki xil smena qo'llanadi", () => {
  it("recordKind([]) — 'sessions' (legacy emas)", () => {
    expect(recordKind([])).toBe('sessions')
  })
  it('kunbay ikki xil smena, duty_days 10, yozuv yo\'q: belgilangan 1 600 000 (25 kun emas)', () => {
    const res = calc({ ...two, calc_type: 'daily', daily_rate: 160000, monthly_salary: null }, [])
    expect(res.summary.expected_work_days).toBe(10)
    expect(res.summary.base_salary).toBe(1600000)
    expect(res.summary.calculated_salary).toBe(0)
  })
  it('sutkalik fix, yozuv yo\'q: kutilgan duty_days', () => {
    const res = calc({ ...fix, duty_24h: true, duty_days: 8 }, [])
    expect(res.summary.expected_work_days).toBe(8)
    expect(res.summary.notes).toContain('Sutkalik smena: 0 sutka')
  })
})

describe("7-band: overtime stavkasi — jadvaldan tushlik ayriladi, ishlangan vaqtdan ayrilmaydi", () => {
  // 2026-11: 30 kun, yakshanbalar 5 ta → 25 ish kuni; 2 500 000 / 25 = 100 000 kunlik; 100 000 / 8 soat = 12 500
  it('1 soat overtime = 12 500 × 1.5', () => {
    const res = calc(fix, [p('2026-11-03', '08:00:00', 'in'), p('2026-11-03', '18:00:00', 'out')])
    expect(res.summary.overtime_hours).toBe(1)
    expect(res.summary.overtime_pay).toBe(18750)
    expect(day(res, '2026-11-03').worked_minutes).toBe(600)
  })
  it("kech kelib kech ketish overtime emas (chegara o'zgarmagan)", () => {
    const res = calc(fix, [p('2026-11-03', '09:00:00', 'in'), p('2026-11-03', '18:00:00', 'out')])
    expect(res.summary.overtime_hours).toBe(0)
  })
  it('dam olish kuni soati ham tushliksiz jadval stavkasida', () => {
    const res = calc(fix, [p('2026-11-01', '09:00:00', 'in'), p('2026-11-01', '13:00:00', 'out')]) // yakshanba
    expect(res.summary.weekend_pay).toBe(4 * 12500 * 2)
  })
})

describe("14-band (1.3.0 da o'zgargan): smenalar duty_days dan oshsa — ortiqchasi ham to'lanadi", () => {
  const shifts13 = Array.from({ length: 13 }, (_, i) => {
    const d = `2026-11-${String(1 + i * 2).padStart(2, '0')}`
    return [p(d, '08:00:00', 'in'), p(d, '20:00:00', 'out')]
  }).flat()
  it('fix: 13 smena / 10 — ortiqcha smena narxi kiritilmagan bo\'lsa oylik / kutilgan narxida: 3 900 000', () => {
    const res = calc(two, shifts13)
    expect(res.summary.work_days).toBe(13)
    expect(res.summary.calculated_salary).toBe(3900000)
    expect(res.summary.difference).toBe(900000)
    expect(res.summary.notes).toContain("3 ta ortiqcha smena to'landi (kutilgan 10): 3 smena × 300,000 = +900,000 so'm")
    expect(res.summary.notes).not.toContain("to'lanmadi")
  })
  it("kunbay: normadan qat'i nazar har smena o'z stavkasida — 13 × 250 000", () => {
    const res = calc({ ...two, calc_type: 'daily', daily_rate: 250000 }, shifts13)
    expect(res.summary.calculated_salary).toBe(3250000)
    expect(res.summary.base_salary).toBe(2500000)
    expect(res.summary.extra_shift_pay).toBe(0)
    expect(res.summary.notes).not.toContain('ortiqcha')
  })
  it("kamroq smenada cheklov yo'q", () => {
    const res = calc(two, shifts13.slice(0, 10))
    expect(res.summary.calculated_salary).toBe(1500000)
    expect(res.summary.notes).not.toContain('ortiqcha')
  })
})
