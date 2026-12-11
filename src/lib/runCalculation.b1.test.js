import { describe, it, expect } from 'vitest'
import { computeReport, saveReport, recalculateMonth } from './runCalculation'
import { parseIvmsHtml } from './ivmsParser'
import { rawHtml } from './__fixtures__/rawHtml'
import * as db from './db'
import * as mock from './mockDb'

// B1: xom punchlarni saqlash (11/22-band), qayta juftlash, nofaol xodimlar (9-band)
async function saveRaw(month, employees, rows) {
  const s = await db.getSettings()
  const parsed = parseIvmsHtml(rawHtml(rows))
  const computed = computeReport({ records: parsed.records, month, employees, settings: s })
  await saveReport({
    month, fileName: 'raw.xls', source: 'isapi', allDays: computed.allDays, allSummaries: computed.allSummaries,
    settings: s, rawRecords: parsed.records,
  })
  return parsed
}
const calcOf = async (month, id) => (await db.getCalculationsByMonth(month)).find((c) => c.employee_id === id)
const fixEmp = (name, id, extra = {}) => db.createEmployee({
  name, ivms_person_id: id, calc_type: 'fix', monthly_salary: 2500000, work_start: '08:00', work_end: '17:00', lunch_minutes: 60, ...extra,
})

describe('xom punchlar saqlanadi va «Qayta hisoblash» ulardan juftlikni qaytadan quradi', () => {
  const M = '2098-03'
  it('saveReport rawRecords — oy fayliga saqlanadi (faqat kerakli maydonlar)', async () => {
    const e = await fixEmp('Raw Bir', '7001')
    await saveRaw(M, [e], [['7001', 'Raw Bir', `${M}-03 08:00:00`, 'in'], ['7001', 'Raw Bir', `${M}-03 17:00:00`, 'out']])
    const raw = await db.getRawPunches(M)
    expect(raw).toHaveLength(2)
    expect(raw[0]).toEqual({ personId: '7001', name: 'Raw Bir', date: `${M}-03`, time: '08:00:00', state: 'in' })
  })

  it("sozlama o'zgarsa (min smena 60 → 30), saqlangan punchlardan qayta juftlanadi", async () => {
    const M2 = '2098-04'
    const e = await fixEmp('Raw Ikki', '7002')
    await saveRaw(M2, [e], [['7002', 'Raw Ikki', `${M2}-02 08:00:00`, 'in'], ['7002', 'Raw Ikki', `${M2}-02 08:45:00`, 'out']])
    expect((await calcOf(M2, e.id)).work_days).toBe(0) // 45 daqiqa < 60
    await db.updateSettings({ min_shift_minutes: 30 })
    try {
      await recalculateMonth(M2, { useCurrent: true })
      expect((await calcOf(M2, e.id)).work_days).toBe(1)
    } finally {
      await db.updateSettings({ min_shift_minutes: 60 })
    }
  })

  it("qayta juftlashda qo'lda tuzatilgan kunlar saqlanib qoladi", async () => {
    const M3 = '2098-05'
    const e = await fixEmp('Raw Uch', '7003')
    await saveRaw(M3, [e], [
      ['7003', 'Raw Uch', `${M3}-05 08:00:00`, 'in'], ['7003', 'Raw Uch', `${M3}-05 17:00:00`, 'out'],
      ['7003', 'Raw Uch', `${M3}-06 08:00:00`, 'in'], // Уход bosilmagan
    ])
    await recalculateMonth(M3, { dayOverrides: [{ employeeId: e.id, date: `${M3}-06`, sessions: [{ in: 480, out: 1020 }] }] })
    expect((await calcOf(M3, e.id)).work_days).toBe(2)
    await recalculateMonth(M3, { useCurrent: true }) // xom punchlardan qayta qurildi, tuzatish qoldi
    const c = await calcOf(M3, e.id)
    expect(c.work_days).toBe(2)
    expect(c.notes).toContain("Qo'lda tuzatilgan")
    expect(c.notes).not.toContain('Ketaman bosilmagan')
  })

  it("Punch Report (holatsiz) yozuvlari xom punch sifatida saqlanmaydi, eski xom punchlar tozalanadi", async () => {
    await db.saveRawPunches('2098-06', [{ date: '2098-06-01', time: '08:00:00', state: 'in' }])
    await saveReport({ month: '2098-06', fileName: 'x', source: 'manual', allDays: [], allSummaries: [], settings: {}, rawRecords: [{ date: '2098-06-01', firstIn: '08:00' }] })
    const left = await db.getRawPunches('2098-06')
    expect((left || []).some((r) => r?.state)).toBe(false)
  })
})

describe('9-band: nofaol xodim qayta hisobda', () => {
  const M = '2098-07'
  it("nofaol va oyda ishlamagan — hisobdan chiqadi; nofaol, lekin ishlagan — haqi saqlanadi", async () => {
    const a = await fixEmp('Nofaol Bekor', '7101')
    const b = await fixEmp('Nofaol Ishlagan', '7102')
    await saveRaw(M, [a, b], [
      ['7101', 'Nofaol Bekor', `${M}-03 09:00:00`, 'none'],
      ['7102', 'Nofaol Ishlagan', `${M}-03 08:00:00`, 'in'], ['7102', 'Nofaol Ishlagan', `${M}-03 17:00:00`, 'out'],
    ])
    expect(await calcOf(M, a.id)).toBeTruthy()
    await db.updateEmployee(a.id, { is_active: false })
    await db.updateEmployee(b.id, { is_active: false })
    await recalculateMonth(M, { useCurrent: true })
    expect(await calcOf(M, a.id)).toBeUndefined()
    expect((await calcOf(M, b.id)).work_days).toBe(1)
  })
})

describe('mockDb: xom punchlar alohida faylda (Windows ilova adapteri)', () => {
  it('readFile/writeFile adapteriga punches-YYYY-MM nomi bilan yoziladi', async () => {
    const files = {}
    let disk = null
    mock.setStorage({ read: () => disk, write: (t) => { disk = t }, readFile: (n) => files[n] ?? null, writeFile: (n, t) => { files[n] = t } })
    try {
      await mock.saveRawPunches('2098-08', [{ personId: '1', name: 'A', date: '2098-08-01', time: '08:00:00', state: 'in' }])
      expect(Object.keys(files)).toEqual(['punches-2098-08'])
      expect(disk).toBeNull() // asosiy baza tegilmadi
      expect(await mock.getRawPunches('2098-08')).toHaveLength(1)
      expect(await mock.getRawPunches('2098-09')).toBeNull()
      await expect(mock.saveRawPunches('../x', [])).rejects.toThrow()
    } finally {
      mock.setStorage({
        read: () => localStorage.getItem('dimed-db'), write: (t) => localStorage.setItem('dimed-db', t),
        readFile: (n) => localStorage.getItem(`dimed-db-${n}`), writeFile: (n, t) => localStorage.setItem(`dimed-db-${n}`, t),
      })
    }
  })
})
