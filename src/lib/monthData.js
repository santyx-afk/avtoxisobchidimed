// Oy bo'yicha qo'shimcha ma'lumot: smena grafigi (31) va bonus/ushlanma (33). O'qish — hisob uchun;
// o'zgartirish (qayta hisob va audit bilan) — monthDataActions.js
import * as db from './db'

/** { [employee_id]: ['YYYY-MM-DD', ...] } — smenali xodimlarning navbatchilik kunlari */
export async function getShiftSchedule(month) {
  const v = await db.getMonthData('schedule', month)
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
}

/** [{ id, employee_id, kind: 'bonus'|'deduction', amount, reason, at, by }] */
export async function listAdjustments(month) {
  const v = await db.getMonthData('adjustments', month)
  return Array.isArray(v) ? v : []
}

export function groupByEmployee(list) {
  const map = new Map()
  for (const a of list || []) {
    if (!map.has(a.employee_id)) map.set(a.employee_id, [])
    map.get(a.employee_id).push(a)
  }
  return map
}

/** Grafikni tozalash: faqat shu oy sanalari, takrorsiz, tartiblangan; bo'sh xodim olib tashlanadi */
export function cleanSchedule(month, map) {
  const out = {}
  for (const [id, dates] of Object.entries(map || {})) {
    const list = [...new Set((dates || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d.startsWith(`${month}-`)))].sort()
    if (id && list.length) out[id] = list
  }
  return out
}

/** Kun ora navbatchilik: `first`-kundan boshlab har `step` kunda */
export function everyOtherDay(month, first = 1, step = 2) {
  const [y, m] = month.split('-').map(Number)
  const days = new Date(y, m, 0).getDate()
  const out = []
  for (let d = first; d <= days; d += step) out.push(`${month}-${String(d).padStart(2, '0')}`)
  return out
}
