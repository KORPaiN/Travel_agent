import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Attachment, TravelItem, Trip, TripBundle } from './types'
import { normalizeItem, normalizeTrip } from './trip-utils'

interface TravelDB extends DBSchema {
  trips: { key: string; value: Trip; indexes: { 'by-start': string } }
  items: { key: string; value: TravelItem; indexes: { 'by-trip': string; 'by-start': string } }
  attachments: { key: string; value: Attachment; indexes: { 'by-trip': string } }
}

const DB_NAME = 'travelagent'
let instance: Promise<IDBPDatabase<TravelDB>> | undefined

export const database = () => {
  if (!instance) {
    instance = openDB<TravelDB>(DB_NAME, 2, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const trips = db.createObjectStore('trips', { keyPath: 'id' })
          trips.createIndex('by-start', 'startsOn')
          const items = db.createObjectStore('items', { keyPath: 'id' })
          items.createIndex('by-trip', 'tripId')
          items.createIndex('by-start', 'startsAt')
          const attachments = db.createObjectStore('attachments', { keyPath: 'id' })
          attachments.createIndex('by-trip', 'tripId')
        }
      },
    })
  }
  return instance
}

export async function listTrips() {
  return (await (await database()).getAll('trips')).map(normalizeTrip).sort((a, b) => a.startsOn.localeCompare(b.startsOn))
}

export async function getTripBundle(tripId: string): Promise<TripBundle | undefined> {
  const db = await database()
  const [trip, items, attachments] = await Promise.all([
    db.get('trips', tripId),
    db.getAllFromIndex('items', 'by-trip', tripId),
    db.getAllFromIndex('attachments', 'by-trip', tripId),
  ])
  if (!trip) return undefined
  return {
    trip: normalizeTrip(trip),
    items: items.map(normalizeItem).sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    attachments: attachments.map((file) => ({ ...file, role: file.role ?? 'document' })),
  }
}

export async function saveTrip(trip: Trip) { await (await database()).put('trips', normalizeTrip(trip)) }
export async function saveItem(item: TravelItem) { await (await database()).put('items', normalizeItem(item)) }
export async function saveAttachment(attachment: Attachment) { await (await database()).put('attachments', { ...attachment, role: attachment.role ?? 'document' }) }
export async function deleteItem(id: string) { await (await database()).delete('items', id) }

export async function renameAttachment(tripId: string, id: string, name: string) {
  const db = await database()
  const attachment = await db.get('attachments', id)
  if (!attachment || attachment.tripId !== tripId) return false
  await db.put('attachments', { ...attachment, name })
  return true
}

export async function deleteAttachment(tripId: string, id: string) {
  const db = await database()
  const tx = db.transaction(['items', 'attachments'], 'readwrite')
  const attachment = await tx.objectStore('attachments').get(id)
  if (!attachment || attachment.tripId !== tripId) { await tx.done; return false }
  await tx.objectStore('attachments').delete(id)
  for (const item of await tx.objectStore('items').index('by-trip').getAll(tripId)) {
    if (item.attachmentIds.includes(id)) {
      await tx.objectStore('items').put({ ...item, attachmentIds: item.attachmentIds.filter((attachmentId) => attachmentId !== id), updatedAt: new Date().toISOString() })
    }
  }
  await tx.done
  return true
}

export async function deleteTrip(id: string) {
  const db = await database()
  const tx = db.transaction(['trips', 'items', 'attachments'], 'readwrite')
  await tx.objectStore('trips').delete(id)
  for (const item of await tx.objectStore('items').index('by-trip').getAll(id)) await tx.objectStore('items').delete(item.id)
  for (const file of await tx.objectStore('attachments').index('by-trip').getAll(id)) await tx.objectStore('attachments').delete(file.id)
  await tx.done
}

export async function replaceBundle(bundle: TripBundle, previousTripId?: string) {
  const db = await database()
  const tx = db.transaction(['trips', 'items', 'attachments'], 'readwrite')
  if (previousTripId) {
    await tx.objectStore('trips').delete(previousTripId)
    for (const item of await tx.objectStore('items').index('by-trip').getAll(previousTripId)) await tx.objectStore('items').delete(item.id)
    for (const file of await tx.objectStore('attachments').index('by-trip').getAll(previousTripId)) await tx.objectStore('attachments').delete(file.id)
  }
  await tx.objectStore('trips').put(normalizeTrip(bundle.trip))
  for (const item of bundle.items) await tx.objectStore('items').put(normalizeItem(item))
  for (const file of bundle.attachments) await tx.objectStore('attachments').put({ ...file, role: file.role ?? 'document' })
  await tx.done
}

export async function allBundles() {
  const trips = await listTrips()
  return (await Promise.all(trips.map((trip) => getTripBundle(trip.id)))).filter(Boolean) as TripBundle[]
}

export async function resetDatabaseForTests() {
  if (instance) (await instance).close()
  instance = undefined
  await deleteDB(DB_NAME)
}

export async function clearDatabase() {
  if (instance) (await instance).close()
  instance = undefined
  await deleteDB(DB_NAME)
}
