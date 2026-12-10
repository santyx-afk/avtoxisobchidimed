// LAN brauzer uchun ma'lumot qatlami: har funksiya Windows ilovaga HTTP (POST /api/db) bilan yuboriladi.
// Ilova (desktop renderer) uni o'zining db.js orqali bajaradi — bitta yozuvchi, fayl buzilmaydi.

/** HTTP orqali chaqirish mumkin bo'lgan db funksiyalari (server va desktop ko'prigi ham shu ro'yxatni tekshiradi) */
export const DB_FUNCTIONS = [
  'listEmployees', 'createEmployee', 'createEmployeesBulk', 'updateEmployeesBulk', 'updateEmployee', 'deleteEmployee', 'purgeEmployee',
  'getSettings', 'updateSettings',
  'listReports', 'getReport', 'getReportByMonth', 'getLatestReport', 'createReport', 'deleteReport',
  'getAttendanceByReport', 'saveMonthReport', 'saveRawPunches', 'getRawPunches', 'getDayOverrides', 'setDayOverrides', 'getMonthData', 'setMonthData',
  'appendAudit', 'listAudit',
  'getCalculationsByReport', 'getCalculationsByMonth', 'replaceCalculationsForReport', 'getCalculationsForEmployee', 'listCalculationTotals',
  'listAdvances', 'getAdvancesByEmployeeMonth', 'createAdvance', 'deleteAdvance',
  'listFixRequests', 'createFixRequest', 'updateFixRequest',
]

/** JSON so'rov (sessiya cookie'si bilan); xato bo'lsa Error */
export async function lanCall(path, body, { fetchImpl = globalThis.fetch } = {}) {
  const res = await fetchImpl(path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-dimed': '1' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  let data = null
  try { data = await res.json() } catch (e) { /* bo'sh */ }
  if (res.status === 401 && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('dimed:lan-logout'))
  if (!res.ok || !data?.ok) throw new Error(data?.error || `Server xatosi (${res.status})`)
  return data.result
}

export function makeLanDb(call = lanCall) {
  const api = {}
  for (const fn of DB_FUNCTIONS) api[fn] = (...args) => call('/api/db', { fn, args })
  api.seedIfEmpty = () => {}
  api.registerDemoReportBuilder = () => {}
  api.resetDemoData = async () => { throw new Error('LAN rejimida mavjud emas') }
  return api
}

export const lanDb = makeLanDb()
