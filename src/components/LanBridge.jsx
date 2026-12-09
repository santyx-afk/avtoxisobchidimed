import { useEffect } from 'react'
import { desktopLan } from '../lib/desktop'
import { handleLanRequest, toPlain } from '../lib/lanBridge'

/** Windows ilova: LAN brauzerlardan kelgan so'rovlarni bajaradi (kirish ekranida ham ishlaydi). Hech narsa chizmaydi. */
export default function LanBridge() {
  useEffect(() => desktopLan.onRequest(async ({ id, kind, payload, user }) => {
    try {
      desktopLan.respond(id, { ok: true, result: toPlain(await handleLanRequest({ kind, payload, user })) })
    } catch (e) {
      desktopLan.respond(id, { ok: false, error: e?.message || String(e) })
    }
  }), [])
  return null
}
