import type { TravelItem } from './types'

export type Coordinate = [number, number]
export interface RouteSegment { coordinates: Coordinate[]; fallback: boolean }

function coordinate(item: TravelItem): Coordinate {
  return [item.latitude!, item.longitude!]
}
export async function routeSegment(from: TravelItem, to: TravelItem, fetcher: typeof fetch = fetch): Promise<RouteSegment> {
  const direct = [coordinate(from), coordinate(to)]
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from.longitude},${from.latitude};${to.longitude},${to.latitude}?overview=full&geometries=geojson`
    const response = await fetcher(url)
    if (!response.ok) return { coordinates: direct, fallback: true }
    const body = await response.json() as { routes?: { geometry?: { coordinates?: [number, number][] } }[] }
    const coordinates = body.routes?.[0]?.geometry?.coordinates?.map(([longitude, latitude]) => [latitude, longitude] as Coordinate)
    return coordinates?.length ? { coordinates, fallback: false } : { coordinates: direct, fallback: true }
  } catch {
    return { coordinates: direct, fallback: true }
  }
}

export async function routeSegments(items: TravelItem[], fetcher: typeof fetch = fetch) {
  const located = items.filter((item) => item.latitude != null && item.longitude != null)
  return Promise.all(located.slice(1).map((item, index) => routeSegment(located[index], item, fetcher)))
}
