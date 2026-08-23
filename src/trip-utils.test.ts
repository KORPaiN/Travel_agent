import { describe, expect, it } from 'vitest'
import { cityForDate, dDayLabel, normalizeItem, normalizeTrip, dateRange, localDateKey, tripDuration } from './trip-utils'
import type { TravelItem, Trip } from './types'

const trip: Trip = { id: 't', name: '여행', destination: '서울', startsOn: '2026-08-23', endsOn: '2026-08-25', sourceTripId: 't', revision: 1, readOnly: false, createdAt: '', updatedAt: '' }

describe('여행플래너 여행 유틸리티', () => {
  it('여행 기간과 박수를 계산한다', () => {
    expect(dateRange(trip.startsOn, trip.endsOn)).toEqual(['2026-08-23', '2026-08-24', '2026-08-25'])
    expect(tripDuration(trip)).toEqual({ nights: 2, days: 3 })
  })
  it('UTC 변환 없이 사용자의 현지 날짜를 만든다', () => {
    expect(localDateKey(new Date(2026, 7, 23, 0, 30))).toBe('2026-08-23')
  })
  it('이전 여행 데이터에 날짜별 도시와 카테고리를 채운다', () => {
    expect(cityForDate(normalizeTrip(trip), '2026-08-24')).toBe('서울')
    const item: TravelItem = { id: 'i', tripId: 't', kind: 'hotel', title: '호텔', startsAt: '2026-08-23T15:00', attachmentIds: [], createdAt: '', updatedAt: '' }
    expect(normalizeItem(item).category).toBe('숙소')
  })
  it('출발 전·여행 중·종료 상태를 표시한다', () => {
    expect(dDayLabel(trip, new Date('2026-08-20T12:00:00'))).toBe('D-3')
    expect(dDayLabel(trip, new Date('2026-08-24T12:00:00'))).toBe('여행 2일차')
    expect(dDayLabel(trip, new Date('2026-08-27T12:00:00'))).toBe('여행 종료')
  })
})
