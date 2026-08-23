import { describe, expect, it } from 'vitest'
import { alarmKey, dueAlarms } from './alarms'
import type { TravelItem } from './types'

const item: TravelItem = { id: 'i', tripId: 't', kind: 'schedule', title: '출발', startsAt: '2026-08-23T09:00', alarm: '08:30', attachmentIds: [], createdAt: '', updatedAt: '' }

describe('일정 알람', () => {
  it('알람 시각부터 1분 동안 한 번만 실행 대상으로 삼는다', () => {
    expect(dueAlarms([item], new Set(), new Date('2026-08-23T08:30:15'))).toEqual([item])
    expect(dueAlarms([item], new Set([alarmKey(item)]), new Date('2026-08-23T08:30:15'))).toEqual([])
    expect(dueAlarms([item], new Set(), new Date('2026-08-23T08:31:01'))).toEqual([])
  })
})
