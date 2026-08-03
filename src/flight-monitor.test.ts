import { describe, expect, it } from 'vitest'
import { normalizeFlightFields, watchPollIntervalMs } from './flight-monitor'
import type { TravelItem } from './types'

const flight = (fields: Partial<TravelItem> = {}): TravelItem => ({ id: 'f1', tripId: 't1', kind: 'flight', title: '대한항공', startsAt: '2026-08-03T12:00', attachmentIds: [], createdAt: '', updatedAt: '', ...fields })

describe('항공편 감시', () => {
  it('항공편 코드를 정규화한다', () => {
    expect(normalizeFlightFields(flight({ carrierCode: 'ke', flightNumber: 'KE 123', departureAirportCode: 'icn', operationalSuffix: 'a' }))).toEqual({ carrierCode: 'KE', flightNumber: '123', departureAirportCode: 'ICN', operationalSuffix: 'A' })
  })

  it('잘못된 코드와 모호한 편명을 거부한다', () => {
    expect(() => normalizeFlightFields(flight({ carrierCode: '대한', flightNumber: 'KE123' }))).toThrow()
  })

  it('24시간 전에는 매시간, 5시간 전부터는 15분 주기를 사용한다', () => {
    const now = new Date('2026-08-02T12:00:00')
    expect(watchPollIntervalMs('2026-08-03T08:00:00', now)).toBe(60 * 60 * 1000)
    expect(watchPollIntervalMs('2026-08-02T16:00:00', now)).toBe(15 * 60 * 1000)
    expect(watchPollIntervalMs('2026-08-04T12:00:00', now)).toBeUndefined()
  })
})
