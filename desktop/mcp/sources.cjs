// MCP ma'lumot manbalari:
//  - app: ilova ochiq va «AI (MCP)» yoqilgan — localhost orqali ilovaning ma'lumot qatlami (o'qish + yozish);
//  - file: ilova yopiq — db.json dan faqat o'qish (fayl qulfi hurmat qilinadi, yozilmaydi).
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')

function readMcpConfig(dataDir) {
  try { return JSON.parse(fs.readFileSync(path.join(dataDir, 'mcp.json'), 'utf8')) } catch (e) { return null }
}

function postJson(port, token, body, timeout = 120e3) {
  return new Promise((resolve, reject) => {
    const data = Buffer.from(JSON.stringify(body))
    const req = http.request({
      host: '127.0.0.1', port, path: '/mcp', method: 'POST', timeout,
      headers: { 'content-type': 'application/json', 'content-length': data.length, authorization: `Bearer ${token}` },
    }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }) } catch (e) { reject(new Error('Ilova javobi noto\'g\'ri')) }
      })
    })
    req.on('timeout', () => req.destroy(new Error('Ilova javob bermadi')))
    req.on('error', reject)
    req.end(data)
  })
}

function createAppSource({ port, token }) {
  const call = async (kind, payload) => {
    const r = await postJson(port, token, { kind, payload })
    if (r.status === 401) throw new Error('MCP token mos emas — Dimed Salary Sozlamalari → AI (MCP) ni qayta yoqing')
    if (!r.body?.ok) throw new Error(r.body?.error || `Ilova xatosi (${r.status})`)
    return r.body.result
  }
  return {
    mode: 'app',
    read: (fn, ...args) => call('mcp.db', { fn, args }),
    write: (kind, payload) => call(`mcp.${kind}`, payload),
  }
}

/** db.json dan o'qish (mockDb bilan bir xil tuzilma). Yozish yo'q. */
function createFileSource(dataDir) {
  const file = path.join(dataDir, 'db.json')
  const load = () => {
    const lock = `${file}.lock`
    for (let i = 0; i < 40 && fs.existsSync(lock); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50) // yozilayotgan bo'lsa kutamiz
    let s = {}
    try { s = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) {
      if (e.code === 'ENOENT') throw new Error(`Ma'lumot fayli topilmadi: ${file} (DIMED_DATA_DIR ni tekshiring)`)
      throw e
    }
    return { employees: [], monthly_reports: [], attendance_records: [], salary_calculations: [], advances: [], settings: {}, day_overrides: {}, fix_requests: [], ...s }
  }
  const fns = {
    listEmployees: () => [...load().employees].sort((a, b) => String(a.name).localeCompare(String(b.name))),
    listReports: () => [...load().monthly_reports].sort((a, b) => (a.month < b.month ? 1 : -1)),
    getReportByMonth: (m) => load().monthly_reports.find((r) => r.month === m) || null,
    getCalculationsByReport: (id) => load().salary_calculations.filter((c) => c.report_id === id),
    getAttendanceByReport: (id) => load().attendance_records.filter((a) => a.report_id === id),
    listAdvances: ({ month, employeeId } = {}) => load().advances.filter((a) => (!month || a.month === month) && (!employeeId || a.employee_id === employeeId)),
    getSettings: () => load().settings || {},
    getDayOverrides: (m) => load().day_overrides?.[m] || [],
    listFixRequests: ({ status, month } = {}) => (load().fix_requests || []).filter((r) => (!status || r.status === status) && (!month || r.month === month)),
  }
  return {
    mode: 'file',
    read: async (fn, ...args) => {
      if (!fns[fn]) throw new Error(`O'qib bo'lmaydi: ${fn}`)
      return fns[fn](...args)
    },
    write: async () => {
      throw new Error('Dimed Salary dasturi yopiq (yoki Sozlamalar → «AI (MCP) ulanishi» o\'chirilgan). O\'zgartirish uchun dasturni oching — ma\'lumot faqat dastur orqali yoziladi.')
    },
  }
}

/** Har chaqiruvda: ilova ochiq bo'lsa — app, aks holda — file (faqat o'qish) */
async function pickSource(dataDir) {
  const cfg = readMcpConfig(dataDir)
  if (cfg?.enabled && cfg.port && cfg.token) {
    const app = createAppSource(cfg)
    try {
      await app.read('getSettings')
      return app
    } catch (e) {
      if (!/ECONNREFUSED|javob bermadi|ECONNRESET/.test(e.message + (e.code || ''))) throw e
    }
  }
  return createFileSource(dataDir)
}

module.exports = { readMcpConfig, createAppSource, createFileSource, pickSource }
