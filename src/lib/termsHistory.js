// Xodim shartlari (oylik, jadval, smena) o'zgarish tarixi: har o'zgarish qaysi oydan amal qilishi bilan saqlanadi.
// Hisob o'sha oyda amalda bo'lgan shartlar bilan qilinadi (34-band) — o'tgan oy qayta hisoblansa ham.

// Smena turi stavkalari (kunbay) tarixsiz: yangi stavka o'tgan oylar «Qayta hisoblash»ida ham ishlaydi.
// Hisob paytidagi nusxada (snapshot) saqlanadi; tarixda — faqat xodim keyin kunbaydan o'tkazilsa kerak bo'ladi
export const SHIFT_RATE_KEYS = ['shift_rate_day', 'shift_rate_night', 'shift_rate_sutka']

// Hisobga ta'sir qiladigan shartlar (snapshot va tarixda saqlanadi)
export const TERM_KEYS = [
  'calc_type', 'monthly_salary', 'hourly_rate', 'daily_rate', 'work_start', 'work_end', 'lunch_minutes',
  'work_days', 'grace_period_min', 'late_penalty_per_min', 'overtime_multiplier', 'weekend_multiplier',
  'duty_24h', 'duty_days', 'two_shifts',
  ...SHIFT_RATE_KEYS, 'extra_shift_rate',
]

// Eski snapshot'da yo'q maydon — hisob paytida bo'lmagan: hozirgi kartochkadan emas, xavfsiz standartdan olinadi (8-band)
export const SNAPSHOT_DEFAULTS = {
  ...Object.fromEntries(TERM_KEYS.map((k) => [k, null])),
  duty_24h: false,
  two_shifts: false,
}

const MONTH_RE = /^\d{4}-\d{2}$/
const norm = (v) => (v === undefined || v === '' ? null : v)
const same = (a, b) => JSON.stringify(norm(a)) === JSON.stringify(norm(b))

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj?.[k] !== undefined).map((k) => [k, obj[k]]))
export const pickTerms = (obj) => pick(obj, TERM_KEYS)

/** Shartlarning ma'noli (oylik kiritilgan) ekanligi: oylik/stavka kiritilmagan shartlar tarixga yozilmaydi */
export const hasPay = (t) => [t?.monthly_salary, t?.daily_rate, t?.hourly_rate].some((v) => Number(v) > 0)

/** patch tarixga yoziladigan shartni o'zgartiradimi (smena turi stavkalari — tarixsiz) */
export function termsChanged(current, patch) {
  return TERM_KEYS.some((k) => !SHIFT_RATE_KEYS.includes(k) && k in (patch || {}) && !same(current?.[k], patch[k]))
}

/** Joriy oy "YYYY-MM" */
export function currentMonth(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

/**
 * Shartlar o'zgarsa patch'ga `terms_history` qo'shadi: [{ from: 'YYYY-MM', terms, changed_at }].
 * Birinchi o'zgarishda eski shartlar ham yoziladi (oylik kiritilgan bo'lsa) — o'tgan oylar o'sha bilan qoladi.
 * Eski shartlarda oylik bo'lmagan (hali sozlanmagan xodim) — yangi shartlar o'tgan oylarga ham amal qiladi.
 * Shu yoki keyingi oydan boshlangan yozuvlar yangisi bilan almashtiriladi.
 */
export function withTermsHistory(current, patch, effectiveMonth = currentMonth(), now = new Date()) {
  if (!current || !termsChanged(current, patch)) return patch
  const from = MONTH_RE.test(String(effectiveMonth)) ? effectiveMonth : currentMonth(now)
  let history = Array.isArray(current.terms_history) ? [...current.terms_history] : []
  if (!history.length && hasPay(current)) history.push({ from: '0000-00', terms: pickTerms(current), changed_at: null })
  history = history.filter((h) => h.from < from)
  // kunbay stavkalari kartada almashgan bo'lishi mumkin — o'tgan kunbay oylar eng oxirgi stavka bilan qoladi
  if (current.calc_type === 'daily') {
    history = history.map((h) => (h.terms?.calc_type === 'daily' ? { ...h, terms: { ...h.terms, ...pick(current, SHIFT_RATE_KEYS) } } : h))
  }
  const next = { ...pickTerms(current), ...pickTerms(patch) }
  history.push({ from, terms: next, changed_at: now.toISOString() })
  return { ...patch, terms_history: history }
}

/**
 * Xodimning berilgan oyda amalda bo'lgan shartlari (kartochka + o'sha oy shartlari).
 * Tarix yo'q yoki oy oxirgi o'zgarishdan keyin — kartochkaning o'zi. Oy birinchi yozuvdan oldin — birinchi yozuv.
 */
export function termsForMonth(employee, month) {
  const history = Array.isArray(employee?.terms_history) ? employee.terms_history : []
  if (!history.length || !month) return employee
  const sorted = [...history].sort((a, b) => (a.from < b.from ? -1 : 1))
  const last = sorted[sorted.length - 1]
  if (month >= last.from) return employee
  const entry = [...sorted].reverse().find((h) => h.from <= month) || sorted[0]
  // xodim hozir ham kunbay — hozirgi smena stavkalari; kunbaydan o'tkazilgan bo'lsa — tarixdagisi
  const rates = employee.calc_type === 'daily' ? Object.fromEntries(SHIFT_RATE_KEYS.map((k) => [k, employee[k]])) : {}
  return { ...employee, ...SNAPSHOT_DEFAULTS, ...entry.terms, ...rates }
}
