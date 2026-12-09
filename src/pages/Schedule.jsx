import { useEffect, useMemo, useState } from 'react'
import { CalendarRange, Save, Loader2 } from 'lucide-react'
import { PageHeader, PageLoader, EmptyState } from '../components/ui'
import { formatMonth, currentMonth } from '../lib/format'
import { getShiftSchedule, everyOtherDay } from '../lib/monthData'
import { saveShiftSchedule } from '../lib/monthDataActions'
import { loadMonthView } from '../lib/reportView'
import { isMonthLocked } from '../lib/monthLock'
import { isShiftBased } from '../lib/ranking'
import { useAuth } from '../lib/auth'
import * as db from '../lib/db'

const shiftMonth = (m, delta) => {
  const [y, mo] = m.split('-').map(Number)
  const d = new Date(y, mo - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Smena grafigi (31): tungi hamshira, farrosh kabi smenali (ikki xil / sutkalik) xodimlarning navbatchilik kunlari.
 * Grafik bo'lsa kutilgan smena soni undan olinadi; grafikda bor, lekin kelmagan kun hisobotda ko'rsatiladi.
 */
export default function Schedule() {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [month, setMonth] = useState(currentMonth())
  const [employees, setEmployees] = useState([])
  const [plan, setPlan] = useState({})
  const [worked, setWorked] = useState(new Map())
  const [locked, setLocked] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  async function load(m) {
    const [emps, sched, view, lk] = await Promise.all([db.listEmployees(), getShiftSchedule(m), loadMonthView(m).catch(() => null), isMonthLocked(m)])
    setEmployees(emps.filter((e) => e.is_active && isShiftBased(e)).sort((a, b) => a.name.localeCompare(b.name)))
    setPlan(sched)
    const w = new Map()
    for (const [id, days] of view?.daysByEmp || []) w.set(id, new Set(days.filter((d) => d.check_in).map((d) => d.date)))
    setWorked(w)
    setLocked(lk)
    setDirty(false)
  }
  useEffect(() => {
    load(month).catch((e) => setMsg({ ok: false, text: e.message })).finally(() => setLoading(false))
  }, [month])

  const days = useMemo(() => {
    const [y, m] = month.split('-').map(Number)
    const n = new Date(y, m, 0).getDate()
    return Array.from({ length: n }, (_, i) => {
      const date = `${month}-${String(i + 1).padStart(2, '0')}`
      return { date, d: i + 1, weekend: [0, 6].includes(new Date(y, m - 1, i + 1).getDay()) }
    })
  }, [month])
  const now = today()

  const setRow = (id, dates) => { setPlan((p) => ({ ...p, [id]: dates })); setDirty(true); setMsg(null) }
  const toggle = (id, date) => {
    const cur = new Set(plan[id] || [])
    if (cur.has(date)) cur.delete(date)
    else cur.add(date)
    setRow(id, [...cur].sort())
  }

  async function save() {
    setBusy(true)
    setMsg(null)
    try {
      const r = await saveShiftSchedule(month, plan, { actor: user?.nickname || user?.email || null })
      setPlan(r.schedule)
      setDirty(false)
      setMsg({ ok: true, text: `Saqlandi${r.recalculated ? ', oy qayta hisoblandi' : ' (bu oy hali hisoblanmagan — terminaldan olinganda qo\'llanadi)'}.${r.warnings.length ? ` ${r.warnings.join(' ')}` : ''}` })
    } catch (e) {
      setMsg({ ok: false, text: e.message || String(e) })
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <PageLoader />
  const months = [-2, -1, 0, 1].map((d) => shiftMonth(currentMonth(), d))
  if (!months.includes(month)) months.push(month)

  return (
    <div>
      <PageHeader title="Smena grafigi" subtitle="Smenali xodimlar (ikki xil smena / sutkalik) — navbatchilik kunlari">
        <select className="input w-auto" value={month} onChange={(e) => { if (!dirty || window.confirm("Saqlanmagan o'zgarishlar yo'qoladi. Davom etasizmi?")) setMonth(e.target.value) }}>
          {months.sort().reverse().map((m) => <option key={m} value={m}>{formatMonth(m)}</option>)}
        </select>
        <button className="btn-primary" onClick={save} disabled={busy || locked || !dirty}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Saqlash
        </button>
      </PageHeader>

      {locked && <p className="mb-4 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">{formatMonth(month)} yopilgan — grafikni o'zgartirib bo'lmaydi.</p>}
      {msg && <p className={`mb-4 rounded-xl px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300'}`}>{msg.text}</p>}

      {employees.length === 0 ? (
        <EmptyState icon={CalendarRange} title="Smenali xodim yo'q" description="Ishchilar kartochkasida «Ikki xil smena» yoki «Sutkalik» belgilangan xodimlar shu yerda chiqadi." />
      ) : (
        <div className="card overflow-x-auto p-3">
          <table className="text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 bg-white p-1 text-left dark:bg-slate-900">Xodim</th>
                <th className="p-1">Smena</th>
                {days.map((x) => <th key={x.date} className={`w-6 p-0.5 text-center font-medium ${x.weekend ? 'text-amber-500' : 'text-slate-500'}`}>{x.d}</th>)}
              </tr>
            </thead>
            <tbody>
              {employees.map((e) => {
                const set = new Set(plan[e.id] || [])
                const did = worked.get(e.id) || new Set()
                const missed = [...set].filter((d) => d < now && !did.has(d)).length
                return (
                  <tr key={e.id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="sticky left-0 z-10 whitespace-nowrap bg-white p-1 pr-3 text-sm font-medium text-slate-700 dark:bg-slate-900 dark:text-slate-200">
                      {e.name}
                      <div className="text-[11px] font-normal text-slate-400">{e.duty_24h ? 'Sutkalik' : 'Ikki xil smena'} · kartochkada {e.duty_days || 10}</div>
                      {!locked && (
                        <div className="mt-0.5 flex gap-2 text-[11px] font-normal">
                          <button className="text-brand-600 hover:underline" onClick={() => setRow(e.id, everyOtherDay(month, 1))} title="1-kundan boshlab kun ora">Kun ora (1)</button>
                          <button className="text-brand-600 hover:underline" onClick={() => setRow(e.id, everyOtherDay(month, 2))} title="2-kundan boshlab kun ora">Kun ora (2)</button>
                          <button className="text-brand-600 hover:underline" onClick={() => setRow(e.id, [...did].sort())} title="Kelgan kunlarni grafik qilish">Kelganlari</button>
                          <button className="text-red-500 hover:underline" onClick={() => setRow(e.id, [])}>Tozalash</button>
                        </div>
                      )}
                    </td>
                    <td className="p-1 text-center tabular">
                      <b>{set.size || '—'}</b>
                      {missed > 0 && <div className="text-[11px] text-red-500" title="Grafikda bor, lekin kelmagan">−{missed}</div>}
                    </td>
                    {days.map((x) => {
                      const on = set.has(x.date)
                      const came = did.has(x.date)
                      const cls = on
                        ? (came ? 'bg-emerald-500 text-white' : x.date < now ? 'bg-red-500 text-white' : 'bg-brand-500 text-white')
                        : (came ? 'ring-1 ring-emerald-400 text-emerald-600' : 'bg-slate-100 text-slate-400 dark:bg-slate-800')
                      const title = `${x.date}: ${on ? 'grafikda' : 'grafikda yo\'q'}${came ? ', kelgan' : on && x.date < now ? ', KELMAGAN' : ''}`
                      return (
                        <td key={x.date} className="p-0.5">
                          <button type="button" disabled={locked} title={title} onClick={() => toggle(e.id, x.date)}
                            className={`h-6 w-6 rounded text-[10px] ${cls}`}>{on ? '●' : came ? '✓' : ''}</button>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-slate-500">
            <span className="mr-3"><span className="inline-block h-3 w-3 rounded bg-brand-500 align-middle" /> grafikda</span>
            <span className="mr-3"><span className="inline-block h-3 w-3 rounded bg-emerald-500 align-middle" /> grafikda, kelgan</span>
            <span className="mr-3"><span className="inline-block h-3 w-3 rounded bg-red-500 align-middle" /> grafikda, kelmagan</span>
            <span className="mr-3">✓ grafikdan tashqari kelgan</span>
            Grafik bo'lsa kutilgan smena soni undan olinadi (kartochkadagi son o'rniga). Bo'sh qoldirilsa — kartochkadagi son.
          </p>
        </div>
      )}
    </div>
  )
}
