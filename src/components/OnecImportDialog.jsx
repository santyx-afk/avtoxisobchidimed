import { useEffect, useState } from 'react'
import { Loader2, Download } from 'lucide-react'
import { Modal } from './ui'
import { formatSom, formatDate, formatMonth } from '../lib/format'
import { ONEC_STATUS_LABEL } from '../lib/onec'
import { loadOnecPlan, importOnecRows } from '../lib/onecDesktop'

const STATUS_TONE = { new: 'badge-green', duplicate: 'badge-slate', locked: 'badge-amber', unmatched: 'badge-red', ambiguous: 'badge-red' }
const BLOCKED = new Set(['duplicate', 'locked'])

/** Avanslar → «1C dan olish» (20): 1C qatorlari, xodimni moslash (qo'lda tanlash eslab qolinadi), import */
export default function OnecImportDialog({ month, employees, actor, onClose, onImported }) {
  const [state, setState] = useState({ loading: true })
  const [rows, setRows] = useState([])
  const [picked, setPicked] = useState(() => new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    loadOnecPlan(month)
      .then((plan) => {
        if (!alive) return
        setState({ cfg: plan.cfg, errors: plan.errors })
        setRows(plan.rows)
        setPicked(new Set(plan.rows.filter((r) => r.status === 'new').map((r) => r.doc_id)))
      })
      .catch((e) => alive && setState({ error: e.message || String(e) }))
    return () => { alive = false }
  }, [month])

  const active = employees.filter((e) => e.is_active !== false)
  const choose = (docId, employeeId) => {
    setRows((list) => list.map((r) => (r.doc_id === docId ? { ...r, employee_id: employeeId, how: employeeId ? 'manual' : '' } : r)))
    setPicked((s) => { const n = new Set(s); if (employeeId) n.add(docId); else n.delete(docId); return n })
  }
  const toggle = (docId) => setPicked((s) => { const n = new Set(s); n.has(docId) ? n.delete(docId) : n.add(docId); return n })
  const ready = rows.filter((r) => picked.has(r.doc_id) && r.employee_id && !BLOCKED.has(r.status))
  const sum = ready.reduce((t, r) => t + r.amount, 0)

  async function run() {
    setBusy(true)
    setError('')
    try {
      const res = await importOnecRows(state.cfg, ready, actor)
      onImported(res)
    } catch (e) {
      setError(e.message || String(e))
      setBusy(false)
    }
  }

  return (
    <Modal open onClose={busy ? () => {} : onClose} title={`1C dan avanslar — ${formatMonth(month)}`} size="xl">
      {state.loading && <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda…</p>}
      {state.error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-300">{state.error}</p>}
      {!state.loading && !state.error && (
        <div className="space-y-3">
          {rows.length === 0 ? (
            <p className="text-sm text-slate-500">
              {state.cfg?.mode === 'push' ? 'Qo\'lda tanlash kutayotgan 1C avansi yo\'q — 1C dan kelganlari avtomatik qo\'shilgan.' : 'Bu oy uchun 1C da avans yo\'q.'}
            </p>
          ) : (
            <div className="max-h-[55vh] overflow-auto rounded-xl border border-slate-200 dark:border-slate-700">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500 dark:bg-slate-800">
                  <tr>
                    <th className="p-2" />
                    <th className="p-2">1C xodim</th>
                    <th className="p-2">Hujjat</th>
                    <th className="p-2 text-right">Summa</th>
                    <th className="p-2">Holat</th>
                    <th className="p-2">Ilovadagi xodim</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const blocked = BLOCKED.has(r.status)
                    return (
                      <tr key={r.doc_id} className="border-t border-slate-100 dark:border-slate-800">
                        <td className="p-2">
                          <input type="checkbox" disabled={blocked || !r.employee_id} checked={!blocked && !!r.employee_id && picked.has(r.doc_id)} onChange={() => toggle(r.doc_id)} />
                        </td>
                        <td className="p-2">
                          <div className="font-medium text-slate-800 dark:text-slate-100">{r.employee_name || '—'}</div>
                          {r.employee_ivms_id && <div className="text-xs text-slate-500">IVMS {r.employee_ivms_id}</div>}
                        </td>
                        <td className="p-2 text-xs text-slate-500">
                          {r.doc_number ? `№${r.doc_number} · ` : ''}{formatDate(r.date)}
                          {r.comment && <div>{r.comment}</div>}
                        </td>
                        <td className="tabular p-2 text-right font-semibold">{formatSom(r.amount)}</td>
                        <td className="p-2"><span className={STATUS_TONE[r.status]}>{ONEC_STATUS_LABEL[r.status]}</span></td>
                        <td className="p-2">
                          {blocked ? <span className="text-xs text-slate-400">—</span> : (
                            <select className="input py-1 text-sm" value={r.employee_id} onChange={(e) => choose(r.doc_id, e.target.value)}>
                              <option value="">— tanlang —</option>
                              {(r.candidates.length ? [...r.candidates, ...active.filter((e) => !r.candidates.some((c) => c.id === e.id))] : active)
                                .map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                            </select>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {state.errors?.length > 0 && (
            <p className="text-xs text-amber-600 dark:text-amber-400">1C javobida noto'g'ri qatorlar o'tkazib yuborildi: {state.errors.slice(0, 5).join('; ')}{state.errors.length > 5 ? '…' : ''}</p>
          )}
          <p className="text-xs text-slate-500">Qo'lda tanlangan xodim eslab qolinadi — keyingi safar avtomatik mos keladi. Avans qo'shilgach oy qayta hisoblanadi.</p>
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn-secondary" disabled={busy}>Yopish</button>
        {!state.loading && !state.error && (
          <button type="button" onClick={run} className="btn-primary" disabled={busy || ready.length === 0}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Qo'shish ({ready.length} ta, {formatSom(sum)} so'm)
          </button>
        )}
      </div>
    </Modal>
  )
}
