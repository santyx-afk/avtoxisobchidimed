import { useCallback, useEffect, useState } from 'react'
import { LogOut, Send, AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react'
import { Modal, Field, PageLoader } from '../components/ui'
import { useAuth } from '../lib/auth'
import { lanCall } from '../lib/lanDb'
import { formatSom, formatMonth, formatDate } from '../lib/format'
import { sessionsText, issueDetail, problemIssues, isProblemDay, timePairFor } from '../lib/dayEdit'
import logoIcon from '../assets/dimed-icon.svg'

const me = (kind, payload) => lanCall('/api/me', { kind, payload })

const STATUS = {
  pending: ['Kutilmoqda', 'badge-amber', Clock],
  approved: ['Tasdiqlandi', 'badge-green', CheckCircle2],
  rejected: ['Rad etildi', 'badge-red', XCircle],
}

/** LAN: xodim o'z davomati, muammoli kunlari va oy natijasini ko'radi; xato kun uchun tuzatish so'rovi yuboradi (37) */
export default function EmployeePortal() {
  const { user, logout } = useAuth()
  const [months, setMonths] = useState(null)
  const [month, setMonth] = useState('')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [ask, setAsk] = useState(null) // { date, in, out, note }
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    me('months').then((list) => { setMonths(list); setMonth(list[0] || '') }).catch((e) => setError(e.message))
  }, [])
  const load = useCallback(() => {
    if (!month) return
    setData(null)
    me('month', { month }).then(setData).catch((e) => setError(e.message))
  }, [month])
  useEffect(() => { load() }, [load])

  async function send(e) {
    e.preventDefault()
    setBusy(true)
    try {
      await me('createRequest', ask)
      setAsk(null)
      load()
    } catch (err) {
      setAsk((a) => ({ ...a, error: err.message }))
    } finally {
      setBusy(false)
    }
  }

  if (!months && !error) return <PageLoader />
  const s = data?.summary
  const reqByDate = new Map((data?.requests || []).map((r) => [r.date, r]))
  const days = (data?.days || []).filter((d) => !onlyProblems || isProblemDay(d))
  const problemCount = (data?.days || []).filter(isProblemDay).length

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <img src={logoIcon} alt="Dimed" className="h-8 w-8" />
        <div className="flex-1">
          <p className="font-semibold text-slate-800 dark:text-slate-100">{user?.nickname}</p>
          <p className="text-xs text-slate-500">Mening davomatim</p>
        </div>
        <button className="btn-ghost btn-sm" onClick={logout}><LogOut className="h-4 w-4" /> Chiqish</button>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 p-4">
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
        {months?.length === 0 && <p className="text-sm text-slate-500">Hali hisoblangan oy yo'q.</p>}
        {months?.length > 0 && (
          <select className="input w-auto" value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => <option key={m} value={m}>{formatMonth(m)}</option>)}
          </select>
        )}
        {month && !data && !error && <PageLoader />}

        {data && (
          <>
            {s ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label="Qo'lga (net)" value={`${formatSom(s.net_salary)} so'm`} strong />
                <Stat label="Kelgan kunlar" value={`${s.work_days ?? 0}${s.expected_work_days ? ` / ${s.expected_work_days}` : ''}`} />
                <Stat label="Kechikish" value={`${s.total_late_minutes || 0} daq`} />
                <Stat label="Avans" value={`${formatSom(s.advance_deduction || 0)} so'm`} />
              </div>
            ) : <p className="text-sm text-slate-500">Bu oy uchun hisobingiz yo'q.</p>}
            {s?.notes && <p className="whitespace-pre-line rounded-xl bg-white p-3 text-xs text-slate-500 dark:bg-slate-900">{s.notes}</p>}

            <div className="card p-4">
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <h3 className="font-semibold text-slate-800 dark:text-slate-100">Kunlar</h3>
                {problemCount > 0 && <span className="badge-amber"><AlertTriangle className="h-3 w-3" /> {problemCount} muammoli kun</span>}
                <label className="ml-auto flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                  <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} /> Faqat muammoli
                </label>
              </div>
              {data.locked && <p className="mb-2 text-xs text-slate-500">Oy yopilgan — so'rov yuborib bo'lmaydi.</p>}
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {days.map((d) => {
                  const req = reqByDate.get(d.date)
                  const problem = isProblemDay(d)
                  return (
                    <div key={d.date} className={`flex flex-wrap items-center gap-2 py-2 text-sm ${problem ? 'bg-amber-50/60 dark:bg-amber-500/5' : ''}`}>
                      <span className="tabular w-24 text-slate-600 dark:text-slate-300">{formatDate(d.date)}</span>
                      <span className="tabular flex-1 text-slate-800 dark:text-slate-100">
                        {sessionsText(d.sessions) || (d.check_in ? `${String(d.check_in).slice(0, 5)}–${String(d.check_out || '').slice(0, 5)}` : '—')}
                        {problemIssues(d).map((i, k) => <span key={k} className="badge-amber ml-1">{issueDetail(i)}</span>)}
                        {(d.issues || []).some((i) => i.type === 'manual') && <span className="badge-slate ml-1">tuzatilgan</span>}
                      </span>
                      {req && <RequestBadge req={req} />}
                      {!data.locked && (
                        <button className="btn-secondary btn-sm" onClick={() => setAsk({ date: d.date, ...timePairFor(d), note: '' })}>
                          <Send className="h-3.5 w-3.5" /> So'rov
                        </button>
                      )}
                    </div>
                  )
                })}
                {days.length === 0 && <p className="py-3 text-sm text-slate-500">Kunlar yo'q.</p>}
              </div>
            </div>
          </>
        )}
      </main>

      <Modal open={!!ask} onClose={() => setAsk(null)} title={`Tuzatish so'rovi — ${ask ? formatDate(ask.date) : ''}`} size="sm">
        {ask && (
          <form onSubmit={send} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Kelgan (Приход)"><input type="time" className="input tabular" value={ask.in || ''} onChange={(e) => setAsk({ ...ask, in: e.target.value })} /></Field>
              <Field label="Ketgan (Уход)"><input type="time" className="input tabular" value={ask.out || ''} onChange={(e) => setAsk({ ...ask, out: e.target.value })} /></Field>
            </div>
            <p className="text-xs text-slate-500">Ketish vaqti kelishdan oldin bo'lsa — ertasi kun deb olinadi.</p>
            <Field label="Izoh" required>
              <textarea className="input" rows={3} maxLength={300} value={ask.note} onChange={(e) => setAsk({ ...ask, note: e.target.value })} placeholder="Masalan: ketishda Уход bosish esdan chiqdi" />
            </Field>
            {ask.error && <p className="text-sm text-red-600">{ask.error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setAsk(null)}>Bekor qilish</button>
              <button type="submit" className="btn-primary" disabled={busy}>Yuborish</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  )
}

function Stat({ label, value, strong }) {
  return (
    <div className="card p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`tabular mt-1 ${strong ? 'text-lg font-bold text-slate-900 dark:text-white' : 'font-semibold text-slate-700 dark:text-slate-200'}`}>{value}</p>
    </div>
  )
}

function RequestBadge({ req }) {
  const [label, cls, Icon] = STATUS[req.status] || STATUS.pending
  return (
    <span className={`${cls} gap-1`} title={req.reason || req.note}>
      <Icon className="h-3 w-3" /> {label}{req.status === 'rejected' && req.reason ? `: ${req.reason}` : ''}
    </span>
  )
}
