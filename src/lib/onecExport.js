// Yopilgan oy natijalarini 1C uchun eksport (29-band): JSON (1C qayta ishlash bilan yuklash) yoki Excel.
// Format 1C-TODO.md da yozilgan; o'zgartirsangiz `version`ni oshiring.
import { formatMonth } from './format'

export const ONEC_EXPORT_FORMAT = 'dimed-salary/1c-salary'
export const ONEC_EXPORT_VERSION = 1

const num = (v) => Math.round(Number(v) || 0)

/**
 * @param {{month: string, results: Array<{employee, summary}>, advances?: Array, locked?: boolean, now?: Date}}
 * @returns {object} 1C uchun JSON (summalar butun so'm)
 */
export function buildOnecExport({ month, results, advances = [], locked = false, now = new Date() }) {
  const advByEmp = new Map()
  for (const a of advances) {
    if (a.month !== month) continue
    if (!advByEmp.has(a.employee_id)) advByEmp.set(a.employee_id, [])
    advByEmp.get(a.employee_id).push({ date: a.date, amount: num(a.amount), onec_doc_id: a.onec_doc_id || null, reason: a.reason || '' })
  }
  const employees = results
    .map(({ employee, summary: s }) => {
      const bonus = num(s.bonus_total)
      const accrued = num(s.calculated_salary) + num(s.overtime_pay) + num(s.weekend_pay) + bonus
      const penalties = num(s.penalties)
      const advance = num(s.advance_deduction)
      const other = num(s.deduction_total)
      return {
        employee_id: employee.id || s.employee_id,
        ivms_id: employee.ivms_person_id ? String(employee.ivms_person_id) : null,
        name: employee.name || s.employee_snapshot?.employee_name || '',
        position: employee.position || '',
        department: employee.department || '',
        calc_type: employee.calc_type || '',
        work_days: num(s.work_days),
        expected_days: num(s.expected_work_days),
        hours: Math.round((Number(s.total_hours) || 0) * 100) / 100,
        base_salary: num(s.base_salary),
        salary: num(s.calculated_salary),
        overtime_pay: num(s.overtime_pay),
        weekend_pay: num(s.weekend_pay),
        bonus,
        accrued,
        penalties,
        advance,
        advances: advByEmp.get(employee.id || s.employee_id) || [],
        other_deductions: other,
        deductions: penalties + advance + other,
        net: num(s.net_salary),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
  const sum = (k) => employees.reduce((t, e) => t + e[k], 0)
  return {
    format: ONEC_EXPORT_FORMAT,
    version: ONEC_EXPORT_VERSION,
    month,
    closed: !!locked,
    generated_at: now.toISOString(),
    currency: 'UZS',
    totals: { employees: employees.length, accrued: sum('accrued'), bonus: sum('bonus'), penalties: sum('penalties'), advance: sum('advance'), other_deductions: sum('other_deductions'), deductions: sum('deductions'), net: sum('net') },
    employees,
  }
}

function download(name, blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadOnecJson(data) {
  download(`dimed_1c_${data.month}.json`, new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
}

const COLS = [
  ['ivms_id', 'IVMS ID', 9], ['name', 'Xodim', 26], ['position', 'Lavozim', 16], ['department', 'Bo\'lim', 14],
  ['work_days', 'Kelgan kun', 10], ['expected_days', 'Kutilgan kun', 11], ['base_salary', 'Belgilangan', 13],
  ['salary', 'Oylik (kunlar)', 14], ['overtime_pay', 'Overtime', 12], ['weekend_pay', 'Dam olish kuni', 13], ['bonus', 'Bonus', 11],
  ['accrued', 'Hisoblangan', 13], ['penalties', 'Jarima', 11], ['advance', 'Avans', 12], ['other_deductions', 'Boshqa ushlanma', 13],
  ['deductions', 'Ushlanma jami', 13], ['net', "To'lanadi (net)", 14],
]

export async function downloadOnecExcel(data) {
  const XLSX = await import('xlsx')
  const header = COLS.map((c) => c[1])
  const rows = data.employees.map((e) => COLS.map(([k]) => e[k] ?? ''))
  const t = data.totals
  const total = COLS.map(([k], i) => (i === 1 ? 'JAMI' : k in t ? t[k] : ''))
  const title = [`Dimed — ${formatMonth(data.month)} oylik (1C uchun)${data.closed ? '' : ' — OY YOPILMAGAN'}`]
  const ws = XLSX.utils.aoa_to_sheet([title, [], header, ...rows, [], total])
  ws['!cols'] = COLS.map((c) => ({ wch: c[2] }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, data.month)
  XLSX.writeFile(wb, `dimed_1c_${data.month}.xlsx`)
}
