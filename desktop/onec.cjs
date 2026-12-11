// 1C (MedHisob) avanslari (20-band) — main jarayon tomoni.
// Uch usul: 'http' — ilova 1C HTTP-servisidan oladi (1C-TODO.md dagi JSON), 'odata' — 1C standart OData interfeysi,
// 'push' — 1C o'zi yuboradi (Kassadan xarajat o'tkazilganda, HTTPConnector bilan; qabul — desktop/onecPush.cjs).
// Parol/token OS shifrlashi bilan saqlanadi (encrypt/decrypt main.cjs dan beriladi). Avanslarni yaratish —
// renderer'da (ma'lumot qatlami, bitta yozuvchi); bu modul faqat oladi va bir xil ko'rinishga keltiradi.

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const MODES = ['http', 'odata', 'push']

const ONEC_DEFAULTS = {
  mode: 'http', // 'http' | 'odata' | 'push'
  url: '', // http: .../hs/dimed/advances ; odata: .../odata/standard.odata
  pushPort: 8789, // push: 1C shu portga yuboradi (http://<ilova IP>:8789/onec/advance)
  username: '',
  matchBy: 'ivms', // 'ivms' | 'name' — xodimni moslash
  autoEnabled: false, // har kuni (shu vaqtda) joriy oy avanslarini olish
  autoTime: '22:30',
  odataEntity: 'Document_Аванс',
  odataAmountField: 'СуммаДокумента',
  odataEmployeeField: 'Сотрудник/Description', // nav-maydon bo'lsa $expand qilinadi
  odataIvmsField: '', // ixtiyoriy: xodimning IVMS ID saqlangan maydon (masalan Сотрудник/IVMS_ID)
  mapping: {}, // qo'lda moslash: { 'name:...' | 'ivms:...': employee_id }
}

function cleanUrl(text) {
  const u = String(text || '').trim().replace(/\/+$/, '')
  if (!u) return ''
  let parsed
  try { parsed = new URL(u) } catch { throw new Error('1C manzili noto\'g\'ri (http://server/baza/...)') }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('1C manzili http:// yoki https:// bilan boshlansin')
  return u
}

/** Saqlangan sozlama + yangi qiymatlar (parol faqat berilsa almashadi) */
function mergeOnecConfig(saved, input, encrypt) {
  const cur = { ...ONEC_DEFAULTS, ...(saved || {}) }
  const inp = input || {}
  const next = { ...cur }
  if (inp.mode !== undefined) {
    if (!MODES.includes(inp.mode)) throw new Error('Usul noto\'g\'ri')
    next.mode = inp.mode
  }
  if (inp.pushPort !== undefined) {
    const port = Number(inp.pushPort)
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Port 1024–65535 oralig\'ida bo\'lsin')
    next.pushPort = port
  }
  if (inp.url !== undefined) next.url = cleanUrl(inp.url)
  if (inp.username !== undefined) next.username = String(inp.username).trim()
  if (inp.matchBy !== undefined) next.matchBy = inp.matchBy === 'name' ? 'name' : 'ivms'
  if (inp.autoEnabled !== undefined) next.autoEnabled = !!inp.autoEnabled
  if (inp.autoTime !== undefined) {
    if (!TIME_RE.test(String(inp.autoTime))) throw new Error('Vaqt noto\'g\'ri (SS:DD)')
    next.autoTime = inp.autoTime
  }
  for (const k of ['odataEntity', 'odataAmountField', 'odataEmployeeField', 'odataIvmsField']) {
    if (inp[k] !== undefined) next[k] = String(inp[k]).trim()
  }
  if (inp.mapping !== undefined) {
    const m = {}
    for (const [k, v] of Object.entries(inp.mapping || {})) if (k && v) m[String(k)] = String(v)
    next.mapping = m
  }
  if (inp.password) next.secret = encrypt(String(inp.password))
  if (inp.clearPassword) delete next.secret
  if (next.mode !== 'push' && next.autoEnabled && !next.url) throw new Error('Avtomatik olish uchun 1C manzilini kiriting')
  return next
}

/** Renderer'ga — parolsiz va push tokenisiz (token alohida: onec:pushStatus) */
function publicOnecConfig(saved, hasPassword) {
  const rest = { ...ONEC_DEFAULTS, ...(saved || {}) }
  delete rest.secret
  delete rest.pushSecret
  return { ...rest, hasPassword: !!hasPassword }
}

// ---------- push: qo'lda tanlash kutayotgan 1C avanslari (xodim topilmadi / oy yopilgan) ----------
const INBOX_MAX = 500

/**
 * 1C so'rovi natijasidan keyin kutish ro'yxati: 'pending' — qo'shiladi (eskisi almashadi), boshqasi — olib tashlanadi.
 * Ro'yxat «1C dan olish» oynasida ko'rinadi (onec:fetch push rejimida shu yerdan beradi).
 */
function inboxApply(inbox, item, result, at = new Date().toISOString()) {
  const list = (Array.isArray(inbox) ? inbox : []).filter((x) => x && x.doc_id !== item.doc_id)
  if (result?.status === 'pending' && item.action !== 'delete') {
    const rest = { ...item }
    delete rest.action
    list.push({ ...rest, reason: result.reason || '', received_at: at })
  }
  return list.slice(-INBOX_MAX)
}

/** Oy bo'yicha kutayotganlar — normalizeOnec bergan ko'rinishda */
function inboxForMonth(inbox, month) {
  return (Array.isArray(inbox) ? inbox : [])
    .filter((x) => x && x.month === month)
    .map(({ doc_id, doc_number, date, month: m, amount, employee_ivms_id, employee_name, comment }) => ({ doc_id, doc_number, date, month: m, amount, employee_ivms_id, employee_name, comment }))
}

function monthRange(month) {
  if (!MONTH_RE.test(month)) throw new Error('Oy noto\'g\'ri (YYYY-MM)')
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return { from: `${month}-01T00:00:00`, to: `${next}-01T00:00:00` }
}

// 1C OData so'rov parametrlarida `$` aynan shunday turishi kerak (URLSearchParams uni %24 qiladi)
const enc = (s) => encodeURIComponent(s).replace(/%2F/g, '/')

/** So'rov manzili */
function buildOnecUrl(cfg, month) {
  if (!cfg.url) throw new Error('1C manzili kiritilmagan')
  if (cfg.mode === 'odata') {
    const { from, to } = monthRange(month)
    const filter = `Date ge datetime'${from}' and Date lt datetime'${to}' and Posted eq true and DeletionMark eq false`
    const expand = [...new Set([cfg.odataEmployeeField, cfg.odataIvmsField, cfg.odataAmountField]
      .filter((f) => f && f.includes('/')).map((f) => f.split('/')[0]))]
    let q = `$format=json&$filter=${enc(filter)}`
    if (expand.length) q += `&$expand=${enc(expand.join(','))}`
    return `${cfg.url}/${enc(cfg.odataEntity || ONEC_DEFAULTS.odataEntity)}?${q}`
  }
  monthRange(month)
  return `${cfg.url}${cfg.url.includes('?') ? '&' : '?'}month=${month}`
}

/** 'Сотрудник/Description' kabi yo'l bo'yicha qiymat */
function pick(row, path) {
  if (!path) return undefined
  return String(path).split('/').reduce((v, k) => (v == null ? undefined : v[k]), row)
}

function toAmount(v) {
  const n = typeof v === 'string' ? Number(v.replace(/\s/g, '').replace(',', '.')) : Number(v)
  return Number.isFinite(n) ? Math.round(n) : NaN
}

/**
 * Javobni bir xil ko'rinishga keltiradi.
 * @returns {{items: Array<{doc_id, doc_number, date, month, amount, employee_ivms_id, employee_name, comment}>, errors: string[]}}
 */
function normalizeOnec(json, cfg, month) {
  const items = []
  const errors = []
  const mode = cfg?.mode === 'odata' ? 'odata' : 'http'
  let rows
  if (mode === 'odata') rows = Array.isArray(json?.value) ? json.value : null
  else rows = Array.isArray(json) ? json : Array.isArray(json?.items) ? json.items : null
  if (!rows) throw new Error(mode === 'odata' ? '1C javobida "value" ro\'yxati yo\'q' : '1C javobida "items" ro\'yxati yo\'q')

  rows.forEach((r, i) => {
    let it
    if (mode === 'odata') {
      if (r.DeletionMark === true || r.Posted === false) return
      it = {
        doc_id: r.Ref_Key,
        doc_number: r.Number,
        date: r.Date,
        amount: pick(r, cfg.odataAmountField || ONEC_DEFAULTS.odataAmountField),
        employee_name: pick(r, cfg.odataEmployeeField || ONEC_DEFAULTS.odataEmployeeField),
        employee_ivms_id: pick(r, cfg.odataIvmsField),
        comment: r.Комментарий ?? r.Comment,
      }
    } else {
      const emp = r.employee && typeof r.employee === 'object' ? r.employee : {}
      it = {
        doc_id: r.doc_id,
        doc_number: r.doc_number,
        date: r.date,
        month: r.month,
        amount: r.amount,
        employee_name: emp.name ?? r.employee_name,
        employee_ivms_id: emp.ivms_id ?? r.employee_ivms_id,
        comment: r.comment,
      }
    }
    const docId = it.doc_id == null ? '' : String(it.doc_id).trim()
    const date = String(it.date || '').slice(0, 10)
    const amount = toAmount(it.amount)
    const name = String(it.employee_name || '').trim()
    const ivms = it.employee_ivms_id == null ? '' : String(it.employee_ivms_id).trim()
    const label = `${i + 1}-qator${docId ? ` (${docId})` : ''}`
    if (!docId) return errors.push(`${label}: doc_id yo'q`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return errors.push(`${label}: sana noto'g'ri`)
    if (!(amount > 0)) return errors.push(`${label}: summa noto'g'ri`)
    if (!name && !ivms) return errors.push(`${label}: xodim ko'rsatilmagan`)
    const m = MONTH_RE.test(String(it.month || '')) ? it.month : date.slice(0, 7)
    if (month && m !== month) return // boshqa oyniki
    items.push({
      doc_id: docId,
      doc_number: it.doc_number == null ? '' : String(it.doc_number).trim(),
      date, month: m, amount,
      employee_ivms_id: ivms,
      employee_name: name,
      comment: it.comment == null ? '' : String(it.comment).trim(),
    })
  })
  // bir javobda takror doc_id — bittasi
  const seen = new Set()
  const unique = items.filter((x) => (seen.has(x.doc_id) ? (errors.push(`Takror doc_id: ${x.doc_id}`), false) : seen.add(x.doc_id)))
  return { items: unique, errors }
}

/** 1C dan oy avanslari */
async function fetchOnecAdvances(cfg, password, month, { fetchImpl = fetch, timeoutMs = 30000 } = {}) {
  const url = buildOnecUrl(cfg, month)
  const headers = { Accept: 'application/json' }
  if (cfg.username) headers.Authorization = 'Basic ' + Buffer.from(`${cfg.username}:${password || ''}`, 'utf8').toString('base64')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let res
  try {
    res = await fetchImpl(url, { headers, signal: ctrl.signal })
  } catch (err) {
    throw new Error(err?.name === 'AbortError' ? '1C javob bermadi (vaqt tugadi)' : `1C ga ulanib bo'lmadi: ${err?.cause?.code || err?.message || err}`)
  } finally {
    clearTimeout(timer)
  }
  if (res.status === 401 || res.status === 403) throw new Error('1C login yoki paroli noto\'g\'ri (yoki huquq yo\'q)')
  if (res.status === 404) throw new Error('1C manzili topilmadi (404) — HTTP-servis/OData nashr qilinganini tekshiring')
  const text = await res.text()
  if (!res.ok) throw new Error(`1C xatosi ${res.status}: ${text.slice(0, 200)}`)
  let json
  try { json = JSON.parse(text.replace(/^\uFEFF/, '')) } catch { throw new Error('1C javobi JSON emas') }
  return normalizeOnec(json, cfg, month)
}

module.exports = { ONEC_DEFAULTS, mergeOnecConfig, publicOnecConfig, buildOnecUrl, normalizeOnec, fetchOnecAdvances, monthRange, inboxApply, inboxForMonth }
