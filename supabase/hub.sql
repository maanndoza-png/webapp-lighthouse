-- Lighthouse hub: every app's users, affiliates and earnings in one place.
-- Run once in the MindVault Supabase project (needs public.is_app_admin() already there).
-- Tables are closed to the public API; only the functions below can reach them.

create table if not exists public.lh_apps (
  id text primary key check (id ~ '^[a-z0-9-]{2,30}$'),
  name text not null,
  url text not null default '',
  percent numeric(5,2) not null default 30 check (percent between 0 and 100),
  secret text,                       -- the app's signing secret for its event feed
  created_at timestamptz not null default now()
);
create table if not exists public.lh_affiliates (
  code text primary key,             -- one code per affiliate, shared by all apps
  name text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists public.lh_users (
  app_id text not null references public.lh_apps(id),
  ref text not null,                 -- the user's (or café's) id inside that app
  name text, email text,
  affiliate text,
  joined_at timestamptz not null default now(),
  last_active timestamptz,
  primary key (app_id, ref)
);
create table if not exists public.lh_payouts (
  id bigint generated always as identity primary key,
  affiliate text not null,
  amount numeric(12,2) not null,
  note text not null default '',
  at timestamptz not null default now()
);
create table if not exists public.lh_payments (
  app_id text not null references public.lh_apps(id),
  event_id text not null,
  ref text,
  affiliate text,
  amount numeric(12,2) not null check (amount >= 0),
  commission numeric(12,2) not null check (commission >= 0),
  at timestamptz not null,
  payout_id bigint references public.lh_payouts(id),
  primary key (app_id, event_id)
);
create table if not exists public.lh_events (
  app_id text not null references public.lh_apps(id),
  event_id text not null,
  type text not null,
  data jsonb not null,
  at timestamptz not null,
  primary key (app_id, event_id)
);

alter table public.lh_apps enable row level security;
alter table public.lh_affiliates enable row level security;
alter table public.lh_users enable row level security;
alter table public.lh_payouts enable row level security;
alter table public.lh_payments enable row level security;
alter table public.lh_events enable row level security;
revoke all on public.lh_apps, public.lh_affiliates, public.lh_users, public.lh_payouts,
  public.lh_payments, public.lh_events from anon, authenticated;

insert into public.lh_apps (id, name, url) values
  ('walletwise', 'Walletwise', ''),
  ('togetherly', 'Togetherly', ''),
  ('rentora', 'Rentora', ''),
  ('cafe', 'Cafe A La Calle POS', ''),
  ('mypos', 'MyPOS', 'https://mypos.maanndoza.workers.dev')
on conflict (id) do nothing;

-- Store one event from an app. Called only by the lh-ingest edge function.
-- Event: {"id": .., "type": "..", "at": "..", "data": {..}}
create or replace function public.lh_ingest(app text, event jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  eid text := event->>'id';
  kind text := event->>'type';
  d jsonb := coalesce(event->'data', '{}'::jsonb);
  happened timestamptz := coalesce((event->>'at')::timestamptz, now());
  who text := coalesce(d->>'user_id', case when event->>'type' like 'cafe.%' or event->>'type' = 'subscription.paid' then d->>'code' end);
  aff text := nullif(upper(trim(d->>'affiliate')), '');
  amt numeric;
  cut numeric;
begin
  if eid is null or kind is null then raise exception 'event needs id and type'; end if;
  insert into public.lh_events values (app, eid, kind, d, happened) on conflict do nothing;
  if not found then return 'duplicate'; end if;

  if kind = 'affiliate.created' then
    insert into public.lh_affiliates (code, name, created_at)
    values (upper(trim(d->>'code')), coalesce(d->>'name', ''), happened)
    on conflict (code) do update set name = excluded.name where public.lh_affiliates.name = '';
    return 'ok';
  end if;

  -- the first referrer keeps the user, whatever a later event says
  aff := coalesce((select u.affiliate from public.lh_users u where u.app_id = app and u.ref = who), aff);
  if aff is not null then
    insert into public.lh_affiliates (code) values (aff) on conflict do nothing;
  end if;

  if who is not null then
    insert into public.lh_users as u (app_id, ref, name, email, affiliate, joined_at, last_active)
    values (app, who, d->>'name', d->>'email', aff, happened, happened)
    on conflict (app_id, ref) do update set
      name = coalesce(excluded.name, u.name),
      email = coalesce(excluded.email, u.email),
      affiliate = coalesce(u.affiliate, excluded.affiliate),
      last_active = greatest(u.last_active, excluded.last_active);
  end if;

  if kind in ('payment.received', 'subscription.paid') then
    amt := (d->>'amount')::numeric;
    if amt is null then raise exception 'payment needs an amount'; end if;
    cut := case when aff is null then 0
                else coalesce((d->>'commission')::numeric,
                              round(amt * (select a.percent from public.lh_apps a where a.id = app) / 100, 2)) end;
    insert into public.lh_payments (app_id, event_id, ref, affiliate, amount, commission, at)
    values (app, eid, who, aff, amt, cut, happened);
  end if;
  return 'ok';
end $$;
revoke execute on function public.lh_ingest(text, jsonb) from public, anon, authenticated;
grant execute on function public.lh_ingest(text, jsonb) to service_role;

create or replace function public.lh_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_app_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return jsonb_build_object(
    'apps', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.name, 'url', a.url, 'percent', a.percent, 'connected', a.secret is not null,
        'users', (select count(*) from public.lh_users u where u.app_id = a.id),
        'active_30', (select count(*) from public.lh_users u where u.app_id = a.id and u.last_active > now() - interval '30 days'),
        'revenue', (select coalesce(sum(p.amount), 0) from public.lh_payments p where p.app_id = a.id),
        'commission', (select coalesce(sum(p.commission), 0) from public.lh_payments p where p.app_id = a.id),
        'last_event', (select max(e.at) from public.lh_events e where e.app_id = a.id)
      ) order by a.created_at, a.name) from public.lh_apps a), '[]'::jsonb),
    'users', coalesce((select jsonb_agg(jsonb_build_object(
        'app', u.app_id, 'name', u.name, 'email', u.email, 'ref', u.ref, 'affiliate', u.affiliate,
        'joined', u.joined_at, 'last_active', u.last_active,
        'paid', (select coalesce(sum(p.amount), 0) from public.lh_payments p where p.app_id = u.app_id and p.ref = u.ref)
      ) order by u.last_active desc nulls last) from public.lh_users u), '[]'::jsonb),
    'affiliates', coalesce((select jsonb_agg(jsonb_build_object(
        'code', f.code, 'name', f.name,
        'referred', (select count(*) from public.lh_users u where u.affiliate = f.code),
        'sales', (select coalesce(sum(p.amount), 0) from public.lh_payments p where p.affiliate = f.code),
        'earned', (select coalesce(sum(p.commission), 0) from public.lh_payments p where p.affiliate = f.code),
        'unpaid', (select coalesce(sum(p.commission), 0) from public.lh_payments p where p.affiliate = f.code and p.payout_id is null),
        'by_app', coalesce((select jsonb_object_agg(x.app_id, x.total) from
                    (select p.app_id, sum(p.commission) total from public.lh_payments p
                      where p.affiliate = f.code group by p.app_id) x), '{}'::jsonb)
      ) order by f.created_at) from public.lh_affiliates f), '[]'::jsonb),
    'activity', coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc) from
        (select e.app_id app, e.type, e.at, coalesce(e.data->>'name', e.data->>'email', e.data->>'code') who,
                nullif(upper(trim(e.data->>'affiliate')), '') affiliate, e.data->>'amount' amount
           from public.lh_events e order by e.at desc limit 50) x), '[]'::jsonb)
  );
end $$;

-- Add or edit an app. A blank secret keeps the saved one.
create or replace function public.lh_save_app(app_id text, app_name text, app_url text, app_percent numeric, app_secret text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_app_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  insert into public.lh_apps as a (id, name, url, percent, secret)
  values (app_id, app_name, app_url, app_percent, nullif(app_secret, ''))
  on conflict (id) do update set name = excluded.name, url = excluded.url, percent = excluded.percent,
    secret = coalesce(excluded.secret, a.secret);
end $$;

-- Record that you paid an affiliate everything owed. It does not send money.
create or replace function public.lh_mark_paid(aff_code text, expected numeric, pay_note text default '')
returns numeric language plpgsql security definer set search_path = '' as $$
declare total numeric; pid bigint;
begin
  if not public.is_app_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('lh_payout:' || aff_code));
  select coalesce(sum(commission), 0) into total from public.lh_payments where affiliate = aff_code and payout_id is null;
  if total <= 0 then raise exception 'nothing to pay'; end if;
  if total <> expected then raise exception 'The amount owed changed. Refresh and check again.'; end if;
  insert into public.lh_payouts (affiliate, amount, note) values (aff_code, total, pay_note) returning id into pid;
  update public.lh_payments set payout_id = pid where affiliate = aff_code and payout_id is null;
  return total;
end $$;

revoke execute on function public.lh_overview(), public.lh_save_app(text, text, text, numeric, text),
  public.lh_mark_paid(text, numeric, text) from public, anon;
grant execute on function public.lh_overview(), public.lh_save_app(text, text, text, numeric, text),
  public.lh_mark_paid(text, numeric, text) to authenticated;
