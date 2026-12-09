import { describe, it, expect } from 'vitest'
import { withTermsHistory, termsForMonth, termsChanged } from './termsHistory'
import { computeReport, saveReport, recalculateMonth } from './runCalculation'
import * as db from './db'

// B3: snapshot standartlari (8-band) va oylik o'zgarish tarixi (34-band)
const now = new Date('2026-12-09T10:00:00Z')
const base = { id: 'e', name: 'X', calc_type: 'fix', monthly_salary: 3000000, work_start: '08:00', work_end: '17:00' }

describe('34-band: withTermsHistory / termsForMonth', () => {
  it("shart o'zgarmasa tarix yozilmaydi", () => {
    expect(withTermsHistory(base, { name: 'Y', department: 'Z' }, '2026-12', now)).toEqual({ name: 'Y', department: 'Z' })
    expect(termsChanged(base, { monthly_salary: 3000000 })).toBe(false)
  })
  it("birinchi o'zgarish: eski shartlar ham yoziladi; oy bo'yicha to'g'ri shartlar", () => {
    const patch = withTermsHistory(base, { monthly_salary: 4000000 }, '2026-11', now)
    expect(patch.terms_history.map((h) => [h.from, h.terms.monthly_salary])).toEqual([['0000-00', 3000000], ['2026-11', 4000000]])
    const emp = { ...base, ...patch }
    expect(termsForMonth(emp, '2026-10').monthly_salary).toBe(3000000)
    expect(termsForMonth(emp, '2026-11').monthly_salary).toBe(4000000)
    expect(termsForMonth(emp, '2027-01')).toBe(emp)
  })
  it("oylik kiritilmagan xodimga birinchi marta oylik — o'tgan oylarga ham amal qiladi", () => {
    const empty = { ...base, monthly_salary: null }
    const emp = { ...empty, ...withTermsHistory(empty, { monthly_salary: 2500000 }, '2026-12', now) }
    expect(emp.terms_history).toHaveLength(1)
    expect(termsForMonth(emp, '2026-09').monthly_salary).toBe(2500000)
  })
  it("shu oyda qayta o'zgarish almashtiradi; oldingi oydan o'zgarish keyingilarini bekor qiladi", () => {
    let emp = { ...base, ...withTermsHistory(base, { monthly_salary: 4000000 }, '2026-12', now) }
    emp = { ...emp, ...withTermsHistory(emp, { monthly_salary: 4200000 }, '2026-12', now) }
    expect(emp.terms_history.map((h) => h.from)).toEqual(['0000-00', '2026-12'])
    emp = { ...emp, ...withTermsHistory(emp, { two_shifts: true, duty_days: 10 }, '2026-10', now) }
    expect(emp.terms_history.map((h) => h.from)).toEqual(['0000-00', '2026-10'])
    expect(termsForMonth(emp, '2026-09').two_shifts).toBe(false) // eski shartlarda yo'q — xavfsiz standart
    expect(termsForMonth(emp, '2026-09').monthly_salary).toBe(3000000)
  })
})

describe("8/34-band: qayta hisoblash o'sha oy shartlari bilan", () => {
  const rec = (name, date) => ({ name, date, firstIn: '08:00:00', lastOut: '17:00:00', dayOfWeek: '' })
  async function saveMonth(month, employee) {
    const s = await db.getSettings()
    const computed = computeReport({ records: [rec(employee.name, `${month}-02`)], month, employees: [employee], settings: s })
    await saveReport({ month, fileName: 'x', source: 'manual', allDays: computed.allDays, allSummaries: computed.allSummaries, settings: s })
  }
  const calcOf = async (month, id) => (await db.getCalculationsByMonth(month)).find((c) => c.employee_id === id)

  it("2.1: hisob oylik kiritilmasdan qilingan — «Qayta hisoblash» oylikni qo'llaydi va ogohlantiradi", async () => {
    const M = '2096-09'
    const e = await db.createEmployee({ name: 'Snap Bir', calc_type: 'fix', monthly_salary: null, work_start: '08:00', work_end: '17:00', lunch_minutes: 60 })
    await saveMonth(M, e)
    expect((await calcOf(M, e.id)).base_salary).toBe(0)
    const auto = await recalculateMonth(M) // masalan avans o'zgargach
    expect(auto.warnings[0]).toContain("oylik kiritilmagan (Snap Bir)")
    await db.updateEmployee(e.id, withTermsHistory(e, { monthly_salary: 2600000 }, '2096-12'))
    const res = await recalculateMonth(M, { useCurrent: true })
    expect((await calcOf(M, e.id)).base_salary).toBe(2600000)
    expect(res.warnings[0]).toContain("endi amaldagi oylik qo'llandi")
  })

  it("oylik keyingi oydan oshirilsa — o'tgan oy «Qayta hisoblash»da eski oylik bilan qoladi", async () => {
    const e = await db.createEmployee({ name: 'Snap Ikki', calc_type: 'fix', monthly_salary: 3000000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60 })
    await saveMonth('2096-10', e)
    await db.updateEmployee(e.id, withTermsHistory(e, { monthly_salary: 4000000 }, '2096-11'))
    await recalculateMonth('2096-10', { useCurrent: true })
    expect((await calcOf('2096-10', e.id)).base_salary).toBe(3000000)
    await saveMonth('2096-11', (await db.listEmployees()).find((x) => x.id === e.id))
    expect((await calcOf('2096-11', e.id)).base_salary).toBe(4000000)
  })

  it("2.2: eski snapshot'da two_shifts yo'q — avans qayta hisobida hozirgi kartochka qo'llanmaydi", async () => {
    const M = '2096-08'
    const e = await db.createEmployee({ name: 'Snap Uch', calc_type: 'fix', monthly_salary: 3000000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60 })
    await saveMonth(M, e)
    const before = await calcOf(M, e.id)
    // eski snapshot (two_shifts/duty_days maydonlari hali yo'q bo'lgan davr)
    const report = await db.getReportByMonth(M)
    const calcs = await db.getCalculationsByReport(report.id)
    const old = calcs.map((c) => (c.employee_id === e.id ? { ...c, employee_snapshot: { calc_type: 'fix', monthly_salary: 3000000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60 } } : c))
    await db.replaceCalculationsForReport(report.id, old.map(({ id: _id, report_id: _rid, ...r }) => r))
    await db.updateEmployee(e.id, { two_shifts: true, duty_days: 10 }) // keyin yoqilgan
    await recalculateMonth(M)
    const after = await calcOf(M, e.id)
    expect(after.calculated_salary).toBe(before.calculated_salary)
    expect(after.expected_work_days).toBe(before.expected_work_days)
    expect(after.employee_snapshot.two_shifts).toBe(false)
  })
})
