import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { beforeEach, describe, expect, it } from 'vitest'
import { database, deleteAttachment, getTripBundle, listTrips, renameAttachment, resetDatabaseForTests, saveAttachment, saveItem, saveTrip } from './db'
import type { Attachment, TravelItem, Trip } from './types'

const trip = (id: string, startsOn: string): Trip => ({ id, name: id, destination: '서울', startsOn, endsOn: startsOn, sourceTripId: id, revision: 1, readOnly: false, createdAt: '', updatedAt: '' })
const item = (id: string, tripId: string, startsAt: string): TravelItem => ({ id, tripId, kind: 'schedule', title: id, startsAt, attachmentIds: [], createdAt: '', updatedAt: '' })

describe('IndexedDB 저장소', () => {
  beforeEach(resetDatabaseForTests)
  it('버전 1 데이터와 첨부를 보존하면서 여행플래너 기본값을 이관한다', async () => {
    const legacy = await openDB('travelagent', 1, {
      upgrade(db) {
        const trips = db.createObjectStore('trips', { keyPath: 'id' }); trips.createIndex('by-start', 'startsOn')
        const items = db.createObjectStore('items', { keyPath: 'id' }); items.createIndex('by-trip', 'tripId'); items.createIndex('by-start', 'startsAt')
        const attachments = db.createObjectStore('attachments', { keyPath: 'id' }); attachments.createIndex('by-trip', 'tripId')
      },
    })
    const tx = legacy.transaction(['trips', 'items', 'attachments'], 'readwrite')
    await tx.objectStore('trips').put({ ...trip('old', '2026-02-01'), endsOn: '2026-02-02' })
    await tx.objectStore('items').put({ ...item('flight', 'old', '2026-02-01T09:00'), kind: 'flight', confirmation: 'KEEP-ME', attachmentIds: ['ticket'] })
    await tx.objectStore('attachments').put({ id: 'ticket', tripId: 'old', name: '탑승권.pdf', type: 'application/pdf', size: 4, blob: new Blob(['keep']), checksum: 'sum' })
    await tx.done
    legacy.close()

    expect((await database()).version).toBe(2)
    const restored = await getTripBundle('old')
    expect(restored?.trip.cityByDate).toEqual({ '2026-02-01': '서울', '2026-02-02': '서울' })
    expect(restored?.items[0]).toMatchObject({ category: '항공', confirmation: 'KEEP-ME', attachmentIds: ['ticket'] })
    expect(restored?.attachments[0].role).toBe('document')
    expect(await restored?.attachments[0].blob.text()).toBe('keep')
  })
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
