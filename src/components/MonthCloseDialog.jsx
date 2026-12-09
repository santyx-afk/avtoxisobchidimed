import { useMemo } from 'react'
import { CheckCircle2, AlertTriangle } from 'lucide-react'
import { Modal } from './ui'
import { formatMonth } from '../lib/format'
import { monthCloseChecklist } from '../lib/monthClose'

function Section({ title, items, render }) {
  if (!items.length) return null
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-500/30 dark:bg-amber-500/10">
      <p className="font-medium text-amber-800 dark:text-amber-300">{title}</p>
      <ul className="mt-1 max-h-40 list-disc overflow-y-auto pl-5 text-slate-700 dark:text-slate-300">
        {items.map((x, i) => <li key={i}>{render ? render(x) : x}</li>)}
      </ul>
    </div>
  )
}

/** Oyni yopishdan oldingi tekshiruv ro'yxati (26-band): muammolar bo'lsa ham "Baribir yopish" mumkin */
export default function MonthCloseDialog({ open, month, view, onClose, onConfirm, busy }) {
  const check = useMemo(() => monthCloseChecklist(view), [view])
  return (
    <Modal open={open} onClose={onClose} title={`${formatMonth(month)} — oyni yopish`} size="md">
      {check.ok ? (
        <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-5 w-5" /> Tekshiruv toza: muammoli kun, oyliksiz yoki 0 kunli xodim yo'q.
        </p>
      ) : (
        <div className="space-y-3">
          <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
            <AlertTriangle className="h-5 w-5 text-amber-500" /> Yopishdan oldin tekshiring:
          </p>
          <Section
            title={`Tuzatilmagan muammoli kunlar — ${check.problemDays} ta`}
            items={check.problems}
            render={(x) => `${x.name} — ${x.count} kun`}
          />
          <Section title={`Oyligi kiritilmagan xodimlar — ${check.noSalary.length}`} items={check.noSalary} />
          <Section title={`0 kun ishlagan xodimlar — ${check.zeroDays.length}`} items={check.zeroDays} />
        </div>
      )}
      <p className="mt-4 text-xs text-slate-500">Yopilgan oy qayta hisoblanmaydi, tuzatilmaydi va avanslari o'zgarmaydi (keyin ochish mumkin).</p>
      <div className="mt-5 flex justify-end gap-2">
        <button onClick={onClose} className="btn-secondary">Bekor qilish</button>
        <button onClick={onConfirm} disabled={busy} className={check.ok ? 'btn-primary' : 'btn-danger'}>
          {check.ok ? 'Oyni yopish' : 'Baribir yopish'}
        </button>
      </div>
    </Modal>
  )
}
