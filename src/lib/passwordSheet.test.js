// LAN: xodimlar parollari varaqasi (hammaga parol berish)
import { describe, it, expect } from 'vitest'
import { passwordSheetHtml } from './passwordSheet'

describe('passwordSheetHtml', () => {
  it('har xodimga kartochka: ism, parol, manzil; alifbo tartibida; HTML qochiriladi', () => {
    const html = passwordSheetHtml({
      rows: [
        { name: 'Zohid Axmedov', password: 'k7m2-q9xp' },
        { name: 'Aliyeva <Nigora>', password: 'ab34-cd56' },
      ],
      address: 'http://192.168.1.10:8787',
      now: new Date('2026-12-10T08:00:00Z'),
    })
    expect(html).toContain('k7m2-q9xp')
    expect(html).toContain('ab34-cd56')
    expect(html).toContain('http://192.168.1.10:8787')
    expect(html).toContain('Aliyeva &lt;Nigora&gt;')
    expect(html).not.toContain('<Nigora>')
    expect(html.indexOf('Aliyeva')).toBeLessThan(html.indexOf('Zohid'))
    expect((html.match(/class="card"/g) || []).length).toBe(2)
  })

  it('manzil bo\'lmasa — namuna yoziladi', () => {
    const html = passwordSheetHtml({ rows: [{ name: 'A', password: 'x' }] })
    expect(html).toContain('http://&lt;kompyuter IP&gt;:8787')
  })
})
