import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearWeatherCacheForTests, dailyWeatherTargets, getDailyWeather, getHourlyWeather } from './weather'
import type { TravelItem, Trip } from './types'

const trip: Trip = { id: 't1', name: '유럽', destination: '유럽', startsOn: '2026-08-02', endsOn: '2026-08-12', sourceTripId: 't1', revision: 1, readOnly: false, createdAt: '', updatedAt: '' }
const item = (id: string, startsAt: string, latitude?: number, longitude?: number): TravelItem => ({ id, tripId: 't1', kind: 'schedule', title: id, startsAt, location: id, latitude, longitude, attachmentIds: [], createdAt: '', updatedAt: '' })

class MemoryStorage implements Storage {
  private values = new Map<string, string>()
  get length() { return this.values.size }
  clear() { this.values.clear() }
  getItem(key: string) { return this.values.get(key) ?? null }
  key(index: number) { return [...this.values.keys()][index] ?? null }
  removeItem(key: string) { this.values.delete(key) }
  setItem(key: string, value: string) { this.values.set(key, value) }
}

beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true })
  clearWeatherCacheForTests()
})

describe('여행 날씨', () => {
  it('오늘부터 여행 기간 중 최대 7일과 날짜별 첫 좌표 일정을 선택한다', () => {
    const targets = dailyWeatherTargets(trip, [item('늦은 일정', '2026-08-03T14:00', 35, 139), item('첫 일정', '2026-08-03T09:00', 34, 135)], new Date('2026-08-02T09:00:00'))
    expect(targets).toHaveLength(7)
    expect(targets[1].item?.id).toBe('첫 일정')
    expect(targets.at(-1)?.date).toBe('2026-08-08')
  })

  it('좌표 없는 날짜는 요청하지 않고 장소 필요 상태로 유지한다', async () => {
    const fetcher = vi.fn()
    const result = await getDailyWeather({ ...trip, endsOn: '2026-08-02' }, [item('일정', '2026-08-02T09:00')], fetcher as unknown as typeof fetch, new Date('2026-08-02T08:00:00'))
    expect(fetcher).not.toHaveBeenCalled()
    expect(result).toEqual([{ date: '2026-08-02', missingLocation: true }])
  })

  it('일별·시간별 예보를 변환하고 신선한 캐시를 재사용한다', async () => {
    const dailyResponse = { daily: { time: ['2026-08-02'], weather_code: [1], temperature_2m_max: [29], temperature_2m_min: [20], precipitation_probability_max: [30] } }
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(dailyResponse), { status: 200 }))
    const located = item('도쿄', '2026-08-02T10:30', 35.68, 139.76)
    const first = await getDailyWeather({ ...trip, endsOn: '2026-08-02' }, [located], fetcher, new Date('2026-08-02T08:00:00'))
    const second = await getDailyWeather({ ...trip, endsOn: '2026-08-02' }, [located], fetcher, new Date('2026-08-02T08:10:00'))
    expect(first[0].temperatureMax).toBe(29)
    expect(second[0].stale).toBe(false)
    expect(fetcher).toHaveBeenCalledTimes(1)
    fetcher.mockRejectedValueOnce(new Error('offline'))
    const stale = await getDailyWeather({ ...trip, endsOn: '2026-08-02' }, [located], fetcher, new Date('2026-08-02T09:00:00'))
    expect(stale[0].stale).toBe(true)

    const hourlyFetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ hourly: { time: ['2026-08-02T10:00'], temperature_2m: [27], apparent_temperature: [29], precipitation_probability: [20], weather_code: [2] } }), { status: 200 }))
    expect((await getHourlyWeather(located, hourlyFetcher, new Date('2026-08-02T08:00:00')))?.temperature).toBe(27)
  })
})
