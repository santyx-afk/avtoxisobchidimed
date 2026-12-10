// AI (MCP) ulanishi uchun localhost endpoint (15-band): faqat 127.0.0.1, Bearer token bilan.
// MCP server (desktop/mcp/server.cjs) port va tokenni `data/mcp.json` dan o'qiydi; so'rovlar ilova oynasidagi
// ma'lumot qatlamiga ko'prik orqali boradi (bitta yozuvchi — fayl buzilmaydi).
const http = require('node:http')
const crypto = require('node:crypto')

const MAX_BODY = 1024 * 1024
const MCP_USER = { id: 'mcp', role: 'mcp', name: 'AI (MCP)' }

function tokenOk(header, token) {
  const got = Buffer.from(String(header || '').replace(/^Bearer\s+/i, ''))
  const want = Buffer.from(String(token || ''))
  return want.length > 0 && got.length === want.length && crypto.timingSafeEqual(got, want)
}

function createMcpEndpoint({ token, bridge }) {
  const send = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  const server = http.createServer((req, res) => {
    const ip = String(req.socket.remoteAddress || '')
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)) return send(res, 403, { ok: false, error: 'Faqat shu kompyuterdan' })
    if (req.method !== 'POST' || req.url !== '/mcp') return send(res, 404, { ok: false, error: 'Topilmadi' })
    if (!tokenOk(req.headers.authorization, token)) return send(res, 401, { ok: false, error: 'Token noto\'g\'ri' })
    const chunks = []
    let size = 0
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) req.destroy(); else chunks.push(c) })
    req.on('end', async () => {
      let body
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch (e) { return send(res, 400, { ok: false, error: 'JSON noto\'g\'ri' }) }
      if (typeof body.kind !== 'string' || !body.kind.startsWith('mcp.')) return send(res, 400, { ok: false, error: 'Noma\'lum so\'rov' })
      try {
        send(res, 200, { ok: true, result: await bridge(body.kind, body.payload || {}, MCP_USER) })
      } catch (e) {
        send(res, 200, { ok: false, error: e.message || String(e) })
      }
    })
  })
  return {
    server,
    listen(port) {
      return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve(server.address()) })
      })
    },
    close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections?.() }),
  }
}

const newToken = () => crypto.randomBytes(24).toString('hex')

module.exports = { createMcpEndpoint, tokenOk, newToken, MCP_USER }
