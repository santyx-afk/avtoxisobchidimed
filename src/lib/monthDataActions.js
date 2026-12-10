// Smena grafigi (31) va bonus/ushlanma (33) o'zgarishlari: oy qulfi, audit, oy qayta hisobi
import * as db from './db'
import { assertMonthUnlocked } from './monthLock'
import { recalculateMonth } from './runCalculation'
import { getShiftSchedule, listAdjustments, cleanSchedule } from './monthData'
import { formatSom } from './format'

const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`)

export const ADJUSTMENT_LABEL = { bonus: 'Bonus', deduction: 'Ushlanma' }

/** Grafikni saqlaydi va (hisobot bo'lsa) oyni qayta hisoblaydi */
export async function saveShiftSchedule(month, map, { actor = null } = {}) {
  await assertMonthUnlocked(month)
  const prev = await getShiftSchedule(month)
  const next = cleanSchedule(month, map)
  await db.setMonthData('schedule', month, next)
  const changed = [...new Set([...Object.keys(prev), ...Object.keys(next)])]
    .filter((id) => (prev[id] || []).join() !== (next[id] || []).join())
  if (changed.length) {
    const at = new Date().toISOString()
    await db.appendAudit(changed.map((id) => ({
      at, by: actor, action: 'schedule_set', month, employee_id: id,
      before: `${(prev[id] || []).length} smena`, after: `${(next[id] || []).length} smena`,
    })))
  }
  const res = await recalculateMonth(month)
  return { schedule: next, changed: changed.length, recalculated: !!res, warnings: res?.warnings || [] }
}

export async function addAdjustment(month, input, { actor = null } = {}) {
  const kind = input?.kind
  if (!ADJUSTMENT_LABEL[kind]) throw new Error('Turi: bonus yoki ushlanma')
  const amount = Math.round(Number(input.amount))
  if (!(amount > 0)) throw new Error("Summa musbat bo'lsin")
  const reason = String(input.reason || '').trim()
  if (!reason) throw new Error('Sababini yozing')
  if (!input.employee_id) throw new Error('Xodimni tanlang')
  await assertMonthUnlocked(month)
  const row = { id: newId(), employee_id: input.employee_id, kind, amount, reason: reason.slice(0, 300), at: new Date().toISOString(), by: actor }
  await db.setMonthData('adjustments', month, [...(await listAdjustments(month)), row])
  await db.appendAudit([{
    at: row.at, by: actor, action: 'adjustment_add', month, employee_id: row.employee_id, employee_name: input.employee_name || null,
    after: `${ADJUSTMENT_LABEL[kind]}: ${kind === 'bonus' ? '+' : '−'}${formatSom(amount)} so'm`, note: row.reason,
  }])
  const res = await recalculateMonth(month)
  return { row, recalculated: !!res, warnings: res?.warnings || [] }
}

export async function removeAdjustment(month, id, { actor = null } = {}) {
  await assertMonthUnlocked(month)
  const list = await listAdjustments(month)
  const row = list.find((a) => a.id === id)
  if (!row) return { removed: false }
  await db.setMonthData('adjustments', month, list.filter((a) => a.id !== id))
  await db.appendAudit([{
    at: new Date().toISOString(), by: actor, action: 'adjustment_remove', month, employee_id: row.employee_id,
    before: `${ADJUSTMENT_LABEL[row.kind]}: ${formatSom(row.amount)} so'm`, after: "o'chirildi", note: row.reason,
  }])
  const res = await recalculateMonth(month)
  return { removed: true, recalculated: !!res }
}
