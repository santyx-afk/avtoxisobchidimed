// 1C → ilova (push, 20-band): 1C dan kelgan «Kassadan xarajat» hujjatini avans sifatida yozadi.
// Windows ilova oynasida bajariladi (main: desktop/onecPush.cjs → LAN ko'prigi → shu yer); yozuvchi bitta.
// Bir 1C hujjati = bitta avans (onec_doc_id). 1C hujjatni qayta o'tkazsa — avans yangilanadi, o'tkazishni bekor qilsa
// yoki o'chirishga belgilasa — avans o'chiriladi. Xodim topilmasa yoki oy yopilgan bo'lsa — 'pending':
// main jarayon uni kutish ro'yxatiga qo'yadi, buxgalter «1C dan olish» oynasida qo'lda qo'shadi.
import * as db from './db'
import { recalculateMonth } from './runCalculation'
import { getLockedMonths } from './monthLock'
import { matchEmployee, onecReason } from './onec'
import { formatSom } from './format'
import { DATA_UPDATED_EVENT } from './autoFetchDesktop'

export const ONEC_PUSH_ACTOR = '1C (avtomatik)'

const same = (a, b) => a.employee_id === b.employee_id && a.amount === b.amount && a.date === b.date && a.month === b.month && (a.reason || '') === (b.reason || '')
const who = (item) => [item.employee_ivms_id && `IVMS ${item.employee_ivms_id}`, item.employee_name].filter(Boolean).join(', ') || '—'
const som = (n) => `${formatSom(n)} so'm`

/**
 * @param {{action: 'post'|'delete', doc_id, doc_number?, date?, month?, amount?, employee_ivms_id?, employee_name?, comment?}} item —
 *   desktop/onecPush.cjs tekshirib bergan
 * @param {{cfg?: {matchBy, mapping}, actor?: string}} opts
 * @returns {Promise<{status: 'created'|'updated'|'unchanged'|'deleted'|'not_found'|'pending'|'locked', message: string,
 *   reason?: 'unmatched'|'ambiguous'|'locked', employee_id?: string, months?: string[], warnings?: string[]}>}
 */
export async function applyOnecPush(item, { cfg = {}, actor = ONEC_PUSH_ACTOR } = {}) {
  if (!item?.doc_id) throw new Error('doc_id yo\'q')
  const label = item.doc_number ? `1C №${item.doc_number}` : '1C hujjati'
  const [advances, lockedList] = await Promise.all([db.listAdvances(), getLockedMonths()])
  const locked = new Set(lockedList)
  const existing = advances.filter((a) => a.onec_doc_id === item.doc_id)

  // yangi holat: avans (next) yoki qo'lda tanlash kerak (pending)
  let next = null
  let pending = null
  if (item.action !== 'delete') {
    const m = matchEmployee(item, await db.listEmployees(), cfg)
    if (!m.employee_id) {
      const many = m.candidates?.length > 0
      pending = {
        reason: many ? 'ambiguous' : 'unmatched',
        message: `${label}: xodim ${many ? 'aniq emas' : 'topilmadi'} (${who(item)}) — Dimed: Avanslar → «1C dan olish» oynasida tanlang`,
      }
    } else {
      next = { employee_id: m.employee_id, amount: item.amount, date: item.date, month: item.month, reason: onecReason(item), onec_doc_id: item.doc_id }
      // 1C bir xil hujjatni qayta yubordi — oy yopilgan bo'lsa ham xato emas
      if (existing.length === 1 && same(existing[0], next)) {
        return { status: 'unchanged', message: `${label}: o'zgarish yo'q`, employee_id: next.employee_id }
      }
      if (locked.has(item.month)) {
        next = null
        pending = { reason: 'locked', message: `${label}: ${item.month} oyi yopilgan — oy ochilgach «1C dan olish» oynasida qo'shing` }
      }
    }
  }
  // eski avans yopilgan oyda — tegmaymiz (oyni ochish yoki 1C hujjatini qaytarish kerak)
  const blocked = existing.find((a) => locked.has(a.month))
  if (blocked) {
    return { status: 'locked', message: `${label}: avans ${blocked.month} oyida, oy yopilgan — o'zgartirilmadi. Dimed'da oyni oching yoki 1C hujjatini avvalgi holatiga qaytaring` }
  }
  if (item.action === 'delete' && !existing.length) {
    return { status: 'not_found', message: `${label}: Dimed'da bu hujjatdan avans yo'q` }
  }

  const at = new Date().toISOString()
  const audit = []
  const months = new Set()
  for (const a of existing) {
    await db.deleteAdvance(a.id)
    months.add(a.month)
    audit.push({ at, by: actor, action: 'advance_delete', month: a.month, employee_id: a.employee_id, before: som(a.amount), note: a.reason || label })
  }
  if (next) {
    await db.createAdvance(next)
    months.add(next.month)
    audit.push({ at, by: actor, action: 'advance_add', month: next.month, employee_id: next.employee_id, after: som(next.amount), note: next.reason })
  }
  if (audit.length) await db.appendAudit(audit)

  // avans oylikka ta'sir qiladi; qayta hisob xatosi yozilgan avansni bekor qilmaydi
  const warnings = []
  for (const mo of [...months].sort()) {
    try {
      const r = await recalculateMonth(mo)
      if (r?.warnings?.length) warnings.push(...r.warnings)
    } catch (e) {
      warnings.push(`${mo}: qayta hisoblanmadi — ${e?.message || e}`)
    }
  }
  const done = { months: [...months].sort(), warnings }

  if (pending) {
    return { status: 'pending', ...pending, ...done, ...(existing.length ? { message: `${pending.message}. Eski avans o'chirildi` } : {}) }
  }
  if (item.action === 'delete') return { status: 'deleted', message: `${label}: avans o'chirildi (${som(existing[0].amount)})`, ...done }
  return {
    status: existing.length ? 'updated' : 'created',
    message: `${label}: avans ${existing.length ? 'yangilandi' : 'qo\'shildi'} — ${som(next.amount)}, ${next.date}`,
    employee_id: next.employee_id,
    ...done,
  }
}

/** LAN ko'prigidan (kind 'onec.push', foydalanuvchi roli 'onec'): yozadi va ochiq sahifalarni yangilaydi */
export async function handleOnecPushRequest(kind, p = {}) {
  if (kind !== 'onec.push') throw new Error(`Noma'lum 1C so'rovi: ${kind}`)
  const res = await applyOnecPush(p.item, { cfg: p.cfg || {} })
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(DATA_UPDATED_EVENT, { detail: { source: '1c', ...res } }))
  return res
}
