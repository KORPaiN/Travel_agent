import { describe, expect, it } from 'vitest'
import { storageWarningFor } from './storage'

describe('저장 공간 경고', () => {
  it('사용률이 80% 이상이면 경고한다', () => {
    expect(storageWarningFor({ usage: 80, quota: 100 })).not.toBeNull()
  })

  it('남은 공간이 50MB 미만이면 경고한다', () => {
    expect(storageWarningFor({ usage: 51 * 1024 * 1024, quota: 100 * 1024 * 1024 })).not.toBeNull()
  })

  it('공간이 충분하거나 할당량을 알 수 없으면 경고를 해제한다', () => {
    expect(storageWarningFor({ usage: 10 * 1024 * 1024, quota: 100 * 1024 * 1024 })).toBeNull()
    expect(storageWarningFor({ usage: 10, quota: 0 })).toBeNull()
  })
})
