// Joriy oy: bugundan keyingi kunlar (va kirishsiz bugun) «kelmagan» emas — na kelmagan, na ishlagan
import { describe, it, expect } from 'vitest'
import { calcEmployeeSalary, localToday } from './salaryCalc'
import { DEFAULT_SETTINGS } from './constants'

const S = { ...DEFAULT_SETTINGS, late_penalty_per_min: 0, grace_period_min: 5 }
const D = '2026-12' // 1-dekabr — Seshanba; yakshanbalar: 6, 13, 20, 27 → 27 ish kuni (Du–Sha)
const at = (m, d, ...pairs) => ({ date: `${m}-${String(d).padStart(2, '0')}`, sessions: pairs.map(([a, b]) => ({ in: a * 60, out: b * 60 })), issues: [] })
const FIX = { id: 'erg', name: 'Ergasheva', calc_type: 'fix', monthly_salary: 2700000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60, work_days: [1, 2, 3, 4, 5, 6] }
// 1–9 dekabr ish kunlari: 1,2,3,4,5,7,8,9 — 3-dekabr kelmagan
const upTo9 = [1, 2, 4, 5, 7, 8, 9].map((d) => at(D, d, [8, 17]))

describe('joriy oy — kelajak kunlar kelmagan hisoblanmaydi', () => {
  it('bugun (10.12) kirish yo\'q: 10–31.12 kelmagan emas va ushlanmaydi; faqat o\'tgan kelmagan kun ayiriladi', () => {
    const { summary } = calcEmployeeSalary({ employee: FIX, records: upTo9, settings: S, month: D, today: '2026-12-10' })
    expect(summary.work_days).toBe(7)
    expect(summary.expected_work_days).toBe(8) // bugungacha (1–9) ish kunlari
    // kunlik stavka butun oy bo'yicha: 2 700 000 / 27 = 100 000; faqat 03.12 ayiriladi
    expect(summary.calculated_salary).toBe(2600000)
    expect(summary.net_salary).toBe(2600000)
    expect(summary.difference).toBe(-100000)
    const kelmagan = summary.notes.split('\n').find((n) => /kun kelmagan/.test(n))
    expect(kelmagan).toMatch(/^1 kun kelmagan \(03\.12\)/)
    expect(kelmagan).not.toMatch(/10\.12|11\.12|31\.12/)
    expect(summary.notes).toMatch(/Oy hali tugamagan: 19 ish kuni oldinda \(10\.12–31\.12\)/)
  })

  it('bugun kirish bo\'lsa — kelgan kun hisoblanadi, kelajak 11.12 dan', () => {
    const { summary } = calcEmployeeSalary({ employee: FIX, records: [...upTo9, at(D, 10, [8, 12])], settings: S, month: D, today: '2026-12-10' })
    expect(summary.work_days).toBe(8)
    expect(summary.expected_work_days).toBe(9)
    expect(summary.calculated_salary).toBe(2600000)
    expect(summary.notes).toMatch(/18 ish kuni oldinda \(11\.12–31\.12\)/)
  })

  it('hammasi kelgan bo\'lsa — farq yo\'q (ushlanma yo\'q)', () => {
    const all = [1, 2, 3, 4, 5, 7, 8, 9].map((d) => at(D, d, [8, 17]))
    const { summary } = calcEmployeeSalary({ employee: FIX, records: all, settings: S, month: D, today: '2026-12-10' })
    expect(summary.net_salary).toBe(2700000)
    expect(summary.difference).toBe(0)
    expect(summary.notes).not.toMatch(/kun kelmagan/)
  })

  it('o\'tgan oy avvalgidek to\'liq hisoblanadi (kelajak kuni yo\'q)', () => {
    const N = '2026-11' // 25 ish kuni (Du–Sha)
    const { summary } = calcEmployeeSalary({ employee: FIX, records: [at(N, 2, [8, 17]), at(N, 3, [8, 17])], settings: S, month: N, today: '2026-12-10' })
    expect(summary.work_days).toBe(2)
    expect(summary.expected_work_days).toBe(25)
    expect(summary.notes).toMatch(/^23 kun kelmagan/m)
    expect(summary.notes).not.toMatch(/Oy hali tugamagan/)
    expect(summary.calculated_salary).toBe(Math.round((2700000 / 25) * 2))
  })

  it('smena grafigi: kelajakdagi navbatchilik «grafikda bor, kelmagan» emas', () => {
    const emp = { ...FIX, two_shifts: true, duty_days: 10 }
    const schedule = [`${D}-01`, `${D}-03`, `${D}-05`, `${D}-10`, `${D}-11`, `${D}-13`]
    const { summary } = calcEmployeeSalary({ employee: emp, records: [at(D, 1, [8, 20]), at(D, 5, [8, 20])], settings: S, month: D, schedule, today: '2026-12-10' })
    expect(summary.missed_scheduled).toBe(1) // faqat 03.12 (10.12 — bugun, kirish yo'q; 11, 13 — kelajak)
    expect(summary.notes).toMatch(/Grafikda bor, lekin kelmagan: 1 smena \(03\.12\)/)
  })

  it('localToday — mahalliy sana YYYY-MM-DD', () => {
    expect(localToday(new Date(2026, 11, 10, 23, 59))).toBe('2026-12-10')
    expect(localToday(new Date(2026, 0, 5, 0, 1))).toBe('2026-01-05')
  })
})
