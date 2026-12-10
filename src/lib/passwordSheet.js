// Xodimlar parollari varaqasi (LAN, 37): har xodimga qirqib beriladigan kartochka — ism, parol, manzil, qisqa yo'riqnoma.
// Ochiq parollar faqat yaratilgan paytda (bir marta) ko'rsatiladi va chop etiladi; hech qayerga saqlanmaydi.
import logoSvg from '../assets/dimed-logo.svg?raw'

const LOGO = logoSvg.replace(/<\?xml[^>]*>/, '').replace('<svg', '<svg class="logo" role="img" aria-label="Dimed"')

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/**
 * @param {{ rows: Array<{name, password}>, address?: string, now?: Date }} args
 * @returns {string} chop etish uchun to'liq HTML
 */
export function passwordSheetHtml({ rows = [], address = '', now = new Date() }) {
  const sorted = [...rows].sort((a, b) => String(a.name).localeCompare(String(b.name)))
  const date = now.toLocaleDateString('ru-RU')
  const cards = sorted.map((r) => `
    <div class="card">
      ${LOGO}
      <div class="name">${esc(r.name)}</div>
      <div class="label">Shaxsiy parol</div>
      <div class="pw">${esc(r.password)}</div>
      <ol>
        <li>Telefonni klinika Wi-Fi'siga ulang</li>
        <li>Brauzerda oching: <b>${esc(address || 'http://<kompyuter IP>:8787')}</b></li>
        <li>Parolni kiriting — faqat o'z davomatingiz ko'rinadi</li>
      </ol>
      <div class="foot">Parolni hech kimga bermang · ${esc(date)}</div>
    </div>`).join('')
  return `<!doctype html><html lang="uz"><head><meta charset="utf-8"><title>Xodimlar parollari</title>
<style>
  @page { size: A4; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color:#0f172a; margin:0; }
  .grid { display:grid; grid-template-columns: 1fr 1fr; gap:0; }
  .card { border:1px dashed #94a3b8; padding:10px 12px; page-break-inside: avoid; break-inside: avoid; min-height: 62mm; }
  .logo { height:22px; width:auto; display:block; margin-bottom:4px; }
  .name { font-size:15px; font-weight:bold; margin:2px 0 6px; }
  .label { font-size:10px; color:#64748b; text-transform:uppercase; letter-spacing:.04em; }
  .pw { font-family: 'Courier New', monospace; font-size:22px; font-weight:bold; letter-spacing:.08em; margin:2px 0 6px; }
  ol { margin:0; padding-left:16px; font-size:11px; line-height:1.45; }
  .foot { margin-top:6px; font-size:9px; color:#94a3b8; }
</style></head><body><div class="grid">${cards}</div></body></html>`
}

/** HTML ni yashirin iframe orqali chop etish (Electron'da yangi oyna ochilmaydi — shu usul ikkala joyda ishlaydi) */
export function printHtml(html) {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
  document.body.appendChild(frame)
  const doc = frame.contentWindow.document
  doc.open()
  doc.write(html)
  doc.close()
  setTimeout(() => {
    try { frame.contentWindow.focus(); frame.contentWindow.print() } catch (e) { /* e'tiborsiz */ }
    // ochiq parollar sahifada qolmasin
    setTimeout(() => frame.remove(), 1000)
  }, 300)
}
