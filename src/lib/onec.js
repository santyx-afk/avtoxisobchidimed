// 1C (MedHisob) avanslarini import qilish (20-band): moslash, dublikat (onec_doc_id) tekshiruvi, yaratish, qayta hisob.
// 1C dan olish — desktop main jarayonida (desktop/onec.cjs); bu yerda faqat ilova ma'lumot qatlami ishlatiladi.
import * as db from './db'
import { recalculateMonth } from './runCalculation'
import { getLockedMonths } from './monthLock'
import { localDate, shouldRunAutoFetch } from './autoFetch'
import { formatSom } from './format'

const CYR = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm',
  н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '',
  ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h',
}

/**
 * Ismni solishtirish uchun: kirill → lotin, apostrof/belgilar olib tashlanadi, o'xshash harflar birlashtiriladi
 * (x/h, q/k, ts/s, unlilar orasidagi y, ikki harf) — «Абрурахмонова» = «Abrurahmonova», «Хамракулова» = «Xamraqulova».
 */
export function looseName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[а-яёўқғҳ]/g, (c) => CYR[c] ?? c)
    .replace(/[ʻʼ'`‘’"]/g, '')
    .replace(/ts/g, 's')
    .replace(/x/g, 'h')
    .replace(/q/g, 'k')
    .replace(/w/g, 'v')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/([aeiou])y(?=[aeiou])/g, '$1') // «Ниязова»/«Niyazova», «-аев»/«-ayev»
    .replace(/([a-z])\1+/g, '$1')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ')
}

/** Qo'lda moslash kaliti (1C xodimi uchun) */
export function onecKey(item) {
  return item.employee_ivms_id ? `ivms:${item.employee_ivms_id}` : `name:${looseName(item.employee_name)}`
}

/** Qisqaroq ismning barcha so'zlari uzunrog'ida bor (1C da otasining ismi ham bo'lishi mumkin). strong — kamida 2 so'z */
function nameMatches(a, b, strong = true) {
  const x = a.split(' ')
  const y = b.split(' ')
  const [small, big] = x.length <= y.length ? [x, y] : [y, x]
  if (strong && small.length < 2 && x.length !== y.length) return false // bitta so'z bilan avtomatik moslashtirmaymiz
  return small.every((w) => big.includes(w))
}

/**
 * 1C xodimini ilova xodimiga moslash.
 * @returns {{employee_id?: string, how?: 'mapping'|'ivms'|'name', candidates?: Array}}
 */
export function matchEmployee(item, employees, { matchBy = 'ivms', mapping = {} } = {}) {
  const live = employees.filter((e) => !e.deleted)
  const mapped = mapping[onecKey(item)]
  if (mapped && live.some((e) => e.id === mapped)) return { employee_id: mapped, how: 'mapping' }
  if (matchBy === 'ivms' && item.employee_ivms_id) {
    const hit = live.filter((e) => String(e.ivms_person_id ?? '').trim() === String(item.employee_ivms_id))
    if (hit.length === 1) return { employee_id: hit[0].id, how: 'ivms' }
  }
  const n = looseName(item.employee_name)
  if (!n) return { candidates: [] }
  const exact = live.filter((e) => looseName(e.name) === n)
  const pool = exact.length ? exact : live.filter((e) => nameMatches(looseName(e.name), n))
  const active = pool.filter((e) => e.is_active !== false)
  const list = active.length ? active : pool
  if (list.length === 1) return { employee_id: list[0].id, how: 'name' }
  // aniq emas — tanlash uchun nomzodlar (bitta so'z mos kelganlari ham)
  const weak = list.length ? list : live.filter((e) => e.is_active !== false && nameMatches(looseName(e.name), n, false))
  return { candidates: weak.map((e) => ({ id: e.id, name: e.name })) }
}

export const ONEC_STATUS_LABEL = {
  new: 'Yangi',
  duplicate: 'Avval olingan',
  locked: 'Oy yopilgan',
  unmatched: 'Xodim topilmadi',
  ambiguous: 'Tanlash kerak',
}

/**
 * Import rejasi: har 1C qatori uchun xodim va holat.
 * @returns {Array<item & {key, employee_id, how, status, candidates}>}
 */
export function planOnecImport({ items, employees, advances, lockedMonths = [], cfg = {} }) {
  const imported = new Set(advances.map((a) => a.onec_doc_id).filter(Boolean))
  const locked = new Set(lockedMonths)
  return items.map((item) => {
    const m = matchEmployee(item, employees, cfg)
    let status = 'new'
    if (imported.has(item.doc_id)) status = 'duplicate'
    else if (locked.has(item.month)) status = 'locked'
    else if (!m.employee_id) status = m.candidates?.length ? 'ambiguous' : 'unmatched'
    return { ...item, key: onecKey(item), employee_id: m.employee_id || '', how: m.how || '', candidates: m.candidates || [], status }
  })
}

export function onecReason(item) {
  const num = item.doc_number ? ` №${item.doc_number}` : ''
  return `1C${num}${item.comment ? ` — ${item.comment}` : ''}`
}

/**
 * Tanlangan qatorlardan avans yaratadi (employee_id bor, holati 'new' yoki qo'lda moslangan),
 * dublikatni yangi ro'yxat bilan yana tekshiradi, keyin har oyni qayta hisoblaydi.
 */
export async function applyOnecImport(rows, { actor = '1C' } = {}) {
  const fresh = new Set((await db.listAdvances()).map((a) => a.onec_doc_id).filter(Boolean))
  const locked = new Set(await getLockedMonths())
  const created = []
  const skipped = []
  for (const r of rows) {
    if (!r.employee_id || fresh.has(r.doc_id) || locked.has(r.month)) {
      skipped.push(r)
      continue
    }
    await db.createAdvance({
      employee_id: r.employee_id,
      amount: r.amount,
      date: r.date,
      reason: onecReason(r),
      month: r.month,
      onec_doc_id: r.doc_id,
    })
    fresh.add(r.doc_id)
    created.push(r)
  }
  if (created.length) {
    const at = new Date().toISOString()
    await db.appendAudit(created.map((r) => ({
      at, by: actor, action: 'advance_add', month: r.month, employee_id: r.employee_id,
      after: `${formatSom(r.amount)} so'm`, note: onecReason(r),
    })))
  }
  const months = [...new Set(created.map((r) => r.month))].sort()
  const warnings = []
  for (const m of months) {
    const res = await recalculateMonth(m)
    if (res?.warnings?.length) warnings.push(...res.warnings)
  }
  return { created, skipped, months, warnings }
}

/**
 * Avtomatik import (kuniga bir marta): joriy oy (va oy boshida — o'tgan oy). Faqat aniq moslangan yangi qatorlar;
 * moslanmaganlar keyin «1C dan olish» oynasida qo'lda tanlanadi.
 * deps: { fetch(month) -> {ok, items, errors, error}, listEmployees, listAdvances, getLockedMonths, apply, setLast }
 */
export async function runOnecAuto({ now = new Date(), cfg, deps }) {
  const today = localDate(now)
  const month = today.slice(0, 7)
  const months = Number(today.slice(8, 10)) <= 5 ? [prevMonth(month), month] : [month]
  const summary = { at: now.toISOString(), ok: true, created: 0, pending: 0, errors: [] }
  try {
    const [employees, advances, lockedMonths] = await Promise.all([deps.listEmployees(), deps.listAdvances(), deps.getLockedMonths()])
    for (const m of months) {
      const res = await deps.fetch(m)
      if (!res?.ok) {
        summary.ok = false
        summary.errors.push(`${m}: ${res?.error || 'xatolik'}`)
        continue
      }
      if (res.errors?.length) summary.errors.push(...res.errors.map((e) => `${m}: ${e}`))
      const plan = planOnecImport({ items: res.items, employees, advances, lockedMonths, cfg })
      const ready = plan.filter((r) => r.status === 'new')
      summary.pending += plan.filter((r) => r.status === 'unmatched' || r.status === 'ambiguous').length
      if (ready.length) summary.created += (await deps.apply(ready)).created.length
    }
  } catch (e) {
    summary.ok = false
    summary.errors.push(e?.message || String(e))
  }
  // xato bo'lsa ham bugungi urinish yoziladi — har daqiqada qayta urinmasin
  await deps.setLast({ last: summary, lastAutoDate: today })
  return summary
}

function prevMonth(month) {
  const [y, m] = month.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

/** Jadval tekshiruvi (AutoFetchRunner har daqiqada chaqiradi) */
export function shouldRunOnecAuto(now, cfg) {
  if (!cfg?.url || cfg.mode === 'push') return false // push: 1C o'zi yuboradi, olish kerak emas
  return shouldRunAutoFetch(now, { fetchEnabled: cfg.autoEnabled, fetchTime: cfg.autoTime }, cfg.lastAutoDate)
}
