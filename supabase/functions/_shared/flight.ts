import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

export interface WatchRow {
  id: string; user_id: string; subscription_id: string | null; trip_id: string; item_id: string; trip_name: string; title: string
  carrier_code: string; flight_number: string; departure_airport_code: string | null; operational_suffix: string | null
  scheduled_departure_date: string; scheduled_start_at: string; active: boolean; last_checked_at: string | null
}

export interface Snapshot {
  itemId: string; status: string; scheduledDepartureAt?: string; estimatedDepartureAt?: string; scheduledArrivalAt?: string
  estimatedArrivalAt?: string; departureTerminal?: string; departureGate?: string; arrivalTerminal?: string; arrivalGate?: string; checkedAt: string
}

let token: { value: string; expiresAt: number } | undefined

async function amadeusToken() {
  if (token && token.expiresAt > Date.now() + 60_000) return token.value
  const clientId = Deno.env.get('AMADEUS_CLIENT_ID')
  const clientSecret = Deno.env.get('AMADEUS_CLIENT_SECRET')
  if (!clientId || !clientSecret) throw new Error('Amadeus 자격 증명이 없습니다.')
  const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret })
  const response = await fetch('https://api.amadeus.com/v1/security/oauth2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body })
  if (!response.ok) throw new Error(`Amadeus 인증 실패 (${response.status})`)
  const json = await response.json() as { access_token: string; expires_in: number }
  token = { value: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 }
  return token.value
}

function timing(point: Record<string, unknown>, kind: 'departure' | 'arrival', qualifiers: string[]) {
  const movement = point[kind] as Record<string, unknown> | undefined
  const timings = (movement?.timings as Array<Record<string, unknown>> | undefined) ?? []
  for (const qualifier of qualifiers) {
    const found = timings.find((entry) => entry.qualifier === qualifier)
    if (found?.value) return String(found.value)
  }
  return undefined
}

function place(point: Record<string, unknown>, kind: 'departure' | 'arrival', field: 'terminal' | 'gate') {
  const movement = point[kind] as Record<string, unknown> | undefined
  const value = movement?.[field] as Record<string, unknown> | string | undefined
  if (typeof value === 'string') return value
  return value?.code ? String(value.code) : value?.mainGate ? String(value.mainGate) : undefined
}

function chooseDeparture(points: Array<Record<string, unknown>>, watch: WatchRow) {
  const departures = points.filter((point) => point.departure)
  if (watch.departure_airport_code) {
    const matches = departures.filter((point) => point.iataCode === watch.departure_airport_code)
    if (matches.length !== 1) throw new Error('출발 공항과 일치하는 운항 구간을 하나로 정하지 못했습니다.')
    return matches[0]
  }
  if (departures.length === 1) return departures[0]
  const expected = new Date(watch.scheduled_start_at).getTime()
  const ranked = departures.map((point) => ({ point, distance: Math.abs(new Date(timing(point, 'departure', ['STD', 'ETD', 'ATD']) || 0).getTime() - expected) })).sort((a, b) => a.distance - b.distance)
  if (!ranked[0] || ranked[0].distance === ranked[1]?.distance) throw new Error('여러 운항 구간이 있습니다. 출발 공항 코드를 입력해 주세요.')
  return ranked[0].point
}

export async function fetchFlightStatus(watch: WatchRow): Promise<Snapshot> {
  const params = new URLSearchParams({ carrierCode: watch.carrier_code, flightNumber: watch.flight_number, scheduledDepartureDate: watch.scheduled_departure_date })
  if (watch.operational_suffix) params.set('operationalSuffix', watch.operational_suffix)
  const response = await fetch(`https://api.amadeus.com/v2/schedule/flights?${params}`, { headers: { Authorization: `Bearer ${await amadeusToken()}` } })
  if (!response.ok) throw new Error(`항공편 조회 실패 (${response.status})`)
  const payload = await response.json() as { data?: Array<Record<string, unknown>> }
  const flights = payload.data ?? []
  if (!flights.length) throw new Error('해당 날짜의 항공편을 찾지 못했습니다.')
  const candidates = flights.filter((flight) => {
    const designator = flight.flightDesignator as Record<string, unknown> | undefined
    return !watch.operational_suffix || designator?.operationalSuffix === watch.operational_suffix
  })
  if (!candidates.length) throw new Error('운항 접미사가 일치하는 항공편이 없습니다.')
  const scored = candidates.map((flight) => {
    const points = (flight.flightPoints as Array<Record<string, unknown>> | undefined) ?? []
    const departure = chooseDeparture(points, watch)
    const departureIndex = points.indexOf(departure)
    const arrival = points.slice(departureIndex + 1).find((point) => point.arrival) ?? points.findLast((point) => point.arrival)
    const scheduled = timing(departure, 'departure', ['STD'])
    return { flight, departure, arrival, distance: Math.abs(new Date(scheduled || 0).getTime() - new Date(watch.scheduled_start_at).getTime()) }
  }).sort((a, b) => a.distance - b.distance)
  if (scored.length > 1 && scored[0].distance === scored[1].distance) throw new Error('항공편이 여러 개입니다. 출발 공항 코드를 입력해 주세요.')
  const selected = scored[0]
  const status = String(selected.flight.flightStatus ?? (selected.flight.legs as Array<Record<string, unknown>> | undefined)?.[0]?.flightStatus ?? '예정')
  return {
    itemId: watch.item_id, status,
    scheduledDepartureAt: timing(selected.departure, 'departure', ['STD']),
    estimatedDepartureAt: timing(selected.departure, 'departure', ['ATD', 'ETD']),
    scheduledArrivalAt: selected.arrival ? timing(selected.arrival, 'arrival', ['STA']) : undefined,
    estimatedArrivalAt: selected.arrival ? timing(selected.arrival, 'arrival', ['ATA', 'ETA']) : undefined,
    departureTerminal: place(selected.departure, 'departure', 'terminal'), departureGate: place(selected.departure, 'departure', 'gate'),
    arrivalTerminal: selected.arrival ? place(selected.arrival, 'arrival', 'terminal') : undefined,
    arrivalGate: selected.arrival ? place(selected.arrival, 'arrival', 'gate') : undefined,
    checkedAt: new Date().toISOString(),
  }
}

async function statusHash(snapshot: Snapshot) {
  const stable = JSON.stringify({ status: snapshot.status, estimatedDepartureAt: snapshot.estimatedDepartureAt, estimatedArrivalAt: snapshot.estimatedArrivalAt, departureTerminal: snapshot.departureTerminal, departureGate: snapshot.departureGate, arrivalTerminal: snapshot.arrivalTerminal, arrivalGate: snapshot.arrivalGate })
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable))
  return [...new Uint8Array(bytes)].map((value) => value.toString(16).padStart(2, '0')).join('')
}

export function dueForCheck(watch: WatchRow, latest: Record<string, unknown> | null, now = new Date()) {
  const departure = new Date(watch.scheduled_start_at).getTime()
  const arrivalValue = latest?.estimated_arrival_at || latest?.scheduled_arrival_at
  const end = arrivalValue ? new Date(String(arrivalValue)).getTime() + 6 * 3_600_000 : departure + 18 * 3_600_000
  const hoursUntil = (departure - now.getTime()) / 3_600_000
  if (!watch.active || hoursUntil > 24 || now.getTime() > end) return false
  const interval = hoursUntil > 5 ? 60 * 60 * 1000 : 15 * 60 * 1000
  return !watch.last_checked_at || now.getTime() - new Date(watch.last_checked_at).getTime() >= interval - 60_000
}

async function sendPush(admin: SupabaseClient, watch: WatchRow, snapshot: Snapshot, hash: string) {
  if (!watch.subscription_id) return
  const { data: subscription } = await admin.from('push_subscriptions').select('*').eq('id', watch.subscription_id).maybeSingle()
  if (!subscription) return
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY'); const privateKey = Deno.env.get('VAPID_PRIVATE_KEY'); const subject = Deno.env.get('VAPID_SUBJECT')
  if (!publicKey || !privateKey || !subject) throw new Error('VAPID 설정이 없습니다.')
  webpush.setVapidDetails(subject, publicKey, privateKey)
  const origin = (Deno.env.get('APP_ORIGIN') || 'https://example.invalid').replace(/\/$/, '')
  const payload = JSON.stringify({ title: `${watch.title} · ${snapshot.status}`, body: `출발 ${snapshot.estimatedDepartureAt || snapshot.scheduledDepartureAt || '미정'}${snapshot.departureGate ? ` · ${snapshot.departureGate} 게이트` : ''}`, tag: `flight-${watch.id}-${hash}`, url: `${origin}/TravelAgent/?trip=${encodeURIComponent(watch.trip_id)}&item=${encodeURIComponent(watch.item_id)}` })
  try {
    await webpush.sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, payload)
    await admin.from('notification_deliveries').update({ delivered_at: new Date().toISOString() }).eq('watch_id', watch.id).eq('change_hash', hash)
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode
    await admin.from('notification_deliveries').update({ failed_at: new Date().toISOString(), error: error instanceof Error ? error.message : String(error) }).eq('watch_id', watch.id).eq('change_hash', hash)
    if (statusCode === 404 || statusCode === 410) {
      await admin.from('flight_watches').update({ subscription_id: null }).eq('id', watch.id)
      await admin.from('push_subscriptions').delete().eq('id', subscription.id)
    }
  }
}

export async function refreshWatch(admin: SupabaseClient, watch: WatchRow) {
  const snapshot = await fetchFlightStatus(watch)
  const hash = await statusHash(snapshot)
  const { data: shouldNotify, error } = await admin.rpc('record_flight_snapshot_and_claim_notification', { p_watch_id: watch.id, p_snapshot: snapshot, p_change_hash: hash })
  if (error) throw error
  if (shouldNotify) await sendPush(admin, watch, snapshot, hash)
  return snapshot
}
