import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { FlightStatusSnapshot, FlightWatch, PushPermissionState, TravelItem } from './types'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY?.trim()
let client: SupabaseClient | undefined

interface WatchResponse {
  watch: { id: string; item_id: string; trip_id: string; active: boolean } | null
  latest: Record<string, unknown> | null
}

export function flightMonitoringConfigured() {
  return Boolean(supabaseUrl && supabaseKey && vapidPublicKey)
}

function supabase() {
  if (!flightMonitoringConfigured()) throw new Error('실시간 항공편 기능이 설정되지 않았습니다.')
  client ??= createClient(supabaseUrl!, supabaseKey!, { auth: { persistSession: true, autoRefreshToken: true } })
  return client
}

export function normalizeFlightFields(item: TravelItem) {
  const carrierCode = item.carrierCode?.trim().toUpperCase() ?? ''
  const flightNumber = item.flightNumber?.trim().toUpperCase().replace(/^([A-Z0-9]{2,3})\s*/, '') ?? ''
  const departureAirportCode = item.departureAirportCode?.trim().toUpperCase() || undefined
  const operationalSuffix = item.operationalSuffix?.trim().toUpperCase() || undefined
  if (!/^[A-Z0-9]{2,3}$/.test(carrierCode)) throw new Error('항공사 IATA 코드를 2~3자로 입력해 주세요.')
  if (!/^\d{1,4}$/.test(flightNumber)) throw new Error('편명에는 항공사 코드를 제외한 숫자 1~4자리를 입력해 주세요.')
  if (departureAirportCode && !/^[A-Z]{3}$/.test(departureAirportCode)) throw new Error('출발 공항 IATA 코드를 영문 3자로 입력해 주세요.')
  if (operationalSuffix && !/^[A-Z]$/.test(operationalSuffix)) throw new Error('운항 접미사는 영문 1자로 입력해 주세요.')
  return { carrierCode, flightNumber, departureAirportCode, operationalSuffix }
}

export function pushPermissionState(): PushPermissionState {
  if (!('Notification' in globalThis) || !('serviceWorker' in navigator) || !('PushManager' in globalThis)) return 'unsupported'
  return Notification.permission === 'default' ? 'prompt' : Notification.permission
}

export function requiresIosInstallation() {
  const navigatorWithStandalone = navigator as Navigator & { standalone?: boolean }
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
  return ios && !navigatorWithStandalone.standalone
}

function urlBase64ToBytes(value: string) {
  const padding = '='.repeat((4 - value.length % 4) % 4)
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
}

async function ensureAnonymousSession(captchaToken?: string) {
  const api = supabase()
  const current = await api.auth.getSession()
  if (current.data.session) return current.data.session
  const signedIn = await api.auth.signInAnonymously(captchaToken ? { options: { captchaToken } } : undefined)
  if (signedIn.error || !signedIn.data.session) throw signedIn.error ?? new Error('익명 세션을 만들지 못했습니다.')
  return signedIn.data.session
}

function snapshotFromRow(row: Record<string, unknown> | null): FlightStatusSnapshot | undefined {
  if (!row) return undefined
  return {
    watchId: String(row.watch_id), itemId: String(row.item_id), status: String(row.status ?? '확인 중'),
    scheduledDepartureAt: row.scheduled_departure_at ? String(row.scheduled_departure_at) : undefined,
    estimatedDepartureAt: row.estimated_departure_at ? String(row.estimated_departure_at) : undefined,
    scheduledArrivalAt: row.scheduled_arrival_at ? String(row.scheduled_arrival_at) : undefined,
    estimatedArrivalAt: row.estimated_arrival_at ? String(row.estimated_arrival_at) : undefined,
    departureTerminal: row.departure_terminal ? String(row.departure_terminal) : undefined,
    departureGate: row.departure_gate ? String(row.departure_gate) : undefined,
    arrivalTerminal: row.arrival_terminal ? String(row.arrival_terminal) : undefined,
    arrivalGate: row.arrival_gate ? String(row.arrival_gate) : undefined,
    checkedAt: String(row.checked_at), stale: Boolean(row.stale),
  }
}

function watchFromResponse(result: WatchResponse): FlightWatch | undefined {
  if (!result.watch) return undefined
  return { id: result.watch.id, itemId: result.watch.item_id, tripId: result.watch.trip_id, active: result.watch.active, latest: snapshotFromRow(result.latest) }
}

async function invoke(body: Record<string, unknown>, createSession = false) {
  const api = supabase()
  if (createSession) await ensureAnonymousSession(body.captchaToken as string | undefined)
  const response = await api.functions.invoke<WatchResponse>('flight-watch', { body })
  if (response.error) throw response.error
  if (!response.data) throw new Error('항공편 서버가 빈 응답을 반환했습니다.')
  return watchFromResponse(response.data)
}

export async function getFlightWatch(itemId: string) {
  if (!flightMonitoringConfigured()) return undefined
  const session = await supabase().auth.getSession()
  if (!session.data.session) return undefined
  return invoke({ action: 'status', itemId })
}

export async function enableFlightWatch(item: TravelItem, tripName: string, captchaToken?: string) {
  const flight = normalizeFlightFields(item)
  await ensureAnonymousSession(captchaToken)
  let registration: ServiceWorkerRegistration | undefined
  let subscription: PushSubscription | undefined
  if (!requiresIosInstallation() && pushPermissionState() !== 'unsupported') {
    const permission = await Notification.requestPermission()
    if (permission === 'granted') {
      registration = await navigator.serviceWorker.ready
      const existing = await registration.pushManager.getSubscription()
      subscription = existing ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(vapidPublicKey!) })
    }
  }
  const watch = await invoke({
    action: 'enable', captchaToken, tripId: item.tripId, itemId: item.id, tripName, title: item.title,
    startsAt: item.startsAt, startsAtUtc: new Date(item.startsAt).toISOString(), ...flight, subscription: subscription?.toJSON() ?? null,
  })
  if (registration) await registration.showNotification('여행 에이전트 알림을 켰습니다', { body: `${item.title} 운항 정보가 바뀌면 알려드릴게요.`, icon: `${import.meta.env.BASE_URL}icon.svg`, tag: `flight-watch-${item.id}` })
  return watch
}

export async function disableFlightWatch(itemId: string) {
  if (!flightMonitoringConfigured()) return undefined
  return invoke({ action: 'disable', itemId })
}

export async function disableTripWatches(tripId: string) {
  if (!flightMonitoringConfigured()) return
  const session = await supabase().auth.getSession()
  if (!session.data.session) return
  await invoke({ action: 'disable-trip', tripId })
}

export async function refreshFlightWatch(itemId: string) {
  return invoke({ action: 'refresh', itemId })
}

export function watchPollIntervalMs(startsAt: string, now = new Date()) {
  const hours = (new Date(startsAt).getTime() - now.getTime()) / 3_600_000
  if (hours > 24 || hours < -6) return undefined
  return hours > 5 ? 60 * 60 * 1000 : 15 * 60 * 1000
}
