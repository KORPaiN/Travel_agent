import type { TravelItem } from './types'
import { safeExternalUrl } from './maps'

function escapeIcs(value = '') {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')
}

function utcStamp(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value)
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

export function alarmDate(item: TravelItem) {
  if (!item.alarm) return undefined
  const date = new Date(`${item.startsAt.slice(0, 10)}T${item.alarm}:00`)
  return Number.isNaN(date.getTime()) ? undefined : date
}

function eventLines(item: TravelItem, tripName: string, now = new Date()) {
  const end = item.endsAt ? new Date(item.endsAt) : new Date(new Date(item.startsAt).getTime() + 60 * 60 * 1000)
  const lines = [
    'BEGIN:VEVENT',
    `UID:${item.id}@travelplanner.local`,
    `DTSTAMP:${utcStamp(now)}`,
    `DTSTART:${utcStamp(item.startsAt)}`,
    `DTEND:${utcStamp(end)}`,
    `SUMMARY:${escapeIcs(item.title)}`,
    `LOCATION:${escapeIcs(item.location)}`,
    `DESCRIPTION:${escapeIcs([tripName, item.notes, item.confirmation ? `예약번호: ${item.confirmation}` : ''].filter(Boolean).join('\n'))}`,
  ]
  const mapUrl = safeExternalUrl(item.mapUrl)
  if (mapUrl) lines.push(`URL:${escapeIcs(mapUrl)}`)
  const alarm = alarmDate(item)
  if (alarm) lines.push('BEGIN:VALARM', `TRIGGER;VALUE=DATE-TIME:${utcStamp(alarm)}`, 'ACTION:DISPLAY', `DESCRIPTION:${escapeIcs(item.title)} 알림`, 'END:VALARM')
  lines.push('END:VEVENT')
  return lines
}

export function createCalendar(items: TravelItem[], tripName: string, now = new Date()) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TravelPlanner//KO', 'CALSCALE:GREGORIAN', ...items.flatMap((item) => eventLines(item, tripName, now)), 'END:VCALENDAR', ''].join('\r\n')
}

export function calendarBlob(items: TravelItem[], tripName: string) {
  return new Blob([createCalendar(items, tripName)], { type: 'text/calendar;charset=utf-8' })
}
