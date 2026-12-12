import { useEffect, useState } from 'react'
import { History } from 'lucide-react'
import * as db from '../lib/db'
import { formatDateTime, formatDate } from '../lib/format'

const ACTION_LABEL = {
  day_fix: 'Kun tuzatildi',
  day_fix_remove: 'Tuzatish bekor qilindi',
  fix_request_reject: "Xodim so'rovi rad etildi",
  advance_add: "Avans qo'shildi",
  advance_delete: "Avans o'chirildi",
  recalculate: 'Oy qayta hisoblandi',
  employee_update: "Xodim shartlari o'zgartirildi",
  'lan:createEmployee': "Xodim qo'shildi (LAN)",
  'lan:updateEmployee': "Xodim o'zgartirildi (LAN)",
  'lan:deleteEmployee': "Xodim o'chirildi (LAN)",
  'lan:updateSettings': "Sozlamalar o'zgartirildi (LAN)",
  'lan:createAdvance': "Avans qo'shildi (LAN)",
  'lan:deleteAdvance': "Avans o'chirildi (LAN)",
  'lan:updateFixRequest': "So'rov holati (LAN)",
}

/** O'zgarishlar jurnali: kim, qachon, nimani o'zgartirdi (oxirgi yozuvlar) */
export default function AuditLog({ limit = 100 }) {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    db.listAudit({ limit }).then(setRows).catch(() => setRows([]))
  }, [limit])

  return (
    <div className="card p-5">
      <h2 className="mb-1 flex items-center gap-2 text-base font-semibold text-slate-800 dark:text-slate-100">
        <History className="h-4 w-4 text-brand-500" /> O'zgarishlar jurnali
      </h2>
      <p className="mb-3 text-xs text-slate-500">Qo'lda tuzatishlar va lokal tarmoqdagi o'zgarishlar: kim, qachon, nima. Oxirgi {limit} ta.</p>
      {!rows ? <p className="text-sm text-slate-400">Yuklanmoqda…</p> : rows.length === 0 ? (
        <p className="text-sm text-slate-400">Hali yozuv yo'q</p>
      ) : (
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-white text-slate-400 dark:bg-slate-900">
              <tr><th className="py-1 pr-2">Qachon</th><th className="pr-2">Kim</th><th className="pr-2">Amal</th><th className="pr-2">Xodim / kun</th><th>Oldin → keyin</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((r, i) => (
                <tr key={`${r.at}-${i}`} className="align-top text-slate-600 dark:text-slate-300">
                  <td className="whitespace-nowrap py-1 pr-2 tabular">{formatDateTime(r.at)}</td>
                  <td className="pr-2">{r.by || '—'}</td>
                  <td className="pr-2">{ACTION_LABEL[r.action] || r.action}</td>
                  <td className="pr-2">{r.employee_name || r.employee_id || '—'}{r.date ? ` · ${formatDate(r.date)}` : ''}</td>
                  <td>{r.before || '—'} → <b>{r.after || '—'}</b>{r.note ? <span className="text-slate-400"> ({r.note})</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
