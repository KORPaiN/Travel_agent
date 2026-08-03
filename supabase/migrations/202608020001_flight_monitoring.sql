create extension if not exists pgcrypto;
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.flight_watches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subscription_id uuid references public.push_subscriptions(id) on delete set null,
  trip_id text not null,
  item_id text not null,
  trip_name text not null,
  title text not null,
  carrier_code text not null check (carrier_code ~ '^[A-Z0-9]{2,3}$'),
  flight_number text not null check (flight_number ~ '^\d{1,4}$'),
  departure_airport_code text check (departure_airport_code is null or departure_airport_code ~ '^[A-Z]{3}$'),
  operational_suffix text check (operational_suffix is null or operational_suffix ~ '^[A-Z]$'),
  scheduled_departure_date date not null,
  scheduled_start_at timestamptz not null,
  active boolean not null default true,
  last_checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, item_id)
);

create table public.flight_status_snapshots (
  id uuid primary key default gen_random_uuid(),
  watch_id uuid not null references public.flight_watches(id) on delete cascade,
  item_id text not null,
  status text not null,
  scheduled_departure_at timestamptz,
  estimated_departure_at timestamptz,
  scheduled_arrival_at timestamptz,
  estimated_arrival_at timestamptz,
  departure_terminal text,
  departure_gate text,
  arrival_terminal text,
  arrival_gate text,
  status_hash text not null,
  checked_at timestamptz not null default now(),
  stale boolean not null default false
);
create index flight_status_snapshots_latest_idx on public.flight_status_snapshots(watch_id, checked_at desc);

create table public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  watch_id uuid not null references public.flight_watches(id) on delete cascade,
  change_hash text not null,
  delivered_at timestamptz,
  failed_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  unique (watch_id, change_hash)
);

alter table public.push_subscriptions enable row level security;
alter table public.flight_watches enable row level security;
alter table public.flight_status_snapshots enable row level security;
alter table public.notification_deliveries enable row level security;

create policy "own push subscriptions" on public.push_subscriptions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own flight watches" on public.flight_watches for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own flight snapshots" on public.flight_status_snapshots for select to authenticated using (
  exists (select 1 from public.flight_watches where flight_watches.id = flight_status_snapshots.watch_id and flight_watches.user_id = auth.uid())
);

create or replace function public.enforce_active_watch_limit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.active and (select count(*) from public.flight_watches where user_id = new.user_id and active and id <> new.id) >= 10 then
    raise exception '활성 항공편은 기기당 최대 10개입니다.' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger flight_watch_limit before insert or update of active on public.flight_watches for each row execute function public.enforce_active_watch_limit();

create or replace function public.record_flight_snapshot_and_claim_notification(p_watch_id uuid, p_snapshot jsonb, p_change_hash text)
returns boolean language plpgsql security definer set search_path = public as $$
declare previous_hash text; claimed uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_watch_id::text, 0));
  select status_hash into previous_hash from public.flight_status_snapshots where watch_id = p_watch_id order by checked_at desc limit 1;
  insert into public.flight_status_snapshots (
    watch_id, item_id, status, scheduled_departure_at, estimated_departure_at, scheduled_arrival_at, estimated_arrival_at,
    departure_terminal, departure_gate, arrival_terminal, arrival_gate, status_hash, checked_at, stale
  ) values (
    p_watch_id, p_snapshot->>'itemId', p_snapshot->>'status', nullif(p_snapshot->>'scheduledDepartureAt','')::timestamptz,
    nullif(p_snapshot->>'estimatedDepartureAt','')::timestamptz, nullif(p_snapshot->>'scheduledArrivalAt','')::timestamptz,
    nullif(p_snapshot->>'estimatedArrivalAt','')::timestamptz, p_snapshot->>'departureTerminal', p_snapshot->>'departureGate',
    p_snapshot->>'arrivalTerminal', p_snapshot->>'arrivalGate', p_change_hash, coalesce(nullif(p_snapshot->>'checkedAt','')::timestamptz, now()), false
  );
  update public.flight_watches set last_checked_at = now(), updated_at = now() where id = p_watch_id;
  if previous_hash is null or previous_hash = p_change_hash then return false; end if;
  insert into public.notification_deliveries(watch_id, change_hash) values (p_watch_id, p_change_hash)
  on conflict do nothing returning id into claimed;
  return claimed is not null;
end $$;
revoke all on function public.record_flight_snapshot_and_claim_notification(uuid, jsonb, text) from public, anon, authenticated;

create or replace function public.cleanup_expired_flight_monitoring() returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.flight_watches where coalesce((select max(coalesce(estimated_arrival_at, scheduled_arrival_at)) from public.flight_status_snapshots where watch_id = flight_watches.id), scheduled_start_at) < now() - interval '7 days';
  delete from public.notification_deliveries where created_at < now() - interval '14 days';
  delete from public.push_subscriptions where not exists (select 1 from public.flight_watches where subscription_id = push_subscriptions.id);
  delete from auth.users where is_anonymous and created_at < now() - interval '30 days'
    and not exists (select 1 from public.flight_watches where user_id = auth.users.id)
    and not exists (select 1 from public.push_subscriptions where user_id = auth.users.id);
end $$;
revoke all on function public.cleanup_expired_flight_monitoring() from public, anon, authenticated;
