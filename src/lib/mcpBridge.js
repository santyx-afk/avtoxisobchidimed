// MCP (AI) so'rovlari — Windows ilova oynasida bajariladi (15-band): o'qish — db orqali, yozish — ilova mantig'i bilan
// (qayta hisob, audit, oy qulfi). Tasdiq (confirm) MCP server tomonida so'raladi; bu yerga faqat tasdiqlangan amal keladi.
import * as db from './db'
import { parseTimeShift } from './dayEdit'
import { saveDayFixes, recalculateMonth } from './runCalculation'
import { assertMonthUnlocked } from './monthLock'

export const MCP_ACTOR = 'AI (MCP)'
export const MCP_READ_FUNCTIONS = [
  'listEmployees', 'listReports', 'getReportByMonth', 'getCalculationsByReport', 'getAttendanceByReport',
  'listAdvances', 'getSettings', 'getDayOverrides', 'listFixRequests',
]
const READ = new Set(MCP_READ_FUNCTIONS)
const MONTH_RE = /^\d{4}-\d{2}$/

async function employeeById(id) {
  const e = (await db.listEmployees()).find((x) => x.id === id)
  if (!e) throw new Error('Xodim topilmadi')
  return e
}
const audit = (entry) => db.appendAudit([{ at: new Date().toISOString(), by: MCP_ACTOR, ...entry }])

export async function handleMcpRequest(kind, p = {}) {
  switch (kind) {
    case 'mcp.db': {
      if (!READ.has(p.fn)) throw new Error(`MCP uchun ruxsat etilmagan: ${p.fn}`)
      return db[p.fn](...(Array.isArray(p.args) ? p.args : []))
    }
    case 'mcp.fixDay': {
      const emp = await employeeById(p.employee_id)
      const { sessions } = parseTimeShift({ date: p.date, in: p.in, out: p.out })
      await saveDayFixes(String(p.date).slice(0, 7), [{
        employeeId: emp.id, employeeName: emp.name, date: p.date, sessions, note: `AI: ${String(p.note || '').slice(0, 280)}`,
      }], { actor: MCP_ACTOR })
      return { ok: true }
    }
    case 'mcp.addAdvance': {
      const emp = await employeeById(p.employee_id)
      const amount = Math.round(Number(p.amount))
      if (!(amount > 0)) throw new Error('Summa musbat bo\'lsin')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.date))) throw new Error('Sana noto\'g\'ri')
      const month = p.date.slice(0, 7)
      await assertMonthUnlocked(month)
      const row = await db.createAdvance({ employee_id: emp.id, amount, date: p.date, reason: p.reason ? String(p.reason).slice(0, 200) : null, month })
      await audit({ action: 'advance_add', month, employee_id: emp.id, employee_name: emp.name, after: `${amount} so'm`, note: p.reason || '' })
      const res = await recalculateMonth(month) // avans oylikka ta'sir qiladi
      return { advance: row, recalculated: !!res, warnings: res?.warnings || [] }
    }
    case 'mcp.recalculate': {
      if (!MONTH_RE.test(String(p.month))) throw new Error('Oy noto\'g\'ri (YYYY-MM)')
      await assertMonthUnlocked(p.month)
      const res = await recalculateMonth(p.month, { actor: MCP_ACTOR })
      if (!res) throw new Error(`${p.month} oyi uchun hisobot yo'q`)
      await audit({ action: 'recalculate', month: p.month })
      return { ok: true, warnings: res.warnings || [] }
    }
    default:
      throw new Error(`Noma'lum MCP so'rovi: ${kind}`)
  }
}
