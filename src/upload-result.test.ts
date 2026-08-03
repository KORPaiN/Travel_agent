import { describe, expect, it } from 'vitest'
import { uploadResultMessage } from './upload-result'

describe('문서 업로드 결과 메시지', () => {
  it('모두 실패하면 구체 오류만 유지한다', () => {
    expect(uploadResultMessage(0, ['a.txt: 지원하지 않는 형식입니다.'])).toBe('a.txt: 지원하지 않는 형식입니다.')
  })

  it('일부만 성공하면 저장 건수와 오류를 함께 알린다', () => {
    expect(uploadResultMessage(2, ['a.txt: 지원하지 않는 형식입니다.'])).toBe('2개 문서를 저장했습니다. a.txt: 지원하지 않는 형식입니다.')
  })

  it('모두 성공하면 저장 건수만 알린다', () => {
    expect(uploadResultMessage(3, [])).toBe('3개 문서를 저장했습니다.')
  })
})
