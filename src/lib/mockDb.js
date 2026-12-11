// DEMO rejim ma'lumotlar qatlami — localStorage orqali (Supabase sozlanmaganda)
import { DEFAULT_SETTINGS } from './constants'
import { DEMO_EMPLOYEES } from './demoData'

const DB_KEY = 'dimed-db'

function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36)
}

function emptyState() {
  return {
    employees: [],
    monthly_reports: [],
    attendance_records: [],
    salary_calculations: [],
    advances: [],
    day_overrides: {}, // { 'YYYY-MM': [{ employee_id, date, sessions, note, orig, by, at }] } — qo'lda tuzatishlar
    audit_log: [], // [{ at, by, action, ... }] — kim, qachon, nimani o'zgartirdi
    fix_requests: [], // xodimlarning tuzatish so'rovlari (LAN): { id, employee_id, month, date, in, out, note, status, ... }
    month_data: {}, // { 'schedule:YYYY-MM': {...}, 'adjustments:YYYY-MM': [...] } — oy bo'yicha qo'shimcha ma'lumot
    settings: { ...DEFAULT_SETTINGS },
    seeded: false,
  }
}

// Saqlash adapteri: brauzerda localStorage; Windows ilovada (Electron) — diskdagi fayl.
// Ilova adapterni `setStorage` bilan almashtiradi (src/lib/desktop.js).
let storage = {
  read: () => localStorage.getItem(DB_KEY),
  write: (text) => localStorage.setItem(DB_KEY, text),
  // qo'shimcha fayllar (masalan oyning xom punchlari) — asosiy bazadan alohida
  readFile: (name) => localStorage.getItem(`${DB_KEY}-${name}`),
  writeFile: (name, text) => localStorage.setItem(`${DB_KEY}-${name}`, text),
}
export function setStorage(adapter) {
  storage = adapter
}

// Baza o'qilmadi (fayl band yoki buzilgan): bo'sh holat ko'rsatiladi, lekin ustidan yozilmaydi —
// aks holda keyingi saqlash butun bazani o'chirib yuborardi
let loadError = null
export function storageLoadError() {
  return loadError
}

function load() {
  let raw
  try {
    raw = storage.read()
    if (!raw) {
      loadError = null
      return emptyState()
    }
    const parsed = JSON.parse(raw)
    loadError = null
    return { ...emptyState(), ...parsed }
  } catch (e) {
    loadError = raw ? "Ma'lumot fayli (db.json) buzilgan" : `Ma'lumot fayli o'qilmadi: ${e?.message || e}`
    return emptyState()
  }
}

function save(state) {
  if (loadError) {
    throw new Error(`${loadError} — saqlanmadi, ustidan yozilmaydi. Ilovani qayta oching yoki Sozlamalar → zaxiradan tiklang.`)
  }
  try {
    storage.write(JSON.stringify(state))
  } catch (e) {
    // yozilmadi (fayl band, antivirus, disk yoki xotira to'lgan) — foydalanuvchi bilsin
    throw new Error(`Ma'lumot saqlanmadi: ${e?.message || e}`)
  }
}

// Demo report generatori keyinroq (2-bosqich) ulanadi
let demoReportBuilder = null
export function registerDemoReportBuilder(fn) {
  demoReportBuilder = fn
}

export function seedIfEmpty() {
  const state = load()
  if (state.seeded || loadError) return
  const now = new Date().toISOString()
  state.employees = DEMO_EMPLOYEES.map((e) => ({
    id: uid(),
    is_active: true,
    created_at: now,
    ...e,
  }))
  state.settings = { ...DEFAULT_SETTINGS }
  state.seeded = true
  save(state)

  // Demo attendance + hisob-kitob (agar builder ulangan bo'lsa)
  if (demoReportBuilder) {
    try {
      demoReportBuilder({
        employees: state.employees,
        settings: state.settings,
        commit: (payload) => commitDemoReport(payload),
      })
    } catch (e) {
      // demo report yaratilmadi — muhim emas
    }
  }
}

function commitDemoReport({ report, attendance, calculations, advances }) {
  const state = load()
  const reportRow = { id: uid(), uploaded_at: new Date().toISOString(), source: 'agent', ...report }
  state.monthly_reports.push(reportRow)
  attendance.forEach((a) => state.attendance_records.push({ id: uid(), report_id: reportRow.id, ...a }))
  calculations.forEach((c) => state.salary_calculations.push({ id: uid(), report_id: reportRow.id, ...c }))
  if (advances) advances.forEach((a) => state.advances.push({ id: uid(), ...a }))
  save(state)
}

// ---------- Employees ----------
export async function listEmployees() {
  const s = load()
  return [...s.employees].sort((a, b) => a.name.localeCompare(b.name))
}

export async function createEmployee(data) {
  const s = load()
  const row = { id: uid(), is_active: true, created_at: new Date().toISOString(), ...data }
  s.employees.push(row)
  save(s)
  return row
}

export async function createEmployeesBulk(list) {
  const s = load()
  const now = new Date().toISOString()
  const rows = list.map((data) => ({ id: uid(), is_active: true, created_at: now, ...data }))
  rows.forEach((r) => s.employees.push(r))
  save(s)
  return rows
}

export async function updateEmployee(id, data) {
  const s = load()
  const idx = s.employees.findIndex((e) => e.id === id)
  if (idx === -1) throw new Error('Ishchi topilmadi')
  s.employees[idx] = { ...s.employees[idx], ...data }
  save(s)
  return s.employees[idx]
}

export async function updateEmployeesBulk(updates) {
  // updates: [{ id, patch }]
  const s = load()
  const byId = new Map(s.employees.map((e, i) => [e.id, i]))
  for (const u of updates) {
    const idx = byId.get(u.id)
    if (idx != null) s.employees[idx] = { ...s.employees[idx], ...u.patch }
  }
  save(s)
  return updates.length
}

// Tarixi bor ishchi o'chirilmaydi (Supabase dagi "on delete restrict" kabi) — nofaol qilinadi
export async function deleteEmployee(id) {
  const s = load()
  const hasHistory = [s.attendance_records, s.salary_calculations, s.advances]
    .some((rows) => rows.some((x) => x.employee_id === id))
  if (hasHistory) {
    const err = new Error("Ishchining oylik tarixi bor — o'chirib bo'lmaydi")
    err.code = '23503'
    throw err
  }
  s.employees = s.employees.filter((e) => e.id !== id)
  save(s)
}

/**
 * Nofaol xodimni butunlay o'chiradi: ro'yxatdan chiqadi, tarixdagi hisoblari va avanslari qoladi —
 * nomi snapshot'ga (employee_snapshot.employee_name, advances.employee_name) yoziladi.
 */
export async function purgeEmployee(id) {
  const s = load()
  const e = s.employees.find((x) => x.id === id)
  if (!e) throw new Error('Ishchi topilmadi')
  if (e.is_active) throw new Error("Avval xodimni nofaol qiling — faqat nofaol xodim butunlay o'chiriladi")
  s.salary_calculations = s.salary_calculations.map((c) => (c.employee_id === id
    ? { ...c, employee_snapshot: { ...(c.employee_snapshot || {}), employee_name: e.name } } : c))
  s.advances = s.advances.map((a) => (a.employee_id === id ? { ...a, employee_name: e.name } : a))
  s.employees = s.employees.filter((x) => x.id !== id)
  save(s)
}

// ---------- Settings ----------
export async function getSettings() {
  const s = load()
  return { ...DEFAULT_SETTINGS, ...s.settings, agent: { ...DEFAULT_SETTINGS.agent, ...(s.settings.agent || {}) } }
}

export async function updateSettings(partial) {
  const s = load()
  s.settings = {
    ...DEFAULT_SETTINGS,
    ...s.settings,
    ...partial,
    agent: { ...DEFAULT_SETTINGS.agent, ...(s.settings.agent || {}), ...(partial.agent || {}) },
  }
  save(s)
  return s.settings
}

// ---------- Reports ----------
export async function listReports() {
  const s = load()
  return [...s.monthly_reports].sort((a, b) => (a.month < b.month ? 1 : -1))
}

export async function getReport(id) {
  const s = load()
  return s.monthly_reports.find((r) => r.id === id) || null
}

export async function getReportByMonth(month) {
  const s = load()
  const rows = s.monthly_reports
    .filter((r) => r.month === month)
    .sort((a, b) => (a.uploaded_at < b.uploaded_at ? 1 : -1))
  return rows[0] || null
}

export async function getLatestReport() {
  const s = load()
  const rows = [...s.monthly_reports].sort((a, b) =>
    (a.uploaded_at || '') < (b.uploaded_at || '') ? 1 : -1,
  )
  return rows[0] || null
}

export async function createReport({ month, file_name, source = 'manual' }) {
  const s = load()
  const row = { id: uid(), month, file_name, source, uploaded_at: new Date().toISOString() }
  s.monthly_reports.push(row)
  save(s)
  return row
}

export async function deleteReport(id) {
  const s = load()
  s.monthly_reports = s.monthly_reports.filter((r) => r.id !== id)
  s.attendance_records = s.attendance_records.filter((a) => a.report_id !== id)
  s.salary_calculations = s.salary_calculations.filter((c) => c.report_id !== id)
  save(s)
}

// ---------- Attendance ----------
export async function getAttendanceByReport(reportId) {
  const s = load()
  return s.attendance_records.filter((a) => a.report_id === reportId)
}

// Oy hisobotini to'liq almashtiradi (bitta saqlash — yarim yozilib qolmaydi)
export async function saveMonthReport({ month, file_name, source = 'manual', attendance = [], calculations = [], settings_snapshot = null }) {
  const s = load()
  const oldIds = new Set(s.monthly_reports.filter((r) => r.month === month).map((r) => r.id))
  s.monthly_reports = s.monthly_reports.filter((r) => !oldIds.has(r.id))
  s.attendance_records = s.attendance_records.filter((a) => !oldIds.has(a.report_id))
  s.salary_calculations = s.salary_calculations.filter((c) => !oldIds.has(c.report_id))
  const report = { id: uid(), month, file_name, source, settings_snapshot, uploaded_at: new Date().toISOString() }
  s.monthly_reports.push(report)
  attendance.forEach((a) => s.attendance_records.push({ sessions: null, issues: null, ...a, id: uid(), report_id: report.id }))
  calculations.forEach((c) => s.salary_calculations.push({ ...c, id: uid(), report_id: report.id }))
  save(s)
  return report
}

// ---------- Salary calculations ----------
export async function getCalculationsByReport(reportId) {
  const s = load()
  return s.salary_calculations.filter((c) => c.report_id === reportId)
}

export async function getCalculationsByMonth(month) {
  const s = load()
  const report = await getReportByMonth(month)
  if (!report) return []
  return s.salary_calculations.filter((c) => c.report_id === report.id)
}

export async function replaceCalculationsForReport(reportId, records, settingsSnapshot = null, attendance = null) {
  const s = load()
  if (attendance) {
    s.attendance_records = s.attendance_records.filter((a) => a.report_id !== reportId)
    attendance.forEach((a) => s.attendance_records.push({ ...a, id: uid(), report_id: reportId }))
  }
  const report = s.monthly_reports.find((r) => r.id === reportId)
  if (report && settingsSnapshot) report.settings_snapshot = settingsSnapshot
  s.salary_calculations = s.salary_calculations.filter((c) => c.report_id !== reportId)
  records.forEach((r) => s.salary_calculations.push({ id: uid(), report_id: reportId, ...r }))
  save(s)
}

export async function listCalculationTotals() {
  return [...load().salary_calculations]
}

export async function getCalculationsForEmployee(employeeId) {
  const s = load()
  const byReport = new Map(s.monthly_reports.map((r) => [r.id, r]))
  return s.salary_calculations
    .filter((c) => c.employee_id === employeeId)
    .map((c) => ({ ...c, month: byReport.get(c.report_id)?.month }))
    .sort((a, b) => ((a.month || '') < (b.month || '') ? 1 : -1))
}

// ---------- Advances ----------
export async function listAdvances({ month, employeeId } = {}) {
  const s = load()
  let rows = [...s.advances]
  if (month) rows = rows.filter((a) => a.month === month)
  if (employeeId) rows = rows.filter((a) => a.employee_id === employeeId)
  return rows.sort((a, b) => (a.date < b.date ? 1 : -1))
}

export async function getAdvancesByEmployeeMonth(employeeId, month) {
  const s = load()
  return s.advances.filter((a) => a.employee_id === employeeId && a.month === month)
}

export async function createAdvance(data) {
  const s = load()
  const row = { id: uid(), ...data }
  s.advances.push(row)
  save(s)
  return row
}

export async function deleteAdvance(id) {
  const s = load()
  s.advances = s.advances.filter((a) => a.id !== id)
  save(s)
}

// ---------- Qo'lda tuzatishlar (oy bo'yicha) ----------
/** null — oy uchun hali saqlanmagan (eski hisobot: tuzatishlar attendance dan ko'chiriladi) */
export async function getDayOverrides(month) {
  const list = load().day_overrides?.[month]
  return Array.isArray(list) ? list : null
}

export async function setDayOverrides(month, list) {
  const s = load()
  s.day_overrides = { ...(s.day_overrides || {}), [month]: list }
  save(s)
}

// ---------- Oy bo'yicha qo'shimcha ma'lumot (smena grafigi, bonus/ushlanma) ----------
export async function getMonthData(kind, month) {
  const v = load().month_data?.[`${kind}:${month}`]
  return v === undefined ? null : v
}

export async function setMonthData(kind, month, value) {
  const s = load()
  s.month_data = { ...(s.month_data || {}), [`${kind}:${month}`]: value }
  save(s)
}

// ---------- Audit log ----------
const AUDIT_KEEP = 5000

export async function appendAudit(entries) {
  if (!entries?.length) return
  const s = load()
  s.audit_log = [...(s.audit_log || []), ...entries].slice(-AUDIT_KEEP)
  save(s)
}

export async function listAudit({ limit = 200 } = {}) {
  return [...(load().audit_log || [])].reverse().slice(0, limit)
}

// ---------- Xodimlarning tuzatish so'rovlari (LAN, 37-band) ----------
const REQUESTS_KEEP = 3000
const filterRequests = (list, { status, month, employeeId } = {}) => list
  .filter((r) => (!status || r.status === status) && (!month || r.month === month) && (!employeeId || r.employee_id === employeeId))
  .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))

export async function listFixRequests(filter = {}) {
  return filterRequests(load().fix_requests || [], filter)
}

/** Yangi so'rov; shu xodim va kun uchun kutilayotgan eski so'rov almashtiriladi */
export async function createFixRequest(data) {
  const s = load()
  const row = { ...data, id: uid(), status: 'pending', created_at: new Date().toISOString() }
  const rest = (s.fix_requests || []).filter((r) => !(r.status === 'pending' && r.employee_id === row.employee_id && r.date === row.date))
  s.fix_requests = [...rest, row].slice(-REQUESTS_KEEP)
  save(s)
  return row
}

export async function updateFixRequest(id, patch) {
  const s = load()
  const idx = (s.fix_requests || []).findIndex((r) => r.id === id)
  if (idx === -1) throw new Error("So'rov topilmadi")
  s.fix_requests[idx] = { ...s.fix_requests[idx], ...patch, id }
  save(s)
  return s.fix_requests[idx]
}

// ---------- Xom punchlar (oy bo'yicha alohida fayl: punches-YYYY-MM) ----------
const punchesFile = (month) => {
  if (!/^\d{4}-\d{2}$/.test(String(month))) throw new Error("Oy noto'g'ri")
  return `punches-${month}`
}

export async function saveRawPunches(month, punches) {
  if (!storage.writeFile) return
  const res = storage.writeFile(punchesFile(month), JSON.stringify({ month, saved_at: new Date().toISOString(), punches }))
  if (res && res.ok === false) throw new Error(res.error || 'Punchlar saqlanmadi')
}

export async function getRawPunches(month) {
  if (!storage.readFile) return null
  const text = storage.readFile(punchesFile(month))
  if (!text) return null
  try {
    const parsed = JSON.parse(text)
    return Array.isArray(parsed?.punches) ? parsed.punches : null
  } catch (e) {
    return null
  }
}

// DEMO ma'lumotlarni tozalash (Sozlamalar sahifasidan)
export async function resetDemoData() {
  save(emptyState())
  seedIfEmpty()
}
