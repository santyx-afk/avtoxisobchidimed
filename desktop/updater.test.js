// @vitest-environment node
import { createRequire } from 'node:module'
import { describe, it, expect } from 'vitest'
const require = createRequire(import.meta.url)
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const up = require('./updater.cjs')
const { createFileStore } = require('./fileStore.cjs')

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dimed-up-'))
const release = (over = {}) => ({
  tag_name: 'v1.2.0',
  draft: false,
  prerelease: false,
  body: 'Yangiliklar',
  published_at: '2026-12-10T10:00:00Z',
  assets: [
    { name: 'Dimed-Salary-Setup-1.2.0.exe', browser_download_url: 'https://x/setup.exe', size: 11 },
    { name: 'latest.yml', browser_download_url: 'https://x/latest.yml', size: 100 },
    { name: 'Dimed-Salary-Setup-1.2.0.exe.blockmap', browser_download_url: 'https://x/b', size: 5 },
  ],
  ...over,
})
const resp = (body, { status = 200, headers = {} } = {}) => new Response(body, { status, headers })

describe('updater (30)', () => {
  it('versiyalarni solishtiradi', () => {
    expect(up.compareVersions('1.2.0', '1.1.9')).toBeGreaterThan(0)
    expect(up.compareVersions('v1.10.0', '1.9.0')).toBeGreaterThan(0)
    expect(up.compareVersions('1.0.0', 'v1.0.0')).toBe(0)
    expect(up.compareVersions('1.0.0', '1.0.1')).toBeLessThan(0)
    expect(up.compareVersions('abc', '1.0.0')).toBe(0)
  })

  it('release\'dan o\'rnatuvchini tanlaydi; draft/prerelease/exe\'siz — null', () => {
    const r = up.pickRelease(release())
    expect(r).toMatchObject({ version: '1.2.0', name: 'Dimed-Salary-Setup-1.2.0.exe', size: 11, ymlUrl: 'https://x/latest.yml' })
    expect(up.pickRelease(release({ draft: true }))).toBeNull()
    expect(up.pickRelease(release({ prerelease: true }))).toBeNull()
    expect(up.pickRelease(release({ assets: [] }))).toBeNull()
  })

  it('latest.yml dan sha512 va path o\'qiladi', () => {
    const yml = "version: 1.2.0\nfiles:\n  - url: Dimed-Salary-Setup-1.2.0.exe\n    sha512: AAA\n    size: 11\npath: Dimed-Salary-Setup-1.2.0.exe\nsha512: QkJC==\nreleaseDate: '2026-12-10T10:00:00.000Z'\n"
    expect(up.parseLatestYml(yml)).toEqual({ version: '1.2.0', path: 'Dimed-Salary-Setup-1.2.0.exe', sha512: 'QkJC==' })
  })

  const YML = [
    'version: 1.2.0',
    'files:',
    '  - url: Dimed-Salary-Setup-1.2.0.exe',
    '    sha512: QkJC==',
    '    size: 11',
    'path: Dimed-Salary-Setup-1.2.0.exe',
    'sha512: QkJC==',
    "releaseDate: '2026-12-10T10:00:00.000Z'",
  ].join('\n')

  it('checkForUpdate: latest.yml orqali (API\'siz) — yangi bor / yo\'q / reliz yo\'q (404)', async () => {
    const calls = []
    const f = (body, status = 200) => async (url, opts) => {
      calls.push(url)
      expect(opts.headers['User-Agent']).toBeTruthy()
      return resp(body, { status })
    }
    const a = await up.checkForUpdate('1.1.0', { fetchImpl: f(YML) })
    expect(a).toMatchObject({ current: '1.1.0', latest: '1.2.0', available: true })
    expect(a.release).toMatchObject({
      name: 'Dimed-Salary-Setup-1.2.0.exe',
      url: `https://github.com/${up.REPO}/releases/download/v1.2.0/Dimed-Salary-Setup-1.2.0.exe`,
      size: 11,
      sha512: 'QkJC==',
      publishedAt: '2026-12-10T10:00:00.000Z',
    })
    expect(calls).toEqual([up.YML_LATEST])
    expect((await up.checkForUpdate('1.2.0', { fetchImpl: f(YML) })).available).toBe(false)
    expect(await up.checkForUpdate('1.0.0', { fetchImpl: f('Not Found', 404) })).toMatchObject({ available: false, latest: null })
  })

  it('checkForUpdate: latest.yml bo\'lmasa API\'ga o\'tadi; API limiti (403) tushunarli xato', async () => {
    const f = (apiBody, apiStatus = 200, headers = {}) => async (url) => {
      if (url === up.YML_LATEST) return resp('server xato', { status: 500 })
      expect(url).toBe(up.API_LATEST)
      return resp(JSON.stringify(apiBody), { status: apiStatus, headers })
    }
    const a = await up.checkForUpdate('1.1.0', { fetchImpl: f(release()) })
    expect(a).toMatchObject({ latest: '1.2.0', available: true })
    await expect(up.checkForUpdate('1.0.0', { fetchImpl: f({}, 403, { 'x-ratelimit-remaining': '0' }) })).rejects.toThrow('limiti')
    const offline = async () => { throw new Error('ENOTFOUND') }
    await expect(up.checkForUpdate('1.0.0', { fetchImpl: offline })).rejects.toThrow('ENOTFOUND')
  })

  it('downloadUpdate: sha512 to\'g\'ri — saqlanadi, noto\'g\'ri — o\'chiriladi', async () => {
    const data = Buffer.from('hello-setup') // 11 bayt
    const sha = crypto.createHash('sha512').update(data).digest('base64')
    const rel = up.pickRelease(release())
    const mk = (shaValue) => async (url) => (url.endsWith('latest.yml')
      ? resp(`version: 1.2.0\npath: Dimed-Salary-Setup-1.2.0.exe\nsha512: ${shaValue}\n`)
      : resp(data, { headers: { 'content-length': '11' } }))

    const dir = tmp()
    const seen = []
    const ok = await up.downloadUpdate(rel, dir, { fetchImpl: mk(sha), onProgress: (p) => seen.push(p) })
    expect(ok).toMatchObject({ cached: false, verified: 'sha512' })
    expect(fs.readFileSync(ok.path, 'utf8')).toBe('hello-setup')
    expect(seen.at(-1)).toEqual({ received: 11, total: 11 })
    // ikkinchi marta — tayyor fayl qayta ishlatiladi
    expect((await up.downloadUpdate(rel, dir, { fetchImpl: mk(sha) })).cached).toBe(true)

    const dir2 = tmp()
    await expect(up.downloadUpdate(rel, dir2, { fetchImpl: mk('XATO') })).rejects.toThrow('sha512')
    expect(fs.readdirSync(dir2)).toEqual([])
    // hajm mos kelmasa ham rad etiladi
    await expect(up.downloadUpdate({ ...rel, size: 99, ymlUrl: null }, tmp(), { fetchImpl: mk(sha) })).rejects.toThrow('hajmi')
  })

  it('yangilashdan oldingi zaxira: baza va punch fayllari nusxalanadi', () => {
    const dir = tmp()
    const store = createFileStore(dir)
    store.write('db', '{"a":1}')
    store.write('punches-2026-11', '[]')
    fs.writeFileSync(path.join(dir, 'auth.json'), '{}')
    const r = store.snapshot('yangilanish-1.1.0', new Date('2026-12-10T08:00:00Z'))
    expect(r.files).toBe(2)
    expect(fs.readdirSync(r.path).sort()).toEqual(['db.json', 'punches-2026-11.json'])
    expect(path.basename(r.path)).toBe('yangilanish-1.1.0-2026-12-10-08-00-00')
    expect(up.INSTALL_ARGS).toContain('/S')
  })
})
