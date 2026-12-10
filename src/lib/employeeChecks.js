// Ishchi formasidagi ogohlantirishlar (saqlashni to'xtatmaydi — ehtimoliy xatolarni ko'rsatadi)

export const MIN_SALARY = 100000
export const MAX_DUTY_DAYS = 20
export const MIN_WORK_DAYS = 6

/**
 * @param {object} e ishchi (forma qiymatlari yoki saqlangan kartochka)
 * @returns {string[]} ogohlantirishlar
 */
export function employeeWarnings(e) {
  const out = []
  const shiftBased = !!(e?.duty_24h || e?.two_shifts)
  const salary = Number(e?.monthly_salary) || 0
  const daily = Number(e?.daily_rate) || 0
  const noPay = e?.calc_type === 'daily' ? !daily : e?.calc_type === 'hourly' ? !(Number(e?.hourly_rate) > 0) : !salary
  if (e?.is_active !== false && noPay) out.push('Faol xodimga oylik (stavka) kiritilmagan — hisobda 0 chiqadi')
  if (e?.calc_type !== 'daily' && e?.calc_type !== 'hourly' && salary > 0 && salary < MIN_SALARY) {
    out.push(`Oylik 100 000 so'mdan kam (${salary}) — xato kiritilmaganmi?`)
  }
  if (shiftBased && Number(e?.duty_days) > MAX_DUTY_DAYS) {
    out.push(`Oyiga smenalar soni ${e.duty_days} — ${MAX_DUTY_DAYS} dan ko'p. Kun-ora ishlaydiganlar uchun odatda 10–15; belgilangan oylik shunga bo'linadi`)
  }
  if (!shiftBased && Array.isArray(e?.work_days) && e.work_days.length > 0 && e.work_days.length < MIN_WORK_DAYS) {
    out.push(`Haftada ${e.work_days.length} ish kuni (${MIN_WORK_DAYS} dan kam) — dam olish kunlari to'g'ri belgilanganmi?`)
  }
  return out
}
