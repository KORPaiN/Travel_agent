export type ItemKind = 'flight' | 'hotel' | 'schedule'

export interface Attachment {
  id: string
  tripId: string
  name: string
  type: string
  size: number
  blob: Blob
  checksum: string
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
  operationalSuffix?: string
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
