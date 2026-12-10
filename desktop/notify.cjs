// Avtomatik olish jadvali (23) va Telegram bildirishnoma (28) — main jarayon tomoni.
// Bot tokeni OS shifrlashi bilan saqlanadi (encrypt/decrypt main.cjs dan beriladi).

const TG_API = 'https://api.telegram.org'
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const TOKEN_RE = /^\d{5,}:[\w-]{20,}$/

const AUTO_DEFAULTS = {
  fetchEnabled: true, // har kuni terminaldan joriy oyni olish
  fetchTime: '23:00',
  tgEnabled: false,
  managerChatIds: '', // vergul bilan: 123456, -100987...
  notifyEmployees: false, // xodimning o'ziga ham (kartochkada chat ID bo'lsa)
}

/** "123, -100456 @kanal" -> ['123', '-100456', '@kanal'] (noto'g'rilari tashlanadi, takrorsiz) */
function parseChatIds(text) {
  const ids = String(text || '').split(/[\s,;]+/).filter((x) => /^-?\d{3,}$/.test(x) || /^@\w{4,}$/.test(x))
  return [...new Set(ids)]
}

/** Saqlangan sozlama + yangi kiritilgan qiymatlar (token faqat berilsa almashadi; '' — o'zgarmaydi) */
function mergeAutoConfig(saved, input, encrypt) {
  const cur = { ...AUTO_DEFAULTS, ...(saved || {}) }
  const inp = input || {}
  const next = { ...cur }
  if (inp.fetchEnabled !== undefined) next.fetchEnabled = !!inp.fetchEnabled
  if (inp.fetchTime !== undefined) {
    if (!TIME_RE.test(String(inp.fetchTime))) throw new Error('Vaqt noto\'g\'ri (SS:DD)')
    next.fetchTime = inp.fetchTime
  }
  if (inp.tgEnabled !== undefined) next.tgEnabled = !!inp.tgEnabled
  if (inp.managerChatIds !== undefined) next.managerChatIds = parseChatIds(inp.managerChatIds).join(', ')
  if (inp.notifyEmployees !== undefined) next.notifyEmployees = !!inp.notifyEmployees
  if (inp.token) {
    const t = String(inp.token).trim()
    if (!TOKEN_RE.test(t)) throw new Error('Bot tokeni noto\'g\'ri (BotFather bergan 123456:ABC... ko\'rinishida)')
    next.tgSecret = encrypt(t)
  }
  if (inp.clearToken) delete next.tgSecret
  delete next.token
  return next
}

/** Renderer uchun: token qaytarilmaydi, faqat bor/yo'qligi */
function publicAutoConfig(saved, token) {
  const rest = { ...AUTO_DEFAULTS, ...(saved || {}) }
  delete rest.tgSecret
  return { ...rest, hasToken: !!token }
}

async function tgCall(token, method, body, fetchImpl = globalThis.fetch) {
  if (!token) throw new Error('Telegram bot tokeni kiritilmagan')
  const res = await fetchImpl(`${TG_API}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  })
  let data = {}
  try { data = await res.json() } catch (e) { /* bo'sh javob */ }
  if (!data.ok) throw new Error(data.description ? `Telegram: ${data.description}` : `Telegram xatosi (${res.status})`)
  return data.result
}

/** [{chatId, text}] -> [{chatId, ok, error?}] (biri xato bo'lsa ham qolganlari yuboriladi) */
async function sendMessages(token, messages, fetchImpl) {
  const out = []
  for (const m of messages || []) {
    if (!m?.chatId || !m?.text) continue
    try {
      await tgCall(token, 'sendMessage', { chat_id: m.chatId, text: String(m.text).slice(0, 4000) }, fetchImpl)
      out.push({ chatId: m.chatId, ok: true })
    } catch (e) {
      out.push({ chatId: m.chatId, ok: false, error: e.message })
    }
  }
  return out
}

/** Botga yozgan oxirgi chatlar (chat ID ni topish uchun): [{id, name, type}] */
async function recentChats(token, fetchImpl) {
  const updates = await tgCall(token, 'getUpdates', { limit: 100 }, fetchImpl)
  const map = new Map()
  for (const u of updates || []) {
    const chat = (u.message || u.edited_message || u.channel_post || u.my_chat_member || {}).chat
    if (!chat?.id) continue
    const name = chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || String(chat.id)
    map.set(String(chat.id), { id: String(chat.id), name, type: chat.type })
  }
  return [...map.values()]
}

module.exports = { AUTO_DEFAULTS, parseChatIds, mergeAutoConfig, publicAutoConfig, tgCall, sendMessages, recentChats }
