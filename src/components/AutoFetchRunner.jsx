import { useEffect } from 'react'
import { autoFetchTick } from '../lib/autoFetchDesktop'
import { onecAutoTick } from '../lib/onecDesktop'

/** Windows ilova: har daqiqada avtomatik olish (23-band) va 1C avanslari (20-band) vaqtini tekshiradi. Hech narsa chizmaydi. */
export default function AutoFetchRunner() {
  useEffect(() => {
    const tick = async () => {
      await autoFetchTick().catch((e) => console.error('Avtomatik olish:', e))
      await onecAutoTick().catch((e) => console.error('1C avanslari:', e))
    }
    const first = setTimeout(tick, 15e3) // ilova ochilgach biroz kutib
    const id = setInterval(tick, 60e3)
    return () => { clearTimeout(first); clearInterval(id) }
  }, [])
  return null
}
