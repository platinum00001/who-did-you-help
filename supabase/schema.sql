-- Who Did You Help? — schema `wdyh` on the shared Supabase project.
-- Safe to run more than once.
-- Afterward: Dashboard → Project Settings → API → Exposed schemas → add `wdyh`
-- (keep public and the other app schemas). Then fill js/config.js.
-- The browser cannot insert into tables. Writes go through the functions below.
-- Do not put a service-role key or a Facebook token in the website.

create schema if not exists wdyh;

comment on schema wdyh is
  'Who Did You Help. Personal points stay in the browser. This schema holds the shared counter, redacted feed, and the Facebook outbox.';

create schema if not exists extensions;

do $ext$
begin
  if not exists (select 1 from pg_extension where extname = 'pgcrypto') then
    create extension pgcrypto with schema extensions;
  end if;
exception when others then
  raise notice 'pgcrypto was not created here (%). wdyh.device_hash will use it if it already exists.', sqlerrm;
end
$ext$;

-- ---------------------------------------------------------------------------
-- Tables. Anon has no insert/update/delete grants.
-- ---------------------------------------------------------------------------

create table if not exists wdyh.settings (
  key text primary key,
  value jsonb not null
);

create table if not exists wdyh.blocked_terms (
  term text primary key
);

create table if not exists wdyh.deeds (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  happened_on date not null default current_date,
  deed_type text not null,
  note text not null,
  town text not null,
  people_helped integer not null,
  display_name text,
  feed_visible boolean not null default true,
  held_reason text
);

create table if not exists wdyh.spotlights (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  town text not null,
  what text not null,
  display_name text,
  auto_hidden boolean not null default false,
  admin_hidden boolean not null default false,
  starred boolean not null default false
);

create table if not exists wdyh.spotlight_reports (
  spotlight_id uuid not null references wdyh.spotlights (id) on delete cascade,
  device_hash text not null,
  created_at timestamptz not null default now(),
  primary key (spotlight_id, device_hash)
);

create table if not exists wdyh.help_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  need text not null,
  category text not null,
  town text not null,
  status text not null default 'open',
  approved boolean not null default false
);

create table if not exists wdyh.help_offers (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  request_id uuid not null references wdyh.help_requests (id) on delete cascade,
  helper_label text,
  device_hash text not null
);

create table if not exists wdyh.handoffs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  town text not null,
  first_name text,
  role_text text,
  opt_in boolean not null default false,
  confirmed boolean not null default false,
  people_helped integer not null default 1,
  deed_id uuid references wdyh.deeds (id)
);

create table if not exists wdyh.milestones (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  threshold integer,
  headline text not null,
  detail text not null
);

create table if not exists wdyh.community_counter (
  id integer primary key,
  total_people integer not null default 0,
  total_deeds integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint wdyh_counter_singleton check (id = 1)
);

create table if not exists wdyh.feed_signal (
  id integer primary key,
  updated_at timestamptz not null default now(),
  constraint wdyh_signal_singleton check (id = 1)
);

create table if not exists wdyh.outbox (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  channel text not null default 'facebook',
  kind text not null,
  ref_id uuid,
  payload jsonb not null,
  status text not null default 'pending_approval',
  approved_by uuid,
  approved_at timestamptz,
  posted_at timestamptz,
  last_error text,
  attempts integer not null default 0
);

create table if not exists wdyh.submissions (
  idempotency_key uuid primary key,
  kind text not null,
  created_at timestamptz not null default now(),
  ref_id uuid,
  device_hash text not null
);

create table if not exists wdyh.device_daily (
  device_hash text not null,
  day date not null,
  deed_count integer not null default 0,
  primary key (device_hash, day)
);

insert into wdyh.settings (key, value) values
  ('fb_autopost_enabled', 'false'::jsonb),
  ('deeds_per_device_per_day', '10'::jsonb),
  ('reports_to_hide', '3'::jsonb)
on conflict (key) do nothing;

insert into wdyh.community_counter (id, total_people, total_deeds)
values (1, 0, 0)
on conflict (id) do nothing;

insert into wdyh.feed_signal (id) values (1) on conflict (id) do nothing;

insert into wdyh.blocked_terms (term) values
  ('asshole'),
  ('bastard'),
  ('bitch'),
  ('bullshit'),
  ('crap'),
  ('damn'),
  ('dick'),
  ('faggot'),
  ('fuck'),
  ('fucking'),
  ('nigger'),
  ('nigga'),
  ('retard'),
  ('shit'),
  ('slut')
on conflict (term) do nothing;

-- ---------------------------------------------------------------------------
-- Constraints
-- ---------------------------------------------------------------------------

do $constraints$
begin
  if not exists (select 1 from pg_constraint where conname = 'wdyh_deeds_people') then
    alter table wdyh.deeds add constraint wdyh_deeds_people check (people_helped between 1 and 25);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wdyh_deeds_type') then
    alter table wdyh.deeds add constraint wdyh_deeds_type check (
      deed_type in ('Food', 'Ride', 'Listened', 'Chores', 'Donation', 'Kindness', 'Other', 'golf-clubs', 'gave-items')
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wdyh_deeds_note_len') then
    alter table wdyh.deeds add constraint wdyh_deeds_note_len check (char_length(btrim(note)) between 1 and 280);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wdyh_deeds_town_len') then
    alter table wdyh.deeds add constraint wdyh_deeds_town_len check (char_length(btrim(town)) between 1 and 60);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wdyh_deeds_name_len') then
    alter table wdyh.deeds add constraint wdyh_deeds_name_len check (
      display_name is null or char_length(btrim(display_name)) between 1 and 40
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wdyh_spot_name_len') then
    alter table wdyh.spotlights add constraint wdyh_spot_name_len check (char_length(btrim(name)) between 2 and 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wdyh_spot_what_len') then
    alter table wdyh.spotlights add constraint wdyh_spot_what_len check (char_length(btrim(what)) between 1 and 280);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wdyh_help_need_len') then
    alter table wdyh.help_requests add constraint wdyh_help_need_len check (char_length(btrim(need)) between 1 and 280);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wdyh_help_status') then
    alter table wdyh.help_requests add constraint wdyh_help_status check (status in ('open', 'matched', 'done'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wdyh_handoff_people') then
    alter table wdyh.handoffs add constraint wdyh_handoff_people check (people_helped between 1 and 25);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wdyh_milestone_threshold') then
    alter table wdyh.milestones add constraint wdyh_milestone_threshold unique (threshold);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wdyh_outbox_status') then
    alter table wdyh.outbox add constraint wdyh_outbox_status check (
      status in ('pending_approval', 'approved', 'skipped', 'posted', 'error')
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wdyh_outbox_ref') then
    alter table wdyh.outbox add constraint wdyh_outbox_ref unique (kind, ref_id, channel);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'wdyh_device_daily_count') then
    alter table wdyh.device_daily add constraint wdyh_device_daily_count check (deed_count >= 0 and deed_count <= 50);
  end if;
end
$constraints$;

create index if not exists wdyh_deeds_created_idx on wdyh.deeds (created_at desc);
create index if not exists wdyh_deeds_visible_idx on wdyh.deeds (created_at desc) where feed_visible;
create index if not exists wdyh_spot_created_idx on wdyh.spotlights (created_at desc);
create index if not exists wdyh_help_created_idx on wdyh.help_requests (created_at desc);
create index if not exists wdyh_outbox_status_idx on wdyh.outbox (status, created_at);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function wdyh.device_hash(p_token text)
returns text
language plpgsql
stable
set search_path = pg_catalog, wdyh, public, extensions
as $fn$
declare
  result text;
begin
  if p_token is null or char_length(p_token) < 20 or char_length(p_token) > 80 then
    return null;
  end if;
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'extensions' and p.proname = 'digest'
  ) then
    execute 'select encode(extensions.digest($1::text, ''sha256''), ''hex'')' into result using p_token;
    return result;
  end if;
  execute 'select encode(public.digest($1::text, ''sha256''), ''hex'')' into result using p_token;
  return result;
end;
$fn$;

create or replace function wdyh.text_has_pii(p_text text)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $fn$
  select coalesce(p_text, '') ~ '[0-9](?:[[:space:]().+-]*[0-9]){6,}'
    or coalesce(p_text, '') ~* '[[:alnum:]._%+-]+@[[:alnum:].-]+[.][[:alpha:]]{2,}'
    or coalesce(p_text, '') ~* 'https?://'
    or coalesce(p_text, '') ~* 'www[.]'
    or coalesce(p_text, '') ~* '(javascript|data):'
    or coalesce(p_text, '') ~* '[[:digit:]]+[[:space:]]+[^[:space:]]+[[:space:]]+(street|st|avenue|ave|road|rd|drive|dr|lane|ln|boulevard|blvd|court|ct)\M'
    or coalesce(p_text, '') ~* 'p\.?[[:space:]]*o\.?[[:space:]]*box';
$fn$;

create or replace function wdyh.text_is_blocked(p_text text)
returns boolean
language sql
stable
set search_path = pg_catalog, wdyh, public
as $fn$
  select exists (
    select 1 from wdyh.blocked_terms t
    where coalesce(p_text, '') ~* ('\m' || t.term || '\M')
  );
$fn$;

create or replace function wdyh.is_shouting(p_text text)
returns boolean
language sql
immutable
set search_path = pg_catalog
as $fn$
  select char_length(regexp_replace(coalesce(p_text, ''), '[^A-Za-z]', '', 'g')) >= 12
    and char_length(regexp_replace(coalesce(p_text, ''), '[^A-Z]', '', 'g'))::numeric
      / greatest(char_length(regexp_replace(coalesce(p_text, ''), '[^A-Za-z]', '', 'g')), 1) >= 0.8;
$fn$;

create or replace function wdyh.setting_int(p_key text, p_fallback integer)
returns integer
language sql
stable
set search_path = pg_catalog, wdyh, public
as $fn$
  select coalesce((select (value #>> '{}')::integer from wdyh.settings where key = p_key), p_fallback);
$fn$;

create or replace function wdyh.touch_feed()
returns void
language sql
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
  update wdyh.feed_signal set updated_at = now() where id = 1;
$fn$;

create or replace function wdyh.queue_outbox(p_kind text, p_ref uuid, p_message text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
begin
  insert into wdyh.outbox (channel, kind, ref_id, payload, status)
  values ('facebook', p_kind, p_ref, jsonb_build_object('message', left(p_message, 500)), 'pending_approval')
  on conflict (kind, ref_id, channel) do nothing;
exception when others then
  raise warning 'wdyh outbox skipped for % %', p_kind, p_ref;
end;
$fn$;

create or replace function wdyh.after_milestone_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
begin
  perform wdyh.queue_outbox(
    'milestone',
    new.id,
    new.headline || ' — Who Did You Help? in Falmouth, MA.'
  );
  perform wdyh.touch_feed();
  return new;
end;
$fn$;

create or replace function wdyh.after_deed_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
declare
  people integer;
  threshold integer;
begin
  update wdyh.community_counter
  set total_people = total_people + new.people_helped,
      total_deeds = total_deeds + 1,
      updated_at = now()
  where id = 1
  returning total_people into people;

  foreach threshold in array array[100, 250, 500, 1000] loop
    if people >= threshold then
      insert into wdyh.milestones (threshold, headline, detail)
      values (
        threshold,
        'Community just passed ' || to_char(threshold, 'FM9,999') || ' people helped',
        'Counted from deeds on the shared list. This is not a pledge of money.'
      )
      on conflict (threshold) do nothing;
    end if;
  end loop;

  perform wdyh.touch_feed();
  return new;
end;
$fn$;

create or replace function wdyh.after_public_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
begin
  perform wdyh.touch_feed();
  return null;
end;
$fn$;

drop trigger if exists wdyh_deed_counter on wdyh.deeds;
create trigger wdyh_deed_counter
  after insert on wdyh.deeds
  for each row execute function wdyh.after_deed_insert();

drop trigger if exists wdyh_milestone_outbox on wdyh.milestones;
create trigger wdyh_milestone_outbox
  after insert on wdyh.milestones
  for each row execute function wdyh.after_milestone_insert();

drop trigger if exists wdyh_spot_touch on wdyh.spotlights;
create trigger wdyh_spot_touch
  after insert or update on wdyh.spotlights
  for each row execute function wdyh.after_public_change();

drop trigger if exists wdyh_help_touch on wdyh.help_requests;
create trigger wdyh_help_touch
  after insert or update on wdyh.help_requests
  for each row execute function wdyh.after_public_change();

drop trigger if exists wdyh_handoff_touch on wdyh.handoffs;
create trigger wdyh_handoff_touch
  after insert or update on wdyh.handoffs
  for each row execute function wdyh.after_public_change();

-- ---------------------------------------------------------------------------
-- Writes. Honeypot hits pretend to succeed and store nothing.
-- ---------------------------------------------------------------------------

create or replace function wdyh.log_deed(
  p_idempotency_key uuid,
  p_device_token text,
  p_honeypot text,
  p_deed_type text,
  p_note text,
  p_town text,
  p_people integer,
  p_display_name text,
  p_happened_on date
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
declare
  v_hash text;
  v_existing uuid;
  v_note text;
  v_town text;
  v_name text;
  v_people integer;
  v_visible boolean := true;
  v_held text := null;
  v_id uuid;
  v_cap integer;
  v_bumped integer;
begin
  if coalesce(btrim(p_honeypot), '') <> '' then
    return jsonb_build_object('ok', true, 'ignored', true);
  end if;
  if p_idempotency_key is null then
    return jsonb_build_object('ok', false, 'error', 'Missing submission key.');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));
  select ref_id into v_existing from wdyh.submissions where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', v_existing);
  end if;

  v_hash := wdyh.device_hash(p_device_token);
  if v_hash is null then
    return jsonb_build_object('ok', false, 'error', 'This browser could not be recognized for the daily limit.');
  end if;

  if p_deed_type not in ('Food', 'Ride', 'Listened', 'Chores', 'Donation', 'Kindness', 'Other', 'golf-clubs', 'gave-items') then
    return jsonb_build_object('ok', false, 'error', 'Choose what kind of help it was.');
  end if;

  v_people := coalesce(p_people, 1);
  if v_people < 1 or v_people > 25 then
    return jsonb_build_object('ok', false, 'error', 'People helped must be a whole number from 1 to 25.');
  end if;

  v_note := btrim(coalesce(p_note, ''));
  if v_note = '' then
    v_note := case
      when p_deed_type = 'golf-clubs' then 'A set of golf clubs found a new home.'
      when p_deed_type = 'gave-items' then 'Gave a usable item a new home.'
      else 'Helped someone nearby.'
    end;
  end if;
  if char_length(v_note) > 280 then
    return jsonb_build_object('ok', false, 'error', 'Please keep the story to 280 characters.');
  end if;

  v_town := btrim(coalesce(p_town, ''));
  if v_town = '' then
    v_town := 'Falmouth, MA';
  end if;
  if char_length(v_town) > 60 then
    return jsonb_build_object('ok', false, 'error', 'Please keep the town short.');
  end if;

  v_name := nullif(btrim(coalesce(p_display_name, '')), '');
  if v_name is not null and char_length(v_name) > 40 then
    return jsonb_build_object('ok', false, 'error', 'Please keep your display name to 40 characters.');
  end if;

  if p_happened_on is not null and (p_happened_on > current_date or p_happened_on < current_date - 1825) then
    return jsonb_build_object('ok', false, 'error', 'Pick today or a recent day that already happened.');
  end if;

  if wdyh.text_has_pii(v_note) or wdyh.text_has_pii(coalesce(v_name, '')) or wdyh.text_has_pii(v_town) then
    return jsonb_build_object('ok', false, 'error', 'Leave out phone numbers, email addresses, street addresses, and web links.');
  end if;

  if wdyh.text_is_blocked(v_note) or wdyh.is_shouting(v_note) then
    v_visible := false;
    v_held := 'filter';
  end if;

  v_cap := wdyh.setting_int('deeds_per_device_per_day', 10);
  insert into wdyh.device_daily (device_hash, day, deed_count)
  values (v_hash, current_date, 0)
  on conflict (device_hash, day) do nothing;

  update wdyh.device_daily
  set deed_count = deed_count + 1
  where device_hash = v_hash
    and day = current_date
    and deed_count < v_cap
  returning deed_count into v_bumped;

  if v_bumped is null then
    return jsonb_build_object('ok', false, 'error', 'That is enough deeds from this device for today.');
  end if;

  insert into wdyh.deeds (happened_on, deed_type, note, town, people_helped, display_name, feed_visible, held_reason)
  values (coalesce(p_happened_on, current_date), p_deed_type, v_note, v_town, v_people, v_name, v_visible, v_held)
  returning id into v_id;

  insert into wdyh.submissions (idempotency_key, kind, ref_id, device_hash)
  values (p_idempotency_key, 'deed', v_id, v_hash);

  return jsonb_build_object('ok', true, 'id', v_id, 'feed_visible', v_visible, 'people', v_people, 'duplicate', false);
end;
$fn$;

create or replace function wdyh.submit_spotlight(
  p_idempotency_key uuid,
  p_device_token text,
  p_honeypot text,
  p_name text,
  p_town text,
  p_what text,
  p_display_name text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
declare
  v_hash text;
  v_existing uuid;
  v_name text;
  v_town text;
  v_what text;
  v_display text;
  v_id uuid;
begin
  if coalesce(btrim(p_honeypot), '') <> '' then
    return jsonb_build_object('ok', true, 'ignored', true);
  end if;
  if p_idempotency_key is null then
    return jsonb_build_object('ok', false, 'error', 'Missing submission key.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));
  select ref_id into v_existing from wdyh.submissions where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', v_existing);
  end if;
  v_hash := wdyh.device_hash(p_device_token);
  if v_hash is null then
    return jsonb_build_object('ok', false, 'error', 'This browser could not be recognized.');
  end if;

  v_name := btrim(regexp_replace(coalesce(p_name, ''), 'https?://\S+|www\.\S+', '', 'gi'));
  v_what := btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(p_what, ''),
    'https?://\S+|www\.\S+', '', 'gi'),
    '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}', '', 'gi'),
    '[0-9]{7,}', '', 'g'));
  v_town := btrim(coalesce(p_town, ''));
  v_display := nullif(btrim(coalesce(p_display_name, '')), '');
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    return jsonb_build_object('ok', false, 'error', 'Add the group name (80 characters or fewer), without a web link.');
  end if;
  if v_town = '' then v_town := 'Falmouth, MA'; end if;
  if char_length(v_town) > 60 or char_length(v_what) < 1 or char_length(v_what) > 280 then
    return jsonb_build_object('ok', false, 'error', 'Say what they are doing, in 280 characters or fewer, with no phone number or link.');
  end if;
  if v_display is not null and char_length(v_display) > 40 then
    return jsonb_build_object('ok', false, 'error', 'Please keep your display name short.');
  end if;
  if wdyh.text_has_pii(v_name) or wdyh.text_has_pii(v_town) or wdyh.text_has_pii(coalesce(v_display, '')) or wdyh.text_has_pii(v_what) then
    return jsonb_build_object('ok', false, 'error', 'Leave out phone numbers, email addresses, and street addresses. Links are removed from spotlights.');
  end if;

  insert into wdyh.spotlights (name, town, what, display_name)
  values (v_name, v_town, v_what, v_display)
  returning id into v_id;
  insert into wdyh.submissions (idempotency_key, kind, ref_id, device_hash)
  values (p_idempotency_key, 'spotlight', v_id, v_hash);
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$fn$;

create or replace function wdyh.report_spotlight(
  p_spotlight_id uuid,
  p_device_token text,
  p_honeypot text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
declare
  v_hash text;
  v_count integer;
  v_cap integer;
begin
  if coalesce(btrim(p_honeypot), '') <> '' then
    return jsonb_build_object('ok', true, 'ignored', true);
  end if;
  v_hash := wdyh.device_hash(p_device_token);
  if v_hash is null or p_spotlight_id is null then
    return jsonb_build_object('ok', false, 'error', 'That spotlight could not be reported.');
  end if;
  insert into wdyh.spotlight_reports (spotlight_id, device_hash)
  values (p_spotlight_id, v_hash)
  on conflict (spotlight_id, device_hash) do nothing;
  select count(*) into v_count from wdyh.spotlight_reports where spotlight_id = p_spotlight_id;
  v_cap := wdyh.setting_int('reports_to_hide', 3);
  if v_count >= v_cap then
    update wdyh.spotlights set auto_hidden = true where id = p_spotlight_id;
  end if;
  return jsonb_build_object('ok', true, 'reports', v_count, 'hidden', v_count >= v_cap);
end;
$fn$;

create or replace function wdyh.submit_help(
  p_idempotency_key uuid,
  p_device_token text,
  p_honeypot text,
  p_need text,
  p_category text,
  p_town text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
declare
  v_hash text;
  v_existing uuid;
  v_need text;
  v_town text;
  v_id uuid;
begin
  if coalesce(btrim(p_honeypot), '') <> '' then
    return jsonb_build_object('ok', true, 'ignored', true);
  end if;
  if p_idempotency_key is null then
    return jsonb_build_object('ok', false, 'error', 'Missing submission key.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));
  select ref_id into v_existing from wdyh.submissions where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', v_existing);
  end if;
  v_hash := wdyh.device_hash(p_device_token);
  if v_hash is null then
    return jsonb_build_object('ok', false, 'error', 'This browser could not be recognized.');
  end if;
  if p_category not in ('Food', 'Ride', 'Listened', 'Chores', 'Donation', 'Kindness', 'Other') then
    return jsonb_build_object('ok', false, 'error', 'Choose a category.');
  end if;
  v_need := btrim(coalesce(p_need, ''));
  v_town := btrim(coalesce(p_town, ''));
  if v_town = '' then v_town := 'Falmouth, MA'; end if;
  if char_length(v_need) < 1 or char_length(v_need) > 280 or char_length(v_town) > 60 then
    return jsonb_build_object('ok', false, 'error', 'Say what you need, in the town, without a phone number or address.');
  end if;
  if wdyh.text_has_pii(v_need) or wdyh.text_has_pii(v_town) or wdyh.text_is_blocked(v_need) then
    return jsonb_build_object('ok', false, 'error', 'Leave out phone numbers, email addresses, street addresses, and web links. A coordinator approves requests before they are public.');
  end if;
  insert into wdyh.help_requests (need, category, town, status, approved)
  values (v_need, p_category, v_town, 'open', false)
  returning id into v_id;
  insert into wdyh.submissions (idempotency_key, kind, ref_id, device_hash)
  values (p_idempotency_key, 'help', v_id, v_hash);
  return jsonb_build_object('ok', true, 'id', v_id, 'approved', false);
end;
$fn$;

create or replace function wdyh.offer_help(
  p_idempotency_key uuid,
  p_device_token text,
  p_honeypot text,
  p_request_id uuid,
  p_helper_label text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
declare
  v_hash text;
  v_existing uuid;
  v_label text;
  v_id uuid;
begin
  if coalesce(btrim(p_honeypot), '') <> '' then
    return jsonb_build_object('ok', true, 'ignored', true);
  end if;
  if p_idempotency_key is null or p_request_id is null then
    return jsonb_build_object('ok', false, 'error', 'Missing request.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));
  select ref_id into v_existing from wdyh.submissions where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', v_existing);
  end if;
  v_hash := wdyh.device_hash(p_device_token);
  if v_hash is null then
    return jsonb_build_object('ok', false, 'error', 'This browser could not be recognized.');
  end if;
  if not exists (select 1 from wdyh.help_requests where id = p_request_id) then
    return jsonb_build_object('ok', false, 'error', 'That request is not on the list.');
  end if;
  v_label := nullif(btrim(coalesce(p_helper_label, '')), '');
  if v_label is not null and (char_length(v_label) > 40 or wdyh.text_has_pii(v_label)) then
    return jsonb_build_object('ok', false, 'error', 'A first name is enough, with no phone number or email.');
  end if;
  insert into wdyh.help_offers (request_id, helper_label, device_hash)
  values (p_request_id, v_label, v_hash)
  returning id into v_id;
  insert into wdyh.submissions (idempotency_key, kind, ref_id, device_hash)
  values (p_idempotency_key, 'offer', v_id, v_hash);
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$fn$;

-- Inside SECURITY DEFINER, current_user is the owner, not the caller.
-- Supabase sets request.jwt.claim.role / auth.role() to anon, authenticated, or service_role.
create or replace function wdyh.caller_role()
returns text
language plpgsql
stable
set search_path = pg_catalog, wdyh, public
as $fn$
declare
  result text;
begin
  if to_regprocedure('auth.role()') is not null then
    execute 'select auth.role()' into result;
    if result is not null and btrim(result) <> '' then
      return result;
    end if;
  end if;
  result := nullif(current_setting('request.jwt.claim.role', true), '');
  if result is not null then
    return result;
  end if;
  result := nullif(current_setting('role', true), '');
  if result is not null and result <> 'none' then
    return result;
  end if;
  return session_user;
end;
$fn$;

create or replace function wdyh.record_handoff(
  p_idempotency_key uuid,
  p_device_token text,
  p_honeypot text,
  p_town text,
  p_first_name text,
  p_role text,
  p_opt_in boolean,
  p_people integer,
  p_confirmed boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
declare
  v_hash text;
  v_existing uuid;
  v_town text;
  v_cap integer;
  v_bumped integer;
  v_first text;
  v_role text;
  v_people integer;
  v_confirmed boolean := false;
  v_deed uuid;
  v_id uuid;
begin
  if coalesce(btrim(p_honeypot), '') <> '' then
    return jsonb_build_object('ok', true, 'ignored', true);
  end if;
  if p_idempotency_key is null then
    return jsonb_build_object('ok', false, 'error', 'Missing submission key.');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));
  select ref_id into v_existing from wdyh.submissions where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', v_existing);
  end if;

  v_hash := wdyh.device_hash(p_device_token);
  if v_hash is null then
    return jsonb_build_object('ok', false, 'error', 'This browser could not be recognized.');
  end if;

  -- Only a trusted server role may mark a handoff confirmed. Anon cannot.
  if wdyh.caller_role() in ('service_role', 'postgres', 'supabase_admin') then
    v_confirmed := coalesce(p_confirmed, false);
  end if;

  v_people := coalesce(p_people, 1);
  if v_people < 1 or v_people > 25 then
    return jsonb_build_object('ok', false, 'error', 'Sets of clubs must be from 1 to 25.');
  end if;
  v_town := btrim(coalesce(p_town, ''));
  if v_town = '' then v_town := 'Falmouth, MA'; end if;
  v_first := nullif(btrim(coalesce(p_first_name, '')), '');
  v_role := nullif(btrim(coalesce(p_role, '')), '');
  if char_length(v_town) > 60
    or (v_first is not null and char_length(v_first) > 40)
    or (v_role is not null and char_length(v_role) > 80)
    or wdyh.text_has_pii(v_town)
    or wdyh.text_has_pii(coalesce(v_first, ''))
    or wdyh.text_has_pii(coalesce(v_role, '')) then
    return jsonb_build_object('ok', false, 'error', 'A handoff can include a town and, if you opt in, a first name or a short role. No phone numbers, addresses, or last names.');
  end if;

  v_cap := wdyh.setting_int('deeds_per_device_per_day', 10);
  insert into wdyh.device_daily (device_hash, day, deed_count)
  values (v_hash, current_date, 0)
  on conflict (device_hash, day) do nothing;
  update wdyh.device_daily
  set deed_count = deed_count + 1
  where device_hash = v_hash
    and day = current_date
    and deed_count < v_cap
  returning deed_count into v_bumped;
  if v_bumped is null then
    return jsonb_build_object('ok', false, 'error', 'That is enough deeds from this device for today.');
  end if;

  insert into wdyh.deeds (deed_type, note, town, people_helped, display_name, feed_visible, held_reason)
  values (
    'golf-clubs',
    'A set of golf clubs found a new home.',
    v_town,
    v_people,
    null,
    false,
    'handoff'
  )
  returning id into v_deed;

  if coalesce(p_opt_in, false) then
    insert into wdyh.handoffs (town, first_name, role_text, opt_in, confirmed, people_helped, deed_id)
    values (v_town, v_first, v_role, true, v_confirmed, v_people, v_deed)
    returning id into v_id;
  end if;

  insert into wdyh.submissions (idempotency_key, kind, ref_id, device_hash)
  values (p_idempotency_key, 'handoff', coalesce(v_id, v_deed), v_hash);

  return jsonb_build_object('ok', true, 'id', coalesce(v_id, v_deed), 'deed_id', v_deed, 'confirmed', v_confirmed, 'visible', v_confirmed and coalesce(p_opt_in, false));
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Admin. Uses the existing public.site_admins table when it is present.
-- ---------------------------------------------------------------------------

create or replace function wdyh.is_site_admin()
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
declare
  v_uid uuid;
  v_email text;
  v_ok boolean := false;
  v_has_user boolean := false;
  v_has_email boolean := false;
begin
  if to_regclass('public.site_admins') is null then
    return false;
  end if;
  begin
    v_uid := auth.uid();
    v_email := nullif(auth.jwt() ->> 'email', '');
  exception when undefined_function then
    return false;
  end;
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'site_admins' and column_name = 'user_id'
  ) into v_has_user;
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'site_admins' and column_name = 'email'
  ) into v_has_email;
  if v_has_user and v_uid is not null then
    execute 'select exists (select 1 from public.site_admins where user_id = $1)' into v_ok using v_uid;
    if v_ok then return true; end if;
  end if;
  if v_has_email and v_email is not null then
    execute 'select exists (select 1 from public.site_admins where lower(email) = lower($1))' into v_ok using v_email;
    if v_ok then return true; end if;
  end if;
  return false;
end;
$fn$;

create or replace function wdyh.admin_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
begin
  if not wdyh.is_site_admin() then
    return jsonb_build_object('ok', false, 'error', 'Not an admin.');
  end if;
  return jsonb_build_object(
    'ok', true,
    'deeds', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'note', note, 'town', town, 'deed_type', deed_type,
        'people_helped', people_helped, 'feed_visible', feed_visible, 'held_reason', held_reason
      ) order by created_at desc)
      from (select * from wdyh.deeds where feed_visible = false order by created_at desc limit 40) q
    ), '[]'::jsonb),
    'spotlights', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'name', name, 'town', town, 'what', what,
        'auto_hidden', auto_hidden, 'admin_hidden', admin_hidden, 'starred', starred
      ) order by created_at desc)
      from (select * from wdyh.spotlights order by created_at desc limit 40) q
    ), '[]'::jsonb),
    'help', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'need', need, 'town', town, 'category', category, 'status', status, 'approved', approved
      ) order by created_at desc)
      from (select * from wdyh.help_requests order by created_at desc limit 40) q
    ), '[]'::jsonb),
    'offers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'request_id', request_id, 'helper_label', helper_label
      ) order by created_at desc)
      from (select * from wdyh.help_offers order by created_at desc limit 40) q
    ), '[]'::jsonb),
    'handoffs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'town', town, 'first_name', first_name, 'role_text', role_text,
        'opt_in', opt_in, 'confirmed', confirmed, 'people_helped', people_helped
      ) order by created_at desc)
      from (select * from wdyh.handoffs order by created_at desc limit 40) q
    ), '[]'::jsonb),
    'outbox', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'kind', kind, 'status', status, 'payload', payload
      ) order by created_at desc)
      from (select * from wdyh.outbox where status in ('pending_approval', 'approved', 'error') order by created_at desc limit 40) q
    ), '[]'::jsonb)
  );
end;
$fn$;

create or replace function wdyh.admin_act(p_action text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
declare
  v_uid uuid;
begin
  if not wdyh.is_site_admin() then
    return jsonb_build_object('ok', false, 'error', 'Not an admin.');
  end if;
  begin
    v_uid := auth.uid();
  exception when undefined_function then
    v_uid := null;
  end;

  if p_action = 'show_deed' then
    update wdyh.deeds set feed_visible = true, held_reason = null where id = p_id;
  elsif p_action = 'hide_deed' then
    update wdyh.deeds set feed_visible = false, held_reason = 'admin' where id = p_id;
  elsif p_action = 'hide_spotlight' then
    update wdyh.spotlights set admin_hidden = true where id = p_id;
  elsif p_action = 'unhide_spotlight' then
    update wdyh.spotlights set admin_hidden = false, auto_hidden = false where id = p_id;
  elsif p_action = 'star_spotlight' then
    update wdyh.spotlights set starred = true where id = p_id;
    perform wdyh.queue_outbox(
      'spotlight',
      p_id,
      (select name || ' in ' || town || ' — ' || what from wdyh.spotlights where id = p_id)
    );
  elsif p_action = 'approve_help' then
    update wdyh.help_requests set approved = true where id = p_id and status <> 'done';
  elsif p_action = 'match_help' then
    update wdyh.help_requests set status = 'matched', approved = true where id = p_id;
  elsif p_action = 'done_help' then
    update wdyh.help_requests set status = 'done' where id = p_id;
  elsif p_action = 'confirm_handoff' then
    update wdyh.handoffs set confirmed = true where id = p_id and opt_in = true;
    perform wdyh.queue_outbox(
      'handoff',
      p_id,
      (
        select case
          when people_helped = 1 then 'A set of clubs found a new home in ' || town || '.'
          else people_helped::text || ' sets of clubs found a new home in ' || town || '.'
        end
        from wdyh.handoffs where id = p_id and opt_in = true
      )
    );
  elsif p_action = 'approve_outbox' then
    update wdyh.outbox
    set status = 'approved', approved_by = v_uid, approved_at = now()
    where id = p_id and status = 'pending_approval';
  elsif p_action = 'skip_outbox' then
    update wdyh.outbox
    set status = 'skipped', approved_by = v_uid, approved_at = now()
    where id = p_id and status in ('pending_approval', 'approved');
  else
    return jsonb_build_object('ok', false, 'error', 'Unknown action.');
  end if;

  return jsonb_build_object('ok', true);
end;
$fn$;

create or replace function wdyh.resync_counter()
returns void
language plpgsql
security definer
set search_path = pg_catalog, wdyh, public
as $fn$
declare
  people integer;
  deeds integer;
  threshold integer;
begin
  select coalesce(sum(people_helped), 0), coalesce(count(*), 0)
  into people, deeds
  from wdyh.deeds;
  update wdyh.community_counter
  set total_people = people,
      total_deeds = deeds,
      updated_at = now()
  where id = 1;
  foreach threshold in array array[100, 250, 500, 1000] loop
    if people >= threshold then
      insert into wdyh.milestones (threshold, headline, detail)
      values (
        threshold,
        'Community just passed ' || to_char(threshold, 'FM9,999') || ' people helped',
        'Counted from deeds on the shared list. This is not a pledge of money.'
      )
      on conflict (threshold) do nothing;
    end if;
  end loop;
  perform wdyh.touch_feed();
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Reads. Public views only: approved or already-filtered rows, no contact fields.
-- ---------------------------------------------------------------------------

drop view if exists wdyh.feed;
create view wdyh.feed
with (security_invoker = false) as
  select
    d.id,
    'deed'::text as kind,
    d.created_at,
    coalesce(nullif(btrim(d.display_name), ''), 'A neighbor')::text as title,
    d.note as body,
    d.town,
    d.deed_type,
    d.people_helped,
    null::text as status,
    d.happened_on
  from wdyh.deeds d
  where d.feed_visible

  union all

  select
    s.id,
    'spotlight'::text,
    s.created_at,
    s.name,
    s.what,
    s.town,
    null::text,
    null::integer,
    case when s.starred then 'starred' else null end,
    null::date
  from wdyh.spotlights s
  where not s.auto_hidden and not s.admin_hidden

  union all

  select
    h.id,
    'help'::text,
    h.created_at,
    'Help requested'::text,
    h.need,
    h.town,
    h.category,
    null::integer,
    h.status,
    null::date
  from wdyh.help_requests h
  where h.approved
    and h.status in ('open', 'matched')
    and h.created_at > now() - interval '14 days'

  union all

  select
    m.id,
    'milestone'::text,
    m.created_at,
    m.headline,
    m.detail,
    null::text,
    null::text,
    m.threshold,
    null::text,
    null::date
  from wdyh.milestones m

  union all

  select
    f.id,
    'handoff'::text,
    f.created_at,
    case
      when f.people_helped = 1 then 'A set of clubs found a new home in ' || f.town
      else f.people_helped::text || ' sets of clubs found a new home in ' || f.town
    end,
    case
      when f.first_name is not null and f.role_text is not null then f.first_name || ' — ' || f.role_text
      when f.role_text is not null then f.role_text
      when f.first_name is not null then f.first_name
      else 'Shared with the town only.'
    end,
    f.town,
    'golf-clubs'::text,
    f.people_helped,
    'confirmed'::text,
    null::date
  from wdyh.handoffs f
  where f.confirmed and f.opt_in;

drop view if exists wdyh.community_totals;
create view wdyh.community_totals
with (security_invoker = false) as
  select total_people, total_deeds
  from wdyh.community_counter
  where id = 1;

drop view if exists wdyh.public_help;
create view wdyh.public_help
with (security_invoker = false) as
  select id, created_at, need, category, town, status
  from wdyh.help_requests
  where approved
    and status in ('open', 'matched')
    and created_at > now() - interval '14 days';

comment on table wdyh.deeds is
  'Validated deeds. Who was helped is never stored. feed_visible is false when the auto-filter holds a row. Totals include held rows.';
comment on table wdyh.help_requests is
  'No contact column. Public only after a coordinator sets approved, and only for 14 days.';
comment on table wdyh.help_offers is
  'Coordinator queue for I can help. Not readable by anon.';
comment on table wdyh.handoffs is
  'Town plus optional first name or role. Public only when confirmed and opt_in. No contact column.';
comment on table wdyh.outbox is
  'Facebook (and later other channels). Rows start pending_approval. Posting also requires settings.fb_autopost_enabled.';
comment on table wdyh.settings is
  'Server kill switch. fb_autopost_enabled defaults to false and is not a flag in the website code.';
comment on view wdyh.feed is
  'Redacted newest-mix: visible deeds, spotlights that are not hidden, approved help, milestones, confirmed opted-in handoffs.';
comment on view wdyh.community_totals is
  'Trigger-maintained counter. Do not sum the feed; handoffs are already counted as deeds.';

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

do $grants$
declare
  role_name text;
begin
  foreach role_name in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('grant usage on schema wdyh to %I', role_name);
    end if;
  end loop;

  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant all on all tables in schema wdyh to service_role';
    execute 'grant all on all sequences in schema wdyh to service_role';
  end if;

  foreach role_name in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all on all tables in schema wdyh from %I', role_name);
      execute format('grant select on wdyh.feed to %I', role_name);
      execute format('grant select on wdyh.community_totals to %I', role_name);
      execute format('grant select on wdyh.public_help to %I', role_name);
      execute format('grant select on wdyh.community_counter to %I', role_name);
      execute format('grant select on wdyh.feed_signal to %I', role_name);
      execute format('revoke insert, update, delete on wdyh.feed, wdyh.community_totals, wdyh.public_help from %I', role_name);
    end if;
  end loop;
end
$grants$;

revoke all on all functions in schema wdyh from public;

-- Supabase default privileges can grant anon/authenticated directly, which
-- REVOKE FROM PUBLIC does not remove. Strip those, then grant back only the RPCs.
do $strip$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on all functions in schema wdyh from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on all functions in schema wdyh from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on all functions in schema wdyh to service_role';
    -- service_role already bypasses RLS on Supabase; altering it needs superuser, so skip.
  end if;
end
$strip$;

do $exec$
declare
  role_name text;
  fn text;
begin
  foreach role_name in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      foreach fn in array array[
        'wdyh.log_deed(uuid,text,text,text,text,text,integer,text,date)',
        'wdyh.submit_spotlight(uuid,text,text,text,text,text,text)',
        'wdyh.report_spotlight(uuid,text,text)',
        'wdyh.submit_help(uuid,text,text,text,text,text)',
        'wdyh.offer_help(uuid,text,text,uuid,text)',
        'wdyh.record_handoff(uuid,text,text,text,text,text,boolean,integer,boolean)'
      ]
      loop
        execute format('grant execute on function %s to %I', fn, role_name);
      end loop;
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function wdyh.admin_queue() to authenticated;
    grant execute on function wdyh.admin_act(text, uuid) to authenticated;
    grant execute on function wdyh.is_site_admin() to authenticated;
  end if;
end
$exec$;

-- Realtime ping tables hold no personal data. The feed itself stays a view.
alter table wdyh.deeds enable row level security;
alter table wdyh.spotlights enable row level security;
alter table wdyh.spotlight_reports enable row level security;
alter table wdyh.help_requests enable row level security;
alter table wdyh.help_offers enable row level security;
alter table wdyh.handoffs enable row level security;
alter table wdyh.milestones enable row level security;
alter table wdyh.outbox enable row level security;
alter table wdyh.submissions enable row level security;
alter table wdyh.device_daily enable row level security;
alter table wdyh.settings enable row level security;
alter table wdyh.blocked_terms enable row level security;
alter table wdyh.community_counter enable row level security;
alter table wdyh.feed_signal enable row level security;

-- Table owners do not skip these policies. Superusers and BYPASSRLS (service_role) still do.
alter table wdyh.deeds force row level security;
alter table wdyh.spotlights force row level security;
alter table wdyh.spotlight_reports force row level security;
alter table wdyh.help_requests force row level security;
alter table wdyh.help_offers force row level security;
alter table wdyh.handoffs force row level security;
alter table wdyh.milestones force row level security;
alter table wdyh.outbox force row level security;
alter table wdyh.submissions force row level security;
alter table wdyh.device_daily force row level security;
alter table wdyh.settings force row level security;
alter table wdyh.blocked_terms force row level security;
alter table wdyh.community_counter force row level security;
alter table wdyh.feed_signal force row level security;

drop policy if exists wdyh_counter_read on wdyh.community_counter;
create policy wdyh_counter_read on wdyh.community_counter
  for select to anon, authenticated
  using (id = 1);

drop policy if exists wdyh_signal_read on wdyh.feed_signal;
create policy wdyh_signal_read on wdyh.feed_signal
  for select to anon, authenticated
  using (id = 1);

select wdyh.resync_counter();

do $pub$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['community_counter', 'feed_signal'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'wdyh'
          and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table wdyh.%I', t);
      end if;
    end loop;
  end if;
end
$pub$;

notify pgrst, 'reload schema';
