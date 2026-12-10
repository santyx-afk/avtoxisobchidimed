// B5: bayram kalendari (24), oyni yopish tekshiruvi (26)
import { describe, it, expect } from 'vitest'
import { uzHolidays, mergeHolidays, hasEidDates, holidayName } from './holidays'
import { monthCloseChecklist } from './monthClose'

describe('24 — O\'zbekiston bayramlari', () => {
  it('yil bayramlari: doimiy sanalar + ma\'lum hayitlar, tartiblangan', () => {
    const list = uzHolidays(2026).map((h) => h.date)
    expect(list).toContain('2026-01-01')
    expect(list).toContain('2026-03-21')
    expect(list).toContain('2026-09-01')
    expect(list).toContain('2026-10-01')
    expect(list).toContain('2026-12-08')
    expect(list).toContain('2026-03-20') // Ramazon hayiti
    expect(list).toEqual([...list].sort())
  })
  it('mavjud ro\'yxat bilan takrorsiz birlashtiradi', () => {
    const merged = mergeHolidays(['2026-12-08', '2026-11-05'], 2026)
    expect(merged.filter((d) => d === '2026-12-08')).toHaveLength(1)
    expect(merged).toContain('2026-11-05')
    expect(merged).toEqual([...merged].sort())
    expect(mergeHolidays(null, 2027)).toContain('2027-01-01')
  })
  it('hayit sanalari noma\'lum yil uchun ogohlantirish beradi, nomlar topiladi', () => {
    expect(hasEidDates(2026)).toBe(true)
    expect(hasEidDates(2031)).toBe(false)
    expect(holidayName('2027-12-08')).toBe('Konstitutsiya kuni')
    expect(holidayName('2026-05-27')).toBe('Qurbon hayiti')
    expect(holidayName('2026-11-11')).toBe('')
  })
})

describe('26 — oyni yopish tekshiruvi', () => {
  const emp = (id, name, extra = {}) => ({ id, name, calc_type: 'fixed', monthly_salary: 3000000, ...extra })
  const res = (employee, summary) => ({ employee, summary: { base_salary: 3000000, work_days: 20, ...summary } })
  it('muammoli kunlar, oyliksiz va 0 kunli xodimlarni topadi', () => {
    const a = emp(1, 'Aliyev')
    const b = emp(2, 'Boboyev', { monthly_salary: null })
    const c = emp(3, 'Valiyev')
    const view = {
      results: [res(a), res(b, { base_salary: 0 }), res(c, { work_days: 0 })],
      daysByEmp: new Map([
        [1, [
          { date: '2026-11-02', issues: [{ type: 'unclosed_in' }] },
          { date: '2026-11-03', issues: [{ type: 'orphan_out' }, { type: 'late' }] },
          { date: '2026-11-04', issues: [{ type: 'manual' }] },
        ]],
      ]),
    }
    const r = monthCloseChecklist(view)
    expect(r.problems).toEqual([{ name: 'Aliyev', count: 2 }])
    expect(r.problemDays).toBe(2)
    expect(r.noSalary).toEqual(['Boboyev'])
    expect(r.zeroDays).toEqual(['Valiyev'])
    expect(r.ok).toBe(false)
  })
  it('hammasi joyida bo\'lsa ok', () => {
    const r = monthCloseChecklist({ results: [res(emp(1, 'A'))], daysByEmp: new Map() })
    expect(r.ok).toBe(true)
    expect(monthCloseChecklist(null).ok).toBe(true)
  })
})
