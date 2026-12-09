import { useEffect, useRef, useState } from 'react'
import { Printer, Pencil, Plus, Loader2, AlertTriangle } from 'lucide-react'
import { Modal } from './ui'
import DataTable from './DataTable'
import { formatSom, formatSigned, shortTime, minutesToHm, minutesToHours } from '../lib/format'
import {
  parseTimeShift, timePairFor, scheduleOf, isProblemDay, countProblemDays, nextProblemDate,
} from '../lib/dayEdit'
import { CALC_TYPE_LABEL, DAY_ISSUE_LABEL, EXCUSE_LABEL } from '../lib/constants'
import AdjustmentsPanel from './AdjustmentsPanel'
import { printPayslip } from '../lib/payslip'

const hm = (min) => `${String(Math.floor((min % 1440) / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
/** Juftliklar: "08:02–13:10, 14:00–18:05" */
export const formatSessions = (sessions) => (sessions || []).map((x) => `${hm(x.in)}–${hm(x.out)}${x.out >= 1440 ? ' (+1 kun)' : ''}`).join(', ')

/**
 * Bitta ishchining oylik natijasi: farq sabablari + kunlik breakdown.
 * editable + onSaveDays(fixes) berilsa (xom format oyi), kunlar qo'lda tuzatiladi: faqat soat bilan
 * (sana qatordan; chiqish kirishdan oldin bo'lsa — ertasi kun), tez tugmalar, bir nechta kunni birdan.
 * fixes: [{ date, sessions, note } | { date, remove: true }]
 */
export default function SalaryDetail({ open, onClose, employee, summary, days = [], month, editable = false, onSaveDays, startEditDate = null, onAdjusted, actor = null }) {
  const [editing, setEditing] = useState(null) // { dates: [..], in: 'HH:MM', out: 'HH:MM', note, isNew, manual }
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [onlyProblems, setOnlyProblems] = useState(false)
  const [selected, setSelected] = useState(() => new Set()) // ommaviy tuzatish uchun belgilangan sanalar
  const pendingNext = useRef(null) // saqlangach shu sanadan keyingi muammoli kunga o'tiladi (yangi kunlar kelganda)
  const canEdit = editable && !!onSaveDays
  const sched = scheduleOf(employee)

  const openEdit = (dates, { isNew = false } = {}) => {
    const d = dates.length === 1 ? days.find((x) => x.date === dates[0]) : null
    setError('')
    setEditing({
      dates, isNew, note: '', excuse: d?.excuse || '',
      manual: !!d && (d.issues || []).some((i) => i.type === 'manual'),
      ...(d ? timePairFor(d) : { in: '', out: '' }),
    })
  }
  // Muammolar ro'yxatidan kelgan bo'lsa — shu kun tuzatish oynasi darrov ochiladi
  useEffect(() => {
    if (!open || !canEdit || !startEditDate) return
    openEdit([startEditDate])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startEditDate, canEdit])
  // Saqlangach (yangi kunlar kelganda) — keyingi muammoli kunga o'tish
  useEffect(() => {
    const after = pendingNext.current
    if (!after) return
    pendingNext.current = null
    const next = nextProblemDate(days, after)
    if (next) openEdit([next])
    else setEditing(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days])
  useEffect(() => { if (!open) { setSelected(new Set()); setEditing(null); setOnlyProblems(false) } }, [open])
  if (!summary) return null

  const startNew = () => {
    setError('')
    setEditing({ dates: [], isNew: true, newDate: '', in: sched.start, out: sched.end, note: '', excuse: '', manual: false })
  }
  const toggleSel = (date) => setSelected((prev) => {
    const next = new Set(prev)
    if (next.has(date)) next.delete(date)
    else next.add(date)
    return next
  })
  // vaqt o'zgarsa — sababli kun belgisi olinadi
  const quick = (patch) => setEditing((e) => ({ ...e, ...('in' in patch || 'out' in patch ? { excuse: '' } : {}), ...patch }))

  async function save({ remove = false } = {}) {
    try {
      const dates = editing.isNew ? [editing.newDate] : editing.dates
      if (!dates.length || !dates[0]) throw new Error('Sanani tanlang')
      const fixes = dates.map((date) => {
        if (!date.startsWith(`${month}-`)) throw new Error(`Sana ${month} oyi ichida bo'lishi kerak`)
        if (remove) return { date, remove: true }
        if (editing.excuse) return { date, sessions: [], excuse: editing.excuse, note: editing.note }
        const parsed = parseTimeShift({ date, in: editing.in, out: editing.out })
        return { date, sessions: parsed.sessions, note: editing.note }
      })
      setSaving(true)
      const wantNext = !editing.isNew && dates.length === 1
      pendingNext.current = wantNext ? dates[0] : null
      await onSaveDays(fixes)
      setSelected(new Set())
      if (!wantNext) setEditing(null) // bitta kun: yangi kunlar kelganda keyingi muammoli kun ochiladi
    } catch (err) {
      pendingNext.current = null
      setError(err.message || 'Saqlashda xatolik')
    } finally {
      setSaving(false)
    }
  }
  const nextDayHint = (() => {
    try {
      return editing && editing.in && editing.out && parseTimeShift({ date: '2000-01-01', in: editing.in, out: editing.out }).nextDay
    } catch (e) {
      return false
    }
  })()
  const problemCount = countProblemDays(days)
  const shownDays = onlyProblems ? days.filter(isProblemDay) : days

  const chips = [
    ['Asos (belgilangan)', formatSom(summary.base_salary), 'slate'],
    ['Kelgan kunlar', formatSom(summary.calculated_salary), 'slate'],
    summary.overtime_pay > 0 && ['Overtime', '+' + formatSom(summary.overtime_pay), 'green'],
    summary.weekend_pay > 0 && ['Dam olish', '+' + formatSom(summary.weekend_pay), 'green'],
    summary.bonus_total > 0 && ['Bonus', '+' + formatSom(summary.bonus_total), 'green'],
    summary.penalties > 0 && ['Jarima', '−' + formatSom(summary.penalties), 'red'],
    summary.advance_deduction > 0 && ['Avans', '−' + formatSom(summary.advance_deduction), 'red'],
    summary.deduction_total > 0 && ['Ushlanma', '−' + formatSom(summary.deduction_total), 'red'],
  ].filter(Boolean)

  const noteLines = (summary.notes || '').split('\n').filter(Boolean)

  const hasSessions = days.some((d) => Array.isArray(d.sessions))
  const dayColumns = [
    { key: 'date', header: 'Sana', render: (d) => <span className="tabular">{d.date?.slice(8)}.{d.date?.slice(5, 7)}</span> },
    { key: 'day_of_week', header: 'Kun', render: (d) => (
      <span className={d.is_weekend ? 'text-amber-500' : 'text-slate-500'}>{d.day_of_week || '—'}</span>
    ) },
    { key: 'check_in', header: 'Kirish', align: 'center', render: (d) => <span className="tabular">{shortTime(d.check_in)}</span> },
    { key: 'check_out', header: 'Chiqish', align: 'center', render: (d) => <span className="tabular">{shortTime(d.check_out)}</span> },
    ...(hasSessions ? [{
      key: 'sessions', header: 'Smena', sortable: false,
      render: (d) => (
        <div>
          <span className="tabular">{formatSessions(d.sessions) || '—'}</span>
          {d.excuse && <span className="badge-green ml-1">{EXCUSE_LABEL[d.excuse] || d.excuse}</span>}
          {(d.issues || []).map((i, k) => (
            <span key={k} className="badge-amber ml-1">{DAY_ISSUE_LABEL[i.type] || i.type}{i.at != null ? ` ${hm(i.at)}${(i.type === 'only_none' || i.type === 'short') && i.last != null ? `–${hm(i.last)}` : ''}` : ''}</span>
          ))}
        </div>
      ),
    }] : []),
    { key: 'worked_minutes', header: 'Ishlagan', align: 'right', render: (d) => <span className="tabular">{d.worked_minutes ? minutesToHm(d.worked_minutes) : '—'}</span> },
    { key: 'late_minutes', header: 'Kech', align: 'right', render: (d) => (d.late_minutes > 0 ? <span className="tabular text-red-500">{d.late_minutes}d</span> : <span className="text-slate-300">—</span>) },
    { key: 'early_leave_minutes', header: 'Erta', align: 'right', render: (d) => (d.early_leave_minutes > 0 ? <span className="tabular text-amber-600" title="Jadvaldan erta ketgan">{d.early_leave_minutes}d</span> : <span className="text-slate-300">—</span>) },
    { key: 'overtime_minutes', header: 'Overtime', align: 'right', render: (d) => (d.overtime_minutes > 0 ? <span className="tabular text-emerald-500">{minutesToHm(d.overtime_minutes)}</span> : <span className="text-slate-300">—</span>) },
  ]

  if (canEdit) {
    dayColumns.unshift({
      key: 'sel', header: '', sortable: false,
      render: (d) => (
        <input type="checkbox" className="h-4 w-4 align-middle" checked={selected.has(d.date)} title="Ommaviy tuzatish uchun belgilash"
          onClick={(e) => e.stopPropagation()} onChange={() => toggleSel(d.date)} />
      ),
    })
    dayColumns.push({
      key: 'edit', header: '', sortable: false, align: 'right',
      render: (d) => (
        <button className="btn-ghost p-1.5" title="Kunni tuzatish" onClick={(e) => { e.stopPropagation(); openEdit([d.date]) }}>
          <Pencil className="h-4 w-4" />
        </button>
      ),
    })
  }

  return (
    <Modal open={open} onClose={() => { setEditing(null); setError(''); onClose() }} title={employee?.name || 'Oylik tafsiloti'} size="xl">
      <div className="space-y-5">
        <div className="flex justify-end">
          <button
            onClick={() => printPayslip({ employee, summary, month })}
            className="btn-secondary btn-sm"
            title="Oylik varaqasini chop etish yoki PDF qilish"
          >
            <Printer className="h-4 w-4" /> Payslip (chop etish)
          </button>
        </div>

        {/* Natija sarlavhasi */}
        <div className="grid grid-cols-3 gap-3 rounded-2xl bg-slate-50 p-4 text-center dark:bg-slate-800/50">
          <div>
            <p className="text-xs text-slate-400">Belgilangan</p>
            <p className="tabular mt-1 text-lg font-bold text-slate-700 dark:text-slate-200">{formatSom(summary.base_salary)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Hisoblangan (net)</p>
            <p className="tabular mt-1 text-lg font-bold text-brand-600 dark:text-brand-400">{formatSom(summary.net_salary)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Farq</p>
            <p className={`tabular mt-1 text-lg font-bold ${summary.difference < 0 ? 'text-red-600 dark:text-red-400' : summary.difference > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>
              {formatSigned(summary.difference)}
            </p>
          </div>
        </div>

        {/* Ko'rsatkichlar */}
        <div className="flex flex-wrap gap-4 text-sm">
          <Metric label="Turi" value={CALC_TYPE_LABEL[employee?.calc_type] || '—'} />
          <Metric label="Kelgan kun" value={`${summary.work_days} / ${summary.expected_work_days}`} />
          <Metric label="Jami soat" value={`${minutesToHours(summary.total_hours * 60)} s`} />
          <Metric label="Overtime" value={`${summary.overtime_hours} s`} />
          <Metric label="Kech qolish" value={`${summary.late_count} kun / ${summary.total_late_minutes} daq`} />
          {summary.early_leave_minutes > 0 && <Metric label="Erta ketish" value={`${summary.early_leave_count} kun / ${summary.early_leave_minutes} daq`} />}
          {summary.excused_days > 0 && <Metric label="Sababli kun" value={`${summary.excused_days} (pullik ${summary.excused_paid_days})`} />}
          {summary.missed_scheduled > 0 && <Metric label="Grafikda, kelmagan" value={`${summary.missed_scheduled} smena`} />}
        </div>

        {/* Farq sabablari */}
        <div>
          <h3 className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">Farq sabablari</h3>
          <ul className="space-y-1.5">
            {noteLines.map((line, i) => (
              <li key={i} className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-400" />
                {line}
              </li>
            ))}
          </ul>
        </div>

        {/* Hisoblash tarkibi */}
        <div className="flex flex-wrap gap-2">
          {chips.map(([label, value, tone], i) => (
            <span key={i} className={`badge-${tone}`}>{label}: {value}</span>
          ))}
        </div>

        {onAdjusted && <AdjustmentsPanel month={month} employee={employee} actor={actor} onChanged={onAdjusted} />}

        {/* Kunni qo'lda tuzatish */}
        {editing && (
          <div className="space-y-3 rounded-2xl border border-brand-200 bg-brand-50/50 p-4 dark:border-brand-500/30 dark:bg-brand-500/10">
            <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              {editing.isNew ? "Kun qo'shish"
                : editing.dates.length > 1 ? `${editing.dates.length} ta kunni tuzatish: ${editing.dates.map((d) => d.slice(8)).join(', ')}`
                : `Kunni tuzatish: ${editing.dates[0]}`}
            </h3>
            {!editing.isNew && editing.dates.length === 1 && (() => {
              const d = days.find((x) => x.date === editing.dates[0])
              const issues = (d?.issues || []).filter((i) => i.type !== 'manual')
              return issues.length > 0 && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  {issues.map((i) => `${DAY_ISSUE_LABEL[i.type] || i.type}${i.at != null ? ` ${hm(i.at)}` : ''}${i.last != null && i.last !== i.at ? `–${hm(i.last)}` : ''}`).join(' · ')}
                </p>
              )
            })()}
            <p className="text-xs text-slate-500">
              Faqat soatni kiriting (sana qatordan olinadi). Chiqish kirishdan oldin bo'lsa — ertasi kun hisoblanadi.
              Ikkalasi bo'sh — kun «kelmagan». Jadval: {sched.start}–{sched.end}.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary btn-sm" onClick={() => quick({ in: sched.start })}>Kirish = jadval boshi</button>
              <button type="button" className="btn-secondary btn-sm" onClick={() => quick({ out: sched.end })}>Chiqish = jadval tugashi</button>
              <button type="button" className="btn-secondary btn-sm" onClick={() => quick({ in: sched.start, out: sched.end })}>To'liq kun (jadval bo'yicha)</button>
              <button type="button" className="btn-secondary btn-sm" onClick={() => quick({ in: '', out: '' })}>Kelmagan</button>
              {Object.entries(EXCUSE_LABEL).map(([k, label]) => (
                <button key={k} type="button" title="Sababli kun — «kelmagan» hisoblanmaydi (pullik/pulsiz — Sozlamalarda)"
                  className={editing.excuse === k ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
                  onClick={() => setEditing((e) => ({ ...e, excuse: e.excuse === k ? '' : k, in: '', out: '' }))}>
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              {editing.isNew && (
                <label className="text-xs text-slate-500">Sana
                  <input type="date" className="input tabular mt-1 block" min={`${month}-01`} max={`${month}-31`} value={editing.newDate} onChange={(e) => quick({ newDate: e.target.value })} />
                </label>
              )}
              <label className="text-xs text-slate-500">Kirish
                <input type="time" className="input tabular mt-1 block" value={editing.in} onChange={(e) => quick({ in: e.target.value })} />
              </label>
              <label className="text-xs text-slate-500">Chiqish{nextDayHint && <span className="ml-1 text-brand-600">(ertasi kun)</span>}
                <input type="time" className="input tabular mt-1 block" value={editing.out} onChange={(e) => quick({ out: e.target.value })} />
              </label>
              <label className="min-w-[12rem] flex-1 text-xs text-slate-500">Izoh (ixtiyoriy)
                <input type="text" className="input mt-1 block w-full" maxLength={300} value={editing.note} onChange={(e) => quick({ note: e.target.value })} placeholder="masalan: chiqishni unutgan" />
              </label>
            </div>
            {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary btn-sm" onClick={() => save()} disabled={saving}>
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Saqlash va qayta hisoblash
              </button>
              {editing.manual && (
                <button className="btn-secondary btn-sm" onClick={() => save({ remove: true })} disabled={saving} title="Kun terminal ma'lumotiga qaytadi">
                  Tuzatishni bekor qilish
                </button>
              )}
              <button className="btn-secondary btn-sm" onClick={() => setEditing(null)} disabled={saving}>Yopish</button>
            </div>
          </div>
        )}

        {/* Kunlik breakdown */}
        {days.length > 0 && (
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h3 className="mr-auto text-sm font-semibold text-slate-700 dark:text-slate-200">Kunlik davomat</h3>
              {problemCount > 0 && (
                <label className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                  <input type="checkbox" className="h-4 w-4" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />
                  <AlertTriangle className="h-3.5 w-3.5" /> Faqat muammoli kunlar ({problemCount})
                </label>
              )}
              {canEdit && !editing && selected.size > 0 && (
                <button className="btn-primary btn-sm" onClick={() => openEdit([...selected].sort())}>
                  <Pencil className="h-3.5 w-3.5" /> Belgilangan {selected.size} kunni tuzatish
                </button>
              )}
              {canEdit && !editing && (
                <button className="btn-secondary btn-sm" onClick={startNew}><Plus className="h-3.5 w-3.5" /> Kun qo'shish</button>
              )}
            </div>
            <DataTable
              columns={dayColumns}
              rows={shownDays}
              rowKey={(d) => d.date}
              searchable={false}
              initialSort={{ key: 'date', dir: 'asc' }}
              rowClassName={(d) => (isProblemDay(d) ? 'bg-amber-50/70 dark:bg-amber-500/5' : '')}
              dense
            />
          </div>
        )}
        {days.length === 0 && canEdit && !editing && (
          <button className="btn-secondary btn-sm" onClick={startNew}><Plus className="h-3.5 w-3.5" /> Kun qo'shish</button>
        )}
      </div>
    </Modal>
  )
}

function Metric({ label, value }) {
  return (
    <div>
      <p className="text-xs text-slate-400">{label}</p>
      <p className="font-semibold text-slate-700 dark:text-slate-200">{value}</p>
    </div>
  )
}
