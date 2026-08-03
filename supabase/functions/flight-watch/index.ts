import { createClient } from 'npm:@supabase/supabase-js@2'
import { z } from 'npm:zod@4'
import { refreshWatch, type WatchRow } from '../_shared/flight.ts'
import { corsHeaders, json } from '../_shared/http.ts'

const subscriptionSchema = z.object({ endpoint: z.string().url(), keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }) })
const enableSchema = z.object({
  action: z.literal('enable'), tripId: z.string().min(1), itemId: z.string().min(1), tripName: z.string().min(1), title: z.string().min(1),
  startsAt: z.string().min(10), startsAtUtc: z.string().datetime(), carrierCode: z.string().regex(/^[A-Z0-9]{2,3}$/), flightNumber: z.string().regex(/^\d{1,4}$/),
  departureAirportCode: z.string().regex(/^[A-Z]{3}$/).optional(), operationalSuffix: z.string().regex(/^[A-Z]$/).optional(), subscription: subscriptionSchema.nullable(),
})

function clients() {
  const url = Deno.env.get('SUPABASE_URL')!
  const secret = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  return createClient(url, secret, { auth: { persistSession: false } })
}

async function currentUser(req: Request) {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return undefined
  const { data } = await clients().auth.getUser(token)
  return data.user
}

async function responseFor(admin: ReturnType<typeof clients>, userId: string, itemId: string) {
  const { data: watch } = await admin.from('flight_watches').select('*').eq('user_id', userId).eq('item_id', itemId).maybeSingle()
  if (!watch) return { watch: null, latest: null }
  const { data: latest } = await admin.from('flight_status_snapshots').select('*').eq('watch_id', watch.id).order('checked_at', { ascending: false }).limit(1).maybeSingle()
  if (latest) {
    const interval = (new Date(watch.scheduled_start_at).getTime() - Date.now()) / 3_600_000 > 5 ? 2 * 60 * 60 * 1000 : 35 * 60 * 1000
    latest.stale = Date.now() - new Date(latest.checked_at).getTime() > interval
  }
  return { watch, latest }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'POST만 지원합니다.' }, 405)
  const user = await currentUser(req)
  if (!user) return json({ error: '인증이 필요합니다.' }, 401)
  const admin = clients()
  try {
    const body = await req.json() as Record<string, unknown>
    const action = String(body.action || '')
    const itemId = String(body.itemId || '')
    if (action === 'status') return json(await responseFor(admin, user.id, itemId))
    if (action === 'disable') {
      await admin.from('flight_watches').update({ active: false, subscription_id: null, updated_at: new Date().toISOString() }).eq('user_id', user.id).eq('item_id', itemId)
      return json({ watch: null, latest: null })
    }
    if (action === 'disable-trip') {
      await admin.from('flight_watches').update({ active: false, subscription_id: null, updated_at: new Date().toISOString() }).eq('user_id', user.id).eq('trip_id', String(body.tripId || ''))
      return json({ watch: null, latest: null })
    }
    if (action === 'refresh') {
      const { data: watch } = await admin.from('flight_watches').select('*').eq('user_id', user.id).eq('item_id', itemId).eq('active', true).maybeSingle()
      if (!watch) return json({ error: '활성 항공편 감시를 찾지 못했습니다.' }, 404)
      await refreshWatch(admin, watch as WatchRow)
      return json(await responseFor(admin, user.id, itemId))
    }
    const input = enableSchema.parse(body)
    let subscriptionId: string | null = null
    if (input.subscription) {
      const { data: existing } = await admin.from('push_subscriptions').select('id,user_id').eq('endpoint', input.subscription.endpoint).maybeSingle()
      if (existing && existing.user_id !== user.id) return json({ error: '이미 다른 기기에 등록된 푸시 구독입니다.' }, 409)
      const { data: subscription, error } = await admin.from('push_subscriptions').upsert({ user_id: user.id, endpoint: input.subscription.endpoint, p256dh: input.subscription.keys.p256dh, auth: input.subscription.keys.auth, updated_at: new Date().toISOString() }, { onConflict: 'endpoint' }).select('id').single()
      if (error) throw error
      subscriptionId = subscription.id
    }
    const row = {
      user_id: user.id, subscription_id: subscriptionId, trip_id: input.tripId, item_id: input.itemId, trip_name: input.tripName, title: input.title,
      carrier_code: input.carrierCode, flight_number: input.flightNumber, departure_airport_code: input.departureAirportCode ?? null,
      operational_suffix: input.operationalSuffix ?? null, scheduled_departure_date: input.startsAt.slice(0, 10), scheduled_start_at: input.startsAtUtc,
      active: true, updated_at: new Date().toISOString(),
    }
    const { data: watch, error } = await admin.from('flight_watches').upsert(row, { onConflict: 'user_id,item_id' }).select('*').single()
    if (error) throw error
    try { await refreshWatch(admin, watch as WatchRow) } catch { /* 감시는 유지하고 다음 Cron 또는 수동 갱신에서 재시도한다. */ }
    return json(await responseFor(admin, user.id, input.itemId))
  } catch (error) {
    const message = error instanceof z.ZodError ? '항공편 입력값이 올바르지 않습니다.' : error instanceof Error ? error.message : '요청을 처리하지 못했습니다.'
    return json({ error: message }, 400)
  }
})
