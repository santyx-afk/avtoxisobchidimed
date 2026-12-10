// LAN foydalanuvchilari (37-band): faqat parol bilan kirish — boshqaruvchi yoki xodim.
// Parol scrypt bilan xeshlanadi (har biriga alohida tuz). Login maydoni yo'q, shuning uchun parol bo'yicha
// tez topish uchun HMAC-SHA256(maxfiy kalit, parol) ham saqlanadi — u parollar takrorlanmasligini ham tekshiradi.
// Maxfiy kalit OS shifrlashi bilan saqlanadi; baza fayli o'g'irlansa ham HMAC dan parolni topib bo'lmaydi.
// Parollarni yaratish/o'zgartirish/o'chirish faqat Windows ilovada (IPC) — HTTP orqali emas.
const crypto = require('node:crypto')

const MIN_PASSWORD = 6
const SCRYPT = { N: 16384, r: 8, p: 1 }
const ROLES = ['manager', 'employee']

function createLanUsers({ read, write, encrypt, decrypt }) {
  const load = () => {
    const d = read() || {}
    return { users: Array.isArray(d.users) ? d.users : [], key: d.key || null }
  }
  const save = (d) => write({ users: d.users, key: d.key })

  function secretKey(d) {
    let key = d.key ? decrypt(d.key) : ''
    if (!key) {
      key = crypto.randomBytes(32).toString('hex')
      d.key = encrypt(key)
      save(d)
    }
    return key
  }
  const lookupOf = (key, pw) => crypto.createHmac('sha256', key).update(String(pw)).digest('hex')
  const hashOf = (pw, salt) => crypto.scryptSync(String(pw), Buffer.from(salt, 'hex'), 32, SCRYPT).toString('hex')

  function checkPassword(d, key, pw, exceptId) {
    if (String(pw || '').length < MIN_PASSWORD) throw new Error(`Parol kamida ${MIN_PASSWORD} belgidan iborat bo'lsin`)
    const lookup = lookupOf(key, pw)
    if (d.users.some((u) => u.lookup === lookup && u.id !== exceptId)) {
      throw new Error('Bu parol boshqa foydalanuvchida bor — boshqa parol tanlang')
    }
    const salt = crypto.randomBytes(16).toString('hex')
    return { lookup, salt, hash: hashOf(pw, salt) }
  }

  /** Ro'yxat (xesh va kalitlarsiz) */
  function list() {
    return load().users.map(({ id, role, name, employee_id, created_at, updated_at }) => ({ id, role, name, employee_id: employee_id || null, created_at, updated_at }))
  }

  function add({ role, name, employee_id, password }) {
    if (!ROLES.includes(role)) throw new Error('Rol noto\'g\'ri')
    const nm = String(name || '').trim()
    if (!nm) throw new Error('Ism kiriting')
    if (role === 'employee' && !employee_id) throw new Error('Xodimni tanlang')
    const d = load()
    if (role === 'employee' && d.users.some((u) => u.employee_id === employee_id)) throw new Error('Bu xodimga parol allaqachon berilgan — o\'zgartiring')
    const key = secretKey(d)
    const now = new Date().toISOString()
    const user = {
      id: crypto.randomUUID(), role, name: nm.slice(0, 80), employee_id: role === 'employee' ? String(employee_id) : null,
      ...checkPassword(d, key, password), created_at: now, updated_at: now,
    }
    d.users.push(user)
    save(d)
    return list().find((u) => u.id === user.id)
  }

  function setPassword(id, password) {
    const d = load()
    const u = d.users.find((x) => x.id === id)
    if (!u) throw new Error('Foydalanuvchi topilmadi')
    Object.assign(u, checkPassword(d, secretKey(d), password, id), { updated_at: new Date().toISOString() })
    save(d)
  }

  function remove(id) {
    const d = load()
    const before = d.users.length
    d.users = d.users.filter((u) => u.id !== id)
    if (d.users.length === before) throw new Error('Foydalanuvchi topilmadi')
    save(d)
  }

  /** Parol bo'yicha foydalanuvchi (yoki null) — HMAC bilan topiladi, scrypt bilan tasdiqlanadi */
  function verify(password) {
    const d = load()
    if (!d.users.length || !password) return null
    const lookup = lookupOf(secretKey(d), password)
    const u = d.users.find((x) => x.lookup === lookup)
    if (!u) return null
    const ok = crypto.timingSafeEqual(Buffer.from(hashOf(password, u.salt), 'hex'), Buffer.from(u.hash, 'hex'))
    return ok ? { id: u.id, role: u.role, name: u.name, employee_id: u.employee_id || null } : null
  }

  /** Tasodifiy, o'qish oson parol (masalan k7m2-q9xp) */
  function generatePassword() {
    const abc = 'abcdefghjkmnpqrstuvwxyz23456789'
    const pick = (n) => Array.from(crypto.randomBytes(n), (b) => abc[b % abc.length]).join('')
    return `${pick(4)}-${pick(4)}`
  }

  /**
   * Paroli yo'q xodimlarga bir yo'la parol (har biri noyob, avtomatik).
   * list: [{ employee_id, name }] → [{ employee_id, name, password }] — ochiq parol faqat shu javobda (chop etish uchun).
   */
  function addEmployeesBulk(list) {
    const d = load()
    const key = secretKey(d)
    const have = new Set(d.users.filter((u) => u.role === 'employee').map((u) => u.employee_id))
    const now = new Date().toISOString()
    const created = []
    for (const it of Array.isArray(list) ? list : []) {
      const empId = String(it?.employee_id || '')
      const nm = String(it?.name || '').trim().slice(0, 80)
      if (!empId || !nm || have.has(empId)) continue
      let password = ''
      let rec = null
      for (let i = 0; i < 20 && !rec; i++) {
        password = generatePassword()
        try { rec = checkPassword(d, key, password) } catch (e) { rec = null }
      }
      if (!rec) throw new Error('Noyob parol yaratib bo\'lmadi — qayta urinib ko\'ring')
      d.users.push({ id: crypto.randomUUID(), role: 'employee', name: nm, employee_id: empId, ...rec, created_at: now, updated_at: now })
      have.add(empId)
      created.push({ employee_id: empId, name: nm, password })
    }
    if (created.length) save(d)
    return created
  }

  return { list, add, addEmployeesBulk, setPassword, remove, verify, generatePassword }
}

module.exports = { createLanUsers, MIN_PASSWORD }
