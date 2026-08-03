import { createClient } from 'npm:@supabase/supabase-js@2'
import { dueForCheck, refreshWatch, type WatchRow } from '../_shared/flight.ts'
import { json } from '../_shared/http.ts'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST만 지원합니다.' }, 405)
  const expected = Deno.env.get('CRON_SECRET')
  if (!expected || req.headers.get('x-cron-secret') !== expected) return json({ error: '허용되지 않은 요청입니다.' }, 401)
  const url = Deno.env.get('SUPABASE_URL')!
  const secret = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const admin = createClient(url, secret, { auth: { persistSession: false } })
  const { data: watches, error } = await admin.from('flight_watches').select('*').eq('active', true)
  if (error) return json({ error: error.message }, 500)
  const ids = (watches ?? []).map((watch) => watch.id)
  const latestByWatch = new Map<string, Record<string, unknown>>()
  if (ids.length) {
    const { data: snapshots } = await admin.from('flight_status_snapshots').select('*').in('watch_id', ids).order('checked_at', { ascending: false })
    for (const snapshot of snapshots ?? []) if (!latestByWatch.has(snapshot.watch_id)) latestByWatch.set(snapshot.watch_id, snapshot)
  }
  let checked = 0; const errors: string[] = []
  for (const row of watches ?? []) {
    const watch = row as WatchRow
    if (!dueForCheck(watch, latestByWatch.get(watch.id) ?? null)) continue
    try { await refreshWatch(admin, watch); checked += 1 }
    catch (flightError) { errors.push(`${watch.carrier_code}${watch.flight_number}: ${flightError instanceof Error ? flightError.message : String(flightError)}`) }
  }
  await admin.rpc('cleanup_expired_flight_monitoring')
  return json({ checked, errors })
})
