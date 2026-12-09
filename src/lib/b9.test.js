// B9 (20, 29): 1C avanslarini import qilish va 1C uchun eksport
import { describe, it, expect, vi } from 'vitest'
import { looseName, matchEmployee, planOnecImport, applyOnecImport, runOnecAuto, shouldRunOnecAuto, onecKey } from './onec'
import { buildOnecExport } from './onecExport'
import { processIvmsFile } from './runCalculation'
import { rawHtml } from './__fixtures__/rawHtml'
import { setMonthLocked } from './monthLock'
import * as db from './db'

const EMPS = [
  { id: 'e1', name: "Abrurahmonova Iroda", ivms_person_id: '1001', is_active: true },
  { id: 'e2', name: "Qobulxo'jayev Sardor", ivms_person_id: '1002', is_active: true },
  { id: 'e3', name: 'Xamraqulova Arofat', ivms_person_id: '', is_active: true },
  { id: 'e4', name: 'Aliyev Ali', is_active: true },
  { id: 'e5', name: 'Aliyev Vali', is_active: true },
]
const item = (o) => ({ doc_id: 'd', doc_number: '', date: '2026-11-10', month: '2026-11', amount: 100, employee_ivms_id: '', employee_name: '', comment: '', ...o })

describe('1C xodimini moslash', () => {
  it('kirill va lotin, apostrof, x/h, q/k farqlari bir xil kalit beradi', () => {
    expect(looseName('Абрурахмонова Ирода')).toBe(looseName('Abrurahmonova Iroda'))
    expect(looseName('Қобулхўжаев Сардор')).toBe(looseName("Qobulxo'jayev Sardor"))
    expect(looseName('Хамракулова  Арофат')).toBe(looseName('Xamraqulova Arofat'))
  })

  it('IVMS ID → F.I.Sh. (to\'liq 1C ismi otasining ismi bilan) → bir nechta mos — nomzodlar; qo\'lda moslash ustun', () => {
    expect(matchEmployee(item({ employee_ivms_id: '1002', employee_name: 'boshqa' }), EMPS)).toEqual({ employee_id: 'e2', how: 'ivms' })
    expect(matchEmployee(item({ employee_ivms_id: '1002', employee_name: "Qobulxo'jayev Sardor" }), EMPS, { matchBy: 'name' }).employee_id).toBe('e2')
    expect(matchEmployee(item({ employee_name: 'Хамракулова Арофат Тохировна' }), EMPS)).toEqual({ employee_id: 'e3', how: 'name' })
    expect(matchEmployee(item({ employee_name: 'Aliyev' }), EMPS).candidates.map((c) => c.id)).toEqual(['e4', 'e5'])
    expect(matchEmployee(item({ employee_name: 'Nomalum Odam' }), EMPS)).toEqual({ candidates: [] })
    const it2 = item({ employee_name: 'Aliyev' })
    expect(matchEmployee(it2, EMPS, { mapping: { [onecKey(it2)]: 'e5' } })).toEqual({ employee_id: 'e5', how: 'mapping' })
  })

  it('reja: yangi / avval olingan (onec_doc_id) / oy yopilgan / topilmadi / bir nechta', () => {
    const plan = planOnecImport({
      items: [
        item({ doc_id: 'n', employee_ivms_id: '1001' }),
        item({ doc_id: 'dup', employee_ivms_id: '1001' }),
        item({ doc_id: 'lk', month: '2026-10', employee_ivms_id: '1001' }),
        item({ doc_id: 'un', employee_name: 'Yo\'q Odam' }),
        item({ doc_id: 'am', employee_name: 'Aliyev' }),
      ],
      employees: EMPS,
      advances: [{ id: 'a', onec_doc_id: 'dup' }],
      lockedMonths: ['2026-10'],
    })
    expect(plan.map((r) => r.status)).toEqual(['new', 'duplicate', 'locked', 'unmatched', 'ambiguous'])
    expect(plan[0].employee_id).toBe('e1')
  })
})

describe('1C importi ma\'lumot qatlami bilan', () => {
  const M = '2096-04' // 2096-04-02 — Seshanba

  it('avans onec_doc_id bilan yaratiladi, oy qayta hisoblanadi, audit yoziladi; ikkinchi marta olinmaydi; yopiq oy — yo\'q', async () => {
    const e = await db.createEmployee({ name: 'Onec Bir', ivms_person_id: '9601', calc_type: 'fix', monthly_salary: 2600000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60, is_active: true })
    await processIvmsFile({
      html: rawHtml([['9601', 'Onec Bir', `${M}-02 08:00:00`, 'in'], ['9601', 'Onec Bir', `${M}-02 17:00:00`, 'out']]),
      fileName: 'o.xls', source: 'isapi',
    })
    const row = { ...item({ doc_id: `1c-${M}-1`, doc_number: '77', date: `${M}-12`, month: M, amount: 400000, employee_ivms_id: '9601', comment: 'karta' }), employee_id: e.id }
    const res = await applyOnecImport([row], { actor: 'Buxgalter (1C)' })
    expect(res.created).toHaveLength(1)
    expect(res.months).toEqual([M])
    const adv = (await db.listAdvances({ month: M })).find((a) => a.employee_id === e.id)
    expect(adv).toMatchObject({ amount: 400000, onec_doc_id: `1c-${M}-1`, reason: '1C №77 — karta', date: `${M}-12` })
    const calc = (await db.getCalculationsByMonth(M)).find((c) => c.employee_id === e.id)
    expect(calc.advance_deduction).toBe(400000)
    expect((await db.listAudit({ limit: 1 }))[0]).toMatchObject({ by: 'Buxgalter (1C)', action: 'advance_add', employee_id: e.id, note: '1C №77 — karta' })

    const again = await applyOnecImport([row])
    expect(again.created).toHaveLength(0)
    expect((await db.listAdvances({ month: M })).filter((a) => a.employee_id === e.id)).toHaveLength(1)

    await setMonthLocked(M, true)
    const locked = await applyOnecImport([{ ...row, doc_id: `1c-${M}-2` }])
    expect(locked.created).toHaveLength(0)
    await setMonthLocked(M, false)
  })

  it('avtomatik: vaqti kelganda, faqat aniq moslangan yangilari; xato bo\'lsa ham bugungi urinish yoziladi', async () => {
    const now = new Date(2096, 4, 20, 23, 0)
    expect(shouldRunOnecAuto(now, { url: 'http://s', autoEnabled: true, autoTime: '22:30' })).toBe(true)
    expect(shouldRunOnecAuto(now, { url: 'http://s', autoEnabled: true, autoTime: '22:30', lastAutoDate: '2096-05-20' })).toBe(false)
    expect(shouldRunOnecAuto(now, { url: '', autoEnabled: true })).toBe(false)

    const apply = vi.fn(async (rows) => ({ created: rows }))
    const setLast = vi.fn()
    const deps = {
      fetch: async () => ({ ok: true, errors: [], items: [item({ doc_id: 'x1', employee_ivms_id: '1001' }), item({ doc_id: 'x2', employee_name: 'Aliyev' })] }),
      listEmployees: async () => EMPS, listAdvances: async () => [], getLockedMonths: async () => [], apply, setLast,
    }
    const s = await runOnecAuto({ now, cfg: {}, deps })
    expect(s).toMatchObject({ ok: true, created: 1, pending: 1 })
    expect(apply.mock.calls[0][0].map((r) => r.doc_id)).toEqual(['x1'])
    expect(setLast).toHaveBeenCalledWith({ last: s, lastAutoDate: '2096-05-20' })

    // oy boshida o'tgan oy ham; 1C javob bermasa — xato yoziladi
    const fetch = vi.fn(async () => ({ ok: false, error: 'ulanmadi' }))
    const s2 = await runOnecAuto({ now: new Date(2096, 5, 2, 23, 0), cfg: {}, deps: { ...deps, fetch } })
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(['2096-05', '2096-06'])
    expect(s2.ok).toBe(false)
    expect(setLast).toHaveBeenLastCalledWith({ last: s2, lastAutoDate: '2096-06-02' })
  })
})

describe('1C uchun eksport (29)', () => {
  it('har xodim: hisoblangan, jarima, avans (hujjatlari bilan), ushlanma, net; jami', () => {
    const results = [
      { employee: { id: 'e2', name: 'Bek', ivms_person_id: 1002, position: 'Hamshira' }, summary: { work_days: 20, expected_work_days: 22, total_hours: 160.456, base_salary: 3000000, calculated_salary: 2727273, overtime_pay: 100000, weekend_pay: 0, penalties: 5000, advance_deduction: 500000, net_salary: 2322273 } },
      { employee: { id: 'e1', name: 'Ali' }, summary: { calculated_salary: 1000000, net_salary: 1000000 } },
      { employee: { id: 'e3', name: 'Vali' }, summary: { calculated_salary: 1000000, bonus_total: 200000, deduction_total: 50000, net_salary: 1150000 } },
    ]
    const advances = [{ employee_id: 'e2', month: '2026-11', date: '2026-11-15', amount: 500000, onec_doc_id: 'u1' }, { employee_id: 'e2', month: '2026-10', amount: 9 }]
    const out = buildOnecExport({ month: '2026-11', results, advances, locked: true, now: new Date('2026-12-01T10:00:00Z') })
    expect(out).toMatchObject({ format: 'dimed-salary/1c-salary', version: 1, month: '2026-11', closed: true, currency: 'UZS', generated_at: '2026-12-01T10:00:00.000Z' })
    expect(out.employees.map((e) => e.name)).toEqual(['Ali', 'Bek', 'Vali'])
    expect(out.employees[2]).toMatchObject({ bonus: 200000, accrued: 1200000, other_deductions: 50000, deductions: 50000, net: 1150000 })
    expect(out.employees[1]).toMatchObject({ ivms_id: '1002', position: 'Hamshira', hours: 160.46, accrued: 2827273, penalties: 5000, advance: 500000, deductions: 505000, net: 2322273 })
    expect(out.employees[1].advances).toEqual([{ date: '2026-11-15', amount: 500000, onec_doc_id: 'u1', reason: '' }])
    for (const e of out.employees) expect(e.accrued - e.deductions).toBe(e.net)
    expect(out.totals).toEqual({ employees: 3, accrued: 5027273, bonus: 200000, penalties: 5000, advance: 500000, other_deductions: 50000, deductions: 555000, net: 4472273 })
  })
})
