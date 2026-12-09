import { useEffect } from 'react'
import { autoFetchTick } from '../lib/autoFetchDesktop'

/** Windows ilova: har daqiqada avtomatik olish vaqtini tekshiradi (23-band). Hech narsa chizmaydi. */
export default function AutoFetchRunner() {
  useEffect(() => {
    const tick = () => autoFetchTick().catch((e) => console.error('Avtomatik olish:', e))
    const first = setTimeout(tick, 15e3) // ilova ochilgach biroz kutib
    const id = setInterval(tick, 60e3)
    return () => { clearTimeout(first); clearInterval(id) }
  }, [])
  return null
}
