import { useEffect, useState } from 'react'
import { Plus, Trash2, Loader2 } from 'lucide-react'
import { MoneyInput } from './ui'
import { formatSom, formatDateTime } from '../lib/format'
import { listAdjustments } from '../lib/monthData'
import { addAdjustment, removeAdjustment, ADJUSTMENT_LABEL } from '../lib/monthDataActions'

/** Oy uchun qo'lda bonus / ushlanma (33): sababi bilan, net oylikka qo'shiladi yoki ayriladi */
export default function AdjustmentsPanel({ month, employee, actor, onChanged }) {
  const [list, setList] = useState([])
  const [form, setForm] = useState({ kind: 'bonus', amount: '', reason: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const reload = () => listAdjustments(month).then((all) => setList(all.filter((a) => a.employee_id === employee?.id))).catch(() => {})
  useEffect(() => { if (month && employee?.id) reload() // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, employee?.id])

  async function run(fn) {
    setBusy(true)
    setError('')
    try {
      await fn()
      await reload()
      await onChanged?.()
    } catch (e) {
      setError(e.message || String(e))
    } finally {
      setBusy(false)
    }
  }
  const add = (e) => {
    e.preventDefault()
    run(async () => {
      await addAdjustment(month, { ...form, employee_id: employee.id, employee_name: employee.name }, { actor })
      setForm({ kind: form.kind, amount: '', reason: '' })
    })
  }

  return (
    <div className="space-y-2 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
      <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">Bonus va ushlanmalar</h3>
      {list.length > 0 && (
        <ul className="space-y-1 text-sm">
          {list.map((a) => (
            <li key={a.id} className="flex items-center gap-2">
              <span className={a.kind === 'bonus' ? 'badge-green' : 'badge-red'}>{ADJUSTMENT_LABEL[a.kind]}</span>
              <span className="tabular font-semibold">{a.kind === 'bonus' ? '+' : '−'}{formatSom(a.amount)}</span>
              <span className="text-slate-600 dark:text-slate-300">{a.reason}</span>
              <span className="text-xs text-slate-400">{a.by ? `${a.by}, ` : ''}{formatDateTime(a.at)}</span>
              <button className="btn-ghost ml-auto p-1 text-red-500" title="O'chirish" disabled={busy} onClick={() => run(() => removeAdjustment(month, a.id, { actor }))}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <select className="input w-auto" value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))}>
          <option value="bonus">Bonus (+)</option>
          <option value="deduction">Ushlanma (−)</option>
        </select>
        <div className="w-40"><MoneyInput value={form.amount} onChange={(v) => setForm((f) => ({ ...f, amount: v }))} placeholder="Summa" /></div>
        <input className="input min-w-[12rem] flex-1" maxLength={300} value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} placeholder="Sababi (majburiy)" />
        <button type="submit" className="btn-primary btn-sm" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Qo'shish</button>
      </form>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}
