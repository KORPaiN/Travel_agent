const encoder = new TextEncoder()

export async function sha256(data: ArrayBuffer | Blob | string) {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data instanceof Blob ? await data.arrayBuffer() : data
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function keyFrom(password: string, salt: Uint8Array) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: 250_000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  )
}

const MAGIC = encoder.encode('TRAVELAGENT1')

export async function encryptBytes(data: Uint8Array, password: string) {
  if (!password) throw new Error('암호를 입력해 주세요.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt), data as BufferSource)
  const output = new Uint8Array(MAGIC.length + salt.length + iv.length + encrypted.byteLength)
  output.set(MAGIC, 0); output.set(salt, MAGIC.length); output.set(iv, MAGIC.length + salt.length)
  output.set(new Uint8Array(encrypted), MAGIC.length + salt.length + iv.length)
  return output
}

export async function decryptBytes(data: Uint8Array, password: string) {
  if (!password) throw new Error('암호를 입력해 주세요.')
  if (data.length < MAGIC.length + 29 || !MAGIC.every((byte, index) => data[index] === byte)) throw new Error('올바른 여행 파일이 아닙니다.')
  const salt = data.slice(MAGIC.length, MAGIC.length + 16)
  const iv = data.slice(MAGIC.length + 16, MAGIC.length + 28)
  try {
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt), data.slice(MAGIC.length + 28) as BufferSource)
    return new Uint8Array(decrypted)
  } catch {
    throw new Error('암호가 틀렸거나 파일이 손상되었습니다.')
  }
}
