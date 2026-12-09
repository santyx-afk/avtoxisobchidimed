import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { DoorOpen, RefreshCw, Loader2, CheckCircle2 } from 'lucide-react'
import { IS_DESKTOP } from '../lib/config'
import { formatDate } from '../lib/format'
import { loadMonthView } from '../lib/reportView'
import { localDate, latestDataDate, unclosedOnDate } from '../lib/autoFetch'
import { DATA_UPDATED_EVENT, runDesktopAutoFetch } from '../lib/autoFetchDesktop'

const pad = (n) => String(n).padStart(2, '0')
const hm = (min) => (min == null ? '—' : `${pad(Math.floor((min % 1440) / 60))}:${pad(min % 60)}`)

/** Dashboard: bugun (yoki oxirgi ma'lumotli kun) Приход bosib, Уход bosmaganlar — o'sha kuni tuzatish uchun (23-band) */
export default function MissedOutCard() {
  const [state, setState] = useState(null) // { date, items, isToday }
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const today = localDate()
    const view = await loadMonthView(today.slice(0, 7)).catch(() => null)
    const date = latestDataDate(view, today)
    if (!date) { setState({ date: null, items: [] }); return }
    setState({ date, items: unclosedOnDate(view, date), isToday: date === today })
  }, [])

  useEffect(() => {
    load()
    const on = () => load()
    window.addEventListener(DATA_UPDATED_EVENT, on)
    return () => window.removeEventListener(DATA_UPDATED_EVENT, on)
  }, [load])

  async function refresh() {
    setBusy(true)
    setMsg('')
    try {
      const r = await runDesktopAutoFetch()
      setMsg(r.ok ? '' : `Olib bo'lmadi: ${r.errors?.join('; ') || r.error}`)
    } finally {
      setBusy(false)
    }
  }

  if (!state || (!state.date && !IS_DESKTOP)) return null
  const title = state.isToday ? 'Bugun Уход bosmaganlar' : `Уход bosmaganlar${state.date ? ` — ${formatDate(state.date)}` : ''}`

  return (
    <div className="card mb-6 p-5">
      <div className="mb-3 flex items-center gap-2">
        <DoorOpen className="h-5 w-5 text-amber-500" />
        <h3 className="font-semibold text-slate-800 dark:text-slate-100">{title}</h3>
        {state.items.length > 0 && <span className="badge-amber">{state.items.length}</span>}
        {IS_DESKTOP && (
          <button onClick={refresh} disabled={busy} className="btn-secondary btn-sm ml-auto" title="Joriy oyni terminaldan hozir olish">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Terminaldan yangilash
          </button>
        )}
      </div>
      {msg && <p className="mb-2 text-sm text-red-600 dark:text-red-400">{msg}</p>}
      {!state.date ? (
        <p className="text-sm text-slate-500">Joriy oy uchun ma'lumot yo'q — terminaldan oling.</p>
      ) : state.items.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-emerald-600"><CheckCircle2 className="h-4 w-4" /> Hamma Уход bosgan.</p>
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {state.items.map((x) => (
              <li key={x.employee.id} className="flex justify-between gap-2 border-b border-slate-100 py-1 dark:border-slate-800">
                <span className="truncate text-slate-700 dark:text-slate-200">{x.employee.name}</span>
                <span className="tabular text-slate-500">Приход {hm(x.at)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">
            Smenali (sutkalik) xodimlar kiritilmagan. Tuzatish: <Link to="/calculate" className="text-brand-600 hover:underline">Oylik hisoblash</Link> → xodim → muammoli kun.
          </p>
        </>
      )}
    </div>
  )
}
