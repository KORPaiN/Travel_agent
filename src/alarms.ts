import type { TravelItem } from './types'
import { alarmDate } from './calendar'

export function alarmKey(item: TravelItem) {
  return `${item.id}:${item.startsAt.slice(0, 10)}:${item.alarm ?? ''}`
}
export function dueAlarms(items: TravelItem[], fired: Set<string>, now = new Date()) {
  const current = now.getTime()
  return items.filter((item) => {
    const alarm = alarmDate(item)
    if (!alarm || fired.has(alarmKey(item))) return false
    const elapsed = current - alarm.getTime()
    return elapsed >= 0 && elapsed < 60_000
  })
}

export function readFiredAlarms(storage?: Storage) {
  try { return new Set<string>(JSON.parse(storage?.getItem('jplanner-fired-alarms') ?? '[]')) } catch { return new Set<string>() }
}

export function writeFiredAlarms(fired: Set<string>, storage?: Storage) {
  try { storage?.setItem('jplanner-fired-alarms', JSON.stringify([...fired].slice(-500))) } catch { /* 저장 실패가 알람을 막지 않는다. */ }
}
