import { describe, expect, it } from 'vitest'
import { sampleBundle } from './sample-data'

describe('최초 설치 예시 여행', () => {
  it('2박 3일 일정만 만들고 좌표와 첨부는 넣지 않는다', () => {
    const bundle = sampleBundle(new Date(2026, 7, 23, 12))
    expect(bundle.trip).toMatchObject({ startsOn: '2026-08-30', endsOn: '2026-09-01' })
    expect(bundle.items).toHaveLength(5)
    expect(bundle.items.every((item) => item.latitude == null && item.longitude == null)).toBe(true)
    expect(bundle.attachments).toEqual([])
  })
})
