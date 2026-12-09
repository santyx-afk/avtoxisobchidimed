// Avtomatik yangilanish (30): GitHub Releases'dan yangi versiyani tekshirish, yuklab olish va o'rnatish.
// Tashqi kutubxonasiz (paketda node_modules yo'q): GitHub API + latest.yml dagi sha512 bilan tekshiruv.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const REPO = 'santyx-afk/avtoxisobchidimed'
const API_LATEST = `https://api.github.com/repos/${REPO}/releases/latest`
const UA = 'Dimed-Salary-Updater'

/** "v1.2.3" / "1.2.3-beta" → [1,2,3]; noto'g'ri bo'lsa null */
function parseVersion(v) {
  const m = String(v || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)/)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** a > b bo'lsa musbat, teng — 0, kichik — manfiy */
function compareVersions(a, b) {
  const x = parseVersion(a)
  const y = parseVersion(b)
  if (!x || !y) return 0
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
  return 0
}

/** latest.yml dan o'rnatuvchi nomi va sha512 (electron-builder formati) */
function parseLatestYml(text) {
  const s = String(text || '')
  const pick = (key) => {
    const m = s.match(new RegExp(`^${key}:\\s*['"]?([^'"\\r\\n]+)['"]?\\s*$`, 'm'))
    return m ? m[1].trim() : null
  }
  return { version: pick('version'), path: pick('path'), sha512: pick('sha512') }
}

/**
 * GitHub release javobidan Windows o'rnatuvchisini tanlaydi.
 * → { version, name, url, size, notes, publishedAt, ymlUrl } yoki null
 */
function pickRelease(release) {
  if (!release || release.draft || release.prerelease) return null
  const assets = Array.isArray(release.assets) ? release.assets : []
  const exe = assets.find((a) => /^Dimed-Salary-Setup-.*\.exe$/i.test(a.name)) || assets.find((a) => /\.exe$/i.test(a.name))
  if (!exe) return null
  const yml = assets.find((a) => a.name === 'latest.yml')
  return {
    version: String(release.tag_name || '').replace(/^v/, ''),
    name: exe.name,
    url: exe.browser_download_url,
    size: Number(exe.size) || 0,
    notes: String(release.body || '').slice(0, 4000),
    publishedAt: release.published_at || null,
    ymlUrl: yml ? yml.browser_download_url : null,
  }
}

/** Yangi versiya bormi: { current, latest, available, release } */
async function checkForUpdate(currentVersion, { fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const res = await fetchImpl(API_LATEST, {
    headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (res.status === 404) return { current: currentVersion, latest: null, available: false, release: null }
  if (!res.ok) throw new Error(`GitHub javobi: ${res.status}`)
  const release = pickRelease(await res.json())
  const latest = release?.version || null
  return {
    current: currentVersion,
    latest,
    available: Boolean(release && compareVersions(latest, currentVersion) > 0),
    release,
  }
}

function sha512File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha512')
    fs.createReadStream(file).on('data', (c) => h.update(c)).on('error', reject).on('end', () => resolve(h.digest('base64')))
  })
}

/** Yuklangan faylni tekshirish: hajm va (latest.yml bo'lsa) sha512 */
async function verifyDownload(file, { size, sha512 } = {}) {
  const st = fs.statSync(file)
  if (size && st.size !== size) throw new Error(`Fayl hajmi mos emas (${st.size} ≠ ${size})`)
  if (sha512 && (await sha512File(file)) !== sha512) throw new Error('Fayl nazorat summasi (sha512) mos emas')
  return true
}

/**
 * O'rnatuvchini `dir` ga yuklab oladi (`.part` → tekshiruv → nomini o'zgartirish).
 * onProgress({ received, total }) — yuklash jarayoni.
 */
async function downloadUpdate(release, dir, { fetchImpl = fetch, onProgress } = {}) {
  if (!release?.url) throw new Error('Yuklab olinadigan fayl topilmadi')
  fs.mkdirSync(dir, { recursive: true })
  let sha512 = null
  if (release.ymlUrl) {
    const y = await fetchImpl(release.ymlUrl, { headers: { 'User-Agent': UA } })
    if (y.ok) {
      const info = parseLatestYml(await y.text())
      if (info.path === release.name) sha512 = info.sha512
    }
  }
  const target = path.join(dir, path.basename(release.name))
  if (fs.existsSync(target)) {
    try {
      await verifyDownload(target, { size: release.size, sha512 })
      return { path: target, cached: true }
    } catch (e) { fs.rmSync(target, { force: true }) }
  }
  const res = await fetchImpl(release.url, { headers: { 'User-Agent': UA } })
  if (!res.ok || !res.body) throw new Error(`Yuklab bo'lmadi: ${res.status}`)
  const total = Number(res.headers.get('content-length')) || release.size || 0
  const part = `${target}.part`
  const out = fs.createWriteStream(part)
  let received = 0
  try {
    for await (const chunk of res.body) {
      received += chunk.length
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r))
      onProgress?.({ received, total })
    }
  } finally {
    await new Promise((r) => out.end(r))
  }
  try {
    await verifyDownload(part, { size: release.size, sha512 })
  } catch (e) {
    fs.rmSync(part, { force: true })
    throw e
  }
  fs.renameSync(part, target)
  return { path: target, cached: false, verified: sha512 ? 'sha512' : 'size' }
}

/** NSIS o'rnatuvchi argumentlari: jim o'rnatish va keyin ilovani qayta ochish */
const INSTALL_ARGS = ['/S', '--updated', '--force-run']

module.exports = {
  REPO,
  API_LATEST,
  INSTALL_ARGS,
  parseVersion,
  compareVersions,
  parseLatestYml,
  pickRelease,
  checkForUpdate,
  verifyDownload,
  downloadUpdate,
  sha512File,
}
