-- Already-applied wdyh schema only. Do not run this from the website.
-- Fresh installs use supabase/schema.sql, which already allows gave-items.
-- This file is the delta: widen the deed-type check and replace log_deed
-- so a blank note for gave-items is stored as the Give & Get sentence.

alter table wdyh.deeds drop constraint if exists wdyh_deeds_type;

alter table wdyh.deeds add constraint wdyh_deeds_type check (
  deed_type in ('Food', 'Ride', 'Listened', 'Chores', 'Donation', 'Kindness', 'Other', 'golf-clubs', 'gave-items')
);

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
