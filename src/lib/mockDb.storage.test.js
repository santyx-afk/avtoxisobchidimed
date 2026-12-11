import { describe, it, expect, afterEach } from 'vitest'
import * as mock from './mockDb'

describe('mockDb — almashtiriladigan saqlash (Windows ilova)', () => {
  afterEach(() => {
    mock.setStorage({ read: () => localStorage.getItem('dimed-db'), write: (t) => localStorage.setItem('dimed-db', t) })
  })

  it("ma'lumot berilgan adapterga yoziladi va undan o'qiladi", async () => {
    let disk = null
    mock.setStorage({ read: () => disk, write: (t) => { disk = t } })
    await mock.createEmployee({ name: 'Test Ishchi', calc_type: 'fix' })
    expect(JSON.parse(disk).employees).toHaveLength(1)
    expect((await mock.listEmployees())[0].name).toBe('Test Ishchi')
  })

  it('yozish xatosi yashirilmaydi', async () => {
    mock.setStorage({ read: () => null, write: () => { throw new Error('fayl band') } })
    await expect(mock.createEmployee({ name: 'X', calc_type: 'fix' })).rejects.toThrow('saqlanmadi')
  })

  it("buzilgan yoki o'qilmagan baza ustidan yozilmaydi", async () => {
    const disk = '{buzilgan'
    let written = false
    mock.setStorage({ read: () => disk, write: () => { written = true } })
    await expect(mock.createEmployee({ name: 'X', calc_type: 'fix' })).rejects.toThrow('buzilgan')
    expect(written).toBe(false)
    mock.setStorage({ read: () => { throw new Error('EBUSY') }, write: () => { written = true } })
    await expect(mock.createEmployee({ name: 'X', calc_type: 'fix' })).rejects.toThrow("o'qilmadi")
    expect(written).toBe(false)
  })
})
