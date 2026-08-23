export type MapProvider = 'google' | 'kakao' | 'naver'
export type TravelMode = 'transit' | 'drive'

export function safeExternalUrl(value?: string) {
  if (!value) return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined
  } catch {
    return undefined
  }
}

export function directionsUrl(provider: MapProvider, mode: TravelMode, latitude: number, longitude: number, name: string) {
  const label = encodeURIComponent(name)
  if (provider === 'google') return `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}&travelmode=${mode === 'drive' ? 'driving' : 'transit'}`
  if (provider === 'kakao') return `https://map.kakao.com/link/to/${label},${latitude},${longitude}`
  const modeValue = mode === 'drive' ? 'car' : 'transit'
  return `https://map.naver.com/p/directions/-/-/-/${modeValue}?c=${longitude},${latitude},15,0,0,0,dh&destination=${longitude},${latitude},${label}`
}

const cache = new Map<string, { at: number; results: GeocodeResult[] }>()
let lastRequest = 0
export interface GeocodeResult { display_name: string; lat: string; lon: string }

export async function geocode(query: string, fetcher: typeof fetch = fetch) {
  const key = query.trim().toLocaleLowerCase('ko')
  const cached = cache.get(key)
  if (cached && Date.now() - cached.at < 7 * 24 * 60 * 60 * 1000) return cached.results
  const delay = Math.max(0, 1000 - (Date.now() - lastRequest))
  if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
  lastRequest = Date.now()
  const response = await fetcher(`https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=ko&q=${encodeURIComponent(query)}`, { headers: { 'Accept-Language': 'ko' } })
  if (!response.ok) throw new Error('장소를 찾지 못했습니다.')
  const results = await response.json() as GeocodeResult[]
  cache.set(key, { at: Date.now(), results })
  return results
}
