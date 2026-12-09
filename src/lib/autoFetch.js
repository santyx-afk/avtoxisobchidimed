// Har kuni kechqurun terminaldan avtomatik olish (23) va Уход bosmaganlar haqida Telegram (28).
// Jadval renderer'da ishlaydi (hisob-kitob shu yerda), dastur ochiq (yoki yig'ilgan) turishi kerak.
import { isShiftBased } from './ranking'
import { formatDate } from './format'

const pad = (n) => String(n).padStart(2, '0')
const hm = (min) => (min == null ? '—' : `${pad(Math.floor((min % 1440) / 60))}:${pad(min % 60)}`)

/** Kompyuter vaqti bo'yicha sana: YYYY-MM-DD */
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** Belgilangan vaqtdan keyin va bugun hali avtomatik olinmagan bo'lsa — true */
export function shouldRunAutoFetch(now, cfg, lastAutoDate) {
  if (!cfg?.fetchEnabled) return false
  const [h, m] = String(cfg.fetchTime || '23:00').split(':').map(Number)
  if (now.getHours() * 60 + now.getMinutes() < h * 60 + m) return false
  return lastAutoDate !== localDate(now)
}

/** Olinadigan oylar: joriy oy; oldingi ishga tushish o'tgan oyda bo'lsa — o'sha oy ham (oxirgi kun to'liq bo'lsin) */
export function monthsToFetch(now, last) {
  const month = localDate(now).slice(0, 7)
  const prev = last?.month
  return prev && prev < month ? [prev, month] : [month]
}

/**
 * Berilgan kunda Приход bosib, Уход bosmaganlar. Smenali (two_shifts / duty_24h) xodimlar chiqariladi —
 * ularning Уход'i ertasi kuni bo'ladi.
 * @returns {Array<{employee, at}>} ism bo'yicha
 */
export function unclosedOnDate(view, date) {
  const out = []
  for (const r of view?.results || []) {
    if (isShiftBased(r.employee)) continue
    const day = (view.daysByEmp?.get(r.employee.id) || []).find((d) => d.date === date)
    const issue = (day?.issues || []).find((i) => i.type === 'unclosed_in')
    if (issue) out.push({ employee: r.employee, at: issue.at ?? null })
  }
  return out.sort((a, b) => a.employee.name.localeCompare(b.employee.name))
}

/** Ko'rsatiladigan kun: bugun ma'lumot bo'lsa bugun, bo'lmasa bugungacha bo'lgan oxirgi ma'lumotli kun */
export function latestDataDate(view, today) {
  let best = null
  for (const days of view?.daysByEmp?.values() || []) {
    for (const d of days) {
      const has = (d.sessions && d.sessions.length) || (d.issues && d.issues.length) || d.check_in
      if (has && d.date <= today && (!best || d.date > best)) best = d.date
    }
  }
  return best
}

export function managerMessage(date, items) {
  if (!items.length) return `✅ ${formatDate(date)}: hamma xodim Уход bosgan.`
  return [
    `🔔 ${formatDate(date)} — Уход bosilmagan: ${items.length} kishi`,
    ...items.map((x, i) => `${i + 1}. ${x.employee.name} — Приход ${hm(x.at)}`),
    '',
    'Tuzatish: Dimed Salary → Oylik hisoblash.',
  ].join('\n')
}

export function employeeMessage(date, item) {
  return `Assalomu alaykum, ${item.employee.name}. ${formatDate(date)} kuni Приход ${hm(item.at)} da bosilgan, `
    + 'lekin ketishda Уход bosilmagan. Kun kelmagan deb hisoblanmasligi uchun rahbariyatga murojaat qiling.'
}

/** Telegram xabarlari ro'yxati: rahbar(lar)ga umumiy, ixtiyoriy — xodimning o'ziga (kartochkada chat ID bo'lsa) */
export function buildTelegramMessages(cfg, date, items, error) {
  const managers = String(cfg?.managerChatIds || '').split(/[\s,;]+/).filter(Boolean)
  const text = error ? `⚠️ ${formatDate(date)}: terminaldan olib bo'lmadi — ${error}` : managerMessage(date, items)
  const out = managers.map((chatId) => ({ chatId, text }))
  if (!error && cfg?.notifyEmployees) {
    for (const x of items) {
      const chatId = String(x.employee.telegram_chat_id || '').trim()
      if (chatId) out.push({ chatId, text: employeeMessage(date, x) })
    }
  }
  return out
}

let running = false
export const isAutoFetchRunning = () => running

/**
 * Terminaldan oy(lar)ni olib hisoblaydi, bugungi Уход bosmaganlarni topadi, kerak bo'lsa Telegram'ga yuboradi.
 * deps — test uchun almashtiriladi.
 * @param {{ now?: Date, cfg: object, notify?: boolean, scheduled?: boolean, deps: object }} args
 */
export async function runAutoFetch({ now = new Date(), cfg, notify = false, scheduled = false, deps }) {
  if (running) return { ok: false, error: 'Olish allaqachon ketmoqda' }
  running = true
  const today = localDate(now)
  const month = today.slice(0, 7)
  const result = { at: now.toISOString(), date: today, month, ok: true, errors: [], count: 0, names: [], sent: null }
  try {
    for (const m of monthsToFetch(now, cfg?.last)) {
      try {
        if (await deps.isMonthLocked(m)) { if (m !== month) continue; throw new Error('oy yopilgan') }
        const res = await deps.fetchMonth(m)
        if (!res?.ok) throw new Error(res?.error || 'terminal javob bermadi')
        await deps.processIvmsFile({ html: res.html, fileName: res.fileName, source: 'isapi', expectedMonth: m })
      } catch (e) {
        result.errors.push(`${m}: ${e.message || e}`)
        if (m === month) result.ok = false
      }
    }
    let items = []
    if (result.ok) {
      items = unclosedOnDate(await deps.loadMonthView(month), today)
      result.count = items.length
      result.names = items.map((x) => x.employee.name)
    }
    if (notify && cfg?.tgEnabled) {
      const messages = buildTelegramMessages(cfg, today, items, result.ok ? null : result.errors.join('; '))
      if (messages.length) {
        const r = await deps.sendTelegram(messages)
        const results = r?.results || []
        result.sent = r?.ok
          ? { ok: results.every((x) => x.ok), total: results.length, failed: results.filter((x) => !x.ok).map((x) => x.error) }
          : { ok: false, total: 0, failed: [r?.error || 'yuborilmadi'] }
      }
    }
  } finally {
    running = false
  }
  await deps.setLast(scheduled ? { last: result, lastAutoDate: today } : { last: result })
  return result
}
