// B11 (20, push): 1C dan kelgan hujjat ma'lumot qatlamida — yaratish, yangilash, o'chirish, qo'lda tanlash, yopiq oy
import { describe, it, expect } from 'vitest'
import { applyOnecPush, ONEC_PUSH_ACTOR } from './onecPush'
import { handleLanRequest } from './lanBridge'
import { onecKey } from './onec'
import { processIvmsFile } from './runCalculation'
import { rawHtml } from './__fixtures__/rawHtml'
import { setMonthLocked } from './monthLock'
import * as db from './db'

const M = '2097-03'
const post = (o = {}) => ({
  action: 'post', doc_id: 'kx-1', doc_number: 'KX-1', date: `${M}-10`, month: M, amount: 500000,
  employee_ivms_id: '9701', employee_name: 'Push Bir', comment: 'Kassa: Asosiy', ...o,
})
const advOf = async (docId) => (await db.listAdvances()).filter((a) => a.onec_doc_id === docId)
const calcOf = async (id) => (await db.getCalculationsByMonth(M)).find((c) => c.employee_id === id)

describe('1C push: avans yozish', () => {
  it('yaratadi → o\'zgarmagan → yangilaydi → o\'chiradi; oy qayta hisoblanadi, audit «1C (avtomatik)»', async () => {
    const e = await db.createEmployee({ name: 'Push Bir', ivms_person_id: '9701', calc_type: 'fix', monthly_salary: 3000000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60, is_active: true })
    await processIvmsFile({
      html: rawHtml([['9701', 'Push Bir', `${M}-02 08:00:00`, 'in'], ['9701', 'Push Bir', `${M}-02 17:00:00`, 'out']]),
      fileName: 'p.xls', source: 'isapi',
    })

    let r = await applyOnecPush(post())
    expect(r).toMatchObject({ status: 'created', employee_id: e.id, months: [M] })
    expect(await advOf('kx-1')).toEqual([expect.objectContaining({ employee_id: e.id, amount: 500000, date: `${M}-10`, month: M, reason: '1C №KX-1 — Kassa: Asosiy' })])
    expect((await calcOf(e.id)).advance_deduction).toBe(500000)
    expect((await db.listAudit({ limit: 1 }))[0]).toMatchObject({ by: ONEC_PUSH_ACTOR, action: 'advance_add', employee_id: e.id })

    expect((await applyOnecPush(post())).status).toBe('unchanged') // 1C qayta yubordi — takror yo'q
    expect(await advOf('kx-1')).toHaveLength(1)

    r = await applyOnecPush(post({ amount: 300000, date: `${M}-12` })) // 1C da tahrirlab qayta o'tkazildi
    expect(r.status).toBe('updated')
    expect(await advOf('kx-1')).toEqual([expect.objectContaining({ amount: 300000, date: `${M}-12` })])
    expect((await calcOf(e.id)).advance_deduction).toBe(300000)

    r = await applyOnecPush({ action: 'delete', doc_id: 'kx-1' }) // o'tkazish bekor qilindi
    expect(r.status).toBe('deleted')
    expect(await advOf('kx-1')).toEqual([])
    expect((await calcOf(e.id)).advance_deduction).toBe(0)
    expect((await db.listAudit({ limit: 1 }))[0]).toMatchObject({ action: 'advance_delete', by: ONEC_PUSH_ACTOR })

    expect((await applyOnecPush({ action: 'delete', doc_id: 'kx-1' })).status).toBe('not_found')
  })

  it('xodim topilmasa — pending (avans yaratilmaydi); qo\'lda moslash eslab qolingan bo\'lsa — yaratiladi', async () => {
    const it2 = post({ doc_id: 'kx-2', employee_ivms_id: '', employee_name: 'Nomalum Odam' })
    const r = await applyOnecPush(it2)
    expect(r).toMatchObject({ status: 'pending', reason: 'unmatched' })
    expect(r.message).toMatch(/xodim topilmadi.*Nomalum Odam/)
    expect(await advOf('kx-2')).toEqual([])

    const e = (await db.listEmployees()).find((x) => x.ivms_person_id === '9701')
    const ok = await applyOnecPush(it2, { cfg: { matchBy: 'ivms', mapping: { [onecKey(it2)]: e.id } } })
    expect(ok).toMatchObject({ status: 'created', employee_id: e.id })

    // shu hujjatda xodim noma'lumga almashdi — eski avans o'chadi, yangisi qo'lda tanlashga
    const moved = await applyOnecPush(post({ doc_id: 'kx-2', employee_ivms_id: '', employee_name: 'Boshqa Nomalum' }))
    expect(moved).toMatchObject({ status: 'pending', reason: 'unmatched' })
    expect(moved.message).toMatch(/Eski avans o'chirildi/)
    expect(await advOf('kx-2')).toEqual([])
  })

  it('yopiq oy: yangi hujjat — pending (locked), eski avansni o\'zgartirish/o\'chirish — locked', async () => {
    await applyOnecPush(post({ doc_id: 'kx-3' }))
    await setMonthLocked(M, true)
    try {
      expect(await applyOnecPush(post({ doc_id: 'kx-4' }))).toMatchObject({ status: 'pending', reason: 'locked' })
      expect(await advOf('kx-4')).toEqual([])
      expect((await applyOnecPush(post({ doc_id: 'kx-3', amount: 1 }))).status).toBe('locked')
      expect((await applyOnecPush({ action: 'delete', doc_id: 'kx-3' })).status).toBe('locked')
      expect(await advOf('kx-3')).toEqual([expect.objectContaining({ amount: 500000 })])
      expect((await applyOnecPush(post({ doc_id: 'kx-3' }))).status).toBe('unchanged') // o'zgarmagan bo'lsa — xato emas
    } finally {
      await setMonthLocked(M, false)
    }
  })

  it('LAN ko\'prigi: onec.* faqat 1C qabul serveridan (rol onec)', async () => {
    await expect(handleLanRequest({ kind: 'onec.push', payload: { item: post({ doc_id: 'kx-5' }) }, user: { role: 'manager' } })).rejects.toThrow(/Ruxsat/)
    await expect(handleLanRequest({ kind: 'onec.push', payload: { item: post({ doc_id: 'kx-5' }) }, user: { role: 'mcp' } })).rejects.toThrow(/Ruxsat/)
    const r = await handleLanRequest({ kind: 'onec.push', payload: { item: post({ doc_id: 'kx-5' }), cfg: { matchBy: 'ivms' } }, user: { role: 'onec' } })
    expect(r.status).toBe('created')
  })
})
