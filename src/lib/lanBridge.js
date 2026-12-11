// Windows ilova: LAN serverdan (main jarayon) kelgan so'rovlarni shu ilovaning ma'lumot qatlami bilan bajaradi.
// Rol tekshiruvi serverda; bu yerda ham ruxsat etilgan amallar ro'yxati qat'iy.
import * as db from './db'
import { DB_FUNCTIONS } from './lanDb'
import { meMonths, meMonth, meCreateRequest } from './fixRequests'
import { handleMcpRequest } from './mcpBridge'
import { handleOnecPushRequest } from './onecPush'

const DB_SET = new Set(DB_FUNCTIONS)
// LAN boshqaruvchisining yozish amallari audit logga (kim, qachon) — 36-band (37 ga birlashtirilgan)
const WRITE_RE = /^(create|update|delete|purge|save|replace|set)/
const NO_AUDIT = new Set(['appendAudit', 'saveRawPunches', 'setDayOverrides', 'setMonthData', 'replaceCalculationsForReport', 'saveMonthReport'])

/** Amal argumentidan qisqa izoh: id / oy / ism */
function briefOf(args) {
  const a = args?.[0]
  if (typeof a === 'string') return a
  if (a && typeof a === 'object') return a.name || a.month || a.employee_id || (Array.isArray(a) ? `${a.length} ta` : '')
  return ''
}

/**
 * @param {{ kind: string, payload: object, user: { role, employee_id, name } }} req — user serverdagi sessiyadan
 */
export async function handleLanRequest({ kind, payload, user }) {
  const p = payload || {}
  if (String(kind).startsWith('mcp.')) { // faqat localhost MCP ulanishi (token bilan), LAN foydalanuvchilari emas
    if (user?.role !== 'mcp') throw new Error('Ruxsat yo\'q')
    return handleMcpRequest(kind, p)
  }
  if (String(kind).startsWith('onec.')) { // faqat 1C qabul serveri (token bilan), LAN foydalanuvchilari emas
    if (user?.role !== 'onec') throw new Error('Ruxsat yo\'q')
    return handleOnecPushRequest(kind, p)
  }
  if (kind === 'db') {
    if (user?.role !== 'manager') throw new Error('Ruxsat yo\'q')
    if (!DB_SET.has(p.fn)) throw new Error(`Noma'lum amal: ${p.fn}`)
    const args = Array.isArray(p.args) ? p.args : []
    const result = await db[p.fn](...args)
    if (WRITE_RE.test(p.fn) && !NO_AUDIT.has(p.fn)) {
      await db.appendAudit([{ at: new Date().toISOString(), by: `${user.name} (LAN)`, action: `lan:${p.fn}`, note: String(briefOf(args) || '').slice(0, 120) }]).catch(() => {})
    }
    return result
  }
  if (!user?.employee_id) throw new Error('Ruxsat yo\'q')
  const me = { employeeId: user.employee_id, employeeName: user.name }
  switch (kind) {
    case 'me.profile': { // kirishda: xodim hali faolmi
      const emp = (await db.listEmployees()).find((e) => e.id === me.employeeId)
      return { active: !!emp?.is_active, name: emp?.name || null }
    }
    case 'me.months': return meMonths(me.employeeId)
    case 'me.month': return meMonth(me.employeeId, p.month)
    case 'me.createRequest': return meCreateRequest(me, p)
    default: throw new Error(`Noma'lum so'rov: ${kind}`)
  }
}

/** Natija IPC orqali o'tishi uchun oddiy JSON (Map/undefined/Date tozalanadi) */
export const toPlain = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)))
