import { describe, it, expect } from 'vitest'
import { processIvmsFile, saveReport, computeReport, recalculateMonth, saveDayFixes, mergeOverrides } from './runCalculation'
import { parseTimeShift, timePairFor, nextProblemDate, countProblemDays, scheduleOf, dayText } from './dayEdit'
import { parseIvmsHtml } from './ivmsParser'
import { rawHtml } from './__fixtures__/rawHtml'
import * as db from './db'

// B2: qo'lda tuzatishlar alohida saqlanadi (10/18-band), tuzatish qulayliklari (21-band), muammoli kunlar (1-band)
describe('21-band: faqat soat bilan kiritish', () => {
  it('sana qatordan; chiqish kirishdan oldin — ertasi kun', () => {
    expect(parseTimeShift({ date: '2026-11-01', in: '17:00', out: '08:20' }))
      .toEqual({ date: '2026-11-01', sessions: [{ in: 1020, out: 1440 + 500 }], nextDay: true })
    expect(parseTimeShift({ date: '2026-11-01', in: '8:00', out: '17:00' }).sessions).toEqual([{ in: 480, out: 1020 }])
    expect(parseTimeShift({ date: '2026-11-01', in: '08:00', out: '08:00' }).sessions[0].out).toBe(1440 + 480) // sutka
  })
  it("ikkalasi bo'sh — kelmagan; bittasi bo'sh yoki noto'g'ri — xato", () => {
    expect(parseTimeShift({ date: '2026-11-01', in: '', out: '' }).sessions).toEqual([])
    expect(() => parseTimeShift({ date: '2026-11-01', in: '08:00', out: '' })).toThrow()
    expect(() => parseTimeShift({ date: '2026-11-01', in: '25:00', out: '08:00' })).toThrow()
    expect(() => parseTimeShift({ date: '', in: '08:00', out: '17:00' })).toThrow()
  })
  it('muammoli kundagi punch vaqti avtomatik: «Ketaman bosilmagan 12:57» → kirish 12:57', () => {
    expect(timePairFor({ date: '2026-11-03', sessions: [], issues: [{ type: 'unclosed_in', at: 777 }] })).toEqual({ in: '12:57', out: '' })
    expect(timePairFor({ date: '2026-11-03', sessions: [], issues: [{ type: 'orphan_out', at: 1088 }] })).toEqual({ in: '', out: '18:08' })
    expect(timePairFor({ date: '2026-11-03', sessions: [{ in: 1020, out: 1940 }], issues: [] })).toEqual({ in: '17:00', out: '08:20' })
  })
  it('jadval (tez tugmalar): ishchi work_start/work_end yoki standart', () => {
    expect(scheduleOf({ work_start: '20:00:00', work_end: '08:00' })).toEqual({ start: '20:00', end: '08:00' })
    expect(scheduleOf({})).toEqual({ start: '08:00', end: '17:00' })
  })
})

describe('1-band: muammoli kunlar', () => {
  const days = [
    { date: '2026-11-02', issues: [{ type: 'unclosed_in', at: 480 }] },
    { date: '2026-11-03', issues: [{ type: 'manual', at: null }] },
    { date: '2026-11-05', issues: [{ type: 'only_none', at: 600 }] },
    { date: '2026-11-04', issues: [] },
  ]
  it("soni (qo'lda tuzatilgan muammo emas) va keyingi muammoli kun", () => {
    expect(countProblemDays(days)).toBe(2)
    expect(nextProblemDate(days, '2026-11-02')).toBe('2026-11-05')
    expect(nextProblemDate(days, '2026-11-05')).toBeNull()
    expect(nextProblemDate(days, null)).toBe('2026-11-02')
  })
  it('audit matni', () => {
    expect(dayText({ sessions: [], issues: [{ type: 'unclosed_in', at: 777 }] })).toBe('Приход 12:57 — Уход bosilmagan')
    expect(dayText({ sessions: [{ in: 480, out: 1020 }], issues: [{ type: 'manual' }] })).toBe('08:00–17:00')
  })
})

describe('18-band: tuzatishlar day_overrides da, qayta olish va qayta hisobdan keyin qayta qo\'llanadi', () => {
  const M = '2097-03' // 2097-03-04 — Seshanba
  const rows = (id, name) => [
    [id, name, `${M}-04 08:00:00`, 'in'], [id, name, `${M}-04 17:00:00`, 'out'],
    [id, name, `${M}-05 12:57:00`, 'in'], // Уход bosilmagan
  ]
  const calcOf = async (id) => (await db.getCalculationsByMonth(M)).find((c) => c.employee_id === id)

  it('tuzatish → terminaldan qayta olish → tuzatish saqlanadi; audit logda kim/qachon/nima', async () => {
    const e = await db.createEmployee({ name: 'Ov Bir', ivms_person_id: '8001', calc_type: 'fix', monthly_salary: 2500000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60 })
    await processIvmsFile({ html: rawHtml(rows('8001', 'Ov Bir')), fileName: 'a.xls', source: 'isapi' })
    expect((await calcOf(e.id)).work_days).toBe(1)

    await saveDayFixes(M, [{ employeeId: e.id, employeeName: 'Ov Bir', date: `${M}-05`, sessions: [{ in: 777, out: 1020 }], note: 'chiqishni unutgan' }], { actor: 'Admin' })
    expect((await calcOf(e.id)).work_days).toBe(2)
    expect(await db.getDayOverrides(M)).toHaveLength(1)

    const res = await processIvmsFile({ html: rawHtml(rows('8001', 'Ov Bir')), fileName: 'b.xls', source: 'isapi' })
    expect(res.reappliedOverrides).toBe(1)
    expect(res.warnings.join(' ')).toContain("1 ta qo'lda tuzatilgan kun qayta qo'llandi")
    expect((await calcOf(e.id)).work_days).toBe(2)

    const log = await db.listAudit({ limit: 5 })
    expect(log[0]).toMatchObject({ by: 'Admin', action: 'day_fix', month: M, employee_name: 'Ov Bir', date: `${M}-05`, before: 'Приход 12:57 — Уход bosilmagan', after: '12:57–17:00', note: 'chiqishni unutgan' })
    expect(log[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it("tuzatishni bekor qilish: kun asl holiga qaytadi (xom punchsiz oy ham)", async () => {
    const M2 = '2097-04'
    const e = await db.createEmployee({ name: 'Ov Ikki', ivms_person_id: '8002', calc_type: 'fix', monthly_salary: 2500000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60 })
    const s = await db.getSettings()
    const parsed = parseIvmsHtml(rawHtml([['8002', 'Ov Ikki', `${M2}-02 08:00:00`, 'in']]))
    const computed = computeReport({ records: parsed.records, month: M2, employees: [e], settings: s })
    await saveReport({ month: M2, fileName: 'x', source: 'manual', allDays: computed.allDays, allSummaries: computed.allSummaries, settings: s }) // xom punchlar saqlanmadi
    await saveDayFixes(M2, [{ employeeId: e.id, date: `${M2}-02`, sessions: [{ in: 480, out: 1020 }] }])
    expect((await db.getCalculationsByMonth(M2)).find((c) => c.employee_id === e.id).work_days).toBe(1)
    await saveDayFixes(M2, [{ employeeId: e.id, date: `${M2}-02`, remove: true }])
    const c = (await db.getCalculationsByMonth(M2)).find((x) => x.employee_id === e.id)
    expect(c.work_days).toBe(0)
    expect(c.notes).toContain('Ketaman bosilmagan')
    expect(await db.getDayOverrides(M2)).toEqual([])
    expect((await db.listAudit({ limit: 1 }))[0].action).toBe('day_fix_remove')
  })

  it("ommaviy tuzatish: bir nechta kun bitta chaqiruvda", async () => {
    const M3 = '2097-05'
    const e = await db.createEmployee({ name: 'Ov Uch', ivms_person_id: '8003', calc_type: 'fix', monthly_salary: 2500000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60 })
    await processIvmsFile({ html: rawHtml([['8003', 'Ov Uch', `${M3}-06 08:00:00`, 'none'], ['8003', 'Ov Uch', `${M3}-07 08:00:00`, 'in'], ['8003', 'Ov Uch', `${M3}-07 17:00:00`, 'out']]), fileName: 'c.xls', source: 'manual' })
    await saveDayFixes(M3, ['04', '05', '06'].map((d) => ({ employeeId: e.id, date: `${M3}-${d}`, sessions: [{ in: 480, out: 1020 }] })))
    expect((await db.getCalculationsByMonth(M3)).find((c) => c.employee_id === e.id).work_days).toBe(4)
  })

  it("eski oy (tuzatishlar faqat attendance da): birinchi qayta hisobda day_overrides ga ko'chiriladi", () => {
    const attendance = [
      { employee_id: 'a', date: '2097-06-02', sessions: [{ in: 480, out: 1020 }], issues: [{ type: 'manual', at: null }] },
      { employee_id: 'a', date: '2097-06-03', sessions: [], issues: [{ type: 'unclosed_in', at: 480 }] },
    ]
    const { list, changed } = mergeOverrides(null, attendance, null)
    expect(changed).toBe(true)
    expect(list).toEqual([{ employee_id: 'a', date: '2097-06-02', sessions: [{ in: 480, out: 1020 }], orig: null, migrated: true }])
    expect(mergeOverrides([], attendance, null).list).toEqual([]) // saqlangan (bo'sh) ro'yxat — ko'chirilmaydi
  })

  it('recalculateMonth({ dayOverrides }) ham saqlaydi (orqaga moslik)', async () => {
    const M4 = '2097-07'
    const e = await db.createEmployee({ name: 'Ov Tort', ivms_person_id: '8004', calc_type: 'fix', monthly_salary: 2500000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60 })
    await processIvmsFile({ html: rawHtml([['8004', 'Ov Tort', `${M4}-02 08:00:00`, 'in'], ['8004', 'Ov Tort', `${M4}-02 17:00:00`, 'out']]), fileName: 'd.xls', source: 'manual' })
    await recalculateMonth(M4, { dayOverrides: [{ employeeId: e.id, date: `${M4}-03`, sessions: [{ in: 480, out: 1020 }] }] })
    expect((await db.getDayOverrides(M4))[0]).toMatchObject({ employee_id: e.id, date: `${M4}-03` })
  })
})
