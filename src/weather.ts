import { z } from 'zod'
import type { DailyWeatherBrief, TravelItem, Trip, WeatherBrief } from './types'

const FRESH_MS = 30 * 60 * 1000
const STALE_MS = 6 * 60 * 60 * 1000
const CACHE_PREFIX = 'travelagent-weather:'

const dailySchema = z.object({
  daily: z.object({
    time: z.array(z.string()),
    weather_code: z.array(z.number().nullable()),
    temperature_2m_max: z.array(z.number().nullable()),
    temperature_2m_min: z.array(z.number().nullable()),
    precipitation_probability_max: z.array(z.number().nullable()),
  }),
})

const hourlySchema = z.object({
  hourly: z.object({
    time: z.array(z.string()),
    temperature_2m: z.array(z.number().nullable()),
    apparent_temperature: z.array(z.number().nullable()),
    precipitation_probability: z.array(z.number().nullable()),
    weather_code: z.array(z.number().nullable()),
  }),
})

interface CacheEntry { fetchedAt: string; value: unknown }
interface DailyTarget { date: string; item?: TravelItem }

function dateKey(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function addDays(date: string, amount: number) {
  const value = new Date(`${date}T12:00:00`)
  value.setDate(value.getDate() + amount)
  return dateKey(value)
}

function storage() {
  try { return globalThis.localStorage } catch { return undefined }
}

async function cachedRequest(url: string, fetcher: typeof fetch, now: Date) {
  const key = `${CACHE_PREFIX}${url}`
  const store = storage()
  let cached: CacheEntry | undefined
  try { cached = JSON.parse(store?.getItem(key) ?? '') as CacheEntry } catch { cached = undefined }
  const age = cached ? now.getTime() - new Date(cached.fetchedAt).getTime() : Number.POSITIVE_INFINITY
  if (cached && age <= FRESH_MS) return { value: cached.value, fetchedAt: cached.fetchedAt, stale: false }
  try {
    const response = await fetcher(url)
    if (!response.ok) throw new Error(`날씨 API 오류 (${response.status})`)
    const entry: CacheEntry = { fetchedAt: now.toISOString(), value: await response.json() }
    try { store?.setItem(key, JSON.stringify(entry)) } catch { /* 저장 공간 부족 시 메모리 없이 계속한다. */ }
    return { value: entry.value, fetchedAt: entry.fetchedAt, stale: false }
  } catch (error) {
    if (cached && age <= STALE_MS) return { value: cached.value, fetchedAt: cached.fetchedAt, stale: true }
    throw error
  }
}

export function dailyWeatherTargets(trip: Trip, items: TravelItem[], now = new Date()): DailyTarget[] {
  const start = [dateKey(now), trip.startsOn].sort().at(-1)!
  if (start > trip.endsOn) return []
  const end = [trip.endsOn, addDays(start, 6)].sort().at(0)!
  const targets: DailyTarget[] = []
  for (let date = start; date <= end; date = addDays(date, 1)) {
    const item = items.filter((entry) => entry.startsAt.slice(0, 10) === date && entry.latitude != null && entry.longitude != null).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0]
    targets.push({ date, item })
  }
  return targets
}

export async function getDailyWeather(trip: Trip, items: TravelItem[], fetcher: typeof fetch = fetch, now = new Date()): Promise<DailyWeatherBrief[]> {
  const targets = dailyWeatherTargets(trip, items, now)
  const located = targets.filter((target): target is DailyTarget & { item: TravelItem & { latitude: number; longitude: number } } => target.item?.latitude != null && target.item.longitude != null)
  if (!located.length) return targets.map(({ date }) => ({ date, missingLocation: true }))

  const unique = new Map<string, { latitude: number; longitude: number }>()
  for (const { item } of located) unique.set(`${item.latitude.toFixed(4)},${item.longitude.toFixed(4)}`, { latitude: item.latitude, longitude: item.longitude })
  const coordinates = [...unique.values()]
  const params = new URLSearchParams({
    latitude: coordinates.map((entry) => entry.latitude).join(','),
    longitude: coordinates.map((entry) => entry.longitude).join(','),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto', start_date: targets[0].date, end_date: targets.at(-1)!.date,
  })
  const result = await cachedRequest(`https://api.open-meteo.com/v1/forecast?${params}`, fetcher, now)
  const raw = coordinates.length === 1 ? [result.value] : result.value
  const forecasts = z.array(dailySchema).parse(raw)
  const coordinateIndex = new Map([...unique.keys()].map((key, index) => [key, index]))

  return targets.map((target) => {
    if (!target.item || target.item.latitude == null || target.item.longitude == null) return { date: target.date, missingLocation: true }
    const forecast = forecasts[coordinateIndex.get(`${target.item.latitude.toFixed(4)},${target.item.longitude.toFixed(4)}`)!].daily
    const index = forecast.time.indexOf(target.date)
    if (index < 0) return { date: target.date, location: target.item.location || target.item.title, missingLocation: true }
    return {
      date: target.date, location: target.item.location || target.item.title,
      temperatureMin: forecast.temperature_2m_min[index] ?? undefined,
      temperatureMax: forecast.temperature_2m_max[index] ?? undefined,
      precipitationProbability: forecast.precipitation_probability_max[index] ?? undefined,
      weatherCode: forecast.weather_code[index] ?? undefined,
      fetchedAt: result.fetchedAt, stale: result.stale,
    }
  })
}

export function nextLocatedItem(items: TravelItem[], now = new Date()) {
  const timestamp = now.getTime()
  return items.find((item) => new Date(item.startsAt).getTime() >= timestamp && item.latitude != null && item.longitude != null)
}

export async function getHourlyWeather(item: TravelItem, fetcher: typeof fetch = fetch, now = new Date()): Promise<WeatherBrief | undefined> {
  if (item.latitude == null || item.longitude == null) return undefined
  const date = item.startsAt.slice(0, 10)
  const params = new URLSearchParams({
    latitude: String(item.latitude), longitude: String(item.longitude),
    hourly: 'temperature_2m,apparent_temperature,precipitation_probability,weather_code',
    timezone: 'auto', start_date: date, end_date: date,
  })
  const result = await cachedRequest(`https://api.open-meteo.com/v1/forecast?${params}`, fetcher, now)
  const forecast = hourlySchema.parse(result.value).hourly
  const hour = `${item.startsAt.slice(0, 13)}:00`
  const index = forecast.time.indexOf(hour)
  if (index < 0) return undefined
  return {
    itemId: item.id, location: item.location || item.title, forecastAt: hour,
    temperature: forecast.temperature_2m[index] ?? 0,
    apparentTemperature: forecast.apparent_temperature[index] ?? 0,
    precipitationProbability: forecast.precipitation_probability[index] ?? 0,
    weatherCode: forecast.weather_code[index] ?? 0,
    fetchedAt: result.fetchedAt, stale: result.stale,
  }
}

export function weatherLabel(code?: number) {
  if (code == null) return '정보 없음'
  if (code === 0) return '맑음'
  if (code <= 3) return '구름'
  if (code <= 48) return '안개'
  if (code <= 67 || code === 80 || code === 81 || code === 82) return '비'
  if (code <= 77 || code === 85 || code === 86) return '눈'
  if (code >= 95) return '뇌우'
  return '흐림'
}

export function clearWeatherCacheForTests() {
  const store = storage()
  if (!store) return
  for (let index = store.length - 1; index >= 0; index -= 1) {
    const key = store.key(index)
    if (key?.startsWith(CACHE_PREFIX)) store.removeItem(key)
  }
}
