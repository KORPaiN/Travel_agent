import { describe, expect, it } from 'vitest'
import { exportJson, importJson } from './json-backup'
import { sha256 } from './security'
import type { TripBundle } from './types'

describe('JSON 백업', () => {
  it('새 일정 필드와 첨부 Blob을 왕복한다', async () => {
    const attachmentBlob = new Blob(['test'], { type: 'application/pdf' })
    const bundle: TripBundle = {
      trip: { id: 't', name: '도쿄', destination: '도쿄', subtitle: '2인', cityByDate: { '2026-08-23': '도쿄' }, startsOn: '2026-08-23', endsOn: '2026-08-23', sourceTripId: 't', revision: 1, readOnly: false, createdAt: '', updatedAt: '' },
      items: [{ id: 'i', tripId: 't', kind: 'schedule', category: '식당', transport: '지하철', title: '저녁', startsAt: '2026-08-23T18:00', alarm: '17:30', attachmentIds: ['a'], createdAt: '', updatedAt: '' }],
      attachments: [{ id: 'a', tripId: 't', name: '예약.pdf', type: 'application/pdf', size: attachmentBlob.size, checksum: await sha256(attachmentBlob), role: 'document', blob: attachmentBlob }],
    }
    const exported = await exportJson([bundle])
    expect(JSON.parse(await exported.text()).format).toBe('travelplanner-json')
    const restored = (await importJson(exported))[0]
    expect(restored.trip.cityByDate).toEqual({ '2026-08-23': '도쿄' })
    expect(restored.items[0]).toMatchObject({ category: '식당', transport: '지하철', alarm: '17:30' })
    expect(await restored.attachments[0].blob.text()).toBe('test')
  })
  it('이전 JSON 형식도 계속 가져온다', async () => {
    const legacy = new Blob([JSON.stringify({ format: 'jplanner-json', version: 1, exportedAt: '', bundles: [] })])
    await expect(importJson(legacy)).resolves.toEqual([])
  })
  it('실행 가능한 첨부 형식은 가져오지 않는다', async () => {
    const unsafe = new Blob([JSON.stringify({
      format: 'travelplanner-json', version: 1, exportedAt: '', bundles: [{
        trip: { id: 't', name: '여행', destination: '서울', startsOn: '2026-08-23', endsOn: '2026-08-23', sourceTripId: 't', revision: 1, readOnly: false, createdAt: '', updatedAt: '' },
        items: [], attachments: [{ id: 'a', tripId: 't', name: 'unsafe.html', type: 'text/html', size: 1, checksum: 'x', data: 'eA==' }],
      }],
    })])
    await expect(importJson(unsafe)).rejects.toThrow('JSON 첨부 데이터가 손상되었습니다.')
  })
})
