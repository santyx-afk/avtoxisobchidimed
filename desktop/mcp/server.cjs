#!/usr/bin/env node
// Dimed Salary MCP server (15-band) — stdio, JSON-RPC 2.0, tashqi kutubxonasiz (exe ichida ishlashi uchun).
// Ishga tushirish: Dimed Salary.exe (ELECTRON_RUN_AS_NODE=1) yoki node; DIMED_DATA_DIR — ilova ma'lumot papkasi.
// Ilova ochiq va Sozlamalar → «AI (MCP) ulanishi» yoqilgan bo'lsa — o'qish va yozish ilova orqali;
// aks holda — faqat o'qish (db.json). Hech qachon db.json ga to'g'ridan-to'g'ri yozilmaydi.
const path = require('node:path')
const os = require('node:os')
const readline = require('node:readline')
const { TOOLS } = require('./tools.cjs')
const { pickSource } = require('./sources.cjs')

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']
const DATA_DIR = process.env.DIMED_DATA_DIR
  || path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'dimed-salary', 'data')

const INSTRUCTIONS = 'Dimed klinikasi oylik hisobi (Dimed Salary). Oylar YYYY-MM. Xodimni ism (qismi) yoki IVMS ID bilan ko\'rsating. '
  + 'Yozuvchi tool\'lar (fix_day, add_advance, update_employee, recalculate_month) avval confirm\'siz chaqiriladi — natijada nima o\'zgarishi ko\'rsatiladi; '
  + 'foydalanuvchi aniq rozi bo\'lgandan keyingina confirm: true bilan qayta chaqiring. Yozish faqat Dimed Salary dasturi ochiq bo\'lsa ishlaydi.'

function createServer({ dataDir = DATA_DIR, getSource = () => pickSource(dataDir), write = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`) } = {}) {
  const reply = (id, result) => write({ jsonrpc: '2.0', id, result })
  const error = (id, code, message) => write({ jsonrpc: '2.0', id, error: { code, message } })

  async function callTool(name, args) {
    const tool = TOOLS.find((t) => t.name === name)
    if (!tool) return { content: [{ type: 'text', text: `Noma'lum tool: ${name}` }], isError: true }
    try {
      const src = await getSource()
      const data = await tool.run(src, args || {})
      const note = src.mode === 'file' ? '\n\n(Dastur yopiq — ma\'lumot diskdan o\'qildi, faqat o\'qish rejimi.)' : ''
      // MCP: structuredContent faqat JSON obyekt bo'ladi (massiv yoki oddiy qiymat emas)
      const structured = data && typeof data === 'object' && !Array.isArray(data) ? data : { result: data }
      return { content: [{ type: 'text', text: JSON.stringify(structured, null, 2) + note }], structuredContent: structured }
    } catch (e) {
      return { content: [{ type: 'text', text: `Xato: ${e.message || e}` }], isError: true }
    }
  }

  async function handle(msg) {
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      if (msg && msg.id !== undefined) error(msg.id ?? null, -32600, 'Invalid Request')
      return
    }
    const isNotification = msg.id === undefined
    try {
      switch (msg.method) {
        case 'initialize': {
          const asked = msg.params?.protocolVersion
          return reply(msg.id, {
            protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'dimed-salary', version: '1.0.0' },
            instructions: INSTRUCTIONS,
          })
        }
        case 'ping': return isNotification ? undefined : reply(msg.id, {})
        case 'tools/list':
          return reply(msg.id, { tools: TOOLS.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })) })
        case 'tools/call':
          return reply(msg.id, await callTool(msg.params?.name, msg.params?.arguments))
        default:
          if (isNotification) return undefined // notifications/initialized va boshqalar
          return error(msg.id, -32601, `Method not found: ${msg.method}`)
      }
    } catch (e) {
      if (!isNotification) error(msg.id, -32603, e.message || 'Internal error')
    }
    return undefined
  }

  /** Bitta qator (JSON) — xabar */
  async function onLine(line) {
    const text = String(line).trim()
    if (!text) return
    let msg
    try { msg = JSON.parse(text) } catch (e) { error(null, -32700, 'Parse error'); return }
    if (Array.isArray(msg)) { for (const m of msg) await handle(m); return }
    await handle(msg)
  }

  return { handle, onLine, callTool }
}

if (require.main === module) {
  const server = createServer()
  const rl = readline.createInterface({ input: process.stdin })
  const pending = new Set() // stdin yopilsa ham boshlangan javoblar yuborib bo'linsin
  rl.on('line', (line) => {
    const p = server.onLine(line).catch((e) => process.stderr.write(`${e.stack || e}\n`))
    pending.add(p)
    p.finally(() => pending.delete(p))
  })
  rl.on('close', () => { Promise.allSettled([...pending]).then(() => process.exit(0)) })
  process.stderr.write(`Dimed Salary MCP: ma'lumot papkasi ${DATA_DIR}\n`)
}

module.exports = { createServer }
