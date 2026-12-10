// B7 (37): LAN parollari — scrypt xesh, unikal, faqat parol bilan topish
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { createLanUsers } = require('./lanUsers.cjs')

function mk() {
  let data = null
  const store = createLanUsers({
    read: () => (data ? JSON.parse(JSON.stringify(data)) : null),
    write: (v) => { data = JSON.parse(JSON.stringify(v)) },
    encrypt: (t) => ({ enc: Buffer.from(t).toString('base64') }),
    decrypt: (o) => (o?.enc ? Buffer.from(o.enc, 'base64').toString() : ''),
  })
  return { store, raw: () => data }
}

describe('lanUsers', () => {
  it('boshqaruvchi va xodim: parol bilan topiladi, xesh saqlanadi (parol ochiq emas)', () => {
    const { store, raw } = mk()
    store.add({ role: 'manager', name: 'Direktor', password: 'rahbar-123' })
    store.add({ role: 'employee', name: 'Zohid', employee_id: 'e1', password: 'zohid-777' })
    expect(store.verify('rahbar-123')).toMatchObject({ role: 'manager', name: 'Direktor' })
    expect(store.verify('zohid-777')).toMatchObject({ role: 'employee', employee_id: 'e1' })
    expect(store.verify('yo\'q-parol')).toBeNull()
    const text = JSON.stringify(raw())
    expect(text).not.toContain('rahbar-123')
    expect(raw().users[0].hash).toMatch(/^[0-9a-f]{64}$/)
    expect(raw().key.enc).toBeTruthy() // maxfiy kalit shifrlangan holda
    expect(store.list()[0]).not.toHaveProperty('hash')
  })
  it('bir xil parol ikki kishiga berilmaydi; qisqa parol rad etiladi', () => {
    const { store } = mk()
    store.add({ role: 'manager', name: 'A', password: 'parol-111' })
    expect(() => store.add({ role: 'employee', name: 'B', employee_id: 'e2', password: 'parol-111' })).toThrow(/boshqa foydalanuvchida/)
    expect(() => store.add({ role: 'manager', name: 'C', password: '123' })).toThrow(/kamida 6/)
    expect(() => store.add({ role: 'admin', name: 'C', password: 'parol-222' })).toThrow(/Rol/)
  })
  it('xodimga bitta parol; almashtirish eskisini bekor qiladi; o\'chirish', () => {
    const { store } = mk()
    const u = store.add({ role: 'employee', name: 'Z', employee_id: 'e1', password: 'birinchi-1' })
    expect(() => store.add({ role: 'employee', name: 'Z', employee_id: 'e1', password: 'ikkinchi-2' })).toThrow(/allaqachon/)
    store.setPassword(u.id, 'ikkinchi-2')
    expect(store.verify('birinchi-1')).toBeNull()
    expect(store.verify('ikkinchi-2')).toMatchObject({ id: u.id })
    store.setPassword(u.id, 'ikkinchi-2') // o'zining eski paroli — takror hisoblanmaydi
    store.remove(u.id)
    expect(store.verify('ikkinchi-2')).toBeNull()
    expect(store.generatePassword()).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}$/)
  })
  it('hammaga parol: faqat paroli yo\'qlarga, har biri noyob, ochiq parol faqat javobda', () => {
    const { store, raw } = mk()
    store.add({ role: 'employee', name: 'Zohid', employee_id: 'e1', password: 'zohid-777' })
    const created = store.addEmployeesBulk([
      { employee_id: 'e1', name: 'Zohid' }, // allaqachon bor — o'tkazib yuboriladi
      { employee_id: 'e2', name: 'Aliyeva Nigora' },
      { employee_id: 'e3', name: 'Karimov Sardor' },
      { employee_id: '', name: 'Xato' },
    ])
    expect(created.map((c) => c.employee_id)).toEqual(['e2', 'e3'])
    expect(new Set(created.map((c) => c.password)).size).toBe(2)
    for (const c of created) {
      expect(c.password).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}$/)
      expect(store.verify(c.password)).toMatchObject({ role: 'employee', employee_id: c.employee_id, name: c.name })
      expect(JSON.stringify(raw())).not.toContain(c.password)
    }
    expect(store.verify('zohid-777')).toMatchObject({ employee_id: 'e1' })
    // ikkinchi marta — hech kim qolmagan
    expect(store.addEmployeesBulk([{ employee_id: 'e2', name: 'Aliyeva Nigora' }])).toEqual([])
    expect(store.list().filter((u) => u.role === 'employee')).toHaveLength(3)
  })
})
