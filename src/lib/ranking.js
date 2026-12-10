// Reyting qoidalari (Reyting sahifasi va Dashboard uchun umumiy)

export const IDEAL_MIN_ATTENDANCE = 0.8 // «Ideal» uchun kamida shuncha davomat (kelgan / kutilgan kun)

/** Sutkalik yoki ikki xil smena — kechikish hisoblanmaydi, shuning uchun «Ideal»ga kirmaydi */
export const isShiftBased = (terms) => !!(terms?.two_shifts || terms?.duty_24h)

/** Hisoblangan kuni ham, soati ham yo'q — «Ma'lumot yo'q» (reyting ro'yxatlarini 0 lar bilan to'ldirmaydi) */
export const hasWorkData = (x) => (x.days || 0) > 0 || (x.hours || 0) > 0

/**
 * Natijalardan reyting element: { id, name, hours, lateMin, lateCount, days, expected, net, shiftBased }
 * @param {{employee, summary}} r
 */
export function rankItem({ employee, summary }) {
  return {
    id: employee.id,
    name: employee.name,
    hours: summary.total_hours || 0,
    lateMin: summary.total_late_minutes || 0,
    lateCount: summary.late_count || 0,
    earlyMin: summary.early_leave_minutes || 0,
    earlyCount: summary.early_leave_count || 0,
    days: summary.work_days || 0,
    expected: summary.expected_work_days || 0,
    net: summary.net_salary || 0,
    shiftBased: isShiftBased(employee),
  }
}

/** Davomat ulushi (0..1) */
export const attendance = (x) => (x.expected > 0 ? x.days / x.expected : 0)

/** «Ideal»: davomat ≥ 80%, smenali emas; eng kam kech qolgan + erta ketgan, teng bo'lsa — davomati yuqori */
export function idealList(items) {
  return items
    .filter((x) => hasWorkData(x) && !x.shiftBased && attendance(x) >= IDEAL_MIN_ATTENDANCE)
    .sort((a, b) => (a.lateMin + (a.earlyMin || 0)) - (b.lateMin + (b.earlyMin || 0)) || attendance(b) - attendance(a) || a.name.localeCompare(b.name))
}

export function buildRanks(items, limit = 10) {
  const withData = items.filter(hasWorkData)
  const byHoursDesc = [...withData].sort((a, b) => b.hours - a.hours)
  const byLateDesc = [...withData].sort((a, b) => b.lateMin - a.lateMin)
  const byNetDesc = [...withData].sort((a, b) => b.net - a.net)
  return {
    topHours: byHoursDesc.slice(0, limit),
    bottomHours: [...byHoursDesc].reverse().slice(0, limit),
    mostLate: byLateDesc.filter((x) => x.lateMin > 0).slice(0, limit),
    mostEarly: [...withData].sort((a, b) => b.earlyMin - a.earlyMin).filter((x) => x.earlyMin > 0).slice(0, limit),
    ideal: idealList(items).slice(0, limit),
    topNet: byNetDesc.slice(0, limit),
    bottomNet: [...byNetDesc].reverse().slice(0, limit),
    noData: items.filter((x) => !hasWorkData(x)).sort((a, b) => a.name.localeCompare(b.name)),
  }
}
