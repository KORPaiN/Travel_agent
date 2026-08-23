import type { ItemCategory, ItemKind, TravelItem, Trip } from './types'

const DAY_MS = 86_400_000

export function localDateKey(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function dateRange(start: string, end: string) {
  if (!start || !end || end < start) return []
  const dates: string[] = []
  const cursor = new Date(`${start}T12:00:00`)
  const last = new Date(`${end}T12:00:00`)
  while (cursor <= last) {
    dates.push(localDateKey(cursor))
    cursor.setDate(cursor.getDate() + 1)
  }
  return dates
}

export function defaultCategory(kind: ItemKind): ItemCategory {
  if (kind === 'flight') return '항공'
  if (kind === 'hotel') return '숙소'
  return '기타'
}

export function normalizeTrip(trip: Trip): Trip {
  const cityByDate = { ...(trip.cityByDate ?? {}) }
  for (const date of dateRange(trip.startsOn, trip.endsOn)) cityByDate[date] ||= trip.destination
  return { ...trip, subtitle: trip.subtitle ?? '', cityByDate }
}

export function normalizeItem(item: TravelItem): TravelItem {
  return { ...item, category: item.category ?? defaultCategory(item.kind), attachmentIds: item.attachmentIds ?? [] }
}

export function cityForDate(trip: Trip, date: string) {
  return trip.cityByDate?.[date]?.trim() || trip.destination
}

export function tripDuration(trip: Trip) {
  const days = Math.max(1, Math.round((new Date(`${trip.endsOn}T12:00:00`).getTime() - new Date(`${trip.startsOn}T12:00:00`).getTime()) / DAY_MS) + 1)
  return { days, nights: Math.max(0, days - 1) }
}

export function dDayLabel(trip: Trip, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const start = new Date(`${trip.startsOn}T00:00:00`).getTime()
  const end = new Date(`${trip.endsOn}T23:59:59`).getTime()
  if (today < start) return `D-${Math.ceil((start - today) / DAY_MS)}`
  if (today === start) return 'D-DAY'
  if (today <= end) return `여행 ${Math.floor((today - start) / DAY_MS) + 1}일차`
  return '여행 종료'
}

export function itemsForDate(items: TravelItem[], date: string) {
  return items.filter((item) => item.startsAt.slice(0, 10) === date).sort((a, b) => a.startsAt.localeCompare(b.startsAt))
}
