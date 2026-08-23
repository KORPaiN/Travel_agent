export type ItemKind = 'flight' | 'hotel' | 'schedule'

export const itemCategories = ['항공', '숙소', '식당', '카페', '명소', '이동', '쇼핑', '기타'] as const
export type ItemCategory = typeof itemCategories[number]

export const transportModes = ['도보', '지하철', '버스', '트램', '기차', '택시', '항공', '자전거'] as const
export type TransportMode = typeof transportModes[number]

export interface Attachment {
  id: string
  tripId: string
  name: string
  type: string
  size: number
  blob: Blob
  checksum: string
  role?: 'document' | 'cover'
}

export interface TravelItem {
  id: string
  tripId: string
  kind: ItemKind
  title: string
  startsAt: string
  endsAt?: string
  location?: string
  latitude?: number
  longitude?: number
  notes?: string
  confirmation?: string
  carrierCode?: string
  flightNumber?: string
  departureAirportCode?: string
  arrivalAirportCode?: string
  departureCity?: string
  arrivalCity?: string
  operationalSuffix?: string
  category?: ItemCategory
  transport?: TransportMode
  mapUrl?: string
  alarm?: string
  attachmentIds: string[]
  createdAt: string
  updatedAt: string
}

export interface FlightStatusSnapshot {
  watchId: string
  itemId: string
  status: string
  scheduledDepartureAt?: string
  estimatedDepartureAt?: string
  scheduledArrivalAt?: string
  estimatedArrivalAt?: string
  departureTerminal?: string
  departureGate?: string
  arrivalTerminal?: string
  arrivalGate?: string
  checkedAt: string
  stale?: boolean
}

export interface FlightWatch {
  id: string
  itemId: string
  tripId: string
  active: boolean
  latest?: FlightStatusSnapshot
}

export interface WeatherBrief {
  itemId: string
  location: string
  forecastAt: string
  temperature: number
  apparentTemperature: number
  precipitationProbability: number
  weatherCode: number
  fetchedAt: string
  stale: boolean
}

export interface DailyWeatherBrief {
  date: string
  location?: string
  temperatureMin?: number
  temperatureMax?: number
  precipitationProbability?: number
  weatherCode?: number
  fetchedAt?: string
  stale?: boolean
  missingLocation?: boolean
}

export type PushPermissionState = 'unsupported' | 'prompt' | 'granted' | 'denied'

export interface Trip {
  id: string
  name: string
  destination: string
  subtitle?: string
  cityByDate?: Record<string, string>
  coverAttachmentId?: string
  startsOn: string
  endsOn: string
  sourceTripId: string
  revision: number
  sharedAt?: string
  readOnly: boolean
  createdAt: string
  updatedAt: string
}

export interface TripBundle {
  trip: Trip
  items: TravelItem[]
  attachments: Attachment[]
}

export const newId = () => crypto.randomUUID()
export const nowIso = () => new Date().toISOString()
