// B8 (15): MCP so'rovlari ilova ichida — ilova mantig'i (qayta hisob, audit, oy qulfi) bilan
import { describe, it, expect } from 'vitest'
import { processIvmsFile } from './runCalculation'
import { rawHtml } from './__fixtures__/rawHtml'
import { handleMcpRequest, MCP_ACTOR } from './mcpBridge'
import { handleLanRequest } from './lanBridge'
import { setMonthLocked } from './monthLock'
import * as db from './db'

const M = '2095-03' // 2095-03-02 — Chorshanba
const calcOf = async (id) => (await db.getCalculationsByMonth(M)).find((c) => c.employee_id === id)

describe('MCP ilova ichida', () => {
  it('o\'qish — faqat ruxsat etilgan funksiyalar; LAN foydalanuvchisi mcp.* ni chaqira olmaydi', async () => {
    expect(Array.isArray(await handleMcpRequest('mcp.db', { fn: 'listEmployees', args: [] }))).toBe(true)
    await expect(handleMcpRequest('mcp.db', { fn: 'deleteEmployee', args: ['x'] })).rejects.toThrow(/ruxsat etilmagan/)
    await expect(handleLanRequest({ kind: 'mcp.recalculate', payload: { month: M }, user: { role: 'manager' } })).rejects.toThrow(/Ruxsat/)
  })

  it('fix_day, add_advance, recalculate_month: qayta hisob va audit «AI (MCP)»', async () => {
    const e = await db.createEmployee({ name: 'Mcp Bir', ivms_person_id: '9501', calc_type: 'fix', monthly_salary: 2700000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60, is_active: true })
    await processIvmsFile({
      html: rawHtml([['9501', 'Mcp Bir', `${M}-02 08:00:00`, 'in'], ['9501', 'Mcp Bir', `${M}-02 17:00:00`, 'out'], ['9501', 'Mcp Bir', `${M}-03 07:47:00`, 'in']]),
      fileName: 'm.xls', source: 'isapi',
    })
    const before = await calcOf(e.id)

    await handleLanRequest({ kind: 'mcp.fixDay', payload: { employee_id: e.id, date: `${M}-03`, in: '07:47', out: '17:00', note: 'unutgan' }, user: { role: 'mcp' } })
    expect((await calcOf(e.id)).work_days).toBe(before.work_days + 1)
    expect((await db.listAudit({ limit: 1 }))[0]).toMatchObject({ by: MCP_ACTOR, action: 'day_fix', date: `${M}-03`, note: 'AI: unutgan' })

    const r = await handleMcpRequest('mcp.addAdvance', { employee_id: e.id, amount: 300000, date: `${M}-10`, reason: 'oldindan' })
    expect(r.recalculated).toBe(true)
    expect((await calcOf(e.id)).advance_deduction).toBe(300000)
    expect((await db.listAudit({ limit: 3 })).some((x) => x.action === 'advance_add' && x.by === MCP_ACTOR)).toBe(true)
    await expect(handleMcpRequest('mcp.addAdvance', { employee_id: e.id, amount: -5, date: `${M}-10` })).rejects.toThrow(/musbat/)

    expect((await handleMcpRequest('mcp.recalculate', { month: M })).ok).toBe(true)
    await setMonthLocked(M, true)
    await expect(handleMcpRequest('mcp.recalculate', { month: M })).rejects.toThrow(/qulflangan/)
    await expect(handleMcpRequest('mcp.addAdvance', { employee_id: e.id, amount: 1000, date: `${M}-11` })).rejects.toThrow(/qulflangan/)
    await setMonthLocked(M, false)
    await expect(handleMcpRequest('mcp.recalculate', { month: '2094-01' })).rejects.toThrow(/hisobot yo'q/)
    await expect(handleMcpRequest('mcp.boshqa', {})).rejects.toThrow()
  })
})
