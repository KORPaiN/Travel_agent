import { describe, expect, it } from 'vitest'
import { exportBundle, importBundle } from './share'
import { sha256 } from './security'
import type { TripBundle } from './types'
import JSZip from 'jszip'
import { encryptBytes } from './security'

describe('여행 공유', () => {
  it('manifest와 첨부를 암호화 ZIP으로 왕복한다', async () => {
    const file = new Blob(['boarding pass'], { type: 'application/pdf' })
    const bundle: TripBundle = {
      trip: { id: 't1', name: '제주', destination: '제주', startsOn: '2026-08-03', endsOn: '2026-08-04', sourceTripId: 't1', revision: 1, readOnly: false, createdAt: '', updatedAt: '' },
      items: [{ id: 'i1', tripId: 't1', kind: 'flight', title: 'KE123', startsAt: '2026-08-03T10:00', carrierCode: 'KE', flightNumber: '123', departureAirportCode: 'GMP', attachmentIds: ['a1'], createdAt: '', updatedAt: '' }],
      attachments: [{ id: 'a1', tripId: 't1', name: 'ticket.pdf', type: 'application/pdf', size: file.size, blob: file, checksum: await sha256(file) }],
    }
    const restored = await importBundle(await exportBundle(bundle, '비밀 암호'), '비밀 암호')
    expect(restored.trip.readOnly).toBe(true)
    expect(restored.trip.revision).toBe(2)
    expect(restored.items[0]).toMatchObject({ carrierCode: 'KE', flightNumber: '123', departureAirportCode: 'GMP' })
    expect(await restored.attachments[0].blob.text()).toBe('boarding pass')
  })
  it('선택한 첨부만 내보내고 제외한 첨부 연결을 manifest에서 제거한다', async () => {
    const first = new Blob(['first'], { type: 'application/pdf' }); const second = new Blob(['second'], { type: 'image/png' })
    const bundle: TripBundle = {
      trip: { id: 't1', name: '제주', destination: '제주', startsOn: '2026-08-03', endsOn: '2026-08-04', sourceTripId: 't1', revision: 1, readOnly: false, createdAt: '', updatedAt: '' },
      items: [{ id: 'i1', tripId: 't1', kind: 'schedule', title: '일정', startsAt: '2026-08-03T10:00', attachmentIds: ['a1', 'a2'], createdAt: '', updatedAt: '' }],
      attachments: [
        { id: 'a1', tripId: 't1', name: '공유.pdf', type: first.type, size: first.size, blob: first, checksum: await sha256(first) },
        { id: 'a2', tripId: 't1', name: '비공개.png', type: second.type, size: second.size, blob: second, checksum: await sha256(second) },
      ],
    }
    const restored = await importBundle(await exportBundle(bundle, '암호', ['a1']), '암호')
    expect(restored.attachments.map((file) => file.id)).toEqual(['a1'])
    expect(restored.items[0].attachmentIds).toEqual(['a1'])
  })
  it('v1 공유 파일도 계속 가져온다', async () => {
    const zip = new JSZip()
    zip.file('manifest.json', JSON.stringify({
      format: 'travelagent', version: 1, exportedAt: '2026-08-02T00:00:00Z',
      trip: { id: 'old', name: '이전 여행', destination: '부산', startsOn: '2026-08-02', endsOn: '2026-08-03', sourceTripId: 'old', revision: 1, readOnly: true, createdAt: '', updatedAt: '' },
      items: [{ id: 'old-flight', tripId: 'old', kind: 'flight', title: '이전 항공편', startsAt: '2026-08-02T10:00', attachmentIds: [], createdAt: '', updatedAt: '' }], attachments: [],
    }))
    const encrypted = await encryptBytes(await zip.generateAsync({ type: 'uint8array' }), '암호')
    const restored = await importBundle(new Blob([encrypted.buffer as ArrayBuffer]), '암호')
    expect(restored.items[0].carrierCode).toBeUndefined()
  })

  it('선택하지 않은 배경 사진 참조를 공유본에서 제거한다', async () => {
    const cover = new Blob(['cover'], { type: 'image/jpeg' })
    const bundle: TripBundle = {
      trip: { id: 't1', name: '도쿄', destination: '도쿄', startsOn: '2026-08-03', endsOn: '2026-08-04', cityByDate: { '2026-08-03': '도쿄' }, coverAttachmentId: 'cover', sourceTripId: 't1', revision: 1, readOnly: false, createdAt: '', updatedAt: '' },
      items: [], attachments: [{ id: 'cover', tripId: 't1', name: 'cover.jpg', type: cover.type, size: cover.size, blob: cover, checksum: await sha256(cover), role: 'cover' }],
    }
    const restored = await importBundle(await exportBundle(bundle, '암호', []), '암호')
    expect(restored.trip.coverAttachmentId).toBeUndefined()
    expect(restored.attachments).toEqual([])
  })
})
