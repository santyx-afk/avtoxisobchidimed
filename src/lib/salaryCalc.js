// Oylik hisoblash dvigateli.
//
// Har bir ishchi uchun IVMS kunlik yozuvlari, sozlamalar va avanslar asosida
// oylikni hisoblaydi. Eng muhimi — belgilangan va hisoblangan oylik o'rtasidagi
// FARQ SABABLARINI batafsil yozadi (notes).
import {
  timeToMinutes, weekdayOfDate, daysInMonth, formatSom, formatDateShort, minutesToHours,
  minutesToClock, addDays, WEEKDAY_SHORT_UZ,
} from './format'
import { PUNCH_STATE, DAY_ISSUE, EXCUSE_LABEL, DEFAULT_EXCUSED_PAID } from './constants'

const round = (n) => Math.round(Number(n) || 0)
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100

/** Override qiymati bo'lsa uni, aks holda global sozlamani qaytaradi */
function numOr(value, fallback) {
  if (value === null || value === undefined || value === '') return Number(fallback) || 0
  const n = Number(value)
  return Number.isNaN(n) ? Number(fallback) || 0 : n
}

/**
 * Ishchining dam olish (ishlamaydigan) hafta kunlarini aniqlaydi.
 * employee.work_days berilgan bo'lsa — undan tashqari kunlar dam olish;
 * aks holda global settings.weekend_days ishlatiladi.
 */
export function employeeRestDays(employee, settings) {
  const wd = employee.work_days
  if (Array.isArray(wd) && wd.length > 0) {
    return [0, 1, 2, 3, 4, 5, 6].filter((d) => !wd.includes(d))
  }
  return settings.weekend_days || [0]
}

/** Oydagi ish kunlari sonini hisoblaydi (dam olish kunlaridan tashqari) */
export function expectedWorkDays(month, weekendDays = [0]) {
  const total = daysInMonth(month)
  let count = 0
  for (let d = 1; d <= total; d++) {
    const dateStr = `${month}-${String(d).padStart(2, '0')}`
    if (!weekendDays.includes(weekdayOfDate(dateStr))) count++
  }
  return count
}

/**
 * IVMS yozuvlarini smenalarga aylantiradi: [{ date, dayOfWeek, inMin, outMin }].
 * inMin/outMin — smena sanasining 00:00 idan daqiqalar (outMin 1440 dan oshishi mumkin);
 * outMin = null — faqat bitta punch. Bir sanadagi bir nechta qator birlashtiriladi.
 *
 * Tungi smena (masalan 22:00–06:00): IVMS "birinchi/oxirgi kirish" hisoboti kalendar
 * kuni bo'yicha, shuning uchun bir qatorda "kechagi smenadan chiqish (06:00) + bugungi
 * smenaga kirish (22:00)" turadi. Punchlar smena boshlangan sanaga qayta taqsimlanadi:
 * smena tugashi va boshlanishi o'rtasidan (22:00–06:00 uchun 14:00) keyingi punch —
 * shu kungi smena, oldingisi — kechagi smena. `anchored` yozuvlar (saqlangan attendance)
 * allaqachon smena sanasiga bog'langan.
 */
export function buildShifts(records, { workStart, workEnd }) {
  const night = workEnd < workStart
  const mid = (workStart + workEnd) / 2
  const byDate = new Map()
  const shiftOf = (date, dayOfWeek) => {
    if (!byDate.has(date)) byDate.set(date, { date, dayOfWeek: '', punches: [] })
    const s = byDate.get(date)
    if (dayOfWeek && !s.dayOfWeek) s.dayOfWeek = dayOfWeek
    return s
  }

  for (const r of records) {
    if (!r?.date) continue
    const tin = timeToMinutes(r.firstIn)
    const tout = timeToMinutes(r.lastOut)
    const own = shiftOf(r.date, r.dayOfWeek) // kelmagan kun ham smena sanasi sifatida qoladi
    const times = [tin, tout !== tin ? tout : null].filter((t) => t != null)
    // bitta qatorda chiqish < kirish — chiqish keyingi kalendar kunida (yarim tundan o'tgan)
    const nextDay = (t) => tin != null && t < tin

    for (const t of times) {
      if (!night) own.punches.push(nextDay(t) ? t + 1440 : t)
      else if (r.anchored) own.punches.push(t >= mid ? t : t + 1440)
      else {
        const date = nextDay(t) ? addDays(r.date, 1) : r.date
        if (t >= mid) shiftOf(date).punches.push(t)
        else shiftOf(addDays(date, -1)).punches.push(t + 1440)
      }
    }
  }

  return [...byDate.values()]
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((s) => {
      const p = [...new Set(s.punches)].sort((a, b) => a - b)
      return {
        date: s.date,
        dayOfWeek: s.dayOfWeek,
        inMin: p.length ? p[0] : null,
        outMin: p.length > 1 ? p[p.length - 1] : null,
      }
    })
}

// ---------------------------------------------------------------------------
// Xom punchlardan (Приход / Уход) juftliklar qurish
// ---------------------------------------------------------------------------
const SPLIT_GAP = 8 * 3600 // oxirgi Уход'dan shuncha vaqt o'tib kelgan Приход — yangi smena (soniya)
const MIN_MAX_SESSION = 16 * 60 // juftlik shundan uzun bo'lmaydi (yoki jadval + 4 soat)
const DUTY_MAX_SESSION = 30 * 60 // sutkalik smena: 24 soat + 6 soat zaxira
const FREE_MAX_SESSION = 26 * 60 // ikki xil smena (jadvalsiz): juftlik 26 soatgacha (24 soatlik smena + zaxira)
const MISPRESS_OUT = 4 * 3600 // ochiq smenada Приход'dan shuncha (soniya) keyin kelgan Приход — chiqish (xato tugma)
const DUP_WINDOW = 60 // bir xil holatdagi shu oraliqdagi (soniya) punchlar — bitta bosish
export const DEFAULT_MIN_SHIFT = 60 // standart minimal smena (daqiqa): undan qisqa kun hisoblanmaydi
const NIGHT_MORNING_END = 10 * 60 // tungi smena: ertalabki 10:00 gacha bo'lgan punchlar oldingi kun smenasiga tegishli (faqat «Нет» ko'rsatish uchun)
export const DEFAULT_SUTKA_MIN = 20 * 60 // smenali xodimda kunlik ishlangan vaqt shundan (daqiqa) kam bo'lmasa — sutka (= 2 smena)
const DAY_SHIFT_FROM = 6 * 60 // smena o'rtasi 06:00–18:00 oralig'ida — kunduzgi, aks holda tungi
const DAY_SHIFT_TO = 18 * 60

/**
 * Smena turi (smenali xodimlar uchun), punch vaqtlaridan avtomatik:
 *  - ishlangan vaqt ≥ sutkaMin (standart 20 soat) — 'sutka' (2 smena);
 *  - aks holda smena o'rtasi 06:00–18:00 da — 'day', boshqa vaqtda — 'night'.
 */
export function classifyShift(inMin, outMin, worked, sutkaMin = DEFAULT_SUTKA_MIN) {
  if (inMin == null) return null
  if (worked >= sutkaMin) return 'sutka'
  const end = outMin != null ? outMin : inMin
  const mid = (((inMin + end) / 2) % 1440 + 1440) % 1440
  return mid >= DAY_SHIFT_FROM && mid < DAY_SHIFT_TO ? 'day' : 'night'
}
/** Smena turining qiymati smenalarda: sutka = 2 smena */
export const SHIFT_VALUE = { day: 1, night: 1, sutka: 2 }
export const SHIFT_TYPE_LABEL = { day: 'kunduzgi', night: 'tungi', sutka: 'sutka' }

const dayNumber = (date) => {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86400000
}

/** Ishchi jadvali bo'yicha juftlikning eng uzun ruxsat etilgan davomiyligi (daqiqa) */
export function maxSessionMinutes(workStart, workEnd) {
  const span = (workEnd > workStart ? workEnd : workEnd + 1440) - workStart
  return Math.max(MIN_MAX_SESSION, span + 240)
}

/**
 * Xom punchlarni ({date, time, state}) smenalarga aylantiradi:
 * [{ date, dayOfWeek, sessions: [{in, out}], issues: [{type, at}], inMin, outMin }].
 * in/out — smena sanasining 00:00 idan daqiqalar (out 1440 dan oshishi mumkin).
 *
 * Faqat Приход/Уход: smena boshlanishi — birinchi Приход, tugashi — oxirgi Уход
 * (orada bir necha Приход/Уход bo'lsa ham bitta smena; tanaffus/tushlik ayrilmaydi).
 *  - «Нет» va tanaffus punchlari hisobga olinmaydi;
 *  - smena sanasi — birinchi Приход sanasi (Уход ertasi kuni bo'lsa ham);
 *  - oxirgi Уход'dan keyin SPLIT_GAP dan uzoq Приход — yangi smena; smena boshidan `cap` dan uzoq
 *    punch eski smenaga tegishli emas;
 *  - Уход bosilmagan smena (Уход umuman yo'q) hisoblanmaydi, Приход'siz Уход hisoblanmaydi — `issues` ga yoziladi;
 *  - ochiq smenada (Уход hali yo'q) Приход'dan ≥4 soat keyin kelgan Приход — chiqish (xato tugma), `cap` ichida;
 *  - bir xil holatdagi 60 soniya ichidagi punchlar — bitta bosish (takror);
 *  - tungi jadvalli ishchida "o'rta nuqta"dan oldingi Приход oldingi kun smenasiga tegishli.
 */
export function buildShiftsFromPunches(punches, { workStart, workEnd, duty24 = false, free = false }) {
  // free: jadvalsiz (ikki xil smena) — faqat Приход/Уход; juftlik har doim Приход sanasiga tegishli
  const night = !free && workEnd < workStart
  const mid = (workStart + workEnd) / 2
  const cap = (free ? FREE_MAX_SESSION : duty24 ? DUTY_MAX_SESSION : maxSessionMinutes(workStart, workEnd)) * 60

  // Kun guruhi: kunduzgi — kalendar sana; tungi jadvalda ertalabki 10:00 gacha — oldingi kun smenasi
  // Punchlar vaqt bo'yicha; takror (bir xil holat, 60 soniya ichida) — bitta bosish, birinchisi qoladi
  const all = []
  for (const p of punches) {
    if (!p?.date) continue
    const min = timeToMinutes(p.time)
    if (min == null) continue
    const sec = dayNumber(p.date) * 86400 + min * 60 + (parseInt(String(p.time).split(':')[2], 10) || 0)
    all.push({ sec, state: p.state || PUNCH_STATE.NONE, date: p.date, min })
  }
  all.sort((a, b) => a.sec - b.sec)
  const lastKept = {}
  const uniq = all.filter((it) => {
    const prev = lastKept[it.state]
    if (prev != null && it.sec - prev <= DUP_WINDOW) return false
    lastKept[it.state] = it.sec
    return true
  })

  // Kun guruhi: kunduzgi — kalendar sana; tungi jadvalda ertalabki 10:00 gacha — oldingi kun smenasi
  const groups = new Map() // sana -> { stateful, none: [daqiqalar (guruh sanasi 00:00 dan)] }
  const items = []
  for (const it of uniq) {
    const stateful = it.state === PUNCH_STATE.IN || it.state === PUNCH_STATE.OUT // tanaffus punchlari «Нет» kabi
    const early = night && it.min < NIGHT_MORNING_END
    const gDate = early ? addDays(it.date, -1) : it.date
    if (!groups.has(gDate)) groups.set(gDate, { stateful: false, none: [] })
    const g = groups.get(gDate)
    if (stateful) {
      g.stateful = true
      items.push(it)
    } else g.none.push(it.min + (early ? 1440 : 0))
  }

  const shifts = new Map()
  const shiftOf = (date) => {
    if (!shifts.has(date)) {
      shifts.set(date, { date, dayOfWeek: WEEKDAY_SHORT_UZ[weekdayOfDate(date)], sessions: [], issues: [] })
    }
    return shifts.get(date)
  }
  // punkt qaysi smena sanasiga tegishli
  const anchorOf = (it) => (night && it.min < mid ? addDays(it.date, -1) : it.date)
  const minutesOn = (date, sec) => Math.floor((sec - dayNumber(date) * 86400) / 60)
  const issue = (date, type, sec) => shiftOf(date).issues.push({ type, at: minutesOn(date, sec) })

  // Smenani yopadi: birinchi Приход → oxirgi Уход (Уход bo'lmasa — yopilmagan)
  let cur = null // { sec, date, lastOut }
  const finish = () => {
    if (!cur) return
    if (cur.lastOut == null) issue(cur.date, DAY_ISSUE.UNCLOSED_IN, cur.sec)
    else {
      const a = minutesOn(cur.date, cur.sec)
      const b = minutesOn(cur.date, cur.lastOut)
      if (b > a) shiftOf(cur.date).sessions.push({ in: a, out: b })
      else issue(cur.date, DAY_ISSUE.SHORT, cur.sec)
    }
    cur = null
  }

  items.forEach((it, idx) => {
    if (cur && it.sec - cur.sec > cap) finish() // juda uzoq — eski smenaga tegishli emas
    if (it.state === PUNCH_STATE.IN) {
      // ochiq smenada ≥4 soatdan keyingi Приход — chiqishda xato tugma bosilgan: chiqish deb olinadi.
      // Lekin shu Приход'dan keyin Уход kelsa (cap ichida) — bu yangi smenaning boshlanishi: eski smena
      // Уход'siz (hisoblanmaydi), yangisi o'z Уход'i bilan yopiladi. Уход darrov (1 soat ichida) kelsa —
      // yangi smena emas, xato tugma tuzatilgan (Приход 18:01:47 → Уход 18:01:52)
      if (cur && cur.lastOut == null && it.sec - cur.sec >= MISPRESS_OUT) {
        const next = items[idx + 1]
        const gap = next && next.state === PUNCH_STATE.OUT ? next.sec - it.sec : 0
        const startsNew = gap >= DEFAULT_MIN_SHIFT * 60 && gap <= cap
        if (!startsNew) { cur.lastOut = it.sec; return }
        finish()
      }
      if (cur && cur.lastOut != null && it.sec - cur.lastOut > SPLIT_GAP) finish() // yangi smena
      if (!cur) cur = { sec: it.sec, date: anchorOf(it), lastOut: null }
    } else if (cur) cur.lastOut = it.sec
    else issue(anchorOf(it), DAY_ISSUE.ORPHAN_OUT, it.sec)
  })
  finish()

  // Faqat «Нет» punch bo'lgan kunlar: shu kundagi birinchi va oxirgi punch ko'rsatiladi
  for (const [date, g] of groups) {
    if (g.stateful) continue
    const s = shiftOf(date)
    if (!s.sessions.length && !s.issues.length) {
      s.issues.push({ type: DAY_ISSUE.ONLY_NONE, at: Math.min(...g.none), last: Math.max(...g.none), count: g.none.length })
    }
  }

  return finalizeShifts([...shifts.values()])
}

/** Saqlangan kunlik qatorlar (sessions/issues) -> smenalar */
export function shiftsFromSessions(rows) {
  return finalizeShifts(rows.filter((r) => r?.date).map((r) => ({
    date: r.date,
    dayOfWeek: r.dayOfWeek || WEEKDAY_SHORT_UZ[weekdayOfDate(r.date)],
    sessions: Array.isArray(r.sessions) ? r.sessions : [],
    issues: Array.isArray(r.issues) ? r.issues : [],
  })))
}

function finalizeShifts(list) {
  return list
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((s) => {
      const sessions = [...s.sessions].sort((a, b) => a.in - b.in)
      return {
        ...s,
        sessions,
        inMin: sessions.length ? sessions[0].in : null,
        outMin: sessions.length ? sessions[sessions.length - 1].out : null,
      }
    })
}

/**
 * Yozuvlar turi: xom punchlar | saqlangan juftliklar | kunlik (Punch Report).
 * Yozuv yo'q — 'sessions' (bo'sh): sutkalik / ikki xil smena sozlamasi yozuvsiz ham qo'llanadi.
 */
export function recordKind(records) {
  if (records.some((r) => r?.state)) return 'punches'
  if (!records.length || records.some((r) => Array.isArray(r?.sessions))) return 'sessions'
  return 'legacy'
}

/**
 * Minimal smena: juftliklar yig'indisi `minShift` daqiqadan qisqa kun hisoblanmaydi (izoh qoladi).
 * Qo'lda tuzatilgan kunga tegilmaydi.
 */
function enforceMinShift(s, minShift) {
  if (!s.sessions || s.inMin == null || minShift <= 0) return s
  if (s.issues.some((i) => i.type === DAY_ISSUE.MANUAL)) return s
  const worked = s.sessions.reduce((sum, x) => sum + (x.out - x.in), 0)
  if (worked >= minShift) return s
  return {
    ...s, sessions: [], inMin: null, outMin: null,
    issues: [...s.issues, { type: DAY_ISSUE.SHORT, at: s.inMin, last: s.outMin, minutes: worked }],
  }
}

/** Qo'lda tuzatilgan kunlar ({date, sessions}) shu kun smenasini almashtiradi */
function applyDayOverrides(shifts, overrides) {
  if (!overrides?.length) return shifts
  const byDate = new Map(overrides.map((o) => [o.date, o]))
  const kept = shifts.filter((s) => !byDate.has(s.date))
  const added = [...byDate.values()].map((o) => ({
    date: o.date,
    dayOfWeek: WEEKDAY_SHORT_UZ[weekdayOfDate(o.date)],
    // sababli kun (ta'til / kasallik / ruxsat, 32-band): juftliksiz, «kelmagan» emas
    sessions: !o.excuse && Array.isArray(o.sessions) ? o.sessions : [],
    issues: [{ type: DAY_ISSUE.MANUAL, at: null, ...(o.note ? { note: o.note } : {}) }],
    ...(o.excuse ? { excuse: o.excuse } : {}),
  }))
  return finalizeShifts([...kept, ...added])
}

/** Kunlik qatorlardagi izohlar soni (UI ogohlantirishlari uchun) */
export function summarizeDayIssues(days) {
  const c = { unclosed: 0, orphanOut: 0, orphanBreak: 0, onlyNone: 0, short: 0 }
  for (const d of days || []) {
    for (const i of d.issues || []) {
      if (i.type === DAY_ISSUE.UNCLOSED_IN) c.unclosed++
      else if (i.type === DAY_ISSUE.ORPHAN_OUT) c.orphanOut++
      else if (i.type === DAY_ISSUE.ORPHAN_BREAK) c.orphanBreak++
      else if (i.type === DAY_ISSUE.ONLY_NONE) c.onlyNone++
      else if (i.type === DAY_ISSUE.SHORT) c.short++
    }
  }
  return c
}

const clock = (min) => minutesToClock(min).slice(0, 5)
function listPoints(items, max = 8) {
  const shown = items.slice(0, max).join(', ')
  return items.length > max ? `${shown} … (+${items.length - max})` : shown
}

/**
 * Bitta ishchi uchun oylikni hisoblaydi.
 * @returns {{ summary: object, days: Array }}
 */
const fmtUnits = (n) => String(Math.round(n * 10) / 10)

// 11.12.2026 patchi (1.1.2 ustiga) stavkalarni shu nomlarda saqlagan — ma'lumot ko'chirilmaydi, faqat o'qiladi
const LEGACY_RATE_KEY = { shift_rate_night: 'night_rate', shift_rate_sutka: 'duty_rate' }
const isBlank = (v) => v === null || v === undefined || v === ''

/** Xodim kartasidagi smena stavkasi (0 — kiritilmagan). Bo'sh bo'lsa — eski patch maydoni; aniq 0 — tozalangan */
export function shiftRateOf(e, key) {
  const v = Number(isBlank(e?.[key]) ? e?.[LEGACY_RATE_KEY[key]] : e[key])
  return v > 0 ? v : 0
}

/** Stavka tozalanganda yoziladigan qiymat: eski patch maydoni turgan bo'lsa 0 (aks holda eski qiymat qaytib chiqardi) */
export const clearedShiftRate = (e, key) => (Number(e?.[LEGACY_RATE_KEY[key]]) > 0 ? 0 : null)

/** Xodimda smena turi bo'yicha narx kiritilganmi */
export const hasShiftRates = (e) => ['shift_rate_day', 'shift_rate_night', 'shift_rate_sutka'].some((k) => shiftRateOf(e, k) > 0)

/**
 * Kunbay xodimning smena narxlari: kunduzgi — daily_rate; tungi kiritilmasa — kunduzgi; sutka kiritilmasa — kunduzgi + tungi.
 */
export function shiftRatesOf(e) {
  const day = shiftRateOf(e, 'shift_rate_day') || Number(e?.daily_rate) || 0
  const night = shiftRateOf(e, 'shift_rate_night') || day
  const sutka = shiftRateOf(e, 'shift_rate_sutka') || day + night
  return { day, night, sutka }
}

/** Mahalliy (kompyuter vaqti bo'yicha) bugungi sana — YYYY-MM-DD */
export function localToday(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

/**
 * today — bugungi sana (YYYY-MM-DD; testlar uchun). Joriy oyda bugundan keyingi kunlar (va kirishsiz bugun)
 * «hali kelmagan» — na kelmagan, na ishlagan: jarima ham, kelgan kun ham emas. O'tgan oylar to'liq hisoblanadi.
 */
export function calcEmployeeSalary({ employee, records = [], settings, advances = [], month, dayOverrides = null, adjustments = [], schedule = null, today = null }) {
  // Har bir ishchi uchun: work_days va override sozlamalar bo'lsa ular,
  // aks holda global sozlamalar ishlatiladi.
  // dayOverrides — qo'lda tuzatilgan kunlar [{date, sessions, excuse?}] (xom/juftlik rejimi): shu kun smenasini almashtiradi;
  //   excuse ('vacation'|'sick'|'leave') — sababli kun (32): «kelmagan» emas, pullik/pulsiz — settings.excused_paid
  // adjustments — oy uchun qo'lda bonus/ushlanma [{kind:'bonus'|'deduction', amount, reason}] (33)
  // schedule — smena grafigi (31): navbatchilik kunlari ['YYYY-MM-DD'] — smenali xodimda kutilgan smena shundan
  const kind = recordKind(records)
  // Sutkalik smena (24 soat): faqat xom punchlar/juftliklar rejimida; dam olish kuni, overtime va kelmagan kun jarimasi yo'q
  const duty = !!employee.duty_24h && kind !== 'legacy'
  // Ikki xil smena (kunduzi/kechasi): jadval yo'q, faqat Приход/Уход; kechikish va overtime yo'q
  const free = !duty && !!employee.two_shifts && kind !== 'legacy'
  const shiftBased = duty || free // smena soni bo'yicha hisob: dam olish kuni, kelmagan kun jarimasi yo'q
  // Kunbay: har ishlangan kun (dam olish kuni ham) smena turi stavkasida; overtime va dam olish kuni puli yo'q
  const isDaily = employee.calc_type === 'daily'
  const weekendDays = employeeRestDays(employee, settings)
  const grace = numOr(employee.grace_period_min, settings.grace_period_min)
  const penaltyPerMin = numOr(employee.late_penalty_per_min, settings.late_penalty_per_min)
  const earlyPenaltyPerMin = numOr(settings.early_leave_penalty_per_min, 0) // erta ketish jarimasi (35), standart 0
  const excusedPaid = { ...DEFAULT_EXCUSED_PAID, ...(settings.excused_paid || {}) }
  const otMult = numOr(employee.overtime_multiplier, settings.overtime_multiplier) || 1
  const weMult = numOr(employee.weekend_multiplier, settings.weekend_multiplier) || 1

  const workStart = timeToMinutes(employee.work_start) ?? 480
  const workEnd = duty ? workStart : (timeToMinutes(employee.work_end) ?? 1020) // sutkalik: tugash = boshlanish + 24 soat
  const lunchMinutes = Number(employee.lunch_minutes ?? 60) || 0
  // Xom punchlar/juftliklar rejimida ishlangan vaqtdan tushlik ayrilmaydi (haqiqiy ishlangan vaqt hisoblanadi)
  const lunch = kind === 'legacy' ? lunchMinutes : 0
  // Tungi smena: tugash boshlanishdan kichik bo'lsa (masalan 22:00-06:00) — keyingi kunga o'tadi
  const workEndAdj = workEnd > workStart ? workEnd : workEnd + 1440
  // Overtime chegarasi — ishlangan vaqt bilan bir xil asosda (juftliklarda tushliksiz)
  const scheduledMinutes = Math.max(0, workEndAdj - workStart - lunch)
  // Soatlik stavka (overtime/dam olish kuni) uchun jadval soatlari — har doim tushlik ayrilgan
  const scheduledHours = Math.max(0, workEndAdj - workStart - lunchMinutes) / 60
  const minShift = Math.max(0, numOr(settings.min_shift_minutes, DEFAULT_MIN_SHIFT))

  // Bayram kunlari — jarima qilinmaydi (haq to'lanadi), dam kuni kabi ishlanadi
  const holidaySet = new Set(settings.holidays || [])
  const isRestDay = (dateStr) => !shiftBased && (weekendDays.includes(weekdayOfDate(dateStr)) || holidaySet.has(dateStr))

  // Smenalar — faqat shu oy (fayldagi boshqa oy yozuvlari hisobga olinmaydi)
  const allShifts = kind === 'punches'
    ? buildShiftsFromPunches(records, { workStart, workEnd, duty24: duty, free })
    : kind === 'sessions' ? shiftsFromSessions(records) : buildShifts(records, { workStart, workEnd })
  const shifts = applyDayOverrides(allShifts, dayOverrides)
    .filter((s) => s.date.startsWith(`${month}-`))
    .map((s) => enforceMinShift(s, minShift))
    // Punch Report: faqat bitta punch (kirish yoki chiqish yo'q) — kun hisoblanmaydi (xom rejimdagi Уход'siz kun kabi)
    .map((s) => (!s.sessions && s.inMin != null && s.outMin == null ? { ...s, inMin: null, single: s.inMin } : s))

  // --- Kelmagan kunlar (kalendar bo'yicha, ish kunlari) ---
  const shiftByDate = new Map(shifts.map((s) => [s.date, s]))
  const totalDays = daysInMonth(month)
  let workingDaysPresent = 0
  const absentDates = []
  // sababli kunlar (32): kelmagan emas; pullik bo'lsa ishlagan kun kabi to'lanadi
  const excusedDates = shifts.filter((s) => s.excuse && s.inMin == null && !isRestDay(s.date))
  const excusedSet = new Set(excusedDates.map((s) => s.date))
  const paidExcused = excusedDates.filter((s) => excusedPaid[s.excuse]).length
  // smena grafigi (31): faqat smenali xodimlarda; grafikda bor, lekin kelmagan (sababsiz) kunlar
  const scheduleDates = shiftBased && Array.isArray(schedule) && schedule.length
    ? [...new Set(schedule.filter((d) => String(d).startsWith(`${month}-`)))].sort() : null
  // joriy oy: bugundan keyingi kun yoki kirishsiz bugun — hali o'tmagan (kelmagan hisoblanmaydi)
  const todayStr = today || localToday()
  const isPending = (dateStr) => dateStr > todayStr || (dateStr === todayStr && shiftByDate.get(dateStr)?.inMin == null)
  const missedScheduled = scheduleDates
    ? scheduleDates.filter((d) => shiftByDate.get(d)?.inMin == null && !excusedSet.has(d) && !isPending(d)) : []
  const pendingDates = []
  // smenali va kunbay: har kun smena turi (kunduzgi / tungi / sutka) aniqlanadi; sutka = 2 smena.
  // Ikki xil smenada hisob birligi — smena; sutkalik xodimda — sutka (kunduzgi/tungi smena = 0.5 sutka)
  const sutkaMin = Math.max(1, numOr(settings.sutka_min_minutes, DEFAULT_SUTKA_MIN))
  const shiftTypes = new Map() // sana -> 'day' | 'night' | 'sutka'
  const shiftCounts = { day: 0, night: 0, sutka: 0 }
  let shiftValue = 0 // smenalarda
  if (shiftBased || isDaily) {
    for (const s of shifts) {
      if (s.inMin == null) continue
      const worked = s.sessions ? s.sessions.reduce((t, x) => t + (x.out - x.in), 0) : (s.outMin ?? s.inMin) - s.inMin
      const type = classifyShift(s.inMin, s.outMin, worked, sutkaMin)
      shiftTypes.set(s.date, type)
      shiftCounts[type]++
      shiftValue += SHIFT_VALUE[type]
    }
  }
  if (shiftBased) workingDaysPresent = duty ? shiftValue / 2 : shiftValue
  else {
    for (let d = 1; d <= totalDays; d++) {
      const dateStr = `${month}-${String(d).padStart(2, '0')}`
      if (isRestDay(dateStr)) continue // dam olish yoki bayram — kutilgan ish kuni emas
      if (shiftByDate.get(dateStr)?.inMin != null) workingDaysPresent++
      else if (excusedSet.has(dateStr)) continue
      else if (isPending(dateStr)) pendingDates.push(dateStr)
      else absentDates.push(dateStr)
    }
  }
  // smenali: kutilgan smenalar — grafikdan (bo'lsa), aks holda ishchi sozlamasidan (kelmagan kun jarimasi yo'q)
  // fix/kunbay: kunlik stavka butun oy ish kunlari bo'yicha (oy o'rtasida ham bir kun narxi o'zgarmaydi)
  const expected = shiftBased
    ? (scheduleDates ? scheduleDates.length : (Number(employee.duty_days) || 10))
    : workingDaysPresent + absentDates.length + excusedSet.size + pendingDates.length
  // ko'rsatish uchun «kutilgan»: joriy oyda — bugungacha bo'lgan ish kunlari
  const expectedToDate = shiftBased ? expected
    : expected - pendingDates.length - excusedDates.filter((x) => x.date > todayStr).length

  // --- Kunlik hisob (attendance + soatlar) ---
  const days = []
  let regularMinutes = 0
  let overtimeMinutes = 0
  let weekendMinutes = 0
  let totalLate = 0
  let lateCount = 0
  let totalEarly = 0
  let earlyCount = 0
  const weekendWorkedDates = []
  const incompleteDays = []
  let presentDaysTotal = 0

  for (const s of shifts) {
    const isWeekend = isRestDay(s.date) // dam olish yoki bayram
    const { inMin, outMin } = s
    let worked = 0
    let late = 0
    let ot = 0
    let early = 0 // jadval tugashidan oldin ketish (35) — faqat jadvalli xodim, ish kuni, chiqishi bor kun

    if (s.sessions) {
      // Juftliklar: ishlangan vaqt = juftliklar yig'indisi (tanaffus allaqachon ayirilgan)
      if (inMin != null) {
        presentDaysTotal++
        worked = s.sessions.reduce((sum, x) => sum + (x.out - x.in), 0)
        if (!isWeekend) {
          late = free ? 0 : Math.max(0, inMin - workStart - grace)
          ot = shiftBased ? 0 : Math.min(Math.max(0, outMin - workEndAdj), Math.max(0, worked - scheduledMinutes))
          early = shiftBased ? 0 : Math.max(0, workEndAdj - outMin - grace)
        }
      }
    } else if (inMin != null) {
      presentDaysTotal++
      if (outMin != null) {
        worked = Math.max(0, outMin - inMin - lunch)
        if (!isWeekend) {
          late = Math.max(0, inMin - workStart - grace)
          // Overtime — faqat jadvaldagi soatlar to'liq ishlangandan keyin:
          // kech kelib kech ketish overtime emas
          ot = Math.min(Math.max(0, outMin - workEndAdj), Math.max(0, worked - scheduledMinutes))
          early = Math.max(0, workEndAdj - outMin - grace)
        }
      }
    } else if (s.single != null) {
      incompleteDays.push(s.date)
    }

    if (isWeekend) {
      if (worked > 0) {
        weekendMinutes += worked
        weekendWorkedDates.push(s.date)
      }
    } else {
      regularMinutes += Math.max(0, worked - ot)
      overtimeMinutes += ot
    }
    if (late > 0) {
      totalLate += late
      lateCount++
    }
    if (early > 0) {
      totalEarly += early
      earlyCount++
    }

    // dam olish kunida faqat «Нет» bo'lishi izoh emas
    const issues = s.sessions ? s.issues.filter((i) => !(isWeekend && i.type === DAY_ISSUE.ONLY_NONE)) : null
    days.push({
      employee_id: employee.id,
      date: s.date,
      day_of_week: s.dayOfWeek || '',
      check_in: inMin != null ? minutesToClock(inMin) : null,
      check_out: outMin != null ? minutesToClock(outMin) : null,
      is_weekend: isWeekend,
      worked_minutes: round(worked),
      late_minutes: round(late),
      overtime_minutes: round(ot),
      early_leave_minutes: round(early),
      ...(s.excuse ? { excuse: s.excuse } : {}),
      ...(shiftTypes.has(s.date) ? { shift_type: shiftTypes.get(s.date) } : {}),
      ...(s.sessions ? { sessions: s.sessions, issues } : {}),
    })
  }

  const regularHours = round2(regularMinutes / 60)
  const overtimeHours = round2(overtimeMinutes / 60)
  const weekendHours = round2(weekendMinutes / 60)
  const totalHours = round2((regularMinutes + overtimeMinutes + weekendMinutes) / 60)

  // Pullik sababli kunlar ishlagan kun kabi to'lanadi
  const paidShifts = workingDaysPresent + paidExcused
  // Fix smenali: kutilgandan ortiq smenalar «ortiqcha smena narxi» bilan to'lanadi (xodim kartochkasida, bo'lmasa
  // Sozlamalarda; 1 smena uchun, sutka = 2 smena). Ikkalasi ham 0 yoki bo'sh — oddiy smena narxida (oylik / kutilgan).
  // Kunbayda ortiqcha degan tushuncha yo'q: har smena o'z stavkasida.
  const extraShifts = shiftBased && !isDaily ? Math.max(0, workingDaysPresent - Math.max(0, expected - paidExcused)) : 0
  let extraRate = [employee.extra_shift_rate, settings.extra_shift_rate].map(Number).find((v) => v > 0) || 0
  let extraPay = 0

  const advanceTotal = advances.reduce((s, a) => s + (Number(a.amount) || 0), 0)
  const latePenalty = round(totalLate * penaltyPerMin)
  const earlyPenalty = round(totalEarly * earlyPenaltyPerMin)
  const penalties = latePenalty + earlyPenalty
  const adjAmount = (a) => Math.max(0, Number(a.amount) || 0)
  const bonusTotal = round(adjustments.filter((a) => a.kind === 'bonus').reduce((t, a) => t + adjAmount(a), 0))
  const deductionTotal = round(adjustments.filter((a) => a.kind === 'deduction').reduce((t, a) => t + adjAmount(a), 0))

  let baseSalary = 0
  let calculatedSalary = 0
  let overtimePay = 0
  let weekendPay = 0
  let absenceDeduction = 0
  let shiftPay = 0 // kunbay: smenalar o'z stavkasida

  if (employee.calc_type === 'hourly') {
    const rate = Number(employee.hourly_rate) || 0
    // pullik sababli kun — jadval soatlari bo'yicha
    const regularPay = round((regularMinutes / 60 + paidExcused * scheduledHours) * rate)
    overtimePay = round((overtimeMinutes / 60) * rate * otMult)
    weekendPay = round((weekendMinutes / 60) * rate * weMult)
    baseSalary = regularPay
    calculatedSalary = regularPay
  } else {
    // fix oylik yoki kunbay (daily) — ikkalasi ham kunlik stavka asosida
    let dailyRate
    if (isDaily) {
      // Kunbay: kunduzgi smena summasi to'g'ridan-to'g'ri kiritiladi
      dailyRate = Number(employee.daily_rate) || 0
      // belgilangan: hamma ish kuni (smena) kelsa; sutkalikda kutilgan birlik — sutka
      baseSalary = round((duty ? shiftRatesOf(employee).sutka : dailyRate) * expected)
    } else {
      // Fix: oylik ish kunlariga bo'linadi
      baseSalary = Number(employee.monthly_salary) || 0
      dailyRate = expected > 0 ? baseSalary / expected : 0
    }
    const hourlyEquiv = scheduledHours > 0 ? dailyRate / scheduledHours : 0
    if (isDaily) {
      const rates = shiftRatesOf(employee)
      shiftPay = round(Object.keys(SHIFT_VALUE).reduce((sum, t) => sum + shiftCounts[t] * rates[t], 0))
      // pullik sababli va hali o'tmagan kunlar — kunduzgi stavkada
      calculatedSalary = round(shiftPay + dailyRate * (paidExcused + pendingDates.length))
    } else if (shiftBased) {
      // Norma ichidagi smenalar oddiy narxda, normadan oshgani — ortiqcha smena narxida. Sababli kunlar avval normaga.
      const u = duty ? 0.5 : 1 // smenaning xodim birligidagi qiymati (sutkalikda birlik — sutka)
      if (!extraRate) extraRate = dailyRate * u
      extraPay = round((extraShifts / u) * extraRate)
      calculatedSalary = round((workingDaysPresent - extraShifts + Math.min(paidExcused, expected)) * dailyRate + extraPay)
    } else {
      // hali o'tmagan kunlar ushlanmaydi: joriy oyda oylik «bugungacha kelmaganlar ayirilgan» holda ko'rsatiladi
      calculatedSalary = round(dailyRate * (paidShifts + pendingDates.length))
    }
    absenceDeduction = round(dailyRate * absentDates.length)
    if (!isDaily) {
      overtimePay = round((overtimeMinutes / 60) * hourlyEquiv * otMult)
      weekendPay = round((weekendMinutes / 60) * hourlyEquiv * weMult)
    }
  }

  const netSalary = round(calculatedSalary + overtimePay + weekendPay + bonusTotal - penalties - advanceTotal - deductionTotal)
  const difference = round(netSalary - baseSalary)

  // --- Farq sabablari (notes) ---
  const notes = []
  // Fix va kunbay uchun kelmagan kunlar jarima bo'ladi (soatbayda emas)
  if (employee.calc_type !== 'hourly' && absentDates.length > 0) {
    const list = absentDates.map(formatDateShort).join(', ')
    notes.push(`${absentDates.length} kun kelmagan (${list}) — ${formatSom(-absenceDeduction)} so'm`)
  }
  if (overtimeMinutes > 0 && !isDaily) {
    notes.push(`${minutesToHours(overtimeMinutes)} soat overtime — +${formatSom(overtimePay)} so'm`)
  }
  if (weekendMinutes > 0 && !isDaily) {
    const list = weekendWorkedDates.map(formatDateShort).join(', ')
    notes.push(`Dam olish kuni ishlagan (${list}): ${minutesToHours(weekendMinutes)} soat — +${formatSom(weekendPay)} so'm`)
  }
  if (totalLate > 0) {
    notes.push(`Jami ${totalLate} daqiqa kech qolish (${lateCount} kun) — jarima ${formatSom(-latePenalty)} so'm`)
  }
  if (totalEarly > 0) {
    notes.push(`Jami ${round(totalEarly)} daqiqa erta ketish (${earlyCount} kun)${earlyPenalty ? ` — jarima ${formatSom(-earlyPenalty)} so'm` : ''}`)
  }
  if (excusedDates.length) {
    const byKind = Object.keys(EXCUSE_LABEL).map((k) => [k, excusedDates.filter((s) => s.excuse === k)]).filter(([, l]) => l.length)
    const parts = byKind.map(([k, l]) => `${EXCUSE_LABEL[k].toLowerCase()} ${l.length} (${excusedPaid[k] ? 'pullik' : 'pulsiz'}): ${l.map((x) => formatDateShort(x.date)).join(', ')}`)
    notes.push(`Sababli kunlar — ${parts.join('; ')}`)
  }
  if (missedScheduled.length) {
    notes.push(`Grafikda bor, lekin kelmagan: ${missedScheduled.length} smena (${missedScheduled.map(formatDateShort).join(', ')})`)
  }
  if (pendingDates.length) {
    const range = pendingDates.length > 1
      ? `${formatDateShort(pendingDates[0])}–${formatDateShort(pendingDates[pendingDates.length - 1])}`
      : formatDateShort(pendingDates[0])
    notes.push(`Oy hali tugamagan: ${pendingDates.length} ish kuni oldinda (${range}) — kelmagan hisoblanmadi, ushlanmadi`)
  }
  for (const a of adjustments) {
    const why = a.reason ? ` (${a.reason})` : ''
    if (a.kind === 'bonus') notes.push(`Bonus${why} — +${formatSom(adjAmount(a))} so'm`)
    else if (a.kind === 'deduction') notes.push(`Ushlanma${why} — ${formatSom(-adjAmount(a))} so'm`)
  }
  for (const a of advances) {
    const when = a.date ? ` ${formatDateShort(a.date)}` : ''
    const why = a.reason ? ` (${a.reason})` : ''
    notes.push(`Avans olgan${when} — ${formatSom(-(Number(a.amount) || 0))} so'm${why}`)
  }
  if (employee.calc_type === 'hourly') {
    notes.unshift(`Ishlagan soat: ${totalHours} — asos ${formatSom(baseSalary)} so'm`)
  }
  if (incompleteDays.length > 0) {
    notes.push(`${incompleteDays.length} kun faqat bitta punch (kirish yoki chiqish yo'q) — hisoblanmadi, kerak bo'lsa qo'lda tuzating (${incompleteDays.map(formatDateShort).join(', ')})`)
  }
  const fromSchedule = scheduleDates ? ', grafik bo\'yicha' : ''
  const breakdown = shiftBased && shiftValue > 0
    ? ` — ${Object.keys(SHIFT_VALUE).filter((t) => shiftCounts[t]).map((t) => `${SHIFT_TYPE_LABEL[t]} ${shiftCounts[t]}`).join(', ')}${shiftCounts.sutka ? ` (sutka = 2 smena, jami ${shiftValue} smena)` : ''}`
    : ''
  if (duty) notes.unshift(`Sutkalik smena: ${fmtUnits(workingDaysPresent)} sutka ishladi (kutilgan ${expected}${fromSchedule})${breakdown}`)
  if (free) notes.unshift(`Ikki xil smena: ${fmtUnits(workingDaysPresent)} smena ishladi (kutilgan ${expected}${fromSchedule})${breakdown}`)
  if (isDaily && shiftValue > 0) {
    const r = shiftRatesOf(employee)
    const parts = Object.keys(SHIFT_VALUE).filter((t) => shiftCounts[t]).map((t) => `${SHIFT_TYPE_LABEL[t]} ${shiftCounts[t]} × ${formatSom(r[t])}`)
    notes.push(`Smenalar: ${parts.join(', ')} = ${formatSom(shiftPay)} so'm`)
  }
  if (extraPay > 0) {
    const unit = duty ? 'sutka' : 'smena'
    const smenas = duty ? extraShifts * 2 : extraShifts
    notes.push(`${fmtUnits(extraShifts)} ta ortiqcha ${unit} to'landi (kutilgan ${expected}): ${fmtUnits(smenas)} smena × ${formatSom(extraRate)} = +${formatSom(extraPay)} so'm`)
  }
  if (kind !== 'legacy') {
    const by = (type) => days.flatMap((d) => (d.issues || []).filter((i) => i.type === type).map((i) => ({ d, i })))
    const at = ({ d, i }) => `${formatDateShort(d.date)}${i.at != null ? ` ${clock(i.at)}${i.last != null && i.last !== i.at ? `–${clock(i.last)}` : ''}` : ''}`
    const unclosed = by(DAY_ISSUE.UNCLOSED_IN)
    if (unclosed.length) notes.push(`Ketaman bosilmagan (Приход bor, Уход yo'q) — juftlik hisoblanmadi: ${listPoints(unclosed.map(at))}`)
    const orphan = by(DAY_ISSUE.ORPHAN_OUT)
    if (orphan.length) notes.push(`Oldidan Приход yo'q Уход — hisoblanmadi: ${listPoints(orphan.map(at))}`)
    const onlyNone = by(DAY_ISSUE.ONLY_NONE)
    if (onlyNone.length) notes.push(`${onlyNone.length} kun faqat «Нет» punch (Приход/Уход bosilmagan) — kelmagan hisoblandi: ${listPoints(onlyNone.map(at))}`)
    const brk = by(DAY_ISSUE.ORPHAN_BREAK)
    if (brk.length) notes.push(`Juftlanmagan tanaffus punchlari (tanaffus ayrilmadi): ${listPoints(brk.map(at))}`)
    const manual = by(DAY_ISSUE.MANUAL)
    if (manual.length) notes.push(`Qo'lda tuzatilgan kunlar: ${listPoints(manual.map(at))}`)
    const short = by(DAY_ISSUE.SHORT)
    if (short.length) notes.push(`${minShift} daqiqadan qisqa smena — kun hisoblanmadi: ${listPoints(short.map(at))}`)
  }
  if (notes.length === 0) {
    notes.push('Farq yo\'q — belgilangan oylik to\'liq hisoblandi')
  }

  const summary = {
    employee_id: employee.id,
    work_days: shiftBased ? workingDaysPresent : presentDaysTotal, // smenalida — smenalar (sutkalikda sutkalar)
    shift_day: shiftCounts.day,
    shift_night: shiftCounts.night,
    shift_sutka: shiftCounts.sutka,
    extra_shifts: extraShifts,
    extra_shift_pay: extraPay,
    expected_work_days: expectedToDate,
    total_hours: totalHours,
    regular_hours: regularHours,
    overtime_hours: overtimeHours,
    weekend_hours: weekendHours,
    late_count: lateCount,
    total_late_minutes: round(totalLate),
    base_salary: round(baseSalary),
    calculated_salary: round(calculatedSalary),
    overtime_pay: round(overtimePay),
    weekend_pay: round(weekendPay),
    penalties: round(penalties),
    advance_deduction: round(advanceTotal),
    early_leave_count: earlyCount,
    early_leave_minutes: round(totalEarly),
    bonus_total: bonusTotal,
    deduction_total: deductionTotal,
    excused_days: excusedDates.length,
    excused_paid_days: paidExcused,
    missed_scheduled: missedScheduled.length,
    net_salary: round(netSalary),
    difference: round(difference),
    notes: notes.join('\n'),
  }

  return { summary, days }
}

/** Kunlik muammolar bo'yicha ogohlantirishlar: [{ type, count, text }] (UI da bosib ko'riladi) */
export function dayIssueSummary(days, statefulDates = []) {
  const c = summarizeDayIssues(days)
  const out = []
  if (c.unclosed > 0) out.push({ type: DAY_ISSUE.UNCLOSED_IN, count: c.unclosed, text: `${c.unclosed} ta yopilmagan juftlik (Приход bor, Уход bosilmagan) — hisoblanmadi.` })
  if (c.onlyNone > 0) {
    const d = statefulDates || []
    const range = d.length
      ? ` Приход/Уход belgilangan kunlar: ${d.length === 1 ? formatDateShort(d[0]) : `${formatDateShort(d[0])}–${formatDateShort(d[d.length - 1])}`}.`
      : ''
    out.push({ type: DAY_ISSUE.ONLY_NONE, count: c.onlyNone, text: `${c.onlyNone} ta xodim-kun faqat «Нет» punchlardan iborat — kelmagan hisoblandi.${range}` })
  }
  if (c.orphanOut > 0) out.push({ type: DAY_ISSUE.ORPHAN_OUT, count: c.orphanOut, text: `${c.orphanOut} ta Уход oldidan Приход yo'q — hisoblanmadi.` })
  if (c.short > 0) out.push({ type: DAY_ISSUE.SHORT, count: c.short, text: `${c.short} ta juda qisqa smena — kun hisoblanmadi.` })
  if (c.orphanBreak > 0) out.push({ type: DAY_ISSUE.ORPHAN_BREAK, count: c.orphanBreak, text: `${c.orphanBreak} ta tanaffus punchi juftlanmadi — tanaffus ayrilmadi.` })
  return out
}
