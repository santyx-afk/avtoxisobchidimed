// MCP tool'lari (15-band). O'qish — ilova ma'lumotidan; yozish — faqat ilova ochiq bo'lsa va `confirm: true` bilan
// (birinchi chaqiruv nima o'zgarishini ko'rsatadi, hech narsa yozmaydi).
const MONTH_RE = /^\d{4}-\d{2}$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d$/
const PROBLEM_TYPES = ['unclosed_in', 'orphan_out', 'only_none', 'short', 'orphan_break']

const pad = (n) => String(n).padStart(2, '0')
const hm = (min) => (min == null ? '—' : `${pad(Math.floor((min % 1440) / 60))}:${pad(min % 60)}`)
const sessionsText = (s) => (s || []).map((x) => `${hm(x.in)}–${hm(x.out)}${x.out >= 1440 ? ' (+1)' : ''}`).join(', ')

function issueText(i) {
  switch (i.type) {
    case 'unclosed_in': return `Приход ${hm(i.at)} — Уход bosilmagan`
    case 'orphan_out': return `Уход ${hm(i.at)} — oldidan Приход yo'q`
    case 'only_none': return i.at == null ? 'Faqat «Нет» punchlar' : `Faqat «Нет»: ${hm(i.at)}–${hm(i.last)}`
    case 'short': return `Juda qisqa smena ${hm(i.at)}${i.last != null ? `–${hm(i.last)}` : ''}`
    case 'orphan_break': return `Tanaffus punchi ${hm(i.at)} juftlanmadi`
    case 'manual': return 'Qo\'lda tuzatilgan'
    default: return i.type
  }
}
const dayText = (d) => [sessionsText(d.sessions), ...(d.issues || []).map(issueText)].filter(Boolean).join('; ')
  || (d.check_in ? `${String(d.check_in).slice(0, 5)}–${String(d.check_out || '').slice(0, 5)}` : 'kelmagan')
const isProblem = (d) => (d.issues || []).some((i) => PROBLEM_TYPES.includes(i.type))

function needMonth(m) { if (!MONTH_RE.test(String(m || ''))) throw new Error('Oy YYYY-MM ko\'rinishida bo\'lsin (masalan 2026-11)') }

/** Xodimni id, IVMS ID yoki ism (to'liq yoki qismi) bo'yicha topadi; bir nechta bo'lsa — nomzodlar bilan xato */
function resolveEmployee(employees, query) {
  const q = String(query || '').trim()
  if (!q) throw new Error('Xodimni ko\'rsating (ism yoki ID)')
  const lc = q.toLowerCase()
  const exact = employees.filter((e) => e.id === q || String(e.ivms_person_id || '') === q || String(e.name).toLowerCase() === lc)
  if (exact.length === 1) return exact[0]
  const words = lc.split(/\s+/)
  const part = employees.filter((e) => words.every((w) => String(e.name).toLowerCase().includes(w)))
  if (part.length === 1) return part[0]
  if (!part.length && !exact.length) throw new Error(`Xodim topilmadi: «${q}»`)
  const list = (exact.length ? exact : part).slice(0, 10).map((e) => `${e.name}${e.ivms_person_id ? ` (ID ${e.ivms_person_id})` : ''}`)
  throw new Error(`Bir nechta xodim mos keldi — aniqroq yozing: ${list.join('; ')}`)
}

async function monthData(src, month) {
  needMonth(month)
  const report = await src.read('getReportByMonth', month)
  if (!report) throw new Error(`${month} oyi uchun hisobot yo'q`)
  const [calcs, attendance, employees, settings] = await Promise.all([
    src.read('getCalculationsByReport', report.id), src.read('getAttendanceByReport', report.id),
    src.read('listEmployees'), src.read('getSettings'),
  ])
  const empMap = new Map(employees.map((e) => [e.id, e]))
  const nameOf = (id, c) => empMap.get(id)?.name || c?.employee_snapshot?.employee_name || id
  const daysBy = new Map()
  for (const a of attendance) { if (!daysBy.has(a.employee_id)) daysBy.set(a.employee_id, []); daysBy.get(a.employee_id).push(a) }
  for (const list of daysBy.values()) list.sort((a, b) => (a.date < b.date ? -1 : 1))
  return { report, calcs, employees, empMap, nameOf, daysBy, locked: (settings.locked_months || []).includes(month) }
}

// Smena stavkalari: 11.12.2026 patchi night_rate / duty_rate nomida saqlagan — yangi maydon bo'sh bo'lsa o'shandan o'qiladi
const RATE_ALIAS = { night_rate: 'shift_rate_night', duty_rate: 'shift_rate_sutka' }
const LEGACY_RATE_KEY = { shift_rate_night: 'night_rate', shift_rate_sutka: 'duty_rate' }
const SHIFT_RATES = ['shift_rate_day', 'shift_rate_night', 'shift_rate_sutka']
const isShiftBased = (e) => !!(e.two_shifts || e.duty_24h)
/** Kartadagi qiymat (bo'sh — null); smena stavkasida eski maydon ham hisobga olinadi */
function termOf(e, key) {
  if (!SHIFT_RATES.includes(key)) return e[key] ?? null
  const v = e[key] === null || e[key] === undefined || e[key] === '' ? e[LEGACY_RATE_KEY[key]] : e[key]
  return Number(v) > 0 ? Number(v) : null
}

const summaryOf = (c) => ({
  kelgan_kun: c.work_days, kutilgan_kun: c.expected_work_days ?? null, jami_soat: c.total_hours,
  kechikish_soni: c.late_count, kechikish_daqiqa: c.total_late_minutes,
  belgilangan_oylik: c.base_salary, hisoblangan: c.calculated_salary, overtime: c.overtime_pay, dam_olish_kuni: c.weekend_pay,
  jarima: c.penalties, avans: c.advance_deduction, net_oylik: c.net_salary, farq: c.difference,
})

function previewOrRun(args, preview, run) {
  if (args.confirm !== true) {
    return { tasdiq_kerak: true, ozgarish: preview, izoh: 'Hech narsa yozilmadi. Foydalanuvchi rozi bo\'lsa — shu tool\'ni confirm: true bilan qayta chaqiring.' }
  }
  return run()
}

const TOOLS = [
  {
    name: 'list_employees',
    description: 'Xodimlar ro\'yxati: ism, lavozim, hisoblash turi, oylik yoki smena stavkalari (kunduzgi/tungi/sutka, null — kiritilmagan), kutilgan smena, IVMS ID, faolligi.',
    inputSchema: { type: 'object', properties: { include_inactive: { type: 'boolean', description: 'Nofaollarni ham qo\'shish' } } },
    annotations: { readOnlyHint: true },
    async run(src, a) {
      const list = await src.read('listEmployees')
      // structuredContent obyekt bo'lishi shart (MCP) — ro'yxat { employees: [...] } ichida
      const employees = list.filter((e) => a.include_inactive || e.is_active !== false).map((e) => ({
        id: e.id, ism: e.name, ivms_id: e.ivms_person_id || null, lavozim: e.position || null, bolim: e.department || null,
        hisob_turi: e.calc_type, oylik: e.monthly_salary ?? null, kunlik: e.daily_rate ?? null,
        ...(e.calc_type === 'daily'
          ? { kunduzgi: termOf(e, 'shift_rate_day') ?? e.daily_rate ?? null, tungi: termOf(e, 'shift_rate_night'), sutka: termOf(e, 'shift_rate_sutka') }
          : { kunduzgi: null, tungi: null, sutka: null }),
        smenali: isShiftBased(e), kutilgan_smena: isShiftBased(e) ? (e.duty_days ?? null) : null,
        jadval: isShiftBased(e) ? null : `${String(e.work_start || '').slice(0, 5)}–${String(e.work_end || '').slice(0, 5)}`,
        faol: e.is_active !== false,
      }))
      return { jami: employees.length, employees }
    },
  },
  {
    name: 'get_month_report',
    description: 'Oy hisoboti: har bir xodim bo\'yicha kelgan/kutilgan kun, net oylik, avans, kechikish, muammoli kunlar soni va jami.',
    inputSchema: { type: 'object', properties: { month: { type: 'string', description: 'YYYY-MM' } }, required: ['month'] },
    annotations: { readOnlyHint: true },
    async run(src, a) {
      const d = await monthData(src, a.month)
      const rows = d.calcs.map((c) => ({
        ism: d.nameOf(c.employee_id, c), kelgan_kun: c.work_days, kutilgan_kun: c.expected_work_days ?? null,
        net_oylik: c.net_salary, belgilangan: c.base_salary, avans: c.advance_deduction, kechikish_daqiqa: c.total_late_minutes,
        muammoli_kun: (d.daysBy.get(c.employee_id) || []).filter(isProblem).length,
      })).sort((x, y) => String(x.ism).localeCompare(String(y.ism)))
      const sum = (k) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0)
      return {
        oy: a.month, yopilgan: d.locked, yuklangan: d.report.uploaded_at || null, xodimlar: rows.length,
        jami: { net_fond: sum('net_oylik'), belgilangan_fond: sum('belgilangan'), avans: sum('avans'), muammoli_kun: sum('muammoli_kun') },
        royxat: rows,
      }
    },
  },
  {
    name: 'get_employee_salary',
    description: 'Bitta xodimning oy hisobi: summalar, izohlar (nima uchun shuncha) va kunma-kun davomat.',
    inputSchema: {
      type: 'object',
      properties: { month: { type: 'string', description: 'YYYY-MM' }, employee: { type: 'string', description: 'Ism (yoki qismi), IVMS ID yoki id' } },
      required: ['month', 'employee'],
    },
    annotations: { readOnlyHint: true },
    async run(src, a) {
      const d = await monthData(src, a.month)
      const emp = resolveEmployee(d.employees, a.employee)
      const c = d.calcs.find((x) => x.employee_id === emp.id)
      if (!c) throw new Error(`${emp.name} uchun ${a.month} hisobi yo'q`)
      return {
        oy: a.month, ism: emp.name, yopilgan: d.locked, ...summaryOf(c),
        izohlar: String(c.notes || '').split('\n').filter(Boolean),
        kunlar: (d.daysBy.get(emp.id) || []).map((x) => ({ sana: x.date, holat: dayText(x), muammo: isProblem(x) })),
      }
    },
  },
  {
    name: 'list_day_issues',
    description: 'Oyning tuzatilmagan muammoli kunlari (Уход bosilmagan, Приход\'siz Уход, faqat «Нет», juda qisqa smena) — xodim bo\'yicha.',
    inputSchema: {
      type: 'object',
      properties: { month: { type: 'string', description: 'YYYY-MM' }, employee: { type: 'string', description: 'Ixtiyoriy: faqat shu xodim' } },
      required: ['month'],
    },
    annotations: { readOnlyHint: true },
    async run(src, a) {
      const d = await monthData(src, a.month)
      const only = a.employee ? resolveEmployee(d.employees, a.employee).id : null
      const out = []
      for (const [id, days] of d.daysBy) {
        if (only && id !== only) continue
        for (const x of days) {
          if (!isProblem(x)) continue
          out.push({ ism: d.nameOf(id), sana: x.date, muammo: (x.issues || []).filter((i) => PROBLEM_TYPES.includes(i.type)).map(issueText).join('; ') })
        }
      }
      out.sort((x, y) => String(x.ism).localeCompare(String(y.ism)) || (x.sana < y.sana ? -1 : 1))
      return { oy: a.month, jami: out.length, kunlar: out }
    },
  },
  {
    name: 'list_advances',
    description: 'Oy avanslari: xodim, summa, sana, sabab va jami.',
    inputSchema: { type: 'object', properties: { month: { type: 'string', description: 'YYYY-MM' } }, required: ['month'] },
    annotations: { readOnlyHint: true },
    async run(src, a) {
      needMonth(a.month)
      const [list, employees] = await Promise.all([src.read('listAdvances', { month: a.month }), src.read('listEmployees')])
      const names = new Map(employees.map((e) => [e.id, e.name]))
      const rows = list.map((x) => ({ ism: names.get(x.employee_id) || x.employee_name || x.employee_id, summa: x.amount, sana: x.date, sabab: x.reason || null }))
        .sort((x, y) => (x.sana < y.sana ? -1 : 1))
      return { oy: a.month, soni: rows.length, jami: rows.reduce((s, r) => s + (Number(r.summa) || 0), 0), avanslar: rows }
    },
  },
  {
    name: 'fix_day',
    description: 'Xodimning bir kunini qo\'lda tuzatish (kirish/chiqish soati; ikkalasi bo\'sh — «kelmagan»). Chiqish kirishdan oldin bo\'lsa — ertasi kun. Oy qayta hisoblanadi, audit logga «AI (MCP)» deb yoziladi. Avval confirm\'siz chaqiring — o\'zgarish ko\'rsatiladi; foydalanuvchi rozi bo\'lsa confirm: true.',
    inputSchema: {
      type: 'object',
      properties: {
        employee: { type: 'string' }, date: { type: 'string', description: 'YYYY-MM-DD' },
        in: { type: 'string', description: 'HH:MM (bo\'sh — kelmagan)' }, out: { type: 'string', description: 'HH:MM' },
        note: { type: 'string', description: 'Sabab (majburiy)' }, confirm: { type: 'boolean' },
      },
      required: ['employee', 'date', 'note'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    async run(src, a) {
      if (!DATE_RE.test(String(a.date || ''))) throw new Error('Sana YYYY-MM-DD bo\'lsin')
      const tin = String(a.in || '').trim()
      const tout = String(a.out || '').trim()
      if ((tin || tout) && !(TIME_RE.test(tin) && TIME_RE.test(tout))) throw new Error('Kirish va chiqish HH:MM bo\'lsin (yoki ikkalasi bo\'sh — kelmagan)')
      if (!String(a.note || '').trim()) throw new Error('Sababni yozing (note)')
      const d = await monthData(src, a.date.slice(0, 7))
      if (d.locked) throw new Error(`${a.date.slice(0, 7)} oyi yopilgan — avval dasturda oyni oching`)
      const emp = resolveEmployee(d.employees, a.employee)
      const cur = (d.daysBy.get(emp.id) || []).find((x) => x.date === a.date)
      const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
      const next = tin ? `${tin}–${tout}${toMin(tout) <= toMin(tin) ? ' (+1)' : ''}` : 'kelmagan'
      return previewOrRun(a, { xodim: emp.name, sana: a.date, hozir: cur ? dayText(cur) : 'yozuv yo\'q', keyin: next, sabab: a.note }, async () => {
        await src.write('fixDay', { employee_id: emp.id, date: a.date, in: tin, out: tout, note: a.note })
        const after = await monthData(src, a.date.slice(0, 7))
        const c = after.calcs.find((x) => x.employee_id === emp.id)
        return { bajarildi: true, xodim: emp.name, sana: a.date, keyin: next, kelgan_kun: c?.work_days, net_oylik: c?.net_salary }
      })
    },
  },
  {
    name: 'add_advance',
    description: 'Xodimga avans qo\'shish (oy qayta hisoblanadi, audit logga yoziladi). Avval confirm\'siz chaqiring — ko\'rsatiladi; rozilikdan keyin confirm: true.',
    inputSchema: {
      type: 'object',
      properties: {
        employee: { type: 'string' }, amount: { type: 'number', description: 'so\'m' }, date: { type: 'string', description: 'YYYY-MM-DD (oy shundan olinadi)' },
        reason: { type: 'string' }, confirm: { type: 'boolean' },
      },
      required: ['employee', 'amount', 'date'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    async run(src, a) {
      if (!DATE_RE.test(String(a.date || ''))) throw new Error('Sana YYYY-MM-DD bo\'lsin')
      const amount = Math.round(Number(a.amount))
      if (!(amount > 0) || amount > 1e9) throw new Error('Summa noto\'g\'ri')
      const month = a.date.slice(0, 7)
      const [employees, settings, existing] = await Promise.all([src.read('listEmployees'), src.read('getSettings'), src.read('listAdvances', { month })])
      if ((settings.locked_months || []).includes(month)) throw new Error(`${month} oyi yopilgan — avans qo'shib bo'lmaydi`)
      const emp = resolveEmployee(employees, a.employee)
      const had = existing.filter((x) => x.employee_id === emp.id).reduce((s, x) => s + (Number(x.amount) || 0), 0)
      return previewOrRun(a, { xodim: emp.name, summa: amount, sana: a.date, oy: month, shu_oy_avanslari_hozir: had, keyin: had + amount, sabab: a.reason || null }, async () => {
        const r = await src.write('addAdvance', { employee_id: emp.id, amount, date: a.date, reason: a.reason || null })
        return { bajarildi: true, xodim: emp.name, summa: amount, oy: month, qayta_hisoblandi: r.recalculated, ogohlantirish: r.warnings }
      })
    },
  },
  {
    name: 'update_employee',
    description: 'Xodimning oylik shartlarini o\'zgartirish: hisob turi (fix/daily), oylik, kunduzgi/tungi/sutka smena stavkalari, ortiqcha smena narxi, smenali (two_shifts/duty_24h), kutilgan smenalar soni, lavozim. Faqat berilgan maydonlar o\'zgaradi; bo\'sh qator ("") — maydonni tozalaydi. Audit logga «AI (MCP)» deb yoziladi. Oy avtomatik qayta hisoblanmaydi — keyin recalculate_month. Avval confirm\'siz chaqiring — o\'zgarish ko\'rsatiladi; rozilikdan keyin confirm: true.',
    inputSchema: {
      type: 'object',
      properties: {
        employee: { type: 'string', description: 'Ism (yoki qismi), IVMS ID yoki id' },
        calc_type: { type: 'string', enum: ['fix', 'daily'], description: 'fix — oylik; daily — kunbay (har smena o\'z stavkasida)' },
        monthly_salary: { type: ['number', 'string'], description: 'Fix oylik (so\'m)' },
        daily_rate: { type: ['number', 'string'], description: 'Kunbay: kunduzgi smena stavkasi (so\'m)' },
        shift_rate_day: { type: ['number', 'string'], description: 'Kunbay: kunduzgi stavka daily_rate dan boshqa bo\'lsa (odatda kerak emas — daily_rate ni bering)' },
        shift_rate_night: { type: ['number', 'string'], description: 'Kunbay: tungi smena stavkasi (bo\'sh — kunduzgi olinadi)' },
        shift_rate_sutka: { type: ['number', 'string'], description: 'Kunbay: sutka stavkasi (bo\'sh — kunduzgi + tungi olinadi)' },
        extra_shift_rate: { type: ['number', 'string'], description: 'Fix smenali: normadan ortiq 1 smena narxi (bo\'sh — Sozlamalardagi, u ham bo\'lmasa oylik / kutilgan smenalar)' },
        duty_days: { type: ['number', 'string'], description: 'Oyiga kutilgan smenalar soni (smenalilar uchun)' },
        two_shifts: { type: 'boolean', description: 'Ikki xil smena (kunduzi / kechasi)' },
        duty_24h: { type: 'boolean', description: 'Sutkalik smena (24 soat)' },
        position: { type: 'string', description: 'Lavozim (80 belgigacha)' },
        confirm: { type: 'boolean' },
      },
      required: ['employee'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    async run(src, a) {
      const FIELDS = ['calc_type', 'monthly_salary', 'daily_rate', ...SHIFT_RATES, 'extra_shift_rate', 'duty_days', 'two_shifts', 'duty_24h', 'position']
      const args = { ...a }
      for (const [old, key] of Object.entries(RATE_ALIAS)) if (args[key] === undefined) args[key] = args[old]
      const patch = Object.fromEntries(FIELDS.filter((k) => args[k] !== undefined).map((k) => [k, args[k]]))
      if (!Object.keys(patch).length) throw new Error('Hech bo\'lmasa bitta maydon bering (masalan shift_rate_night)')
      const emp = resolveEmployee(await src.read('listEmployees'), a.employee)
      // Hisob turi almashsa dastur boshqa turning summalarini tozalaydi — oldindan ko'rsatiladi
      const type = patch.calc_type || emp.calc_type
      const cleared = (type === 'daily' ? ['monthly_salary'] : type === 'fix' ? ['daily_rate', ...SHIFT_RATES] : [])
        .filter((k) => termOf(emp, k) != null || patch[k] !== undefined)
      const next = { ...patch, ...Object.fromEntries(cleared.map((k) => [k, null])) }
      if (patch.two_shifts === true && emp.duty_24h) next.duty_24h = false // bittasi yoqilsa, ikkinchisi o'chadi
      if (patch.duty_24h === true && emp.two_shifts) next.two_shifts = false
      const hozir = Object.fromEntries(Object.keys(next).map((k) => [k, termOf(emp, k)]))
      const keyin = Object.fromEntries(Object.entries(next).map(([k, v]) => [k, v === '' ? null : v]))
      return previewOrRun(a, { xodim: emp.name, hozir, keyin }, async () => {
        const r = await src.write('updateEmployee', { employee_id: emp.id, patch })
        return { bajarildi: true, xodim: emp.name, oldin: r.before, keyin: r.after, eslatma: 'Oy qayta hisoblanmadi — kerak bo\'lsa recalculate_month' }
      })
    },
  },
  {
    name: 'recalculate_month',
    description: 'Oyni qayta hisoblash (xodim oyligi/sozlamasi o\'zgargandan keyin). Qo\'lda tuzatishlar saqlanadi. Avval confirm\'siz — ko\'rsatiladi; keyin confirm: true.',
    inputSchema: { type: 'object', properties: { month: { type: 'string', description: 'YYYY-MM' }, confirm: { type: 'boolean' } }, required: ['month'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    async run(src, a) {
      const d = await monthData(src, a.month)
      if (d.locked) throw new Error(`${a.month} oyi yopilgan — qayta hisoblanmaydi`)
      const fund = d.calcs.reduce((s, c) => s + (Number(c.net_salary) || 0), 0)
      return previewOrRun(a, { oy: a.month, xodimlar: d.calcs.length, hozirgi_net_fond: fund }, async () => {
        const r = await src.write('recalculate', { month: a.month })
        const after = await monthData(src, a.month)
        return { bajarildi: true, oy: a.month, oldin_net_fond: fund, keyin_net_fond: after.calcs.reduce((s, c) => s + (Number(c.net_salary) || 0), 0), ogohlantirish: r.warnings }
      })
    },
  },
]

module.exports = { TOOLS, resolveEmployee, dayText, issueText }
