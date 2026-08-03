import JSZip from 'jszip'
import { z } from 'zod'
import type { Attachment, TripBundle } from './types'
import { decryptBytes, encryptBytes, sha256 } from './security'

const tripSchema = z.object({
  id: z.string(), name: z.string(), destination: z.string(), startsOn: z.string(), endsOn: z.string(),
  sourceTripId: z.string(), revision: z.number().int().positive(), sharedAt: z.string().optional(), readOnly: z.boolean(),
  createdAt: z.string(), updatedAt: z.string(),
})
const itemSchema = z.object({
  id: z.string(), tripId: z.string(), kind: z.enum(['flight', 'hotel', 'schedule']), title: z.string(), startsAt: z.string(),
  endsAt: z.string().optional(), location: z.string().optional(), latitude: z.number().optional(), longitude: z.number().optional(),
  notes: z.string().optional(), confirmation: z.string().optional(), attachmentIds: z.array(z.string()), createdAt: z.string(), updatedAt: z.string(),
  carrierCode: z.string().optional(), flightNumber: z.string().optional(), departureAirportCode: z.string().optional(), operationalSuffix: z.string().optional(),
})
const manifestSchema = z.object({
  format: z.literal('travelagent'), version: z.union([z.literal(1), z.literal(2)]), exportedAt: z.string(),
  trip: tripSchema, items: z.array(itemSchema),
  attachments: z.array(z.object({ id: z.string(), tripId: z.string(), name: z.string(), type: z.string(), size: z.number(), checksum: z.string(), path: z.string() })),
})

export async function exportBundle(bundle: TripBundle, password: string, selectedIds = bundle.attachments.map((file) => file.id)) {
  const zip = new JSZip()
  const selectedIdSet = new Set(selectedIds)
  const selected = bundle.attachments.filter((file) => selectedIdSet.has(file.id))
  const exportedAt = new Date().toISOString()
  const sharedTrip = { ...bundle.trip, sourceTripId: bundle.trip.sourceTripId || bundle.trip.id, revision: bundle.trip.revision + 1, sharedAt: exportedAt, readOnly: true }
  const attachments = selected.map((file) => ({ id: file.id, tripId: file.tripId, name: file.name, type: file.type, size: file.size, checksum: file.checksum, path: `attachments/${file.id}` }))
  const items = bundle.items.map((item) => ({ ...item, attachmentIds: item.attachmentIds.filter((id) => selectedIdSet.has(id)) }))
  zip.file('manifest.json', JSON.stringify({ format: 'travelagent', version: 2, exportedAt, trip: sharedTrip, items, attachments }))
  for (const file of selected) zip.file(`attachments/${file.id}`, await file.blob.arrayBuffer())
  const encrypted = await encryptBytes(await zip.generateAsync({ type: 'uint8array' }), password)
  return new Blob([encrypted.buffer as ArrayBuffer], { type: 'application/x-travelagent' })
}

export async function importBundle(file: Blob, password: string): Promise<TripBundle> {
  const zip = await JSZip.loadAsync(await decryptBytes(new Uint8Array(await file.arrayBuffer()), password))
  const manifestFile = zip.file('manifest.json')
  if (!manifestFile) throw new Error('여행 정보가 없는 파일입니다.')
  const manifest = manifestSchema.parse(JSON.parse(await manifestFile.async('string')))
  const attachments: Attachment[] = []
  for (const meta of manifest.attachments) {
    const entry = zip.file(meta.path)
    if (!entry) throw new Error(`${meta.name} 첨부 파일이 없습니다.`)
    const data = await entry.async('uint8array')
    if (await sha256(data.buffer as ArrayBuffer) !== meta.checksum) throw new Error(`${meta.name} 체크섬이 일치하지 않습니다.`)
    attachments.push({ ...meta, blob: new Blob([data.buffer as ArrayBuffer], { type: meta.type }) })
  }
  return { trip: manifest.trip, items: manifest.items, attachments }
}

export async function exportBackup(bundles: TripBundle[], password: string) {
  const zip = new JSZip()
  const entries: { path: string; checksum: string }[] = []
  for (const bundle of bundles) {
    const blob = await exportBundle(bundle, password)
    const path = `trips/${bundle.trip.id}.travelagent`
    zip.file(path, blob)
    entries.push({ path, checksum: await sha256(blob) })
  }
  zip.file('backup.json', JSON.stringify({ format: 'travelagent-backup', version: 1, entries }))
  const generated = await zip.generateAsync({ type: 'uint8array' })
  return new Blob([generated.buffer as ArrayBuffer], { type: 'application/zip' })
}

export async function importBackup(file: Blob, password: string) {
  const zip = await JSZip.loadAsync(file)
  const entry = zip.file('backup.json')
  if (!entry) throw new Error('백업 정보가 없습니다.')
  const meta = z.object({ format: z.literal('travelagent-backup'), version: z.literal(1), entries: z.array(z.object({ path: z.string(), checksum: z.string() })) }).parse(JSON.parse(await entry.async('string')))
  const bundles: TripBundle[] = []
  for (const item of meta.entries) {
    const travel = zip.file(item.path)
    if (!travel) throw new Error('백업의 여행 파일이 누락되었습니다.')
    const bytes = await travel.async('uint8array')
    const blob = new Blob([bytes.buffer as ArrayBuffer])
    if (await sha256(blob) !== item.checksum) throw new Error('백업 파일 체크섬이 일치하지 않습니다.')
    bundles.push(await importBundle(blob, password))
  }
  return bundles
}
