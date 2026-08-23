import type { TripBundle, TravelItem } from './types'
import { newId, nowIso } from './types'
import { localDateKey } from './trip-utils'

function dateFrom(base: Date, offset: number) {
  const date = new Date(base)
  date.setDate(date.getDate() + offset)
  return localDateKey(date)
}

export function sampleBundle(now = new Date()): TripBundle {
  const id = newId()
  const stamp = nowIso()
  const start = dateFrom(now, 7)
  const second = dateFrom(now, 8)
  const end = dateFrom(now, 9)
  const item = (fields: Partial<TravelItem> & Pick<TravelItem, 'title' | 'startsAt'>): TravelItem => ({
    id: newId(), tripId: id, kind: 'schedule', category: '기타', attachmentIds: [], createdAt: stamp, updatedAt: stamp, ...fields,
  })
  return {
    trip: {
      id, name: '도쿄, 처음 만나는 여름', destination: '도쿄', subtitle: '2인',
      startsOn: start, endsOn: end, cityByDate: { [start]: '도쿄', [second]: '도쿄', [end]: '도쿄' },
      sourceTripId: id, revision: 1, readOnly: false, createdAt: stamp, updatedAt: stamp,
    },
    items: [
      item({ kind: 'flight', category: '항공', title: '도쿄로 출발', startsAt: `${start}T09:10`, endsAt: `${start}T11:30`, departureAirportCode: 'ICN', arrivalAirportCode: 'NRT', departureCity: '서울', arrivalCity: '도쿄', carrierCode: 'KE', flightNumber: '703', transport: '항공' }),
      item({ kind: 'hotel', category: '숙소', title: '시부야 호텔 체크인', startsAt: `${start}T15:00`, location: 'Shibuya, Tokyo', transport: '기차' }),
      item({ category: '식당', title: '스시 점심', startsAt: `${second}T12:00`, location: 'Tsukiji Outer Market', transport: '지하철', alarm: '11:30' }),
      item({ category: '명소', title: '아사쿠사 산책', startsAt: `${second}T15:30`, location: 'Senso-ji, Tokyo', transport: '지하철' }),
      item({ category: '카페', title: '오모테산도 카페', startsAt: `${end}T10:30`, location: 'Omotesando, Tokyo', transport: '도보' }),
    ],
    attachments: [],
  }
}
