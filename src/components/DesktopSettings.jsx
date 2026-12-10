// Windows ilova sozlamalari: terminal (ISAPI), parol, zaxira nusxa.
import { useEffect, useState } from 'react'
import { Radio, KeyRound, HardDriveDownload, CheckCircle2, Loader2, AlertTriangle, Save, Upload, BellRing, Send, Play } from 'lucide-react'
import { Field, ConfirmDialog } from './ui'
import { desktopIsapi, desktopAuth, desktopBackup, desktopInfo, desktopAuto, desktopTelegram } from '../lib/desktop'
import { runDesktopAutoFetch } from '../lib/autoFetchDesktop'
import { formatDateTime } from '../lib/format'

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

export default function DesktopSettings() {
  return (
    <>
      <TerminalCard />
      <AutoFetchCard />
      <PasswordCard />
      <BackupCard />
    </>
  )
}
