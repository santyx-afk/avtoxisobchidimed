import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, XCircle, Inbox } from 'lucide-react'
import { PageHeader, PageLoader, EmptyState, Modal, Field } from '../components/ui'
import { useAuth } from '../lib/auth'
import * as db from '../lib/db'
import { approveFixRequest, rejectFixRequest } from '../lib/fixRequests'
import { dayText } from '../lib/dayEdit'
import { formatDate, formatDateTime } from '../lib/format'

export const REQUESTS_UPDATED_EVENT = 'dimed:requests-updated'
const STATUS_LABEL = { pending: ['Kutilmoqda', 'badge-amber'], approved: ['Tasdiqlandi', 'badge-green'], rejected: ['Rad etildi', 'badge-red'] }

/** Boshqaruvchi: xodimlarning tuzatish so'rovlari (LAN orqali yuborilgan) — tasdiqlash yoki rad etish (37) */
export default function Requests() {
  const { user } = useAuth()
  const [status, setStatus] = useState('pending')
  const [rows, setRows] = useState(null)
  const [current, setCurrent] = useState(new Map()) // `${employee_id}|${date}` -> attendance kun
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [reject, setReject] = useState(null) // { req, reason }
  const actor = user?.nickname || 'Boshqaruvchi'

  const load = useCallback(async () => {
    const list = await db.listFixRequests(status === 'all' ? {} : { status })
    const map = new Map()
    for (const month of [...new Set(list.map((r) => r.month))]) {
      const report = await db.getReportByMonth(month)
      if (!report) continue
      for (const a of await db.getAttendanceByReport(report.id)) map.set(`${a.employee_id}|${a.date}`, a)
    }
    setCurrent(map)
    setRows(list)
  }, [status])
  useEffect(() => { load().catch((e) => setError(e.message)) }, [load])

  async function act(req, fn) {
    setBusyId(req.id)
    setError('')
    try {
      await fn()
      await load()
      window.dispatchEvent(new CustomEvent(REQUESTS_UPDATED_EVENT))
    } catch (e) {
      setError(e.message || String(e))
    } finally {
      setBusyId('')
    }
  }

  if (!rows) return <PageLoader />
  return (
    <div>
      <PageHeader title="Tuzatish so'rovlari" subtitle="Xodimlar lokal tarmoqdan yuborgan so'rovlar">
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="pending">Kutilayotganlar</option>
          <option value="all">Hammasi</option>
        </select>
      </PageHeader>
      {error && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-500/10">{error}</p>}
      {rows.length === 0 ? (
        <EmptyState icon={Inbox} title="So'rov yo'q" description="Xodimlar o'z sahifasidan yuborgan so'rovlar shu yerda chiqadi." />
      ) : (
        <div className="space-y-3">
          {rows.map((r) => {
            const [label, cls] = STATUS_LABEL[r.status] || STATUS_LABEL.pending
            const day = current.get(`${r.employee_id}|${r.date}`)
            return (
              <div key={r.id} className="card flex flex-col gap-2 p-4 sm:flex-row sm:items-center">
                <div className="flex-1 text-sm">
                  <p className="font-semibold text-slate-800 dark:text-slate-100">
                    {r.employee_name || '—'} · {formatDate(r.date)} <span className={`${cls} ml-1`}>{label}</span>
                  </p>
                  <p className="mt-1 text-slate-600 dark:text-slate-300">
                    Hozir: <span className="tabular">{day ? dayText(day) : '—'}</span>
                  </p>
                  <p className="text-slate-600 dark:text-slate-300">
                    So'ralgan: <b className="tabular">{r.in || r.out ? `${r.in}–${r.out}${r.next_day ? ' (+1)' : ''}` : 'kelmagan'}</b> — {r.note}
                  </p>
                  <p className="text-xs text-slate-400">
                    Yuborilgan: {formatDateTime(r.created_at)}
                    {r.decided_at && ` · ${r.decided_by || ''} ${formatDateTime(r.decided_at)}`}
                    {r.reason && ` · Sabab: ${r.reason}`}
                  </p>
                </div>
                {r.status === 'pending' && (
                  <div className="flex gap-2">
                    <button className="btn-primary btn-sm" disabled={busyId === r.id} onClick={() => act(r, () => approveFixRequest(r, { actor }))}>
                      <CheckCircle2 className="h-4 w-4" /> Tasdiqlash
                    </button>
                    <button className="btn-secondary btn-sm" disabled={busyId === r.id} onClick={() => setReject({ req: r, reason: '' })}>
                      <XCircle className="h-4 w-4" /> Rad etish
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <Modal open={!!reject} onClose={() => setReject(null)} title="So'rovni rad etish" size="sm">
        {reject && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              const { req, reason } = reject
              setReject(null)
              act(req, () => rejectFixRequest(req, { actor, reason }))
            }}
          >
            <Field label="Sabab (xodimga ko'rinadi)">
              <input className="input" value={reject.reason} maxLength={300} onChange={(e) => setReject({ ...reject, reason: e.target.value })} autoFocus />
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setReject(null)}>Bekor qilish</button>
              <button type="submit" className="btn-danger">Rad etish</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  )
}
