// MCP (AI) so'rovlari — Windows ilova oynasida bajariladi (15-band): o'qish — db orqali, yozish — ilova mantig'i bilan
// (qayta hisob, audit, oy qulfi). Tasdiq (confirm) MCP server tomonida so'raladi; bu yerga faqat tasdiqlangan amal keladi.
import * as db from './db'
import { parseTimeShift } from './dayEdit'
import { saveDayFixes, recalculateMonth } from './runCalculation'
import { assertMonthUnlocked } from './monthLock'
import { withTermsHistory, SHIFT_RATE_KEYS } from './termsHistory'
import { shiftRateOf, clearedShiftRate } from './salaryCalc'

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

// ---------- Xodim shartlarini o'zgartirish (update_employee) ----------
const RATE_ALIAS = { night_rate: 'shift_rate_night', duty_rate: 'shift_rate_sutka' } // 11.12.2026 patchidagi nomlar
const NUMBER_FIELDS = ['monthly_salary', 'daily_rate', ...SHIFT_RATE_KEYS, 'extra_shift_rate', 'duty_days']
const FLAG_FIELDS = ['two_shifts', 'duty_24h']
const isShiftBased = (e) => !!(e.two_shifts || e.duty_24h)

/** Butun son 0…1e9; "" yoki null — tozalash (null) */
function wholeNumber(key, v) {
  if (v === null || (typeof v === 'string' && !v.trim())) return null
  const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN
  if (!Number.isInteger(n) || n < 0 || n > 1e9) throw new Error(`${key} noto'g'ri: 0 dan 1 000 000 000 gacha butun son bo'lsin`)
  return n
}

/** MCP patch'ini tekshiradi va xodim kartasiga yoziladigan ko'rinishga keltiradi (forma qoidalari bilan) */
function employeePatch(emp, raw) {
  const given = {}
  for (const [k, v] of Object.entries(raw || {})) {
    if (v === undefined) continue
    const key = RATE_ALIAS[k] || k
    if (key !== k && raw[key] !== undefined) continue // yangi nom ham berilgan — o'sha ustun
    given[key] = v
  }
  const patch = {}
  for (const [k, v] of Object.entries(given)) {
    if (k === 'calc_type') {
      if (v !== 'fix' && v !== 'daily') throw new Error('calc_type: fix yoki daily bo\'lsin')
      patch[k] = v
    } else if (NUMBER_FIELDS.includes(k)) {
      const n = wholeNumber(k, v)
      patch[k] = SHIFT_RATE_KEYS.includes(k) && !n ? clearedShiftRate(emp, k) : n
    } else if (FLAG_FIELDS.includes(k)) {
      if (typeof v !== 'boolean') throw new Error(`${k}: true yoki false bo'lsin`)
      patch[k] = v
    } else if (k === 'position') {
      const text = String(v ?? '').trim()
      if (text.length > 80) throw new Error('Lavozim 80 belgidan oshmasin')
      patch[k] = text || null
    } else throw new Error(`O'zgartirib bo'lmaydigan maydon: ${k}`)
  }
  if (!Object.keys(patch).length) throw new Error('O\'zgartirish berilmagan')

  // Sutkalik va ikki xil smena bir vaqtda bo'lmaydi (formadagi kabi: biri yoqilsa, ikkinchisi o'chadi)
  if (patch.two_shifts && patch.duty_24h) throw new Error('two_shifts va duty_24h — faqat bittasi yoqiladi')
  if (patch.two_shifts && emp.duty_24h) patch.duty_24h = false
  if (patch.duty_24h && emp.two_shifts) patch.two_shifts = false

  const next = { ...emp, ...patch }
  if (next.calc_type === 'daily' && !(Number(next.daily_rate) > 0)) throw new Error('Kunbay uchun daily_rate (kunduzgi smena) kerak')
  if (next.calc_type === 'fix' && !(Number(next.monthly_salary) > 0)) throw new Error('Fix oylik uchun monthly_salary kerak')
  if (isShiftBased(next) && !(Number(next.duty_days) > 0)) throw new Error('Smenali xodim uchun duty_days (kutilgan smenalar soni) kerak')
  // Smenali kartada tugash = boshlanish saqlanadi; smenasizga o'tsa jadval kerak (MCP orqali berilmaydi)
  if (isShiftBased(emp) && !isShiftBased(next) && next.work_start === next.work_end) {
    throw new Error('Smenasizga o\'tkazish uchun avval xodim kartasida ish tugashi vaqtini kiriting')
  }

  // Boshqa hisob turining summalari tozalanadi
  if (next.calc_type === 'daily' && next.monthly_salary != null) patch.monthly_salary = null
  if (next.calc_type === 'fix') {
    if (next.daily_rate != null) patch.daily_rate = null
    for (const k of SHIFT_RATE_KEYS) if (k in patch || shiftRateOf(next, k)) patch[k] = clearedShiftRate(emp, k)
  }
  return patch
}

/** Ko'rsatish/audit uchun qiymatlar: stavkalar hisobda amal qiladigan ko'rinishda (eski maydonlar bilan) */
const termsView = (e, keys) => Object.fromEntries(keys.map((k) => [k, SHIFT_RATE_KEYS.includes(k) ? shiftRateOf(e, k) || null : e[k] ?? null]))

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
    case 'mcp.updateEmployee': {
      const emp = await employeeById(p.employee_id)
      const patch = employeePatch(emp, p.patch)
      const keys = Object.keys(patch)
      const before = termsView(emp, keys)
      const after = termsView({ ...emp, ...patch }, keys)
      const employee = await db.updateEmployee(emp.id, withTermsHistory(emp, patch))
      await audit({ action: 'employee_update', employee_id: emp.id, employee_name: emp.name, before: JSON.stringify(before), after: JSON.stringify(after) })
      return { ok: true, before, after, employee }
    }
    case 'mcp.recalculate': {
      if (!MONTH_RE.test(String(p.month))) throw new Error('Oy noto\'g\'ri (YYYY-MM)')
      await assertMonthUnlocked(p.month)
      // «Qayta hisoblash» tugmasi kabi: hozirgi shartlar bilan (update_employee dan keyin o'zgarish hisobga tushsin)
      const res = await recalculateMonth(p.month, { useCurrent: true, actor: MCP_ACTOR })
      if (!res) throw new Error(`${p.month} oyi uchun hisobot yo'q`)
      await audit({ action: 'recalculate', month: p.month })
      return { ok: true, warnings: res.warnings || [] }
    }
    default:
      throw new Error(`Noma'lum MCP so'rovi: ${kind}`)
  }
}
