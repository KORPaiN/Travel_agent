import { describe, expect, it } from 'vitest'
import { directionsUrl, safeExternalUrl } from './maps'

describe('지도 딥링크', () => {
  it('외부 링크는 HTTP(S) 주소만 허용한다', () => {
    expect(safeExternalUrl('https://maps.example.com/place')).toBe('https://maps.example.com/place')
    expect(safeExternalUrl('javascript:alert(1)')).toBeUndefined()
    expect(safeExternalUrl('not a url')).toBeUndefined()
  })
  it('Google 대중교통 URL을 만든다', () => expect(directionsUrl('google', 'transit', 37.5, 127, '서울역')).toContain('travelmode=transit'))
  it('카카오 목적지 좌표를 포함한다', () => expect(directionsUrl('kakao', 'drive', 37.5, 127, '서울역')).toContain('37.5,127'))
  it('네이버 차량 모드를 포함한다', () => expect(directionsUrl('naver', 'drive', 37.5, 127, '서울역')).toContain('/car?'))
})
