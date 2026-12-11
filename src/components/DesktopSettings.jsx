// Windows ilova sozlamalari: terminal (ISAPI), parol, zaxira nusxa.
import { useEffect, useState } from 'react'
import { Radio, KeyRound, HardDriveDownload, CheckCircle2, Loader2, AlertTriangle, Save, Upload, BellRing, Send, Play, Network, Wand2, Bot, Copy, Landmark, RefreshCw, Download, Printer } from 'lucide-react'
import { Field, ConfirmDialog, Modal } from './ui'
import { desktopIsapi, desktopAuth, desktopBackup, desktopInfo, desktopAuto, desktopTelegram, desktopLan, desktopMcp, desktopOnec, desktopUpdate } from '../lib/desktop'
import * as db from '../lib/db'
import { runDesktopAutoFetch } from '../lib/autoFetchDesktop'
import { formatDateTime } from '../lib/format'
import { passwordSheetHtml, printHtml } from '../lib/passwordSheet'

const Notice = ({ ok, children }) => (
  <p className={`mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-sm ${ok ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300'}`}>
    {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
    <span>{children}</span>
  </p>
)

function TerminalCard() {
  const [cfg, setCfg] = useState(null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)
  const set = (k, v) => { setCfg((c) => ({ ...c, [k]: v })); setMsg(null) }

  useEffect(() => { desktopIsapi.getConfig().then(setCfg).catch(() => setCfg({})) }, [])

  const payload = () => ({
    scheme: cfg.scheme, host: cfg.host, port: cfg.port, username: cfg.username,
    timezone: cfg.timezone, pageSize: cfg.pageSize, verifyTls: cfg.verifyTls,
    ...(password ? { password } : {}),
  })

  async function save() {
    setBusy('save')
    try {
      await desktopIsapi.setConfig(payload())
      setPassword('')
      setCfg(await desktopIsapi.getConfig())
      setMsg({ ok: true, text: 'Terminal sozlamalari saqlandi.' })
    } finally { setBusy('') }
  }

  async function test() {
    setBusy('test')
    setMsg(null)
    try {
      const r = await desktopIsapi.test(payload())
      if (!r.ok) { setMsg({ ok: false, text: r.error }); return }
      setMsg({
        ok: true,
        text: `Ulanish muvaffaqiyatli. Oxirgi 24 soatda ${r.events} ta hodisa (${r.persons} tasi ism bilan, ${r.stateful} tasida Приход/Уход belgisi bor).`,
      })
    } finally { setBusy('') }
  }

  if (!cfg) return null
  return (
    <div className="card p-5">
      <div className="mb-4 flex items-center gap-2">
        <Radio className="h-5 w-5 text-emerald-500" />
        <h3 className="font-semibold text-slate-800 dark:text-slate-100">Turniket (Hikvision terminal)</h3>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="IP manzil" hint="masalan 192.168.1.64">
          <input className="input" value={cfg.host || ''} onChange={(e) => set('host', e.target.value)} placeholder="192.168.1.64" />
        </Field>
        <Field label="Port" hint="bo'sh = standart (80 / 443)">
          <input className="input tabular" value={cfg.port || ''} onChange={(e) => set('port', e.target.value)} placeholder="80" />
        </Field>
        <Field label="Login">
          <input className="input" value={cfg.username || ''} onChange={(e) => set('username', e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Parol" hint={cfg.hasPassword ? 'Saqlangan (o\'zgartirish uchun yangisini kiriting)' : 'Terminal paroli'}>
          <input className="input" type="password" value={password} onChange={(e) => { setPassword(e.target.value); setMsg(null) }} placeholder={cfg.hasPassword ? '••••••••' : ''} autoComplete="new-password" />
        </Field>
        <Field label="Protokol">
          <select className="input" value={cfg.scheme || 'http'} onChange={(e) => set('scheme', e.target.value)}>
            <option value="http">http</option>
            <option value="https">https</option>
          </select>
        </Field>
        <Field label="Vaqt zonasi" hint="Toshkent: +05:00">
          <input className="input tabular" value={cfg.timezone || ''} onChange={(e) => set('timezone', e.target.value)} placeholder="+05:00" />
        </Field>
        <Field label="Sahifa hajmi" hint="bir so'rovda nechta yozuv (30 — ishonchli)">
          <input type="number" min="1" max="200" className="input tabular" value={cfg.pageSize ?? 30} onChange={(e) => set('pageSize', e.target.value)} />
        </Field>
        {cfg.scheme === 'https' && (
          <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-600 dark:text-slate-300">
            <input type="checkbox" checked={Boolean(cfg.verifyTls)} onChange={(e) => set('verifyTls', e.target.checked)} />
            Sertifikatni tekshirish
          </label>
        )}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn-primary" onClick={save} disabled={Boolean(busy)}>
          {busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Saqlash
        </button>
        <button className="btn-secondary" onClick={test} disabled={Boolean(busy) || !cfg.host}>
          {busy === 'test' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radio className="h-4 w-4" />} Ulanishni tekshirish
        </button>
      </div>
      {msg && <Notice ok={msg.ok}>{msg.text}</Notice>}
    </div>
  )
}

function PasswordCard() {
  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [newPw2, setNewPw2] = useState('')
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  async function change() {
    if (newPw !== newPw2) { setMsg({ ok: false, text: 'Yangi parollar bir xil emas' }); return }
    setBusy(true)
    try {
      const r = await desktopAuth.change(oldPw, newPw)
      if (r.ok) { setOldPw(''); setNewPw(''); setNewPw2('') }
      setMsg({ ok: r.ok, text: r.ok ? "Parol o'zgartirildi." : r.error })
    } finally { setBusy(false) }
  }

  return (
    <div className="card p-5">
      <div className="mb-4 flex items-center gap-2">
        <KeyRound className="h-5 w-5 text-brand-500" />
        <h3 className="font-semibold text-slate-800 dark:text-slate-100">Dastur paroli</h3>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field label="Joriy parol"><input className="input" type="password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} autoComplete="current-password" /></Field>
        <Field label="Yangi parol"><input className="input" type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" /></Field>
        <Field label="Takrorlang"><input className="input" type="password" value={newPw2} onChange={(e) => setNewPw2(e.target.value)} autoComplete="new-password" /></Field>
      </div>
      <button className="btn-secondary mt-4" onClick={change} disabled={busy || !oldPw || !newPw}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Parolni o'zgartirish
      </button>
      {msg && <Notice ok={msg.ok}>{msg.text}</Notice>}
    </div>
  )
}

function BackupCard() {
  const [msg, setMsg] = useState(null)
  const [confirm, setConfirm] = useState(false)
  const [extra, setExtra] = useState(null)
  const info = desktopInfo()
  useEffect(() => { desktopBackup.getExtra?.().then(setExtra).catch(() => {}) }, [])
  async function extraAction(fn) {
    const r = await fn()
    if (!r?.canceled) setExtra(await desktopBackup.getExtra())
    if (r && r.ok === false && !r.canceled) setMsg({ ok: false, text: r.error || 'Zaxira olinmadi' })
  }

  async function save() {
    const r = await desktopBackup.save()
    if (r.ok) setMsg({ ok: true, text: `Zaxira nusxa saqlandi: ${r.path}` })
    else if (!r.canceled) setMsg({ ok: false, text: r.error || 'Saqlab bo\'lmadi' })
  }
  async function restore() {
    setConfirm(false)
    const r = await desktopBackup.restore()
    if (r.ok) window.location.reload()
    else if (!r.canceled) setMsg({ ok: false, text: r.error || 'Tiklab bo\'lmadi' })
  }

  return (
    <div className="card p-5">
      <div className="mb-4 flex items-center gap-2">
        <HardDriveDownload className="h-5 w-5 text-amber-500" />
        <h3 className="font-semibold text-slate-800 dark:text-slate-100">Ma'lumotlar va zaxira</h3>
      </div>
      <p className="text-sm text-slate-500 dark:text-slate-400">
        Barcha ma'lumot shu kompyuterda saqlanadi (internet kerak emas). Dastur har kuni avtomatik zaxira nusxa oladi
        (oxirgi 14 kun). Muhim bo'lsa, qo'shimcha nusxani flesh-diskka saqlab qo'ying.
      </p>
      <p className="mt-2 break-all text-xs text-slate-400">Papka: {info.dataDir} · versiya {info.version}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn-secondary" onClick={save}><HardDriveDownload className="h-4 w-4" /> Zaxira nusxani saqlash</button>
        <button className="btn-secondary" onClick={() => setConfirm(true)}><Upload className="h-4 w-4" /> Zaxiradan tiklash</button>
      </div>
      <div className="mt-4 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
        <p className="font-medium text-slate-700 dark:text-slate-200">Qo'shimcha avtomatik zaxira (ikkinchi disk yoki fleshka)</p>
        <p className="mt-0.5 text-xs text-slate-500">Har kuni (dastur ochilganda va ochiq tursa har soatda tekshirib) shu papkaga nusxa olinadi, oxirgi 14 kun saqlanadi.</p>
        {extra?.extraDir ? (
          <p className="mt-2 break-all text-xs text-slate-500">Papka: <b>{extra.extraDir}</b>{extra.last && (
            <span className={extra.last.ok ? 'text-emerald-600' : 'text-red-600'}> · oxirgi: {new Date(extra.last.at).toLocaleString('ru-RU')} — {extra.last.ok ? 'olindi' : extra.last.error}</span>
          )}</p>
        ) : <p className="mt-2 text-xs text-amber-600">Papka tanlanmagan</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <button className="btn-secondary btn-sm" onClick={() => extraAction(desktopBackup.chooseExtra)}>Papkani tanlash</button>
          {extra?.extraDir && <button className="btn-secondary btn-sm" onClick={() => extraAction(desktopBackup.runExtra)}>Hozir zaxiralash</button>}
          {extra?.extraDir && <button className="btn-ghost btn-sm" onClick={() => extraAction(desktopBackup.clearExtra)}>O'chirish</button>}
        </div>
      </div>
      {msg && <Notice ok={msg.ok}>{msg.text}</Notice>}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={restore}
        title="Zaxiradan tiklash"
        message="Tanlangan zaxira fayli hozirgi ma'lumotlar o'rniga qo'yiladi (hozirgisi ham alohida nusxada saqlab qo'yiladi). Davom etasizmi?"
        confirmText="Ha, tiklash"
        danger={false}
      />
    </div>
  )
}

const mb = (n) => `${(n / 1048576).toFixed(1)} MB`

/** Avtomatik yangilanish (30): GitHub Releases → yuklab olish → zaxira → o'rnatish */
function UpdateCard() {
  const [st, setSt] = useState(null)
  const [busy, setBusy] = useState('')
  const [progress, setProgress] = useState(null)
  const [msg, setMsg] = useState(null)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    if (!window.dimed?.update) return undefined
    desktopUpdate.status().then(setSt).catch(() => {})
    const offS = desktopUpdate.onStatus(setSt)
    const offP = desktopUpdate.onProgress(setProgress)
    return () => { offS?.(); offP?.() }
  }, [])

  async function check() {
    setBusy('check'); setMsg(null)
    try {
      const r = await desktopUpdate.check()
      setSt(r)
      if (r.error) setMsg({ ok: false, text: r.error })
      else if (!r.available) setMsg({ ok: true, text: `Eng oxirgi versiya o'rnatilgan (${r.current})` })
    } finally { setBusy('') }
  }
  async function download() {
    setBusy('download'); setMsg(null); setProgress(null)
    try {
      const r = await desktopUpdate.download()
      if (r.ok) setMsg({ ok: true, text: `Yuklab olindi va tekshirildi (${r.verified === 'sha512' ? 'sha512' : r.verified === 'size' ? 'hajm' : 'avval yuklangan'}). Endi o'rnatishingiz mumkin.` })
      else setMsg({ ok: false, text: r.error })
    } finally { setBusy('') }
  }
  async function install() {
    setConfirm(false); setBusy('install'); setMsg(null)
    const r = await desktopUpdate.install()
    if (r.ok) setMsg({ ok: true, text: `Zaxira olindi: ${r.backup}. Ilova yopilib, yangi versiya o'rnatiladi…` })
    else { setMsg({ ok: false, text: r.error }); setBusy('') }
  }

  const pct = progress?.total ? Math.round((progress.received / progress.total) * 100) : null
  return (
    <div className="card p-5">
      <div className="mb-4 flex items-center gap-2">
        <RefreshCw className="h-5 w-5 text-sky-500" />
        <h3 className="font-semibold text-slate-800 dark:text-slate-100">Yangilanish</h3>
      </div>
      <p className="text-sm text-slate-500 dark:text-slate-400">
        Dastur yangi versiyani GitHub'dan o'zi tekshiradi (ishga tushganda va har 6 soatda). O'rnatishdan oldin
        ma'lumotlarning zaxira nusxasi avtomatik olinadi.
      </p>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        Joriy versiya: <b>{st?.current || desktopInfo().version}</b>
        {st?.latest && <> · oxirgi chiqqan: <b>{st.latest}</b></>}
        {st?.checkedAt && <span className="text-xs text-slate-400"> · tekshirildi {formatDateTime(st.checkedAt)}</span>}
      </p>
      {st?.available && (
        <div className="mt-3 rounded-xl bg-sky-50 p-3 text-sm text-sky-800 dark:bg-sky-500/10 dark:text-sky-200">
          <p className="font-medium">Yangi versiya bor: {st.latest}{st.size ? ` (${mb(st.size)})` : ''}</p>
          {st.notes && <p className="mt-1 max-h-32 overflow-auto whitespace-pre-line text-xs opacity-80">{st.notes}</p>}
        </div>
      )}
      {busy === 'download' && (
        <div className="mt-3">
          <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div className="h-full bg-sky-500 transition-all" style={{ width: `${pct ?? 5}%` }} />
          </div>
          <p className="mt-1 text-xs text-slate-500">{progress ? `${mb(progress.received)}${progress.total ? ` / ${mb(progress.total)}` : ''}` : 'Boshlanmoqda…'}</p>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn-secondary" onClick={check} disabled={!!busy}>
          {busy === 'check' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Tekshirish
        </button>
        {st?.available && !st.downloaded && (
          <button className="btn-primary" onClick={download} disabled={!!busy}>
            {busy === 'download' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Yuklab olish
          </button>
        )}
        {st?.available && st.downloaded && (
          <button className="btn-primary" onClick={() => setConfirm(true)} disabled={!!busy}>
            {busy === 'install' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Yangilash
          </button>
        )}
      </div>
      {msg && <Notice ok={msg.ok}>{msg.text}</Notice>}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={install}
        title="Yangilash"
        message={`Avval ma'lumotlar zaxirasi olinadi, keyin dastur yopilib ${st?.latest || ''} versiya o'rnatiladi va qayta ochiladi. Davom etasizmi?`}
        confirmText="Ha, yangilash"
        danger={false}
      />
    </div>
  )
}

/** Har kuni avtomatik olish (23) va Telegram bildirishnoma (28) */
function AutoFetchCard() {
  const [cfg, setCfg] = useState(null)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)
  const [chats, setChats] = useState(null)
  const reload = () => desktopAuto.getConfig().then(setCfg).catch(() => {})
  useEffect(() => { reload() }, [])
  const set = (k, v) => { setCfg((c) => ({ ...c, [k]: v })); setMsg(null) }
  const payload = () => ({
    fetchEnabled: cfg.fetchEnabled, fetchTime: cfg.fetchTime, tgEnabled: cfg.tgEnabled,
    managerChatIds: cfg.managerChatIds, notifyEmployees: cfg.notifyEmployees, ...(token ? { token } : {}),
  })

  async function act(name, fn) {
    setBusy(name)
    setMsg(null)
    try { await fn() } catch (e) { setMsg({ ok: false, text: e.message || String(e) }) } finally { setBusy('') }
  }
  const save = () => act('save', async () => {
    const r = await desktopAuto.setConfig(payload())
    if (!r.ok) throw new Error(r.error)
    setToken('')
    await reload()
    setMsg({ ok: true, text: 'Saqlandi' })
  })
  const test = () => act('test', async () => {
    const r = await desktopTelegram.test({ managerChatIds: cfg.managerChatIds, ...(token ? { token } : {}) })
    if (!r.ok) throw new Error(r.error)
    setMsg({ ok: true, text: 'Test xabar yuborildi — Telegram\'ni tekshiring' })
  })
  const findChats = () => act('chats', async () => {
    const r = await desktopTelegram.chats(token ? { token } : {})
    if (!r.ok) throw new Error(r.error)
    setChats(r.chats)
  })
  const runNow = () => act('run', async () => {
    const r = await runDesktopAutoFetch({ notify: true })
    await reload()
    setMsg(r.ok ? { ok: true, text: `Olindi. Уход bosmaganlar: ${r.count}` } : { ok: false, text: r.errors?.join('; ') || r.error })
  })
  const addChat = (id) => set('managerChatIds', [...new Set([...String(cfg.managerChatIds || '').split(/[\s,;]+/).filter(Boolean), id])].join(', '))

  if (!cfg) return null
  const last = cfg.last
  return (
    <div className="card p-5">
      <div className="mb-4 flex items-center gap-2">
        <BellRing className="h-5 w-5 text-amber-500" />
        <h3 className="font-semibold text-slate-800 dark:text-slate-100">Avtomatik olish va Telegram</h3>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
          <input type="checkbox" checked={!!cfg.fetchEnabled} onChange={(e) => set('fetchEnabled', e.target.checked)} />
          Har kuni terminaldan joriy oyni avtomatik olish
        </label>
        <Field label="Vaqti" hint="Dastur ochiq (yoki yig'ilgan) turishi kerak">
          <input type="time" className="input tabular" value={cfg.fetchTime || '23:00'} onChange={(e) => set('fetchTime', e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 sm:col-span-2">
          <input type="checkbox" checked={!!cfg.tgEnabled} onChange={(e) => set('tgEnabled', e.target.checked)} />
          Telegram: Уход bosmaganlar ro'yxatini rahbarga yuborish (avtomatik olishdan keyin)
        </label>
        <Field label="Bot tokeni" hint={cfg.hasToken ? 'Saqlangan (almashtirish uchun yangisini kiriting)' : '@BotFather → /newbot bergan token'}>
          <input className="input" type="password" value={token} onChange={(e) => { setToken(e.target.value); setMsg(null) }} placeholder={cfg.hasToken ? '••••••••' : '123456:ABC...'} autoComplete="new-password" />
        </Field>
        <Field label="Rahbar chat ID (vergul bilan)" hint="Rahbar botga /start yozsin, keyin «Chat ID topish»">
          <input className="input tabular" value={cfg.managerChatIds || ''} onChange={(e) => set('managerChatIds', e.target.value)} placeholder="123456789" />
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 sm:col-span-2">
          <input type="checkbox" checked={!!cfg.notifyEmployees} onChange={(e) => set('notifyEmployees', e.target.checked)} />
          Xodimning o'ziga ham yuborish (Ishchilar kartochkasida Telegram chat ID kiritilganlarga)
        </label>
      </div>
      {chats && (
        <div className="mt-3 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
          {chats.length === 0 ? <p className="text-slate-500">Botga hali hech kim yozmagan. Telegram'da botni oching va /start bosing.</p> : (
            <ul className="space-y-1">
              {chats.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2">
                  <span>{c.name} <span className="tabular text-slate-500">({c.id})</span></span>
                  <button className="btn-ghost btn-sm" onClick={() => addChat(c.id)}>Rahbarga qo'shish</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn-primary" onClick={save} disabled={!!busy}>{busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Saqlash</button>
        <button className="btn-secondary" onClick={findChats} disabled={!!busy || (!token && !cfg.hasToken)}>Chat ID topish</button>
        <button className="btn-secondary" onClick={test} disabled={!!busy || (!token && !cfg.hasToken)}><Send className="h-4 w-4" /> Test xabar</button>
        <button className="btn-secondary" onClick={runNow} disabled={!!busy}>{busy === 'run' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Hozir bajarish</button>
      </div>
      {last && (
        <p className="mt-3 text-xs text-slate-500">
          Oxirgi: {formatDateTime(last.at)} — {last.ok ? `olindi, Уход bosmaganlar: ${last.count}` : `xato: ${(last.errors || []).join('; ')}`}
          {last.sent && (last.sent.ok ? ` · Telegram: ${last.sent.total} ta yuborildi` : ` · Telegram xatosi: ${(last.sent.failed || []).join('; ')}`)}
        </p>
      )}
      {msg && <Notice ok={msg.ok}>{msg.text}</Notice>}
    </div>
  )
}

const PUSH_STATUS_LABEL = {
  created: "qo'shildi", updated: 'yangilandi', unchanged: "o'zgarmadi", deleted: "o'chirildi", not_found: "avans yo'q edi",
  pending: 'qo\'lda tanlash kerak', locked: 'oy yopilgan',
}

/** 1C o'zi yuboradi (push): server holati, 1C konstantalariga kiritiladigan manzil va token */
function OnecPushPanel({ saved }) {
  const [st, setSt] = useState(null)
  const [msg, setMsg] = useState(null)
  const reload = () => desktopOnec.pushStatus().then(setSt).catch(() => {})
  useEffect(() => {
    reload()
    const t = setInterval(reload, 10e3) // oxirgi qabul va kutayotganlar soni yangilanib tursin
    return () => clearInterval(t)
  }, [saved])
  const copy = (text) => navigator.clipboard?.writeText(text).then(() => setMsg({ ok: true, text: 'Nusxa olindi' })).catch(() => setMsg({ ok: false, text: 'Nusxa olib bo\'lmadi' }))
  const regen = async () => {
    if (!window.confirm('Yangi token yaratilsinmi? Eskisi ishlamay qoladi — 1C dagi DimedAppToken konstantasini ham almashtirish kerak.')) return
    setSt(await desktopOnec.newPushToken())
    setMsg({ ok: true, text: 'Yangi token yaratildi — 1C ga kiriting' })
  }

  if (!st) return null
  if (st.mode !== 'push') return <p className="mt-4 text-sm text-amber-600 dark:text-amber-400">«Saqlash» ni bosing — qabul qilish ishga tushadi.</p>
  const urls = st.addresses.length ? st.addresses.map((a) => `http://${a}:${st.port}`) : [`http://<shu kompyuter IP>:${st.port}`]
  const last = st.last
  return (
    <div className="mt-4 space-y-3 rounded-xl bg-slate-50 p-4 text-sm dark:bg-slate-800/50">
      <p className={st.running ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
        {st.running ? `● Qabul qilmoqda — port ${st.port}` : `● Ishlamayapti${st.error ? `: ${st.error}` : ''}`}
      </p>
      <div>
        <div className="mb-1 text-xs text-slate-500">1C: konstanta <code>DimedAppURL</code> (1C serveri shu manzilni ko'rishi kerak)</div>
        {urls.map((u) => (
          <div key={u} className="flex items-center gap-2">
            <code className="tabular rounded bg-white px-2 py-1 dark:bg-slate-900">{u}</code>
            <button className="btn-ghost btn-sm" onClick={() => copy(u)}><Copy className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>
      <div>
        <div className="mb-1 text-xs text-slate-500">1C: konstanta <code>DimedAppToken</code></div>
        <div className="flex flex-wrap items-center gap-2">
          <code className="tabular break-all rounded bg-white px-2 py-1 dark:bg-slate-900">{st.token || '—'}</code>
          <button className="btn-ghost btn-sm" onClick={() => copy(st.token)} disabled={!st.token}><Copy className="h-3.5 w-3.5" /></button>
          <button className="btn-ghost btn-sm" onClick={regen}><RefreshCw className="h-3.5 w-3.5" /> Yangi token</button>
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Windows xavfsizlik devori (firewall) {st.port}-portga kirishni so'rasa — «Ruxsat berish» (faqat lokal tarmoq). Avans 1C da o'tkazilgach odatda 1 daqiqada keladi; Dimed yopiq bo'lsa 1C navbatda saqlab, keyin qayta yuboradi.
      </p>
      {st.inboxCount > 0 && (
        <p className="text-amber-700 dark:text-amber-400">Qo'lda tanlash kutmoqda: {st.inboxCount} ta (xodim topilmadi yoki oy yopilgan) — Avanslar → «1C dan olish».</p>
      )}
      {last && (
        <p className="text-xs text-slate-500">
          Oxirgi qabul: {formatDateTime(last.at)} — {last.doc_number ? `№${last.doc_number}` : last.doc_id}{last.action === 'delete' ? ' (bekor)' : ''}: {PUSH_STATUS_LABEL[last.status] || last.status}
          {last.message ? ` · ${last.message}` : ''}
        </p>
      )}
      {msg && <Notice ok={msg.ok}>{msg.text}</Notice>}
    </div>
  )
}

/** 1C (MedHisob) avanslari (20): ulanish (olish yoki 1C o'zi yuboradi), xodimni moslash, avtomatik olish */
function OnecCard() {
  const [cfg, setCfg] = useState(null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null)
  const [savedAt, setSavedAt] = useState(0)
  const reload = () => desktopOnec.getConfig().then(setCfg).catch(() => {})
  useEffect(() => { reload() }, [])
  const set = (k, v) => { setCfg((c) => ({ ...c, [k]: v })); setMsg(null) }
  const FIELDS = ['mode', 'url', 'pushPort', 'username', 'matchBy', 'autoEnabled', 'autoTime', 'odataEntity', 'odataAmountField', 'odataEmployeeField', 'odataIvmsField']
  const payload = () => ({ ...Object.fromEntries(FIELDS.map((k) => [k, cfg[k]])), ...(password ? { password } : {}) })

  async function act(name, fn) {
    setBusy(name)
    setMsg(null)
    try { await fn() } catch (e) { setMsg({ ok: false, text: e.message || String(e) }) } finally { setBusy('') }
  }
  const save = () => act('save', async () => {
    const r = await desktopOnec.setConfig(payload())
    setSavedAt(Date.now())
    if (!r.ok) throw new Error(r.error)
    setPassword('')
    await reload()
    setMsg({ ok: true, text: 'Saqlandi' })
  })
  const test = () => act('test', async () => {
    const month = new Date().toISOString().slice(0, 7)
    const r = await desktopOnec.fetch(month, payload())
    if (!r.ok) throw new Error(r.error)
    setMsg({ ok: true, text: `Ulandi. ${month}: ${r.items.length} ta avans${r.errors.length ? `, ${r.errors.length} ta noto'g'ri qator (${r.errors.slice(0, 3).join('; ')})` : ''}` })
  })
  const clearMapping = () => act('map', async () => {
    const r = await desktopOnec.setConfig({ mapping: {} })
    if (!r.ok) throw new Error(r.error)
    await reload()
    setMsg({ ok: true, text: 'Qo\'lda moslashlar tozalandi' })
  })

  if (!cfg) return null
  const odata = cfg.mode === 'odata'
  const push = cfg.mode === 'push'
  const mapCount = Object.keys(cfg.mapping || {}).length
  const last = cfg.last
  return (
    <div className="card p-5">
      <div className="mb-1 flex items-center gap-2">
        <Landmark className="h-5 w-5 text-brand-500" />
        <h3 className="font-semibold text-slate-800 dark:text-slate-100">1C (MedHisob) — avanslar</h3>
      </div>
      <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
        {push
          ? '1C da «Kassadan xarajat» (Xodimga maosh) o\'tkazilganda avans o\'zi keladi; qayta o\'tkazilsa — yangilanadi, bekor qilinsa — o\'chadi. '
          : 'Avanslar 1C dan olinadi (Avanslar → «1C dan olish»). Bir hujjat ikki marta olinmaydi. '}
        1C tomonida nima qilish kerakligi — <code>1C-TODO.md</code>.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Usul">
          <select className="input" value={cfg.mode} onChange={(e) => set('mode', e.target.value)}>
            <option value="push">1C o'zi yuboradi (Connector, nashr shart emas)</option>
            <option value="http">HTTP-servis (ilova 1C dan oladi)</option>
            <option value="odata">OData (standart interfeys)</option>
          </select>
        </Field>
        {push ? (
          <Field label="Qabul qilish porti" hint="1C shu portga yuboradi">
            <input className="input tabular" type="number" min="1024" max="65535" value={cfg.pushPort ?? 8789} onChange={(e) => set('pushPort', Number(e.target.value))} />
          </Field>
        ) : (
          <>
            <Field label="Manzil" hint={odata ? 'http://server/baza/odata/standard.odata' : 'http://server/baza/hs/dimed/advances'}>
              <input className="input" value={cfg.url || ''} onChange={(e) => set('url', e.target.value)} placeholder={odata ? 'http://192.168.1.10/MedHisob/odata/standard.odata' : 'http://192.168.1.10/MedHisob/hs/dimed/advances'} />
            </Field>
            <Field label="1C login">
              <input className="input" value={cfg.username || ''} onChange={(e) => set('username', e.target.value)} autoComplete="off" />
            </Field>
            <Field label="1C parol" hint={cfg.hasPassword ? 'Saqlangan (almashtirish uchun yangisini kiriting)' : 'Windows shifrlashi bilan saqlanadi'}>
              <input className="input" type="password" value={password} onChange={(e) => { setPassword(e.target.value); setMsg(null) }} placeholder={cfg.hasPassword ? '••••••••' : ''} autoComplete="new-password" />
            </Field>
          </>
        )}
        <Field label="Xodimni moslash" hint={`Topilmaganini «1C dan olish» oynasida bir marta tanlang — eslab qolinadi${mapCount ? ` (hozir ${mapCount} ta)` : ''}`}>
          <select className="input" value={cfg.matchBy} onChange={(e) => set('matchBy', e.target.value)}>
            <option value="ivms">IVMS ID (bo'lmasa — F.I.Sh.)</option>
            <option value="name">F.I.Sh. bo'yicha</option>
          </select>
        </Field>
        {!push && (
          <div className="flex flex-col justify-end gap-2">
            <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
              <input type="checkbox" checked={!!cfg.autoEnabled} onChange={(e) => set('autoEnabled', e.target.checked)} />
              Har kuni avtomatik olish (aniq moslanganlari)
            </label>
            <input type="time" className="input tabular" value={cfg.autoTime || '22:30'} onChange={(e) => set('autoTime', e.target.value)} disabled={!cfg.autoEnabled} />
          </div>
        )}
        {odata && (
          <>
            <Field label="Hujjat (entity)" hint="masalan Document_Аванс">
              <input className="input" value={cfg.odataEntity || ''} onChange={(e) => set('odataEntity', e.target.value)} />
            </Field>
            <Field label="Summa maydoni">
              <input className="input" value={cfg.odataAmountField || ''} onChange={(e) => set('odataAmountField', e.target.value)} />
            </Field>
            <Field label="Xodim F.I.Sh. maydoni" hint="masalan Сотрудник/Description">
              <input className="input" value={cfg.odataEmployeeField || ''} onChange={(e) => set('odataEmployeeField', e.target.value)} />
            </Field>
            <Field label="Xodim IVMS ID maydoni (ixtiyoriy)" hint="masalan Сотрудник/IVMS_ID">
              <input className="input" value={cfg.odataIvmsField || ''} onChange={(e) => set('odataIvmsField', e.target.value)} />
            </Field>
          </>
        )}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn-primary" onClick={save} disabled={!!busy}>{busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Saqlash</button>
        {!push && <button className="btn-secondary" onClick={test} disabled={!!busy || !cfg.url}>{busy === 'test' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Ulanishni tekshirish</button>}
        {mapCount > 0 && <button className="btn-ghost" onClick={clearMapping} disabled={!!busy}>Moslashlarni tozalash</button>}
      </div>
      {push && <OnecPushPanel saved={savedAt} />}
      {!push && last && (
        <p className="mt-3 text-xs text-slate-500">
          Oxirgi avtomatik: {formatDateTime(last.at)} — {last.ok ? `${last.created} ta avans qo'shildi` : 'xato'}
          {last.pending ? ` · ${last.pending} ta xodim moslanmagan (qo'lda oling)` : ''}
          {last.errors?.length ? ` · ${last.errors.slice(0, 3).join('; ')}` : ''}
        </p>
      )}
      {msg && <Notice ok={msg.ok}>{msg.text}</Notice>}
    </div>
  )
}

/** Parol berish/o'zgartirish oynasi: parol ochiq ko'rinadi (xodimga berish uchun), «Yaratish» — tasodifiy */
function PasswordDialog({ open, title, withName, onClose, onSubmit }) {
  const [name, setName] = useState('')
  const [pw, setPw] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  useEffect(() => { if (open) { setName(''); setPw(''); setError(''); setDone('') } }, [open])
  async function submit(e) {
    e.preventDefault()
    const r = await onSubmit({ name, password: pw })
    if (r?.ok) setDone(pw)
    else setError(r?.error || 'Saqlanmadi')
  }
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      {done ? (
        <div className="space-y-3 text-sm">
          <p className="text-emerald-700 dark:text-emerald-400">Saqlandi. Parolni egasiga bering (keyin ko'rinmaydi):</p>
          <p className="tabular rounded-xl bg-slate-100 px-3 py-2 text-center text-lg font-bold tracking-wider dark:bg-slate-800">{done}</p>
          <div className="flex justify-end"><button className="btn-primary" onClick={onClose}>Tayyor</button></div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          {withName && (
            <Field label="Ism"><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
          )}
          <Field label="Parol" hint="Kamida 6 belgi; boshqa foydalanuvchinikidan farq qilishi kerak">
            <div className="flex gap-2">
              <input className="input tabular" value={pw} onChange={(e) => { setPw(e.target.value); setError('') }} autoComplete="off" autoFocus={!withName} />
              <button type="button" className="btn-secondary shrink-0" onClick={async () => setPw(await desktopLan.generatePassword())}>
                <Wand2 className="h-4 w-4" /> Yaratish
              </button>
            </div>
          </Field>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>Bekor qilish</button>
            <button type="submit" className="btn-primary">Saqlash</button>
          </div>
        </form>
      )}
    </Modal>
  )
}

/** Lokal tarmoq (16) va parollar (37): parollar faqat shu yerda (Windows ilovada) boshqariladi */
function LanCard() {
  const [status, setStatus] = useState(null)
  const [form, setForm] = useState({ enabled: false, port: 8787 })
  const [users, setUsers] = useState([])
  const [employees, setEmployees] = useState([])
  const [msg, setMsg] = useState(null)
  const [dialog, setDialog] = useState(null) // { title, withName, submit }
  const [confirm, setConfirm] = useState(null) // user
  const [bulkAsk, setBulkAsk] = useState(false)
  const [sheet, setSheet] = useState(null) // [{ employee_id, name, password }] — faqat shu oynada, saqlanmaydi
  const reload = async () => {
    const [st, us, emps] = await Promise.all([desktopLan.getStatus(), desktopLan.listUsers(), db.listEmployees()])
    setStatus(st)
    setForm({ enabled: !!st.enabled, port: st.port })
    setUsers(us)
    setEmployees(emps)
  }
  useEffect(() => { reload().catch(() => {}) }, [])

  async function saveServer() {
    setMsg(null)
    const r = await desktopLan.setConfig({ enabled: form.enabled, port: Number(form.port) })
    if (r.ok) setMsg({ ok: true, text: form.enabled ? 'Server ishga tushdi' : "Server o'chirildi" })
    else setMsg({ ok: false, text: r.error })
    await reload()
  }
  const managers = users.filter((u) => u.role === 'manager')
  const byEmp = new Map(users.filter((u) => u.role === 'employee').map((u) => [u.employee_id, u]))
  const empRows = employees.filter((e) => e.is_active || byEmp.has(e.id)).sort((a, b) => a.name.localeCompare(b.name))
  const orphanUsers = users.filter((u) => u.role === 'employee' && !employees.some((e) => e.id === u.employee_id))
  const openDialog = (title, withName, submit) => setDialog({ title, withName, submit: async (v) => { const r = await submit(v); if (r?.ok) reload(); return r } })
  const changePw = (u) => openDialog(`Parolni o'zgartirish — ${u.name}`, false, ({ password }) => desktopLan.setPassword(u.id, password))
  const withoutPw = employees.filter((e) => e.is_active && !byEmp.has(e.id))
  const address = status?.addresses?.length ? `http://${status.addresses[0]}:${status.port}` : ''

  async function giveAll() {
    setBulkAsk(false)
    setMsg(null)
    const r = await desktopLan.addEmployeesBulk(withoutPw.map((e) => ({ employee_id: e.id, name: e.name })))
    if (!r?.ok) { setMsg({ ok: false, text: r?.error || 'Parollar yaratilmadi' }); return }
    await reload()
    if (r.result.length) setSheet(r.result)
    else setMsg({ ok: true, text: 'Hamma faol xodimda parol bor' })
  }
  async function copySheet() {
    const text = [...sheet].sort((a, b) => a.name.localeCompare(b.name)).map((r) => `${r.name} — ${r.password}`).join('\n')
    try { await navigator.clipboard.writeText(`${address ? `${address}\n\n` : ''}${text}`); setMsg({ ok: true, text: 'Ro\'yxat nusxalandi' }) } catch (e) { setMsg({ ok: false, text: 'Nusxa olib bo\'lmadi' }) }
  }

  if (!status) return null
  return (
    <div className="card p-5">
      <div className="mb-4 flex items-center gap-2">
        <Network className="h-5 w-5 text-brand-500" />
        <h3 className="font-semibold text-slate-800 dark:text-slate-100">Lokal tarmoq (brauzer orqali kirish) va parollar</h3>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex items-center gap-2 pb-2 text-sm text-slate-700 dark:text-slate-200">
          <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} /> Yoqish
        </label>
        <Field label="Port"><input className="input tabular w-28" value={form.port} onChange={(e) => setForm({ ...form, port: e.target.value })} /></Field>
        <button className="btn-primary" onClick={saveServer}><Save className="h-4 w-4" /> Saqlash</button>
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {status.running
          ? <>Ishlayapti. Shu tarmoqdagi kompyuter/telefondan oching: {status.addresses.map((a) => <b key={a} className="tabular mr-2">http://{a}:{status.port}</b>)}</>
          : status.error ? <span className="text-red-600">{status.error}</span> : "O'chirilgan."}
        {' '}Faqat lokal tarmoq manzillariga ruxsat. Windows Firewall so'rasa — «Ruxsat berish» (Private).
        Dastur ochiq turishi kerak; 5 marta xato parol — 5 daqiqa blok.
      </p>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="font-medium text-slate-700 dark:text-slate-200">Boshqaruvchilar (to'liq huquq)</p>
            <button className="btn-secondary btn-sm" onClick={() => openDialog("Boshqaruvchi qo'shish", true, ({ name, password }) => desktopLan.addUser({ role: 'manager', name, password }))}>Qo'shish</button>
          </div>
          {managers.length === 0 && <p className="text-sm text-slate-400">Hali yo'q</p>}
          {managers.map((u) => (
            <div key={u.id} className="flex items-center gap-2 border-b border-slate-100 py-1.5 text-sm dark:border-slate-800">
              <span className="flex-1">{u.name}</span>
              <button className="btn-ghost btn-sm" onClick={() => changePw(u)}>Parol</button>
              <button className="btn-ghost btn-sm text-red-600" onClick={() => setConfirm(u)}>O'chirish</button>
            </div>
          ))}
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="font-medium text-slate-700 dark:text-slate-200">Xodimlar (faqat o'z davomati)</p>
            {withoutPw.length > 0 && (
              <button className="btn-secondary btn-sm" onClick={() => setBulkAsk(true)} title="Paroli yo'q faol xodimlarga avtomatik parol va chop etiladigan varaqa">
                Hammaga parol berish ({withoutPw.length})
              </button>
            )}
          </div>
          <div className="max-h-72 overflow-y-auto">
            {empRows.map((e) => {
              const u = byEmp.get(e.id)
              return (
                <div key={e.id} className="flex items-center gap-2 border-b border-slate-100 py-1.5 text-sm dark:border-slate-800">
                  <span className="flex-1 truncate">{e.name}{!e.is_active && <span className="badge-slate ml-1">nofaol — kira olmaydi</span>}</span>
                  {u ? (
                    <>
                      <span className="badge-green">parol bor</span>
                      <button className="btn-ghost btn-sm" onClick={() => changePw(u)}>O'zgartirish</button>
                      <button className="btn-ghost btn-sm text-red-600" onClick={() => setConfirm(u)}>O'chirish</button>
                    </>
                  ) : (
                    <button className="btn-secondary btn-sm" onClick={() => openDialog(`Parol berish — ${e.name}`, false, ({ password }) => desktopLan.addUser({ role: 'employee', name: e.name, employee_id: e.id, password }))}>Parol berish</button>
                  )}
                </div>
              )
            })}
            {orphanUsers.map((u) => (
              <div key={u.id} className="flex items-center gap-2 border-b border-slate-100 py-1.5 text-sm dark:border-slate-800">
                <span className="flex-1 truncate">{u.name} <span className="badge-slate">o'chirilgan xodim</span></span>
                <button className="btn-ghost btn-sm text-red-600" onClick={() => setConfirm(u)}>O'chirish</button>
              </div>
            ))}
          </div>
        </div>
      </div>
      {msg && <Notice ok={msg.ok}>{msg.text}</Notice>}

      <PasswordDialog open={!!dialog} title={dialog?.title} withName={dialog?.withName} onClose={() => setDialog(null)} onSubmit={(v) => dialog.submit(v)} />
      <ConfirmDialog
        open={bulkAsk}
        onClose={() => setBulkAsk(false)}
        onConfirm={giveAll}
        title="Hammaga parol berish"
        message={`Paroli yo'q ${withoutPw.length} ta faol xodimga avtomatik noyob parol yaratiladi. Keyin «ism — parol» varaqasi chiqadi: uni chop etib, qirqib tarqating. Parollar xeshlangan holda saqlanadi — varaqa faqat bir marta ko'rsatiladi.`}
        confirmText="Ha, yaratish"
        danger={false}
      />
      <Modal open={!!sheet} onClose={() => setSheet(null)} title={`Yangi parollar — ${sheet?.length || 0} ta xodim`} size="lg">
        {sheet && (
          <div className="space-y-3">
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
              Bu oyna yopilgach parollarni qayta ko'rib bo'lmaydi (faqat yangisini berish mumkin). Avval chop eting yoki nusxa oling.
            </p>
            {!address && <p className="text-xs text-slate-500">Server o'chiq — varaqada manzil o'rniga namuna yoziladi. Avval serverni yoqsangiz, manzil ham chiqadi.</p>}
            <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700">
              <table className="w-full text-sm">
                <tbody>
                  {[...sheet].sort((a, b) => a.name.localeCompare(b.name)).map((r) => (
                    <tr key={r.employee_id} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                      <td className="px-3 py-1.5">{r.name}</td>
                      <td className="px-3 py-1.5 text-right font-mono font-semibold tracking-wider">{r.password}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button className="btn-secondary" onClick={copySheet}><Copy className="h-4 w-4" /> Nusxa olish</button>
              <button className="btn-primary" onClick={() => printHtml(passwordSheetHtml({ rows: sheet, address }))}><Printer className="h-4 w-4" /> Chop etish</button>
            </div>
          </div>
        )}
      </Modal>
      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={async () => { await desktopLan.removeUser(confirm.id); setConfirm(null); reload() }}
        title="Parolni o'chirish"
        message={`${confirm?.name} endi lokal tarmoq orqali kira olmaydi. O'chirilsinmi?`}
      />
    </div>
  )
}

/** AI (MCP) ulanishi (15): Claude Desktop kabi AI ilova shu dastur ma'lumotlarini o'qiydi va tasdiq bilan o'zgartiradi */
function McpCard() {
  const [st, setSt] = useState(null)
  const [form, setForm] = useState({ enabled: false, port: 8788 })
  const [msg, setMsg] = useState(null)
  const reload = () => desktopMcp.getStatus().then((s) => { setSt(s); setForm({ enabled: !!s.enabled, port: s.port }) }).catch(() => {})
  useEffect(() => { reload() }, [])
  async function save(extra = {}) {
    setMsg(null)
    const r = await desktopMcp.setConfig({ enabled: form.enabled, port: Number(form.port), ...extra })
    setMsg(r.ok ? { ok: true, text: extra.newToken ? 'Yangi token yaratildi' : 'Saqlandi' } : { ok: false, text: r.error })
    reload()
  }
  if (!st) return null
  const snippet = JSON.stringify(st.claudeConfig, null, 2)
  return (
    <div className="card p-5">
      <div className="mb-4 flex items-center gap-2">
        <Bot className="h-5 w-5 text-violet-500" />
        <h3 className="font-semibold text-slate-800 dark:text-slate-100">AI (MCP) ulanishi</h3>
      </div>
      <p className="mb-3 text-sm text-slate-500">
        Claude Desktop kabi AI ilova xodimlar, oy hisobi, muammoli kunlar va avanslarni o'qiydi; kunni tuzatish, avans qo'shish va
        qayta hisoblash — faqat sizning tasdig'ingiz bilan, shu dastur orqali (audit logda «AI (MCP)»). Faqat shu kompyuterdan (127.0.0.1, token bilan).
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex items-center gap-2 pb-2 text-sm text-slate-700 dark:text-slate-200">
          <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} /> Yoqish
        </label>
        <Field label="Port"><input className="input tabular w-28" value={form.port} onChange={(e) => setForm({ ...form, port: e.target.value })} /></Field>
        <button className="btn-primary" onClick={() => save()}><Save className="h-4 w-4" /> Saqlash</button>
        {st.enabled && <button className="btn-ghost" onClick={() => save({ newToken: true })}>Tokenni yangilash</button>}
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {st.running ? <span className="text-emerald-600">Ishlayapti (127.0.0.1:{st.port}).</span> : st.error ? <span className="text-red-600">{st.error}</span> : "O'chirilgan — AI faqat o'qiy oladi (dastur yopiq rejimi)."}
      </p>
      <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-200">Claude Desktop → Settings → Developer → Edit Config (claude_desktop_config.json):</p>
      <pre className="mt-1 max-h-56 overflow-auto rounded-xl bg-slate-900 p-3 text-xs text-slate-100">{snippet}</pre>
      <button className="btn-secondary btn-sm mt-2" onClick={() => navigator.clipboard?.writeText(snippet).then(() => setMsg({ ok: true, text: 'Nusxa olindi' }))}>
        <Copy className="h-3.5 w-3.5" /> Nusxa olish
      </button>
      {msg && <Notice ok={msg.ok}>{msg.text}</Notice>}
    </div>
  )
}

export default function DesktopSettings() {
  return (
    <>
      <TerminalCard />
      <AutoFetchCard />
      <OnecCard />
      <LanCard />
      <McpCard />
      <PasswordCard />
      <BackupCard />
      <UpdateCard />
    </>
  )
}
