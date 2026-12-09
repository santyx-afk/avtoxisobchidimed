// B6: Telegram va avtomatik olish sozlamasi (main jarayon)
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const notify = require('./notify.cjs')
const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw0'

describe('notify.cjs', () => {
  it('chat ID larni ajratadi (takrorsiz, noto\'g\'rilarsiz)', () => {
    expect(notify.parseChatIds('123456, -1001234567 ;123456 abc @dimed_kanal')).toEqual(['123456', '-1001234567', '@dimed_kanal'])
    expect(notify.parseChatIds('')).toEqual([])
  })
  it('sozlama: token shifrlanadi, bo\'sh token eskisini o\'zgartirmaydi, vaqt tekshiriladi', () => {
    const enc = (t) => ({ enc: `x${t}` })
    const a = notify.mergeAutoConfig(null, { token: TOKEN, fetchTime: '22:30', managerChatIds: '1234, 1234' }, enc)
    expect(a).toMatchObject({ fetchEnabled: true, fetchTime: '22:30', managerChatIds: '1234', tgSecret: { enc: `x${TOKEN}` } })
    expect(a.token).toBeUndefined()
    const b = notify.mergeAutoConfig(a, { token: '', tgEnabled: true }, enc)
    expect(b.tgSecret).toEqual(a.tgSecret)
    expect(b.tgEnabled).toBe(true)
    expect(() => notify.mergeAutoConfig(a, { fetchTime: '25:00' }, enc)).toThrow(/Vaqt/)
    expect(() => notify.mergeAutoConfig(a, { token: 'yomon' }, enc)).toThrow(/token/)
    expect(notify.publicAutoConfig(a, TOKEN)).not.toHaveProperty('tgSecret')
    expect(notify.publicAutoConfig(a, TOKEN).hasToken).toBe(true)
  })
  it('xabar yuborish: biri xato bo\'lsa ham qolganlari ketadi', async () => {
    const fetchImpl = vi.fn(async (url, opts) => {
      const body = JSON.parse(opts.body)
      expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`)
      return { status: 200, json: async () => (body.chat_id === 'bad' ? { ok: false, description: 'Bad Request: chat not found' } : { ok: true, result: {} }) }
    })
    const r = await notify.sendMessages(TOKEN, [{ chatId: 'bad', text: 'a' }, { chatId: '100', text: 'b' }], fetchImpl)
    expect(r).toEqual([{ chatId: 'bad', ok: false, error: 'Telegram: Bad Request: chat not found' }, { chatId: '100', ok: true }])
    await expect(notify.tgCall('', 'getMe', {}, fetchImpl)).rejects.toThrow(/token/)
  })
  it('chat ID topish: oxirgi yozganlar takrorsiz', async () => {
    const fetchImpl = async () => ({
      status: 200,
      json: async () => ({ ok: true, result: [
        { message: { chat: { id: 11, first_name: 'Rahbar', last_name: 'A', type: 'private' } } },
        { message: { chat: { id: 11, first_name: 'Rahbar', last_name: 'A', type: 'private' } } },
        { my_chat_member: { chat: { id: -100, title: 'Dimed guruh', type: 'group' } } },
      ] }),
    })
    expect(await notify.recentChats(TOKEN, fetchImpl)).toEqual([
      { id: '11', name: 'Rahbar A', type: 'private' },
      { id: '-100', name: 'Dimed guruh', type: 'group' },
    ])
  })
})
