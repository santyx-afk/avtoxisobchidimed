// Windows ilova: 1C avanslarini olishni haqiqiy 1C ulanishi va ma'lumot qatlami bilan bog'laydi (20-band)
import { desktopOnec } from './desktop'
import * as db from './db'
import { getLockedMonths } from './monthLock'
import { applyOnecImport, planOnecImport, runOnecAuto, shouldRunOnecAuto } from './onec'
import { DATA_UPDATED_EVENT } from './autoFetchDesktop'

/** «1C dan olish» oynasi uchun: 1C qatorlari + import rejasi (push usulida — qo'lda tanlash kutayotganlar) */
export async function loadOnecPlan(month) {
  const cfg = await desktopOnec.getConfig()
  if (cfg?.mode !== 'push' && !cfg?.url) throw new Error('1C ulanishi sozlanmagan: Sozlamalar → «1C (MedHisob)»')
  const res = await desktopOnec.fetch(month)
  if (!res?.ok) throw new Error(res?.error || '1C dan olib bo\'lmadi')
  const [employees, advances, lockedMonths] = await Promise.all([db.listEmployees(), db.listAdvances(), getLockedMonths()])
  return { cfg, errors: res.errors || [], rows: planOnecImport({ items: res.items, employees, advances, lockedMonths, cfg }) }
}

/** Qo'lda moslangan xodimlarni eslab qolish (keyingi oy avtomatik mos keladi) */
export async function rememberOnecMapping(cfg, rows) {
  const add = {}
  for (const r of rows) if (r.employee_id && r.how === 'manual') add[r.key] = r.employee_id
  if (!Object.keys(add).length) return
  await desktopOnec.setConfig({ mapping: { ...(cfg.mapping || {}), ...add } })
}

export async function importOnecRows(cfg, rows, actor) {
  const res = await applyOnecImport(rows, { actor: actor ? `${actor} (1C)` : '1C' })
  await rememberOnecMapping(cfg, res.created)
  // push: qo'shilganlari kutish ro'yxatidan olinadi
  if (cfg?.mode === 'push' && res.created.length) await desktopOnec.inboxRemove(res.created.map((r) => r.doc_id))
  window.dispatchEvent(new CustomEvent(DATA_UPDATED_EVENT, { detail: res }))
  return res
}

/** Jadval tekshiruvi (har daqiqada) */
let running = false
export async function onecAutoTick(now = new Date()) {
  if (running) return null
  const cfg = await desktopOnec.getConfig()
  if (!shouldRunOnecAuto(now, cfg)) return null
  running = true
  const res = await runOnecAuto({
    now, cfg,
    deps: {
      fetch: (m) => desktopOnec.fetch(m),
      listEmployees: () => db.listEmployees(),
      listAdvances: () => db.listAdvances(),
      getLockedMonths,
      apply: (rows) => applyOnecImport(rows, { actor: '1C (avtomatik)' }),
      setLast: (patch) => desktopOnec.setLast(patch),
    },
  }).finally(() => { running = false })
  if (res.created) window.dispatchEvent(new CustomEvent(DATA_UPDATED_EVENT, { detail: res }))
  return res
}
