import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { deleteAttachment, getTripBundle, listTrips, renameAttachment, resetDatabaseForTests, saveAttachment, saveItem, saveTrip } from './db'
import type { Attachment, TravelItem, Trip } from './types'

const trip = (id: string, startsOn: string): Trip => ({ id, name: id, destination: '서울', startsOn, endsOn: startsOn, sourceTripId: id, revision: 1, readOnly: false, createdAt: '', updatedAt: '' })
const item = (id: string, tripId: string, startsAt: string): TravelItem => ({ id, tripId, kind: 'schedule', title: id, startsAt, attachmentIds: [], createdAt: '', updatedAt: '' })

describe('IndexedDB 저장소', () => {
  beforeEach(resetDatabaseForTests)
  it('여행과 일정을 여행별로 격리한다', async () => {
    await saveTrip(trip('a', '2026-02-01')); await saveTrip(trip('b', '2026-01-01'))
    await saveItem(item('a1', 'a', '2026-02-02T10:00')); await saveItem(item('b1', 'b', '2026-01-02T10:00'))
    expect((await getTripBundle('a'))?.items.map((entry) => entry.id)).toEqual(['a1'])
    expect((await getTripBundle('b'))?.items.map((entry) => entry.id)).toEqual(['b1'])
  })
  it('여행과 일정을 날짜순으로 정렬한다', async () => {
    await saveTrip(trip('late', '2026-05-02')); await saveTrip(trip('early', '2026-05-01'))
    await saveItem(item('second', 'early', '2026-05-01T15:00')); await saveItem(item('first', 'early', '2026-05-01T09:00'))
    expect((await listTrips()).map((entry) => entry.id)).toEqual(['early', 'late'])
    expect((await getTripBundle('early'))?.items.map((entry) => entry.id)).toEqual(['first', 'second'])
  })
  it('현재 여행의 첨부만 이름을 바꾸고 삭제 시 일정 연결도 정리한다', async () => {
    await saveTrip(trip('a', '2026-02-01')); await saveTrip(trip('b', '2026-02-01'))
    const attachment = (id: string, tripId: string): Attachment => ({ id, tripId, name: `${id}.pdf`, type: 'application/pdf', size: 1, blob: new Blob(['x']), checksum: 'checksum' })
    await saveAttachment(attachment('a-file', 'a')); await saveAttachment(attachment('b-file', 'b'))
    await saveItem({ ...item('a-item', 'a', '2026-02-02T10:00'), attachmentIds: ['a-file'] })
    expect(await renameAttachment('b', 'a-file', '침범.pdf')).toBe(false)
    expect(await renameAttachment('a', 'a-file', '탑승권.pdf')).toBe(true)
    expect((await getTripBundle('a'))?.attachments[0].name).toBe('탑승권.pdf')
    expect(await deleteAttachment('b', 'a-file')).toBe(false)
    expect(await deleteAttachment('a', 'a-file')).toBe(true)
    expect((await getTripBundle('a'))?.items[0].attachmentIds).toEqual([])
    expect((await getTripBundle('b'))?.attachments.map((file) => file.id)).toEqual(['b-file'])
  })
})
