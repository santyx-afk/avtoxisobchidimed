// Windows ilova: avtomatik olishni haqiqiy terminal, hisob va Telegram bilan bog'laydi
import { runAutoFetch, shouldRunAutoFetch } from './autoFetch'
import { desktopAuto, desktopIsapi, desktopTelegram } from './desktop'
import { processIvmsFile } from './runCalculation'
import { loadMonthView } from './reportView'
import { isMonthLocked } from './monthLock'

export const DATA_UPDATED_EVENT = 'dimed:data-updated'

const deps = {
  isMonthLocked,
  fetchMonth: (m) => desktopIsapi.fetchMonth(m),
  processIvmsFile,
  loadMonthView,
  sendTelegram: (messages) => desktopTelegram.send(messages),
  setLast: (patch) => desktopAuto.setLast(patch),
}

/** Hozir bajarish (Dashboard/Sozlamalar tugmasi yoki jadval). notify — Telegram'ga ham yuborilsinmi */
export async function runDesktopAutoFetch({ notify = false, scheduled = false } = {}) {
  const cfg = await desktopAuto.getConfig()
  const result = await runAutoFetch({ cfg, notify, scheduled, deps })
  window.dispatchEvent(new CustomEvent(DATA_UPDATED_EVENT, { detail: result }))
  return result
}

/** Jadval tekshiruvi (har daqiqada): vaqti kelgan va terminal sozlangan bo'lsa ishga tushadi */
export async function autoFetchTick(now = new Date()) {
  const cfg = await desktopAuto.getConfig()
  if (!shouldRunAutoFetch(now, cfg, cfg.lastAutoDate)) return null
  const term = await desktopIsapi.getConfig()
  if (!term?.host || !term?.hasPassword) return null
  return runDesktopAutoFetch({ notify: true, scheduled: true })
}
