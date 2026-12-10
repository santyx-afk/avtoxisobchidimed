// Diskdagi JSON ombor: atomik yozish (tmp -> rename), xotirada nusxa, avtomatik zaxira.
const fs = require('node:fs')
const path = require('node:path')

const BACKUP_KEEP = 14
const LOCK_STALE_MS = 10e3 // ilova yiqilib qolgan qulf shundan keyin eskirgan hisoblanadi
const LOCK_WAIT_MS = 3e3

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/**
 * Fayl qulfi (boshqa jarayon — masalan MCP server — bilan bir vaqtda yozmaslik uchun): `<fayl>.lock` 'wx' bilan.
 * Band bo'lsa kutadi; eskirgan qulfni olib tashlaydi.
 */
function withFileLock(target, fn) {
  const lock = `${target}.lock`
  const until = Date.now() + LOCK_WAIT_MS
  for (;;) {
    try {
      fs.closeSync(fs.openSync(lock, 'wx'))
      break
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      let age = 0
      try { age = Date.now() - fs.statSync(lock).mtimeMs } catch (err) { continue } // shu orada bo'shadi
      if (age > LOCK_STALE_MS) { try { fs.unlinkSync(lock) } catch (err) { /* boshqasi olib tashladi */ } continue }
      if (Date.now() > until) throw new Error('Ma\'lumot fayli band (boshqa jarayon yozmoqda) — qayta urinib ko\'ring')
      sleepSync(25)
    }
  }
  try { return fn() } finally { try { fs.unlinkSync(lock) } catch (e) { /* e'tiborsiz */ } }
}

function createFileStore(dir) {
  fs.mkdirSync(dir, { recursive: true })
  const cache = new Map()
  const file = (name) => path.join(dir, `${name}.json`)

  function read(name) {
    if (cache.has(name)) return cache.get(name)
    let text = null
    try {
      text = fs.readFileSync(file(name), 'utf8')
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
    cache.set(name, text)
    return text
  }

  function write(name, text) {
    const target = file(name)
    const tmp = `${target}.tmp`
    withFileLock(target, () => {
      fs.writeFileSync(tmp, text, 'utf8')
      fs.renameSync(tmp, target) // yarim yozilgan fayl qolmaydi
    })
    cache.set(name, text)
  }

  /** Kuniga bir marta zaxira nusxa (oxirgi BACKUP_KEEP tasi saqlanadi) */
  function dailyBackup(name, now = new Date()) {
    const src = file(name)
    if (!fs.existsSync(src)) return null
    const backupDir = path.join(dir, 'backups')
    fs.mkdirSync(backupDir, { recursive: true })
    const day = now.toISOString().slice(0, 10)
    const dest = path.join(backupDir, `${name}-${day}.json`)
    if (!fs.existsSync(dest)) fs.copyFileSync(src, dest)
    const all = fs.readdirSync(backupDir).filter((f) => f.startsWith(`${name}-`)).sort()
    for (const old of all.slice(0, Math.max(0, all.length - BACKUP_KEEP))) {
      fs.unlinkSync(path.join(backupDir, old))
    }
    return dest
  }

  /**
   * Qo'shimcha zaxira (ikkinchi disk / fleshka): kuniga bir marta `destDir/DimedSalary-zaxira/YYYY-MM-DD/` ga
   * baza va oy punch fayllari nusxalanadi, oxirgi BACKUP_KEEP kuni saqlanadi. Papka mavjud bo'lmasa — xato.
   */
  function backupTo(destDir, now = new Date(), { force = false } = {}) {
    if (!destDir || !fs.existsSync(destDir)) throw new Error('Zaxira papkasi topilmadi (disk yoki fleshka ulanmagan)')
    const root = path.join(destDir, 'DimedSalary-zaxira')
    const day = now.toISOString().slice(0, 10)
    const target = path.join(root, day)
    if (fs.existsSync(target) && !force) return { path: target, skipped: true }
    fs.mkdirSync(target, { recursive: true })
    const files = fs.readdirSync(dir).filter((f) => /^(db|punches-\d{4}-\d{2})\.json$/.test(f))
    for (const f of files) fs.copyFileSync(path.join(dir, f), path.join(target, f))
    const days = fs.readdirSync(root).filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f)).sort()
    for (const old of days.slice(0, Math.max(0, days.length - BACKUP_KEEP))) {
      fs.rmSync(path.join(root, old), { recursive: true, force: true })
    }
    return { path: target, files: files.length }
  }

  /**
   * Yangilanishdan oldingi nusxa: `backups/<label>-<vaqt>/` ga baza va oy punch fayllari.
   * Shu turdagi oxirgi BACKUP_KEEP ta papka saqlanadi.
   */
  function snapshot(label, now = new Date()) {
    const root = path.join(dir, 'backups')
    const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, '-')
    const target = path.join(root, `${label}-${stamp}`)
    fs.mkdirSync(target, { recursive: true })
    const files = fs.readdirSync(dir).filter((f) => /^(db|punches-\d{4}-\d{2})\.json$/.test(f))
    for (const f of files) fs.copyFileSync(path.join(dir, f), path.join(target, f))
    const same = fs.readdirSync(root).filter((f) => f.startsWith(`${label}-`) && fs.statSync(path.join(root, f)).isDirectory()).sort()
    for (const old of same.slice(0, Math.max(0, same.length - BACKUP_KEEP))) {
      fs.rmSync(path.join(root, old), { recursive: true, force: true })
    }
    return { path: target, files: files.length }
  }

  return { read, write, dailyBackup, backupTo, snapshot, dir }
}

module.exports = { createFileStore, withFileLock, BACKUP_KEEP }
