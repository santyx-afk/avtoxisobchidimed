// B6: har kuni avtomatik olish (23), Telegram bildirishnoma (28)
import { describe, it, expect, vi } from 'vitest'
import {
  localDate, shouldRunAutoFetch, monthsToFetch, unclosedOnDate, latestDataDate,
  managerMessage, employeeMessage, buildTelegramMessages, runAutoFetch,
} from './autoFetch'

const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi)
const emp = (id, name, extra = {}) => ({ id, name, ...extra })
const view = (rows) => ({
  results: rows.map(([employee]) => ({ employee, summary: {} })),
  daysByEmp: new Map(rows.map(([employee, days]) => [employee.id, days])),
})
const unclosed = (date, min) => ({ date, sessions: [], issues: [{ type: 'unclosed_in', at: min }] })

describe('23 — jadval', () => {
  const cfg = { fetchEnabled: true, fetchTime: '23:00' }
  it('belgilangan vaqtdan keyin, kuniga bir marta', () => {
    expect(shouldRunAutoFetch(at(2026, 11, 23, 22, 59), cfg, null)).toBe(false)
    expect(shouldRunAutoFetch(at(2026, 11, 23, 23, 0), cfg, null)).toBe(true)
    expect(shouldRunAutoFetch(at(2026, 11, 23, 23, 30), cfg, '2026-11-23')).toBe(false)
    expect(shouldRunAutoFetch(at(2026, 11, 24, 23, 1), cfg, '2026-11-23')).toBe(true)
    expect(shouldRunAutoFetch(at(2026, 11, 24, 23, 1), { ...cfg, fetchEnabled: false }, null)).toBe(false)
  })
  it('oy almashganda o\'tgan oy ham qayta olinadi', () => {
    expect(monthsToFetch(at(2026, 12, 1, 23, 0), { month: '2026-11' })).toEqual(['2026-11', '2026-12'])
    expect(monthsToFetch(at(2026, 12, 2, 23, 0), { month: '2026-12' })).toEqual(['2026-12'])
    expect(monthsToFetch(at(2026, 12, 2, 23, 0), null)).toEqual(['2026-12'])
    expect(localDate(at(2026, 1, 5, 0, 1))).toBe('2026-01-05')
  })
})

describe('23 — bugun Уход bosmaganlar', () => {
  const v = view([
    [emp(1, 'Zohid'), [unclosed('2026-11-23', 7 * 60 + 47), unclosed('2026-11-22', 480)]],
    [emp(2, 'Aliyeva'), [unclosed('2026-11-23', 8 * 60 + 5)]],
    [emp(3, 'Sattorova', { two_shifts: true }), [unclosed('2026-11-23', 480)]], // smenali — chiqariladi
    [emp(4, 'Toirov'), [{ date: '2026-11-23', sessions: [{ in: 480, out: 1020 }], issues: [] }]],
  ])
  it('faqat shu kun, smenalisiz, ism bo\'yicha', () => {
    const items = unclosedOnDate(v, '2026-11-23')
    expect(items.map((x) => x.employee.name)).toEqual(['Aliyeva', 'Zohid'])
    expect(items[1].at).toBe(467)
  })
  it('oxirgi ma\'lumotli kun (bugungacha)', () => {
    expect(latestDataDate(v, '2026-11-24')).toBe('2026-11-23')
    expect(latestDataDate(v, '2026-11-22')).toBe('2026-11-22')
    expect(latestDataDate(null, '2026-11-22')).toBeNull()
  })
})

describe('28 — Telegram xabarlari', () => {
  const items = [{ employee: emp(1, 'Zohid', { telegram_chat_id: '555' }), at: 467 }, { employee: emp(2, 'Aliyeva'), at: 485 }]
  it('rahbarga ro\'yxat, hamma bosgan bo\'lsa tasdiq', () => {
    const t = managerMessage('2026-11-23', items)
    expect(t).toContain('2 kishi')
    expect(t).toContain('1. Zohid — Приход 07:47')
    expect(managerMessage('2026-11-23', [])).toContain('hamma xodim Уход bosgan')
  })
  it('xodimga — faqat yoqilgan bo\'lsa va chat ID bo\'lsa; payslip yo\'q', () => {
    const cfg = { managerChatIds: '100, 200', notifyEmployees: false }
    expect(buildTelegramMessages(cfg, '2026-11-23', items).map((m) => m.chatId)).toEqual(['100', '200'])
    const all = buildTelegramMessages({ ...cfg, notifyEmployees: true }, '2026-11-23', items)
    expect(all.map((m) => m.chatId)).toEqual(['100', '200', '555'])
    expect(all[2].text).toBe(employeeMessage('2026-11-23', items[0]))
    expect(all[2].text).toContain('07:47')
    expect(all.some((m) => /so'm|payslip|maosh/i.test(m.text))).toBe(false) // pul/payslip yuborilmaydi
  })
  it('olishda xato bo\'lsa rahbarga ogohlantirish, xodimlarga hech narsa', () => {
    const m = buildTelegramMessages({ managerChatIds: '100', notifyEmployees: true }, '2026-11-23', [], 'terminal javob bermadi')
    expect(m).toHaveLength(1)
    expect(m[0].text).toContain('terminal javob bermadi')
  })
})

describe('23/28 — runAutoFetch', () => {
  const mkDeps = (over = {}) => ({
    isMonthLocked: vi.fn(async () => false),
    fetchMonth: vi.fn(async (m) => ({ ok: true, html: `<html>${m}</html>`, fileName: `${m}.html` })),
    processIvmsFile: vi.fn(async () => ({})),
    loadMonthView: vi.fn(async () => view([[emp(1, 'Zohid'), [unclosed('2026-11-23', 467)]]])),
    sendTelegram: vi.fn(async (messages) => ({ ok: true, results: messages.map((m) => ({ chatId: m.chatId, ok: true })) })),
    setLast: vi.fn(async () => ({ ok: true })),
    ...over,
  })
  const cfg = { tgEnabled: true, managerChatIds: '100', last: { month: '2026-11' } }
  it('jadval bo\'yicha: oladi, hisoblaydi, rahbarga yuboradi, kunni belgilaydi', async () => {
    const deps = mkDeps()
    const r = await runAutoFetch({ now: at(2026, 11, 23, 23, 0), cfg, notify: true, scheduled: true, deps })
    expect(deps.processIvmsFile).toHaveBeenCalledWith(expect.objectContaining({ source: 'isapi', expectedMonth: '2026-11' }))
    expect(r).toMatchObject({ ok: true, count: 1, names: ['Zohid'], sent: { ok: true, total: 1 } })
    expect(deps.sendTelegram.mock.calls[0][0][0].text).toContain('Zohid')
    expect(deps.setLast).toHaveBeenCalledWith({ last: r, lastAutoDate: '2026-11-23' })
  })
  it('qo\'lda yangilash Telegram yubormaydi va jadval kunini band qilmaydi', async () => {
    const deps = mkDeps()
    await runAutoFetch({ now: at(2026, 11, 23, 12, 0), cfg, deps })
    expect(deps.sendTelegram).not.toHaveBeenCalled()
    expect(deps.setLast.mock.calls[0][0]).not.toHaveProperty('lastAutoDate')
  })
  it('yopilgan o\'tgan oy o\'tkaziladi; joriy oy xatosi rahbarga xabar qilinadi', async () => {
    const deps = mkDeps({
      isMonthLocked: vi.fn(async (m) => m === '2026-11'),
      fetchMonth: vi.fn(async () => ({ ok: false, error: 'Terminal javob bermadi' })),
    })
    const r = await runAutoFetch({ now: at(2026, 12, 1, 23, 0), cfg, notify: true, scheduled: true, deps })
    expect(deps.fetchMonth).toHaveBeenCalledTimes(1)
    expect(deps.fetchMonth).toHaveBeenCalledWith('2026-12')
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toContain('Terminal javob bermadi')
    expect(deps.loadMonthView).not.toHaveBeenCalled()
    expect(deps.sendTelegram.mock.calls[0][0][0].text).toContain('olib bo\'lmadi')
  })
})
