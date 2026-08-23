import { describe, expect, it } from 'vitest'
import { alarmDate, createCalendar } from './calendar'
import type { TravelItem } from './types'

const item: TravelItem = { id: 'i1', tripId: 't1', kind: 'schedule', category: '식당', title: '스시, 저녁', startsAt: '2026-08-23T18:00', alarm: '17:30', location: '도쿄; 긴자', attachmentIds: [], createdAt: '', updatedAt: '' }

describe('캘린더 내보내기', () => {
  it('일정과 VALARM을 포함한 ICS를 만든다', () => {
    const ics = createCalendar([item], '도쿄 여행', new Date('2026-08-01T00:00:00Z'))
    expect(ics).toContain('BEGIN:VEVENT')
    expect(ics).toContain('SUMMARY:스시\\, 저녁')
    expect(ics).toContain('BEGIN:VALARM')
    expect(ics).toContain('TRIGGER;VALUE=DATE-TIME:')
  })
  it('일정 날짜와 알람 시각을 결합한다', () => expect(alarmDate(item)?.getHours()).toBe(17))
})
