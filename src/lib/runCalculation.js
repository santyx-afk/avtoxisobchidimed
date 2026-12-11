// IVMS hisobotini qayta ishlash: parse -> ishchilarni moslashtirish -> hisoblash -> saqlash
import { parseIvmsHtml, normalizeName } from './ivmsParser'
import { calcEmployeeSalary } from './salaryCalc'
import { getShiftSchedule, listAdjustments, groupByEmployee } from './monthData'
import { dayText, sessionsText } from './dayEdit'
import { TERM_KEYS, SNAPSHOT_DEFAULTS, termsForMonth, hasPay } from './termsHistory'
import { IVMS_FORMAT, DAY_ISSUE, EXCUSE_LABEL, PUNCH_STATE } from './constants'
import { isMonthLocked, assertMonthUnlocked } from './monthLock'
import * as db from './db'

const pidOf = (v) => String(v ?? '').trim()

// Hisob paytidagi shartlar nusxasi (snapshot): keyinroq oylik yoki sozlama o'zgarsa ham
// o'tgan oy qayta hisoblanganda shu shartlar bilan qoladi
const SETTING_KEYS = [
  'late_penalty_per_min', 'grace_period_min', 'overtime_multiplier', 'weekend_multiplier', 'weekend_days', 'holidays',
  'min_shift_minutes', 'early_leave_penalty_per_min', 'excused_paid', 'extra_shift_rate', 'sutka_min_minutes',
]
const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj?.[k] !== undefined).map((k) => [k, obj[k]]))
// snapshot'da ism ham saqlanadi (xodim keyin butunlay o'chirilsa ham tarixda nomi qoladi)
export const employeeTerms = (employee) => ({ ...pick(employee, TERM_KEYS), ...(employee?.name ? { employee_name: employee.name } : {}) })
export const settingsTerms = (settings) => pick(settings, SETTING_KEYS)

/** Oy avanslarini bitta so'rov bilan olib, ishchi bo'yicha guruhlaydi: Map<employee_id, advances[]> */
export async function loadAdvancesByEmployee(month) {
  const map = new Map()
  for (const a of await db.listAdvances({ month })) {
    if (!map.has(a.employee_id)) map.set(a.employee_id, [])
    map.get(a.employee_id).push(a)
  }
  return map
}

/** Xom punch yozuvining saqlanadigan qismi (qayta juftlash va audit uchun) */
export const slimPunch = (r) => ({ personId: r.personId || '', name: r.name || '', date: r.date, time: r.time, state: r.state })

/** Xom (Приход/Уход) yozuvlar saqlanadi; Punch Report formatida — bo'sh ro'yxat (eski punchlar o'chadi) */
export async function storeRawPunches(month, records) {
  if (!records) return
  // Punch Report formatida eski xom punchlar tozalanadi — aks holda keyingi qayta hisob oyni eski punchlardan quradi
  const raw = records.some((r) => r?.state)
  try {
    await db.saveRawPunches(month, raw ? records.map(slimPunch) : [])
  } catch (e) {
    console.warn('Xom punchlar saqlanmadi:', e?.message) // hisobot saqlangan, faqat qayta juftlash imkoni yo'q
  }
}

const hasManual = (a) => (a.issues || []).some((i) => i.type === DAY_ISSUE.MANUAL)
const dayKey = (employeeId, date) => `${employeeId}|${date}`

/** attendance dagi «Qo'lda tuzatilgan» kunlar -> tuzatish qatorlari (tuzatishlar alohida saqlanmagan eski oylar uchun) */
export function legacyOverrides(attendance) {
  return (attendance || [])
    .filter((a) => Array.isArray(a.sessions) && hasManual(a))
    .map((a) => ({ employee_id: a.employee_id, date: a.date, sessions: a.sessions, orig: null, migrated: true }))
}

/**
 * Saqlangan tuzatishlar (null — hali saqlanmagan: attendance dan ko'chiriladi) ustiga yangi tuzatishlarni qo'shadi.
 * fixes: [{ employeeId, date, sessions, note?, remove? }]. Birinchi tuzatishda kunning asl holati (`orig`) saqlanadi —
 * tuzatish bekor qilinsa (`remove`) kun asl holiga qaytadi (xom punchlar bo'lmagan oyda ham).
 * @returns {{ list, restore: Map<key, {sessions, issues}|null>, changed: boolean }}
 */
export function mergeOverrides(stored, attendance, fixes, { actor = null, at = new Date().toISOString() } = {}) {
  let list = stored ?? legacyOverrides(attendance)
  let changed = stored == null && list.length > 0
  const restore = new Map()
  if (fixes?.length) {
    const attByKey = new Map((attendance || []).map((a) => [dayKey(a.employee_id, a.date), a]))
    const byKey = new Map(list.map((o) => [dayKey(o.employee_id, o.date), o]))
    for (const f of fixes) {
      const key = dayKey(f.employeeId, f.date)
      const prev = byKey.get(key)
      if (f.remove) {
        if (prev) {
          byKey.delete(key)
          restore.set(key, prev.orig ?? null)
        }
        continue
      }
      const a = attByKey.get(key)
      const orig = prev ? (prev.orig ?? null) : (a && Array.isArray(a.sessions) ? { sessions: a.sessions, issues: a.issues || [] } : null)
      byKey.set(key, {
        employee_id: f.employeeId, date: f.date, sessions: !f.excuse && Array.isArray(f.sessions) ? f.sessions : [],
        ...(f.excuse ? { excuse: f.excuse } : {}),
        ...(f.note ? { note: String(f.note).slice(0, 300) } : {}), orig, by: actor, at,
      })
    }
    list = [...byKey.values()]
    changed = true
  }
  return { list, restore, changed }
}

/** Tuzatish qatorlari -> Map<employee_id, [{date, sessions, note}]> (calcEmployeeSalary uchun) */
function groupOverrides(list) {
  const map = new Map()
  for (const o of list || []) {
    if (!map.has(o.employee_id)) map.set(o.employee_id, [])
    map.get(o.employee_id).push({ date: o.date, sessions: o.sessions || [], note: o.note, ...(o.excuse ? { excuse: o.excuse } : {}) })
  }
  return map
}

/**
 * Oy uchun saqlangan tuzatishlar; hali saqlanmagan bo'lsa — mavjud hisobot attendance idan ko'chirib saqlaydi.
 * Terminaldan / fayldan qayta olishda tuzatishlar yo'qolmasligi uchun (18-band).
 */
export async function loadDayOverrides(month) {
  const stored = await db.getDayOverrides(month)
  if (stored != null) return stored
  const report = await db.getReportByMonth(month)
  if (!report) return []
  const list = legacyOverrides(await db.getAttendanceByReport(report.id))
  if (list.length) await db.setDayOverrides(month, list)
  return list
}

/**
 * Mavjud oyni saqlangan attendance yozuvlaridan qayta hisoblaydi.
 * Oy uchun xom punchlar saqlangan bo'lsa, juftliklar ulardan qaytadan quriladi (yangi juftlash qoidalari
 * qo'llanadi); qo'lda tuzatilgan kunlar saqlanib qoladi.
 * useCurrent=false (masalan avans o'zgargach) — hisob paytidagi shartlar (snapshot) saqlanadi,
 * faqat avanslar yangilanadi. useCurrent=true («Qayta hisoblash» tugmasi) — ishchilarning
 * hozirgi oyligi/jadvali va hozirgi sozlamalar qo'llanadi.
 * dayOverrides — qo'lda tuzatilgan kunlar: [{ employeeId, date, sessions: [{in, out}] }] (xom format oylari).
 * Shartlar: useCurrent — o'sha oyda amalda bo'lgan shartlar (oylik o'zgarish tarixi, 34-band); aks holda snapshot,
 * snapshot'da yo'q maydon — xavfsiz standart (8-band), hozirgi kartochkadan emas.
 * @returns {false | { ok: true, warnings: string[] }} report topilib qayta hisoblandimi + ogohlantirishlar
 */
export async function recalculateMonth(month, { useCurrent = false, dayOverrides = null, actor = null } = {}) {
  if (await isMonthLocked(month)) return false // qulflangan oy — o'zgartirilmaydi
  const report = await db.getReportByMonth(month)
  if (!report) return false
  const [employees, currentSettings, attendance, existing, advancesByEmployee, rawPunches, storedOverrides, adjustments, schedule] = await Promise.all([
    db.listEmployees(),
    db.getSettings(),
    db.getAttendanceByReport(report.id),
    db.getCalculationsByReport(report.id),
    loadAdvancesByEmployee(month),
    db.getRawPunches ? db.getRawPunches(month).catch(() => null) : null,
    db.getDayOverrides(month),
    listAdjustments(month),
    getShiftSchedule(month),
  ])
  const adjByEmp = groupByEmployee(adjustments)

  // Qo'lda tuzatilgan kunlar alohida saqlanadi (day_overrides) va har qayta hisobda qayta qo'llanadi
  const { list: overrideList, restore, changed } = mergeOverrides(storedOverrides, attendance, dayOverrides, { actor })
  if (changed) await db.setDayOverrides(month, overrideList)
  const overridesByEmp = groupOverrides(overrideList)

  const fromRaw = Array.isArray(rawPunches) && rawPunches.some((r) => r?.state)
  // Saqlangan attendance allaqachon smena sanasiga bog'langan (tungi smena uchun muhim)
  const byEmp = new Map()
  if (fromRaw) {
    for (const [id, recs] of matchRecords(rawPunches, employees).byEmployee) byEmp.set(id, recs)
  } else for (const row of attendance) {
    // bekor qilingan tuzatish: kun asl holiga qaytadi (asli yo'q bo'lsa — qator olib tashlanadi)
    const key = dayKey(row.employee_id, row.date)
    if (restore.has(key) && !restore.get(key)) continue
    const a = restore.has(key) ? { ...row, ...restore.get(key) } : row
    if (!byEmp.has(a.employee_id)) byEmp.set(a.employee_id, [])
    byEmp.get(a.employee_id).push({
      date: a.date,
      dayOfWeek: a.day_of_week,
      firstIn: a.check_in,
      lastOut: a.check_out,
      anchored: true,
      // xom format: saqlangan juftliklar (null — eski Punch Report qatori)
      ...(Array.isArray(a.sessions) ? { sessions: a.sessions, issues: a.issues || [] } : {}),
    })
  }
  const sessionMode = fromRaw || !!dayOverrides?.length || attendance.some((a) => Array.isArray(a.sessions))
  const prevByEmp = new Map(existing.map((c) => [c.employee_id, c]))
  const useSnapshot = !useCurrent && report.settings_snapshot
  const settings = useSnapshot ? { ...currentSettings, ...report.settings_snapshot } : currentSettings

  const summaries = []
  const dayRows = []
  const noPay = [] // hisob paytida oyligi kiritilmagan (snapshot'da 0/bo'sh) xodimlar
  for (const employee of employees) {
    const prev = prevByEmp.get(employee.id)
    if (prev?.employee_snapshot && !hasPay(prev.employee_snapshot) && employee.calc_type !== 'hourly') noPay.push(employee.name)
    const overrides = overridesByEmp.get(employee.id) || null
    // Faylda yozuvi bor yoki avval hisoblangan (faylda yo'q, "kelmagan") ishchilar
    if (!byEmp.has(employee.id) && !prev && !overrides && !adjByEmp.has(employee.id)) continue
    const emp = !useCurrent && prev?.employee_snapshot
      ? { ...employee, ...SNAPSHOT_DEFAULTS, ...prev.employee_snapshot }
      : termsForMonth(employee, month)
    const { summary, days } = calcEmployeeSalary({
      employee: emp,
      records: byEmp.get(employee.id) || [],
      settings,
      advances: advancesByEmployee.get(employee.id) || [],
      month,
      dayOverrides: overrides,
      adjustments: adjByEmp.get(employee.id) || [],
      schedule: schedule[employee.id] || null,
    })
    // Nofaol ishchi: shu oyda ishlagan kuni bo'lmasa hisoblanmaydi (ishlagan bo'lsa — haqi saqlanadi)
    if (!employee.is_active && !(summary.work_days > 0)) continue
    dayRows.push(...days)
    summaries.push({ ...summary, employee_snapshot: employeeTerms(emp) })
  }
  // Butunlay o'chirilgan xodimlar: hisobi va kunlari o'zgarmasdan qoladi (tarix saqlanadi)
  const known = new Set(employees.map((e) => e.id))
  for (const c of existing) {
    if (known.has(c.employee_id)) continue
    const { id: _id, report_id: _rid, ...rest } = c
    summaries.push(rest)
    if (sessionMode) {
      dayRows.push(...attendance.filter((a) => a.employee_id === c.employee_id).map(({ id: _aid, report_id: _arid, ...a }) => a))
    }
  }
  // Snapshot yo'q (eski) hisobotga yoki yangi shartlar qo'llanganda — sozlamalar nusxasi yoziladi
  // Juftliklar rejimida kunlik qatorlar (kechikish/overtime) ham qayta yoziladi
  await db.replaceCalculationsForReport(
    report.id, summaries, useSnapshot ? null : settingsTerms(settings), sessionMode ? dayRows : null,
  )
  const warnings = []
  if (noPay.length) {
    const list = noPay.length > 6 ? `${noPay.slice(0, 6).join(', ')} va yana ${noPay.length - 6}` : noPay.join(', ')
    warnings.push(useCurrent
      ? `${noPay.length} ta xodimda hisob paytida oylik kiritilmagan edi (${list}) — endi amaldagi oylik qo'llandi, tekshiring.`
      : `${noPay.length} ta xodimda hisob paytida oylik kiritilmagan (${list}) — oylik 0 chiqdi. «Qayta hisoblash» tugmasini bosing.`)
  }
  return { ok: true, warnings }
}

/**
 * IVMS yozuvlarini ishchilarga moslaydi:
 * 1) IVMS ID (Идентификатор человека) bo'yicha — ishchida ivms_person_id bo'lsa;
 * 2) normallashtirilgan ism bo'yicha (registr/probel/apostrofga bog'liq emas) — faqat bir
 *    ma'noli bo'lsa. Bir xil ismli ikki ishchi yoki fayldagi bir xil ismli ikki odam (turli ID)
 *    hech kimga berilmaydi — aks holda ikki kishiga bir xil davomat va oylik yozilardi.
 * @returns {{ byEmployee: Map, unmatched: Array<{name, personId, records}>, ambiguousNames: string[], learnedPersonIds: Array<{id, ivms_person_id}> }}
 */
export function matchRecords(records, employees) {
  const buckets = new Map()
  for (const r of records) {
    const personId = pidOf(r.personId)
    const norm = normalizeName(r.name)
    const key = personId ? `id:${personId}` : `name:${norm}`
    if (!buckets.has(key)) buckets.set(key, { personId, norm, name: r.name, records: [] })
    buckets.get(key).records.push(r)
  }

  const byPid = new Map()
  const byName = new Map()
  for (const e of employees) {
    if (pidOf(e.ivms_person_id)) byPid.set(pidOf(e.ivms_person_id), e)
    const n = normalizeName(e.name)
    if (!byName.has(n)) byName.set(n, [])
    byName.get(n).push(e)
  }

  const byEmployee = new Map()
  const learnedPersonIds = []
  const assign = (e, b) => {
    byEmployee.set(e.id, b.records)
    if (b.personId && !pidOf(e.ivms_person_id)) learnedPersonIds.push({ id: e.id, ivms_person_id: b.personId })
  }

  // 1) IVMS ID bo'yicha
  const rest = []
  for (const b of buckets.values()) {
    const e = b.personId && byPid.get(b.personId)
    if (e) assign(e, b)
    else rest.push(b)
  }

  // 2) Ism bo'yicha — faqat bir ma'noli holatda
  const sameName = new Map()
  for (const b of rest) sameName.set(b.norm, (sameName.get(b.norm) || 0) + 1)
  const unmatched = []
  const ambiguousNames = []
  for (const b of rest) {
    // IVMS ID si boshqa bo'lgan ishchi bu odam emas
    const cands = (byName.get(b.norm) || []).filter(
      (e) => !byEmployee.has(e.id) && !(b.personId && pidOf(e.ivms_person_id)),
    )
    if (cands.length === 0) unmatched.push({ name: b.name, personId: b.personId, records: b.records })
    else if (cands.length === 1 && sameName.get(b.norm) === 1) assign(cands[0], b)
    else if (!ambiguousNames.includes(b.name)) ambiguousNames.push(b.name)
  }

  return { byEmployee, unmatched, ambiguousNames, learnedPersonIds }
}

/**
 * Parse qilingan yozuvlar asosida hisob-kitob (DB ga yozmasdan).
 * @param {{records: Array, month: string, employees: Array, settings: object, advancesByEmployee: Map}}
 */
export function computeReport({ records, month, employees, settings, advancesByEmployee = new Map(), dayOverrides = [], adjustments = [], schedule = {} }) {
  // Moslash barcha ishchilar bo'yicha (nofaol ishchi "tizimda yo'q" bo'lib chiqmasin).
  // Hisoblash — faollar va shu oyda ma'lumoti bor nofaollar (oy o'rtasida ketgan xodim haqi yo'qolmasin;
  // «Qayta hisoblash» bilan bir xil qoida: ishlagan kuni bo'lmasa chiqariladi)
  const { byEmployee, unmatched, ambiguousNames, learnedPersonIds } = matchRecords(records, employees)
  const overridesByEmp = groupOverrides(dayOverrides)
  const adjByEmp = groupByEmployee(adjustments)
  const activeEmployees = employees.filter((e) => e.is_active
    || byEmployee.has(e.id) || overridesByEmp.has(e.id) || adjByEmp.has(e.id))

  const results = []
  const allDays = []
  const allSummaries = []
  for (const card of activeEmployees) {
    const employee = termsForMonth(card, month) // o'sha oyda amalda bo'lgan shartlar
    const empRecords = byEmployee.get(employee.id) || []
    const advances = advancesByEmployee.get(employee.id) || []
    const { summary, days } = calcEmployeeSalary({
      employee, records: empRecords, settings, advances, month, dayOverrides: overridesByEmp.get(employee.id) || null,
      adjustments: adjByEmp.get(employee.id) || [], schedule: schedule[employee.id] || null,
    })
    if (!card.is_active && !(summary.work_days > 0)) continue
    results.push({ employee, summary, hasData: empRecords.length > 0 })
    allDays.push(...days)
    allSummaries.push({ ...summary, employee_snapshot: employeeTerms(employee) })
  }

  // Faylda bor, tizimda yo'q (dublikatsiz — birinchi ko'ringan ism)
  const unmatchedNames = unmatched.map((u) => u.name)
  const missingEmployees = results.filter((r) => !r.hasData).map((r) => r.employee.name)

  return { results, allDays, allSummaries, unmatchedNames, unmatched, ambiguousNames, learnedPersonIds, missingEmployees }
}

/** Ism bo'yicha bir ma'noli moslangan ishchilarga IVMS ID ni saqlaydi (keyingi oylarda ID bo'yicha moslanadi) */
export async function rememberPersonIds(learned) {
  if (!learned?.length) return
  try {
    await db.updateEmployeesBulk(learned.map(({ id, ivms_person_id }) => ({ id, patch: { ivms_person_id } })))
  } catch (e) {
    // eski sxema (ivms_person_id ustuni yo'q) — moslash ism bo'yicha davom etadi
    console.warn('IVMS ID saqlanmadi:', e?.message)
  }
}

/** Foydalanuvchiga ko'rsatiladigan ogohlantirishlar */
export function reportWarnings(parsed, computed) {
  const warnings = []
  const other = Object.entries(parsed?.meta?.monthCounts || {}).filter(([m]) => m !== parsed.month)
  if (other.length) {
    const list = other.map(([m, n]) => `${m}: ${n} ta`).join(', ')
    warnings.push(`Faylda boshqa oy yozuvlari ham bor (${list}) — faqat ${parsed.month} hisoblandi.`)
  }
  if (parsed?.format === IVMS_FORMAT.RAW_RECORDS) {
    if (parsed.meta.unknownStates > 0) warnings.push(`${parsed.meta.unknownStates} ta punchning holati tanilmadi — «Нет» deb olindi.`)
  }
  if (parsed?.meta?.skipped > 0) {
    warnings.push(`Faylda ${parsed.meta.skipped} ta tanilmagan qator o'tkazib yuborildi (begona matn yoki buzilgan qator) — natijani tekshiring.`)
  }
  if (computed?.ambiguousNames?.length) {
    warnings.push(`Bir xil ismlilarni ajratib bo'lmadi: ${computed.ambiguousNames.join(', ')} — "Ishchilar" sahifasida ularga IVMS ID kiriting.`)
  }
  return warnings
}

/**
 * Hisoblangan natijalarni DB ga saqlaydi: oyiga bitta report, bitta tranzaksiyada.
 * rawRecords — fayldagi xom punchlar (Приход/Уход formatida): qayta juftlash uchun alohida saqlanadi.
 */
export async function saveReport({ month, fileName, source, allDays, allSummaries, settings, rawRecords = null }) {
  await assertMonthUnlocked(month)
  await storeRawPunches(month, rawRecords)
  return db.saveMonthReport({
    month,
    file_name: fileName,
    source,
    attendance: allDays,
    calculations: allSummaries,
    settings_snapshot: settings ? settingsTerms(settings) : null,
  })
}

/**
 * IVMS HTML faylini to'liq qayta ishlaydi va saqlaydi.
 * @returns natija + ogohlantirishlar
 */
export async function processIvmsFile({ html, fileName, source = 'manual', expectedMonth = null }) {
  const parsed = parseIvmsHtml(html)
  if (!parsed.month) {
    throw new Error("Fayldan oy (sana) aniqlanmadi. IVMS 'Punch Report' yoki 'Отчет об исходных записях' formatini tekshiring.")
  }
  if (parsed.records.length === 0) {
    throw new Error("Faylda hech qanday yozuv topilmadi. Format noto'g'ri bo'lishi mumkin.")
  }
  // Agent fayli faqat «Нет» punchlardan iborat bo'lsa (Приход/Уход tugmalari ishlatilmagan oy) — hamma kun
  // «kelmagan» bo'lardi va saytdagi to'g'ri hisobot ustidan yozilardi. Qo'lda yuklashga ruxsat (ogohlantirish bilan)
  if ((source === 'agent' || source === 'isapi') && parsed.format === IVMS_FORMAT.RAW_RECORDS && !parsed.meta.statefulDates?.length) {
    throw new Error(`${parsed.month} fayli faqat «Нет» punchlardan iborat (Приход/Уход yo'q) — o'tkazib yuborildi, oy ustidan yozilmadi.`)
  }
  // Agent fayli: papka oyi va fayl ichidagi oy bir xil bo'lishi kerak (boshqa oy ustidan yozilmasin)
  if (expectedMonth && parsed.month !== expectedMonth) {
    throw new Error(`Fayl ${expectedMonth} papkasida, lekin ichidagi ma'lumot ${parsed.month} oyiga tegishli — o'tkazib yuborildi.`)
  }
  await assertMonthUnlocked(parsed.month)
  // Avtomatik olish (terminal/agent): avval saqlangan Приход/Уход kunlari yangi ma'lumotda yo'qolgan bo'lsa
  // (terminal xotirasi tozalangan, hodisalar to'liq kelmagan) — to'g'ri oy ustidan yozilmaydi
  if ((source === 'agent' || source === 'isapi') && parsed.format === IVMS_FORMAT.RAW_RECORDS && db.getRawPunches) {
    const stored = await db.getRawPunches(parsed.month).catch(() => null)
    const fresh = new Set(parsed.meta.statefulDates || [])
    const lost = [...new Set((stored || []).filter((r) => r?.state && r.state !== PUNCH_STATE.NONE).map((r) => r.date))]
      .filter((d) => d?.startsWith(`${parsed.month}-`) && !fresh.has(d)).sort()
    if (lost.length) {
      throw new Error(`${parsed.month}: avval saqlangan ${lost.length} kunning Приход/Уход yozuvlari yangi ma'lumotda yo'q (${lost.slice(0, 5).join(', ')}${lost.length > 5 ? '…' : ''}) — oy ustidan yozilmadi. Terminalni tekshiring yoki faylni qo'lda yuklang.`)
    }
  }

  const [employees, settings, advancesByEmployee, dayOverrides, adjustments, schedule] = await Promise.all([
    db.listEmployees(),
    db.getSettings(),
    loadAdvancesByEmployee(parsed.month),
    loadDayOverrides(parsed.month), // qo'lda tuzatishlar qayta olishda ham qayta qo'llanadi
    listAdjustments(parsed.month),
    getShiftSchedule(parsed.month),
  ])

  const computed = computeReport({
    records: parsed.records,
    month: parsed.month,
    employees,
    settings,
    advancesByEmployee,
    dayOverrides,
    adjustments,
    schedule,
  })

  const report = await saveReport({
    month: parsed.month,
    fileName,
    source,
    allDays: computed.allDays,
    allSummaries: computed.allSummaries,
    settings,
    rawRecords: parsed.records,
  })
  await rememberPersonIds(computed.learnedPersonIds)

  const warnings = reportWarnings(parsed, computed)
  if (dayOverrides.length) warnings.push(`${dayOverrides.length} ta qo'lda tuzatilgan kun qayta qo'llandi.`)
  return { report, month: parsed.month, parsed, warnings, reappliedOverrides: dayOverrides.length, ...computed }
}

/**
 * Kunlarni qo'lda tuzatish (bitta yoki bir nechta): tuzatishlar day_overrides ga yoziladi, oy qayta hisoblanadi,
 * audit logga kim / qachon / nima (oldin → keyin) yoziladi.
 * fixes: [{ employeeId, employeeName?, date, sessions, note?, remove? }]
 */
export async function saveDayFixes(month, fixes, { actor = null } = {}) {
  if (!fixes?.length) return false
  await assertMonthUnlocked(month)
  const report = await db.getReportByMonth(month)
  if (!report) throw new Error(`${month} oyi uchun hisobot topilmadi`)
  const attendance = await db.getAttendanceByReport(report.id)
  const before = new Map(attendance.map((a) => [dayKey(a.employee_id, a.date), a]))
  const at = new Date().toISOString()
  const entries = fixes.map((f) => ({
    at, by: actor, action: f.remove ? 'day_fix_remove' : 'day_fix', month,
    employee_id: f.employeeId, employee_name: f.employeeName || null, date: f.date,
    before: before.has(dayKey(f.employeeId, f.date)) ? dayText(before.get(dayKey(f.employeeId, f.date))) : '—',
    after: f.remove ? 'tuzatish bekor qilindi' : f.excuse ? `sababli: ${EXCUSE_LABEL[f.excuse] || f.excuse}` : (sessionsText(f.sessions) || 'kelmagan'),
    ...(f.note ? { note: String(f.note).slice(0, 300) } : {}),
  }))
  await recalculateMonth(month, { dayOverrides: fixes, actor })
  await db.appendAudit(entries)
  return true
}
