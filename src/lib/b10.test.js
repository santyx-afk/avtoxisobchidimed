// B10: erta ketish (35), bonus/ushlanma (33), sababli kunlar (32), smena grafigi (31)
import { describe, it, expect } from 'vitest'
import { calcEmployeeSalary } from './salaryCalc'
import { DEFAULT_SETTINGS } from './constants'
import { processIvmsFile, saveDayFixes } from './runCalculation'
import { rawHtml } from './__fixtures__/rawHtml'
import { addAdjustment, removeAdjustment, saveShiftSchedule } from './monthDataActions'
import { listAdjustments, getShiftSchedule, everyOtherDay, cleanSchedule } from './monthData'
import { setMonthLocked } from './monthLock'
import * as db from './db'

const S = { ...DEFAULT_SETTINGS, late_penalty_per_min: 0, grace_period_min: 5 }
const M = '2026-11' // 1-noyabr — Yakshanba
const day = (d, ...pairs) => ({ date: `${M}-${String(d).padStart(2, '0')}`, sessions: pairs.map(([a, b]) => ({ in: a * 60, out: b * 60 })), issues: [] })
const FIX = { id: 'f', name: 'Fix', calc_type: 'fix', monthly_salary: 2500000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60, work_days: [1, 2, 3, 4, 5, 6] }

describe('erta ketish (35)', () => {
  it('jadval tugashidan oldin ketish kunlik va oylik ko\'rsatiladi; jarima standart 0, sozlamada bo\'lsa — ushlanadi', () => {
    const records = [day(2, [8, 17]), day(3, [8, 16]), day(4, [8, 16.95])] // 60 daq va 3 daq (imtiyoz 5 ichida)
    const { summary, days } = calcEmployeeSalary({ employee: FIX, records, settings: S, month: M })
    expect(days.map((d) => d.early_leave_minutes)).toEqual([0, 55, 0])
    expect(summary).toMatchObject({ early_leave_count: 1, early_leave_minutes: 55, penalties: 0 })
    expect(summary.notes).toMatch(/55 daqiqa erta ketish \(1 kun\)/)
    const fined = calcEmployeeSalary({ employee: FIX, records, settings: { ...S, early_leave_penalty_per_min: 1000 }, month: M }).summary
    expect(fined.penalties).toBe(55000)
    expect(fined.net_salary).toBe(summary.net_salary - 55000)
  })

  it('smenali (two_shifts) xodimda erta ketish hisoblanmaydi', () => {
    const { summary } = calcEmployeeSalary({ employee: { ...FIX, two_shifts: true, duty_days: 10 }, records: [day(2, [8, 12])], settings: S, month: M })
    expect(summary.early_leave_minutes).toBe(0)
  })
})

describe('bonus va ushlanma (33)', () => {
  it('net oylikka qo\'shiladi / ayriladi, izohda sababi bilan', () => {
    const base = calcEmployeeSalary({ employee: FIX, records: [day(2, [8, 17])], settings: S, month: M }).summary
    const { summary } = calcEmployeeSalary({
      employee: FIX, records: [day(2, [8, 17])], settings: S, month: M,
      adjustments: [{ kind: 'bonus', amount: 300000, reason: 'Reja bajarildi' }, { kind: 'deduction', amount: 50000, reason: 'Forma' }, { kind: 'bonus', amount: -5 }],
    })
    expect(summary).toMatchObject({ bonus_total: 300000, deduction_total: 50000 })
    expect(summary.net_salary).toBe(base.net_salary + 250000)
    expect(summary.notes).toMatch(/Bonus \(Reja bajarildi\) — \+300,000 so'm/)
    expect(summary.notes).toMatch(/Ushlanma \(Forma\) — -50,000 so'm/)
  })
})

describe('sababli kunlar (32)', () => {
  it('kelmagan emas; ta\'til (pullik) to\'lanadi, ruxsat (pulsiz) to\'lanmaydi; sozlama bilan o\'zgaradi', () => {
    const records = [day(2, [8, 17]), day(3, [8, 17])]
    const dayOverrides = [{ date: `${M}-04`, sessions: [], excuse: 'vacation' }, { date: `${M}-05`, sessions: [{ in: 480, out: 1020 }], excuse: 'leave' }]
    const plain = calcEmployeeSalary({ employee: FIX, records, settings: S, month: M }).summary
    const { summary, days } = calcEmployeeSalary({ employee: FIX, records, settings: S, month: M, dayOverrides })
    expect(summary.expected_work_days).toBe(plain.expected_work_days)
    expect(summary).toMatchObject({ excused_days: 2, excused_paid_days: 1, work_days: 2 })
    const daily = 2500000 / plain.expected_work_days
    expect(summary.calculated_salary).toBe(Math.round(daily * 3))
    expect(plain.notes).toMatch(/kelmagan \([^)]*04\.11/)
    expect(summary.notes).not.toMatch(/kelmagan \([^)]*04\.11/)
    expect(summary.notes).toMatch(/Sababli kunlar — ta'til 1 \(pullik\).*ruxsat 1 \(pulsiz\)/)
    expect(days.find((d) => d.date === `${M}-05`)).toMatchObject({ excuse: 'leave', check_in: null })
    const allPaid = calcEmployeeSalary({ employee: FIX, records, settings: { ...S, excused_paid: { leave: true } }, month: M, dayOverrides }).summary
    expect(allPaid.excused_paid_days).toBe(2)
  })
})

describe('smena grafigi (31)', () => {
  const NURSE = { ...FIX, id: 'n', two_shifts: true, duty_days: 15 }
  it('kutilgan smena — grafikdan; grafikda bor, kelmagan kun ko\'rsatiladi; grafik bo\'lmasa duty_days', () => {
    const schedule = [`${M}-02`, `${M}-04`, `${M}-06`, `${M}-08`, '2026-12-01']
    const records = [day(2, [8, 20]), day(4, [8, 20]), day(5, [8, 20])]
    const { summary } = calcEmployeeSalary({ employee: NURSE, records, settings: S, month: M, schedule, dayOverrides: [{ date: `${M}-08`, sessions: [], excuse: 'sick' }] })
    expect(summary.expected_work_days).toBe(4)
    expect(summary.missed_scheduled).toBe(1)
    expect(summary.notes).toMatch(/Grafikda bor, lekin kelmagan: 1 smena \(06\.11\)/)
    expect(summary.notes).toMatch(/kutilgan 4, grafik bo'yicha/)
    // 3 smena + 1 pullik kasallik = 4 = kutilgan → to'liq oylik
    expect(summary.calculated_salary).toBe(2500000)
    expect(calcEmployeeSalary({ employee: NURSE, records, settings: S, month: M }).summary.expected_work_days).toBe(15)
  })

  it('yordamchilar: kun ora, tozalash', () => {
    expect(everyOtherDay('2026-02', 2)).toEqual(['2026-02-02', '2026-02-04', '2026-02-06', '2026-02-08', '2026-02-10', '2026-02-12', '2026-02-14', '2026-02-16', '2026-02-18', '2026-02-20', '2026-02-22', '2026-02-24', '2026-02-26', '2026-02-28'])
    expect(cleanSchedule(M, { a: [`${M}-03`, `${M}-01`, `${M}-03`, '2026-12-01', 'x'], b: [] })).toEqual({ a: [`${M}-01`, `${M}-03`] })
  })
})

describe('ma\'lumot qatlami bilan', () => {
  const MM = '2097-06' // 2097-06-03 — Seshanba
  it('bonus/ushlanma, grafik va sababli kun saqlanadi, qayta hisoblanadi, terminaldan qayta olishda qayta qo\'llanadi', async () => {
    const e = await db.createEmployee({ name: 'Bten Bir', ivms_person_id: '9701', calc_type: 'fix', monthly_salary: 2600000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60, is_active: true })
    const n = await db.createEmployee({ name: 'Bten Hamshira', ivms_person_id: '9702', calc_type: 'fix', monthly_salary: 3000000, two_shifts: true, duty_days: 10, is_active: true })
    const html = rawHtml([
      ['9701', 'Bten Bir', `${MM}-03 08:00:00`, 'in'], ['9701', 'Bten Bir', `${MM}-03 17:00:00`, 'out'],
      ['9702', 'Bten Hamshira', `${MM}-03 08:00:00`, 'in'], ['9702', 'Bten Hamshira', `${MM}-04 08:00:00`, 'out'],
    ])
    await processIvmsFile({ html, fileName: 'b10.xls', source: 'isapi' })
    const calc = async (id) => (await db.getCalculationsByMonth(MM)).find((c) => c.employee_id === id)
    const before = await calc(e.id)

    await expect(addAdjustment(MM, { employee_id: e.id, kind: 'bonus', amount: 0, reason: 'x' })).rejects.toThrow(/musbat/)
    await expect(addAdjustment(MM, { employee_id: e.id, kind: 'bonus', amount: 5, reason: ' ' })).rejects.toThrow(/Sabab/)
    const { row } = await addAdjustment(MM, { employee_id: e.id, kind: 'bonus', amount: 200000, reason: 'Navbatchilik' }, { actor: 'admin' })
    await addAdjustment(MM, { employee_id: e.id, kind: 'deduction', amount: 30000, reason: 'Shikast' }, { actor: 'admin' })
    expect((await calc(e.id)).net_salary).toBe(before.net_salary + 170000)
    expect((await db.listAudit({ limit: 1 }))[0]).toMatchObject({ by: 'admin', action: 'adjustment_add', note: 'Shikast' })

    await saveShiftSchedule(MM, { [n.id]: everyOtherDay(MM, 3, 2) }, { actor: 'admin' })
    expect((await getShiftSchedule(MM))[n.id]).toHaveLength(14)
    expect((await calc(n.id)).expected_work_days).toBe(14)

    await saveDayFixes(MM, [{ employeeId: e.id, date: `${MM}-04`, sessions: [], excuse: 'sick', note: 'kasal varaqa' }], { actor: 'admin' })
    const sick = await calc(e.id)
    expect(sick.excused_days).toBe(1)
    expect((await db.listAudit({ limit: 1 }))[0].after).toBe('sababli: Kasallik')

    // terminaldan qayta olish: hammasi qayta qo'llanadi
    await processIvmsFile({ html, fileName: 'b10.xls', source: 'isapi' })
    expect(await calc(e.id)).toMatchObject({ excused_days: 1, bonus_total: 200000, deduction_total: 30000, net_salary: sick.net_salary })
    expect((await calc(n.id)).expected_work_days).toBe(14)

    await removeAdjustment(MM, row.id, { actor: 'admin' })
    expect((await listAdjustments(MM)).map((a) => a.kind)).toEqual(['deduction'])
    expect((await calc(e.id)).bonus_total).toBe(0)

    await setMonthLocked(MM, true)
    await expect(addAdjustment(MM, { employee_id: e.id, kind: 'bonus', amount: 5, reason: 'x' })).rejects.toThrow(/qulflangan/)
    await expect(saveShiftSchedule(MM, {})).rejects.toThrow(/qulflangan/)
    await setMonthLocked(MM, false)
  })
})
