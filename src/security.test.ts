import { describe, expect, it } from 'vitest'
import { decryptBytes, encryptBytes } from './security'

describe('공유 파일 암호화', () => {
  it('PBKDF2/AES-GCM 암호화 왕복을 보장한다', async () => {
    const original = new TextEncoder().encode('안전한 여행 정보')
    expect(new TextDecoder().decode(await decryptBytes(await encryptBytes(original, '긴 암호 123!'), '긴 암호 123!'))).toBe('안전한 여행 정보')
  })
  it('변조된 파일은 명확한 오류를 낸다', async () => {
    const encrypted = await encryptBytes(new Uint8Array([1, 2, 3]), '암호')
    encrypted[encrypted.length - 1] ^= 1
    await expect(decryptBytes(encrypted, '암호')).rejects.toThrow('손상')
  })
})
