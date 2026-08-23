import { itemCategories, transportModes, type Attachment, type TripBundle } from './types'
import { isAttachmentType, maxAttachmentBytes } from './media'
import { sha256 } from './security'
import { normalizeItem, normalizeTrip } from './trip-utils'

interface JsonAttachment extends Omit<Attachment, 'blob'> { data: string }
interface JsonBundle extends Omit<TripBundle, 'attachments'> { attachments: JsonAttachment[] }
interface JsonBackup { format: 'travelplanner-json' | 'jplanner-json'; version: 1; exportedAt: string; bundles: JsonBundle[] }

function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 32_768) binary += String.fromCharCode(...bytes.subarray(index, index + 32_768))
  return btoa(binary)
}

function base64ToBytes(value: string) {
  const binary = atob(value)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

export async function exportJson(bundles: TripBundle[]) {
  const serialized: JsonBundle[] = []
  for (const bundle of bundles) {
    const attachments: JsonAttachment[] = []
    for (const file of bundle.attachments) {
      const { blob, ...metadata } = file
      attachments.push({ ...metadata, data: bytesToBase64(new Uint8Array(await blob.arrayBuffer())) })
    }
    serialized.push({ trip: bundle.trip, items: bundle.items, attachments })
  }
  const backup: JsonBackup = { format: 'travelplanner-json', version: 1, exportedAt: new Date().toISOString(), bundles: serialized }
  return new Blob([JSON.stringify(backup)], { type: 'application/json' })
}

export async function importJson(file: Blob): Promise<TripBundle[]> {
  const parsed = JSON.parse(await file.text()) as Partial<JsonBackup>
  if (!['travelplanner-json', 'jplanner-json'].includes(parsed.format ?? '') || parsed.version !== 1 || !Array.isArray(parsed.bundles)) throw new Error('올바른 여행플래너 JSON 파일이 아닙니다.')
  const restored: TripBundle[] = []
  for (const bundle of parsed.bundles) {
    const trip = bundle?.trip
    if (!trip || ![trip.id, trip.name, trip.destination, trip.startsOn, trip.endsOn, trip.sourceTripId].every((value) => typeof value === 'string' && value) || !Array.isArray(bundle.items) || !Array.isArray(bundle.attachments)) throw new Error('JSON 여행 데이터가 손상되었습니다.')
    const items = bundle.items.map((item) => {
      if (!item || ![item.id, item.tripId, item.title, item.startsAt].every((value) => typeof value === 'string' && value) || !['flight', 'hotel', 'schedule'].includes(item.kind) || !Array.isArray(item.attachmentIds)) throw new Error('JSON 일정 데이터가 손상되었습니다.')
      if (item.category && !itemCategories.some((category) => category === item.category)) throw new Error('JSON 일정 카테고리가 올바르지 않습니다.')
      if (item.transport && !transportModes.some((mode) => mode === item.transport)) throw new Error('JSON 이동수단이 올바르지 않습니다.')
      return normalizeItem(item)
    })
    const attachments: Attachment[] = []
    for (const attachment of bundle.attachments) {
      if (!attachment?.id || !attachment.tripId || !attachment.name || typeof attachment.data !== 'string' || !isAttachmentType(attachment.type) || !Number.isFinite(attachment.size) || attachment.size < 0 || attachment.size > maxAttachmentBytes) throw new Error('JSON 첨부 데이터가 손상되었습니다.')
      const bytes = base64ToBytes(attachment.data)
      if (bytes.byteLength !== attachment.size || await sha256(bytes.buffer as ArrayBuffer) !== attachment.checksum) throw new Error(`${attachment.name} 첨부 파일이 손상되었습니다.`)
      const { data, ...metadata } = attachment
      void data
      attachments.push({ ...metadata, blob: new Blob([bytes.buffer as ArrayBuffer], { type: attachment.type }) })
    }
    restored.push({ trip: normalizeTrip(trip), items, attachments })
  }
  return restored
}
