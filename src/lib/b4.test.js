import { describe, it, expect } from 'vitest'
import { buildRanks, rankItem } from './ranking'
import { employeeWarnings } from './employeeChecks'
import { computeReport, saveReport, recalculateMonth } from './runCalculation'
import { loadMonthView } from './reportView'
import * as db from './db'

// B4: reyting (12-band), forma ogohlantirishlari (13-band), ketgan xodimlar (17-band)
const r = (name, summary, employee = {}) => rankItem({
  employee: { id: name, name, ...employee },
  summary: { total_hours: 0, total_late_minutes: 0, late_count: 0, work_days: 0, expected_work_days: 25, net_salary: 0, ...summary },
})

describe('12-band: reyting', () => {
  const items = [
    r('Zohid', { work_days: 1, expected_work_days: 26, total_hours: 9, net_salary: 100000 }), // 1 kun — ideal emas
    r('Artikova', { work_days: 10, expected_work_days: 10, total_hours: 240, net_salary: 3000000 }, { two_shifts: true }), // smenali
    r('Sobirova', { work_days: 24, expected_work_days: 25, total_hours: 200, total_late_minutes: 15, net_salary: 3000000 }),
    r('Karimov', { work_days: 20, expected_work_days: 25, total_hours: 170, net_salary: 2500000 }), // 80% — chegara
    r('Bekmirzayeva', { work_days: 0, expected_work_days: 10 }), // yozuvi yo'q
  ]
  const ranks = buildRanks(items)
  it('«Ideal»: davomat ≥ 80%, smenalilar chiqarilgan; kam kech birinchi', () => {
    expect(ranks.ideal.map((x) => x.name)).toEqual(['Karimov', 'Sobirova'])
  })
  it("yozuvi yo'q xodimlar «Ma'lumot yo'q» — eng kam ishlagan/oylik ro'yxatlarida yo'q", () => {
    expect(ranks.noData.map((x) => x.name)).toEqual(['Bekmirzayeva'])
    expect(ranks.bottomHours.map((x) => x.name)).not.toContain('Bekmirzayeva')
    expect(ranks.bottomNet[0].name).toBe('Zohid')
  })
})

describe('13-band: ishchi formasi ogohlantirishlari', () => {
  const ok = { calc_type: 'fix', monthly_salary: 3000000, is_active: true }
  it("to'g'ri ma'lumotda ogohlantirish yo'q", () => {
    expect(employeeWarnings(ok)).toEqual([])
    expect(employeeWarnings({ ...ok, work_days: [1, 2, 3, 4, 5, 6] })).toEqual([])
  })
  it('oylik 100 000 dan kam (masalan 1 so\'m)', () => {
    expect(employeeWarnings({ ...ok, monthly_salary: 1 })[0]).toContain("100 000 so'mdan kam")
  })
  it("duty_days 20 dan katta (Artikova: 30)", () => {
    expect(employeeWarnings({ ...ok, two_shifts: true, duty_days: 30 })[0]).toContain('20 dan ko\'p')
    expect(employeeWarnings({ ...ok, duty_days: 30 })).toEqual([]) // smenali emas — duty_days ishlatilmaydi
  })
  it('haftada 6 dan kam ish kuni', () => {
    expect(employeeWarnings({ ...ok, work_days: [1, 2, 3, 4, 5] })[0]).toContain('Haftada 5 ish kuni')
  })
  it("faol xodimda oylik kiritilmagan; nofaolda — yo'q", () => {
    expect(employeeWarnings({ calc_type: 'fix', monthly_salary: null, is_active: true })[0]).toContain('kiritilmagan')
    expect(employeeWarnings({ calc_type: 'fix', monthly_salary: null, is_active: false })).toEqual([])
    expect(employeeWarnings({ calc_type: 'daily', daily_rate: '', is_active: true })[0]).toContain('kiritilmagan')
  })
})

describe("17-band: nofaol xodimni butunlay o'chirish — tarix nomi bilan qoladi", () => {
  it("purgeEmployee: ro'yxatdan o'chadi; oy ko'rinishi, avans va qayta hisob uni saqlaydi", async () => {
    const M = '2095-03'
    const e = await db.createEmployee({ name: 'Ketgan Xodim', calc_type: 'fix', monthly_salary: 2500000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60 })
    const s = await db.getSettings()
    const computed = computeReport({ records: [{ name: 'Ketgan Xodim', date: `${M}-02`, firstIn: '08:00:00', lastOut: '17:00:00' }], month: M, employees: [e], settings: s })
    await saveReport({ month: M, fileName: 'x', source: 'manual', allDays: computed.allDays, allSummaries: computed.allSummaries, settings: s })
    await db.createAdvance({ employee_id: e.id, amount: 100000, date: `${M}-10`, month: M })
    const before = (await db.getCalculationsByMonth(M)).find((c) => c.employee_id === e.id)

    await expect(db.purgeEmployee(e.id)).rejects.toThrow('nofaol') // faol xodim — avval nofaol qilinadi
    await db.updateEmployee(e.id, { is_active: false })
    await db.purgeEmployee(e.id)
    expect((await db.listEmployees()).find((x) => x.id === e.id)).toBeUndefined()

    const view = await loadMonthView(M)
    expect(view.results.find((x) => x.employee.id === e.id).employee.name).toBe('Ketgan Xodim')
    expect((await db.listAdvances({ month: M })).find((a) => a.employee_id === e.id).employee_name).toBe('Ketgan Xodim')

    await recalculateMonth(M, { useCurrent: true }) // o'chirilgan xodim hisobi o'zgarmay qoladi
    const after = (await db.getCalculationsByMonth(M)).find((c) => c.employee_id === e.id)
    expect(after.net_salary).toBe(before.net_salary)
  })
})
