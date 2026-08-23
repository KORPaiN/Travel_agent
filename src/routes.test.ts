import { describe, expect, it, vi } from 'vitest'
import { routeSegment } from './routes'
import type { TravelItem } from './types'

const located = (id: string, latitude: number, longitude: number): TravelItem => ({ id, tripId: 't', kind: 'schedule', title: id, startsAt: '2026-08-23T10:00', latitude, longitude, attachmentIds: [], createdAt: '', updatedAt: '' })

describe('OSRM 경로', () => {
  it('도로 좌표를 위도·경도 순서로 변환한다', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ routes: [{ geometry: { coordinates: [[139, 35], [140, 36]] } }] }), { status: 200 }))
    expect(await routeSegment(located('a', 35, 139), located('b', 36, 140), fetcher)).toEqual({ coordinates: [[35, 139], [36, 140]], fallback: false })
  })
  it('네트워크 실패 시 직선으로 대체한다', async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error('offline'))
    expect(await routeSegment(located('a', 35, 139), located('b', 36, 140), fetcher)).toEqual({ coordinates: [[35, 139], [36, 140]], fallback: true })
  })
})
