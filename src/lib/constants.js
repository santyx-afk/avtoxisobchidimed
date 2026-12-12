// Umumiy konstantalar va standart sozlamalar

export const DEFAULT_SETTINGS = {
  late_penalty_per_min: 500, // kech qolgan har daqiqa uchun jarima (so'm)
  grace_period_min: 5, // kechikish uchun imtiyozli vaqt (daqiqa)
  overtime_multiplier: 1.5, // qo'shimcha ish soati koeffitsienti
  weekend_multiplier: 2, // dam olish kuni koeffitsienti
  weekend_days: [0], // 0=Yakshanba, 6=Shanba (bir nechta bo'lishi mumkin)
  min_shift_minutes: 60,
  extra_shift_rate: 0, // fix smenalilar: normadan ortiq 1 smena narxi (so'm; 0 — oylik / kutilgan smenalar). Xodim kartochkasidagi narx ustun
  sutka_min_minutes: 1200, // smenalilar: kunlik ishlangan vaqt shundan kam bo'lmasa — sutka (= 2 smena), daqiqa // shundan qisqa smena (juftlik) kun hisoblanmaydi (daqiqa; 0 — o'chirilgan)
  early_leave_penalty_per_min: 0, // jadvaldan erta ketgan har daqiqa uchun jarima (so'm; 0 — faqat ko'rsatiladi)
  excused_paid: { vacation: true, sick: true, leave: false }, // sababli kunlar pullikmi (32)
  holidays: [], // bayram kunlari ['YYYY-MM-DD', ...] — jarima qilinmaydi, haq to'lanadi
  rate_groups: [], // guruh stavkalari (tungi/kunduzgi hamshira, farrosh...): [{id,name,type,amount,employee_ids}]
  locked_months: [], // qulflangan (yopilgan) oylar ['YYYY-MM', ...] — o'zgartirib bo'lmaydi
  agent: {
    enabled: false,
    run_day: 1, // oyning qaysi kuni export qilinadi
    run_hour: 10, // soat
    last_run: null, // ISO — oxirgi muvaffaqiyatli yuklash
    last_status: 'idle', // idle | ok | error | waiting
  },
}

export const CALC_TYPE = {
  FIX: 'fix',
  HOURLY: 'hourly',
  DAILY: 'daily',
}

export const CALC_TYPE_LABEL = {
  fix: 'Fix oylik',
  hourly: 'Soatbay',
  daily: 'Kunbay',
}

export const REPORT_SOURCE_LABEL = {
  manual: "Qo'lda",
  agent: 'Agent',
  isapi: 'Turniket (ISAPI)',
}

// IVMS fayl formatlari
export const IVMS_FORMAT = {
  PUNCH_REPORT: 'punch_report', // "Punch Report": kunlik birinchi kirish / oxirgi chiqish
  RAW_RECORDS: 'raw_records', // "Отчет об исходных записях": xom punchlar (Приход / Уход)
}

export const IVMS_FORMAT_LABEL = {
  punch_report: 'Punch Report (birinchi kirish / oxirgi chiqish)',
  raw_records: 'Xom yozuvlar (Приход / Уход juftliklari)',
}

// Xom punch holatlari ("Состояние посещения")
export const PUNCH_STATE = {
  IN: 'in', // Приход
  OUT: 'out', // Уход
  BREAK_IN: 'break_in', // Приход при перерыве
  BREAK_OUT: 'break_out', // Уход при перерыве
  NONE: 'none', // Нет — hisobga olinmaydi
}

// Kunlik izohlar (attendance.issues[].type)
export const DAY_ISSUE = {
  UNCLOSED_IN: 'unclosed_in', // Приход bor, Уход bosilmagan
  ORPHAN_OUT: 'orphan_out', // oldidan Приход yo'q Уход
  ORPHAN_BREAK: 'orphan_break', // juftlanmagan tanaffus punchi
  ONLY_NONE: 'only_none', // kunda faqat «Нет» punchlar
  SHORT: 'short', // minimal smenadan (min_shift_minutes) qisqa juftlik — kun hisoblanmaydi
  MANUAL: 'manual', // kun qo'lda tuzatilgan
}

// Sababli kunlar (32): ta'til, kasallik, ruxsat — «kelmagan» hisoblanmaydi
export const EXCUSE_LABEL = { vacation: "Ta'til", sick: 'Kasallik', leave: 'Ruxsat' }
export const DEFAULT_EXCUSED_PAID = { vacation: true, sick: true, leave: false }

export const DAY_ISSUE_LABEL = {
  unclosed_in: 'Ketaman bosilmagan',
  orphan_out: "Приход'siz Уход",
  orphan_break: 'Tanaffus juftlanmadi',
  only_none: 'Faqat «Нет»',
  short: 'Juda qisqa smena',
  manual: "Qo'lda tuzatilgan",
}
