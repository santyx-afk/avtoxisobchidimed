// O'zbekiston rasmiy bayram (dam olish) kunlari — Mehnat kodeksi bo'yicha belgilangan sanalar.
// Hayitlar (Ramazon, Qurbon) oy kalendari bo'yicha har yili e'lon qilinadi — ma'lum yillar jadvalda, qolganini qo'lda qo'shing.

export const UZ_FIXED_HOLIDAYS = [
  ['01-01', 'Yangi yil'],
  ['03-08', 'Xotin-qizlar kuni'],
  ['03-21', "Navro'z bayrami"],
  ['05-09', 'Xotira va qadrlash kuni'],
  ['09-01', 'Mustaqillik kuni'],
  ['10-01', "O'qituvchi va murabbiylar kuni"],
  ['12-08', 'Konstitutsiya kuni'],
]

// Hayit kunlari (e'lon qilingan sanalar)
export const UZ_EID = {
  2025: [['2025-03-30', 'Ramazon hayiti'], ['2025-06-06', 'Qurbon hayiti']],
  2026: [['2026-03-20', 'Ramazon hayiti'], ['2026-05-27', 'Qurbon hayiti']],
}

/** Yil bayramlari: [{ date, name }] sana bo'yicha tartiblangan */
export function uzHolidays(year) {
  const y = Number(year)
  const fixed = UZ_FIXED_HOLIDAYS.map(([md, name]) => ({ date: `${y}-${md}`, name }))
  const eid = (UZ_EID[y] || []).map(([date, name]) => ({ date, name }))
  return [...fixed, ...eid].sort((a, b) => (a.date < b.date ? -1 : 1))
}

/** Hayit sanalari jadvalda bormi (yo'q bo'lsa — qo'lda qo'shish kerak) */
export const hasEidDates = (year) => !!UZ_EID[Number(year)]

/** Mavjud ro'yxatga yil bayramlarini qo'shadi (takrorsiz, tartiblangan) */
export function mergeHolidays(existing, year) {
  return [...new Set([...(existing || []), ...uzHolidays(year).map((h) => h.date)])].sort()
}

const NAMES = new Map(Object.entries(UZ_EID).flatMap(([, list]) => list))
/** Sana bayram nomi (ma'lum bo'lsa) */
export function holidayName(date) {
  if (NAMES.has(date)) return NAMES.get(date)
  const fixed = UZ_FIXED_HOLIDAYS.find(([md]) => String(date).slice(5) === md)
  return fixed ? fixed[1] : ''
}
