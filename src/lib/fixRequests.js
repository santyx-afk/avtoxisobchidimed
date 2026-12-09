// Xodim o'z davomatini ko'rishi va tuzatish so'rovi (37-band).
// `me*` funksiyalari Windows ilovada (LAN ko'prigi) bajariladi: employeeId serverdagi sessiyadan keladi, brauzerdan emas.
import * as db from './db'
import { parseTimeShift } from './dayEdit'
import { saveDayFixes } from './runCalculation'
import { isMonthLocked } from './monthLock'

const MONTH_RE = /^\d{4}-\d{2}$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** Xodim ko'rishi mumkin bo'lgan oylar (o'zining hisobi bor) — yangisi birinchi */
export async function meMonths(employeeId) {
  const calcs = await db.getCalculationsForEmployee(employeeId)
  return [...new Set(calcs.map((c) => c.month).filter(Boolean))].sort().reverse()
}

/** Bitta oy: faqat shu xodimning hisobi, kunlari va so'rovlari */
export async function meMonth(employeeId, month) {
  if (!MONTH_RE.test(String(month))) throw new Error("Oy noto'g'ri")
  const report = await db.getReportByMonth(month)
  if (!report) return { month, summary: null, days: [], requests: [], locked: false }
  const [calcs, attendance, requests, employees, locked] = await Promise.all([
    db.getCalculationsByReport(report.id),
    db.getAttendanceByReport(report.id),
    db.listFixRequests({ employeeId, month }),
    db.listEmployees(),
    isMonthLocked(month),
  ])
  const calc = calcs.find((c) => c.employee_id === employeeId) || null
  const emp = employees.find((e) => e.id === employeeId) || {}
  const days = attendance.filter((a) => a.employee_id === employeeId).sort((a, b) => (a.date < b.date ? -1 : 1))
  return {
    month,
    locked,
    employee: { name: emp.name || calc?.employee_snapshot?.employee_name || '', work_start: emp.work_start, work_end: emp.work_end },
    summary: calc ? { ...calc, employee_snapshot: undefined } : null,
    days,
    requests,
  }
}

/** So'rovni tekshiradi va saqlaydi: kirish/chiqish soati (yoki ikkalasi bo'sh — «kelmagan») + izoh */
export async function meCreateRequest({ employeeId, employeeName }, input, now = new Date()) {
  const date = String(input?.date || '')
  if (!DATE_RE.test(date)) throw new Error('Sana noto\'g\'ri')
  const month = date.slice(0, 7)
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  if (date > today) throw new Error('Kelajakdagi kun uchun so\'rov yuborib bo\'lmaydi')
  if (!(await db.getReportByMonth(month))) throw new Error(`${month} oyi hali hisoblanmagan`)
  if (await isMonthLocked(month)) throw new Error('Bu oy yopilgan — so\'rov qabul qilinmaydi')
  const shift = parseTimeShift({ date, in: input.in, out: input.out }) // format xatosi shu yerda
  const note = String(input.note || '').trim().slice(0, 300)
  if (!note) throw new Error('Izoh yozing (nima bo\'lganini qisqacha)')
  const pending = await db.listFixRequests({ employeeId, status: 'pending' })
  if (pending.length >= 31 && !pending.some((r) => r.date === date)) throw new Error('Kutilayotgan so\'rovlar juda ko\'p')
  return db.createFixRequest({
    employee_id: employeeId, employee_name: employeeName || null, month, date,
    in: String(input.in || '').trim(), out: String(input.out || '').trim(), next_day: shift.nextDay, note,
  })
}

/** Boshqaruvchi tasdiqlaydi: kun qo'lda tuzatishlarga (day_overrides) yoziladi va oy qayta hisoblanadi */
export async function approveFixRequest(req, { actor }) {
  if (req.status !== 'pending') throw new Error('So\'rov allaqachon ko\'rib chiqilgan')
  const { sessions } = parseTimeShift({ date: req.date, in: req.in, out: req.out })
  await saveDayFixes(req.month, [{
    employeeId: req.employee_id, employeeName: req.employee_name, date: req.date, sessions,
    note: `Xodim so'rovi: ${req.note}`.slice(0, 300),
  }], { actor })
  return db.updateFixRequest(req.id, { status: 'approved', decided_by: actor || null, decided_at: new Date().toISOString() })
}

export async function rejectFixRequest(req, { actor, reason = '' }) {
  if (req.status !== 'pending') throw new Error('So\'rov allaqachon ko\'rib chiqilgan')
  await db.appendAudit([{
    at: new Date().toISOString(), by: actor || null, action: 'fix_request_reject', month: req.month,
    employee_id: req.employee_id, employee_name: req.employee_name, date: req.date, note: String(reason).slice(0, 300),
  }])
  return db.updateFixRequest(req.id, { status: 'rejected', reason: String(reason).slice(0, 300), decided_by: actor || null, decided_at: new Date().toISOString() })
}
