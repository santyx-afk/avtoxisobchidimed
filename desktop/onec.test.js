// B9 (20): 1C (MedHisob) dan avanslarni olish — main jarayon moduli
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const onec = require('./onec.cjs')
const enc = (t) => ({ plain: t })

describe('1C sozlamasi', () => {
  it('manzil tekshiriladi, parol shifrlanadi va tashqariga chiqmaydi', () => {
    expect(() => onec.mergeOnecConfig({}, { url: 'ftp://x' }, enc)).toThrow(/http/)
    expect(() => onec.mergeOnecConfig({}, { url: 'bu manzil emas' }, enc)).toThrow(/noto'g'ri/)
    expect(() => onec.mergeOnecConfig({}, { autoEnabled: true }, enc)).toThrow(/manzil/)
    const cfg = onec.mergeOnecConfig({}, { url: 'http://srv/base/hs/dimed/advances/', username: ' buh ', password: 'p1', mapping: { 'name:a b': 'e1', '': 'x' } }, enc)
    expect(cfg).toMatchObject({ url: 'http://srv/base/hs/dimed/advances', username: 'buh', secret: { plain: 'p1' }, mapping: { 'name:a b': 'e1' } })
    // parol bo'sh — eskisi qoladi
    expect(onec.mergeOnecConfig(cfg, { password: '' }, enc).secret).toEqual({ plain: 'p1' })
    const pub = onec.publicOnecConfig(cfg, true)
    expect(pub.secret).toBeUndefined()
    expect(pub.hasPassword).toBe(true)
  })

  it('so\'rov manzili: HTTP-servis ?month=, OData — oy filtri, $ belgisi ochiq, nav-maydon $expand', () => {
    expect(onec.buildOnecUrl({ url: 'http://s/b/hs/dimed/advances' }, '2026-11')).toBe('http://s/b/hs/dimed/advances?month=2026-11')
    const u = onec.buildOnecUrl({ ...onec.ONEC_DEFAULTS, mode: 'odata', url: 'http://s/b/odata/standard.odata' }, '2026-12')
    expect(u.startsWith('http://s/b/odata/standard.odata/Document_%D0%90%D0%B2%D0%B0%D0%BD%D1%81?$format=json&$filter=')).toBe(true)
    expect(decodeURIComponent(u)).toContain("Date ge datetime'2026-12-01T00:00:00' and Date lt datetime'2027-01-01T00:00:00' and Posted eq true")
    expect(decodeURIComponent(u)).toContain('$expand=Сотрудник')
    expect(() => onec.buildOnecUrl({ url: 'http://s' }, '2026-13')).toThrow(/Oy/)
  })
})

describe('1C javobini o\'qish', () => {
  it('HTTP-servis: to\'g\'ri qatorlar olinadi, noto\'g\'rilari sababi bilan, boshqa oy va takror tashlanadi', () => {
    const json = {
      month: '2026-11',
      items: [
        { doc_id: 'a1-1', doc_number: '00012', date: '2026-11-15T10:00:00', amount: '500 000', employee: { ivms_id: 1001, name: 'Narimbetov Ali' }, comment: 'naqd' },
        { doc_id: 'a1-2', date: '2026-11-15', amount: 300000.4, employee_name: 'Zohid Axmedov' },
        { doc_id: 'a2', date: '2026-12-01', amount: 1, employee_name: 'X Y' }, // boshqa oy
        { doc_id: 'a3', date: '2026-11-02', month: '2026-11', amount: 0, employee_name: 'X Y' },
        { date: '2026-11-02', amount: 5, employee_name: 'X Y' },
        { doc_id: 'a4', date: '2026-11-02', amount: 5 },
        { doc_id: 'a1-2', date: '2026-11-16', amount: 7, employee_name: 'X Y' },
      ],
    }
    const { items, errors } = onec.normalizeOnec(json, { mode: 'http' }, '2026-11')
    expect(items).toEqual([
      { doc_id: 'a1-1', doc_number: '00012', date: '2026-11-15', month: '2026-11', amount: 500000, employee_ivms_id: '1001', employee_name: 'Narimbetov Ali', comment: 'naqd' },
      { doc_id: 'a1-2', doc_number: '', date: '2026-11-15', month: '2026-11', amount: 300000, employee_ivms_id: '', employee_name: 'Zohid Axmedov', comment: '' },
    ])
    expect(errors).toHaveLength(4)
    expect(errors.join(' ')).toMatch(/summa.*doc_id yo'q.*xodim.*Takror/s)
    expect(() => onec.normalizeOnec({ foo: 1 }, { mode: 'http' }, '2026-11')).toThrow(/items/)
  })

  it('OData: value[], o\'chirilgan/o\'tkazilmagan tashlanadi, nav-maydon yo\'li', () => {
    const cfg = { ...onec.ONEC_DEFAULTS, mode: 'odata', odataIvmsField: 'Сотрудник/IVMS_ID' }
    const json = {
      value: [
        { Ref_Key: 'u-1', Number: 'MH-7', Date: '2026-11-10T00:00:00', Posted: true, DeletionMark: false, СуммаДокумента: 250000, Сотрудник: { Description: 'Toirov Bobur', IVMS_ID: '1044' }, Комментарий: '' },
        { Ref_Key: 'u-2', Number: 'MH-8', Date: '2026-11-11T00:00:00', Posted: true, DeletionMark: true, СуммаДокумента: 1, Сотрудник: { Description: 'A B' } },
      ],
    }
    const { items, errors } = onec.normalizeOnec(json, cfg, '2026-11')
    expect(errors).toEqual([])
    expect(items).toEqual([{ doc_id: 'u-1', doc_number: 'MH-7', date: '2026-11-10', month: '2026-11', amount: 250000, employee_ivms_id: '1044', employee_name: 'Toirov Bobur', comment: '' }])
  })

  it('fetch: Basic auth, BOM, 401 va JSON emas — tushunarli xato', async () => {
    let seen
    const ok = async (url, init) => { seen = { url, init }; return new Response('\uFEFF' + JSON.stringify({ items: [] }), { status: 200 }) }
    const cfg = { mode: 'http', url: 'http://s/hs/dimed/advances', username: 'buh' }
    expect(await onec.fetchOnecAdvances(cfg, 'parol', '2026-11', { fetchImpl: ok })).toEqual({ items: [], errors: [] })
    expect(seen.url).toBe('http://s/hs/dimed/advances?month=2026-11')
    expect(seen.init.headers.Authorization).toBe('Basic ' + Buffer.from('buh:parol').toString('base64'))
    await expect(onec.fetchOnecAdvances(cfg, 'x', '2026-11', { fetchImpl: async () => new Response('no', { status: 401 }) })).rejects.toThrow(/login/)
    await expect(onec.fetchOnecAdvances(cfg, 'x', '2026-11', { fetchImpl: async () => new Response('<html>', { status: 200 }) })).rejects.toThrow(/JSON emas/)
    await expect(onec.fetchOnecAdvances(cfg, 'x', '2026-11', { fetchImpl: async () => { throw Object.assign(new Error('x'), { cause: { code: 'ECONNREFUSED' } }) } })).rejects.toThrow(/ECONNREFUSED/)
  })
})
