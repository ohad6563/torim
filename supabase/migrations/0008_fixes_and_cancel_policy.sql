-- ============================================================
-- 0008: fixes from the bug review + cancellation policy
--  * Manual bookings by the studio attach only to walk-in cards (a customer can't
--    claim them by putting someone else's phone in her profile).
--  * The studio owner can't delete her account from the app (it would delete the studio).
--  * Limits: waitlist join/leave spam, push-token spam.
--  * "Time for your next visit" isn't sent when a later booking exists; reminders held
--    over Shabbat are dropped when stale; studio-made changes wait for Shabbat to end.
--  * Cancellation policy: free up to 24h before; later = 50% fee (recorded as late_cancel).
--    Between 24h and 2h before, the customer may instead move to another time that same day.
--  * get_day_availability: one call for a range of days (replaces ~20 parallel calls).
-- Run once in the Supabase SQL editor, after 0007. Safe to re-run. Changes no existing data.
-- ============================================================

-- 1. Manual bookings: reuse walk-in cards only ------------------
create or replace function public.owner_create_appointment(
  p_service_id uuid,
  p_day        date,
  p_time       time,
  p_name       text,
  p_phone      text,
  p_notes      text default null
)
returns uuid
language plpgsql volatile security definer set search_path = public
as $$
declare
  s       services%rowtype;
  b       businesses%rowtype;
  v_phone text := normalize_phone(p_phone);
  v_start timestamptz;
  v_cust  uuid;
  v_id    uuid;
begin
  select * into s from services where id = p_service_id;
  if not found or not is_business_owner(s.business_id) then raise exception 'NOT_ALLOWED'; end if;
  select * into b from businesses where id = s.business_id;

  if length(trim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'INVALID_NAME'; end if;
  if v_phone !~ '^0[0-9]{8,9}$' then raise exception 'INVALID_PHONE'; end if;
  if length(coalesce(p_notes, '')) > 500 then raise exception 'NOTE_TOO_LONG'; end if;

  v_start := (p_day + p_time) at time zone b.timezone;

  -- Walk-in cards only: an app customer's phone isn't verified, so it must not claim
  -- appointments the studio enters by hand.
  select id into v_cust from customers
  where business_id = b.id and phone = v_phone and user_id is null
  order by created_at
  limit 1;

  if v_cust is null then
    insert into customers (business_id, name, phone)
    values (b.id, trim(p_name), v_phone)
    returning id into v_cust;
  end if;

  insert into appointments (business_id, service_id, customer_id, starts_at, ends_at,
                            service_name, price, notes, source)
  values (b.id, s.id, v_cust, v_start, v_start + make_interval(mins => s.duration_min),
          s.name, s.price, nullif(trim(coalesce(p_notes, '')), ''), 'owner')
  returning id into v_id;
  return v_id;
exception
  when exclusion_violation then raise exception 'SLOT_TAKEN';
end;
$$;

-- 2. Owner can't delete her account from the app ----------------
create or replace function public.delete_my_account()
returns void
language plpgsql volatile security definer set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'NOT_ALLOWED'; end if;
  if exists (select 1 from businesses where owner_id = v_uid) then raise exception 'OWNER_CANNOT_DELETE'; end if;

  update appointments set status = 'cancelled'
  where customer_id in (select id from customers where user_id = v_uid)
    and status = 'booked' and starts_at > now();
  update appointments set notes = null
  where customer_id in (select id from customers where user_id = v_uid);
  update customers
  set name = 'לקוח/ה שמחק/ה את החשבון', phone = null, notes = null, user_id = null
  where user_id = v_uid;

  delete from auth.users where id = v_uid;  -- profile and admin rows cascade
end;
$$;

-- 3. Waitlist: at most 10 joins a day per customer ---------------
create or replace function public.limit_waitlist_joins()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from waitlist_entries
      where user_id = new.user_id and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'WAITLIST_LIMIT';
  end if;
  return new;
end;
$$;
drop trigger if exists waitlist_join_limit on public.waitlist_entries;
create trigger waitlist_join_limit before insert on public.waitlist_entries
  for each row execute function public.limit_waitlist_joins();

-- 4. Push tokens: real Expo format, at most 5 devices per account
create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  if p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,64}\]$' then raise exception 'INVALID_TOKEN'; end if;
  insert into push_tokens (token, user_id, platform)
  values (p_token, auth.uid(), p_platform)
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
  delete from push_tokens where user_id = auth.uid() and token not in
    (select token from push_tokens where user_id = auth.uid() order by updated_at desc limit 5);
end;
$$;

-- 5. Notifications ----------------------------------------------
create or replace function public.schedule_appointment_notifications()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_user   uuid;
  v_biz    businesses%rowtype;
  v_when   text;
  v_time   text;
  v_rebook int;
begin
  delete from notification_queue where appointment_id = new.id and sent_at is null;

  select user_id into v_user from customers where id = new.customer_id;
  if v_user is null then return new; end if;  -- walk-in customer without the app
  select * into v_biz from businesses where id = new.business_id;

  -- A new booking replaces any pending "time to rebook" nudge for this customer.
  if tg_op = 'INSERT' and new.status = 'booked' then
    delete from notification_queue q
    using appointments a
    where q.kind = 'rebook' and q.sent_at is null and q.user_id = v_user
      and a.id = q.appointment_id and a.business_id = new.business_id;
  end if;

  -- "Time for your next visit", counted from the visit (booked or completed, not cancelled/no-show).
  if new.status in ('booked', 'completed') then
    select rebook_after_days into v_rebook from services where id = new.service_id;
    if v_rebook is not null and new.starts_at + make_interval(days => v_rebook) > now()
       -- not if the customer already has a later booking at this studio
       and not exists (select 1 from appointments a2 join customers c2 on c2.id = a2.customer_id
                       where c2.user_id = v_user and a2.business_id = new.business_id and a2.status = 'booked'
                         and a2.starts_at > new.starts_at and a2.id <> new.id) then
      insert into notification_queue (appointment_id, user_id, kind, send_at, title, body, url)
      values (new.id, v_user, 'rebook',
              -- 10:00 studio time on that day
              ((new.starts_at at time zone v_biz.timezone)::date + v_rebook + time '10:00') at time zone v_biz.timezone,
              'הגיע הזמן לסידור',
              'עברו ' || (v_rebook / 7) || ' שבועות מאז ' || new.service_name || '. רוצה לשמור על הקו? אפשר לקבוע בלחיצה.',
              '/book/' || v_biz.slug || coalesce('?service=' || new.service_id, ''));
    end if;
  end if;

  if new.status <> 'booked' or new.starts_at <= now() then return new; end if;
  v_when := he_when(new.starts_at, v_biz.timezone);
  v_time := to_char(new.starts_at at time zone v_biz.timezone, 'HH24:MI');

  if tg_op = 'INSERT' then
    insert into notification_queue (appointment_id, user_id, kind, send_at, title, body)
    values (new.id, v_user, 'confirmation', now(), 'התור נקבע ✓',
            new.service_name || ' · ' || v_when || '. נתראה!');
  elsif new.starts_at is distinct from old.starts_at then
    insert into notification_queue (appointment_id, user_id, kind, send_at, title, body)
    values (new.id, v_user, 'updated', now(), 'התור עודכן',
            'התור ל' || new.service_name || ' הועבר ל' || v_when || '.');
  end if;

  if new.starts_at - interval '48 hours' > now() + interval '1 hour' then
    insert into notification_queue (appointment_id, user_id, kind, send_at, title, body)
    values (new.id, v_user, 'two_days', new.starts_at - interval '48 hours', 'בעוד יומיים',
            v_when || ' · ' || new.service_name || '. אם צריך להזיז, עכשיו הזמן.');
  end if;
  if new.starts_at - interval '24 hours' > now() then
    insert into notification_queue (appointment_id, user_id, kind, send_at, title, body)
    values (new.id, v_user, 'day_before', new.starts_at - interval '24 hours', 'מחר ב־' || v_time,
            new.service_name || ' אצל ' || v_biz.name || '. מגיעה?');
  end if;
  if new.starts_at - interval '2 hours' > now() then
    insert into notification_queue (appointment_id, user_id, kind, send_at, title, body)
    values (new.id, v_user, 'two_hours', new.starts_at - interval '2 hours', 'בעוד שעתיים',
            'בשעה ' || v_time || ' · ' || new.service_name || coalesce(' · ' || v_biz.address, ''));
  end if;
  return new;
exception when others then
  return new;  -- notifications must never block a booking
end;
$$;

create or replace function public.send_due_notifications()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_ids      bigint[];
  v_messages jsonb;
  v_count    integer := 0;
  v_chunk    jsonb;
  i          integer;
  v_local    timestamp := now() at time zone 'Asia/Jerusalem';
  v_shabbat  boolean;
begin
  -- Friday 15:00 to Saturday 20:30 (covers candle lighting and havdalah all year round).
  v_shabbat := (extract(dow from v_local) = 5 and v_local::time >= time '15:00')
            or (extract(dow from v_local) = 6 and v_local::time < time '20:30');

  -- Reminders held over Shabbat that are no longer useful are dropped, not sent late.
  if not v_shabbat then
    update notification_queue q set sent_at = now()
    where q.sent_at is null and q.send_at <= now()
      and ((q.kind in ('two_days', 'day_before') and q.send_at < now() - interval '3 hours')
        or (q.kind = 'waitlist' and q.send_at < now() - interval '1 hour'));
  end if;

  select array_agg(id) into v_ids from (
    select id from notification_queue
    where sent_at is null and send_at <= now()
      and (not v_shabbat or kind in ('confirmation', 'two_hours'))
    order by send_at
    limit 500
    for update skip locked
  ) due;
  if v_ids is null then return 0; end if;

  select coalesce(jsonb_agg(
           jsonb_build_object(
             'to', t.token, 'title', q.title, 'body', q.body, 'sound', 'default', 'channelId', 'reminders',
             'data', jsonb_build_object('url', coalesce(q.url, '/appointments'), 'appointmentId', q.appointment_id))
           -- The day-before reminder shows "מגיעה ✓ / צריכה להזיז" buttons (category registered by the app).
           || case when q.kind = 'day_before' then jsonb_build_object('categoryId', 'reminder') else '{}'::jsonb end
         ), '[]'::jsonb)
  into v_messages
  from notification_queue q
  join push_tokens t on t.user_id = q.user_id
  where q.id = any (v_ids);

  i := 0;
  while i < jsonb_array_length(v_messages) loop
    select jsonb_agg(m) into v_chunk
    from (select m from jsonb_array_elements(v_messages) with ordinality as x(m, n) where n > i and n <= i + 100) c;
    perform net.http_post(
      url     := 'https://exp.host/--/api/v2/push/send',
      body    := v_chunk,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json')
    );
    v_count := v_count + jsonb_array_length(v_chunk);
    i := i + 100;
  end loop;

  update notification_queue set sent_at = now() where id = any (v_ids);
  delete from notification_queue where sent_at < now() - interval '30 days';
  return v_count;
end;
$$;

-- 6. Cancellation policy ----------------------------------------
alter table public.appointments add column if not exists late_cancel boolean not null default false;

-- appointments_view lists a.* — rebuild it so it includes late_cancel.
drop view if exists public.appointments_view;
create view public.appointments_view
with (security_invoker = true) as
select
  a.*,
  (a.starts_at at time zone b.timezone)::date as local_date,
  c.name  as customer_name,
  c.phone as customer_phone
from public.appointments a
join public.businesses b on b.id = a.business_id
join public.customers  c on c.id = a.customer_id;
grant select on public.appointments_view to authenticated;

-- Details for the "my appointment" screen (now with what's needed to move it).
drop function if exists public.get_appointment_by_token(uuid);
create function public.get_appointment_by_token(p_token uuid)
returns table (
  id uuid, starts_at timestamptz, ends_at timestamptz, status text, service_name text, price numeric,
  customer_name text, business_name text, business_slug text, business_phone text,
  business_address text, timezone text, business_id uuid, service_id uuid, max_days_ahead int, late_cancel boolean
)
language sql stable security definer set search_path = public
as $$
  select a.id, a.starts_at, a.ends_at, a.status, a.service_name, a.price,
         c.name, b.name, b.slug, b.phone, b.address, b.timezone, b.id, a.service_id, b.max_days_ahead, a.late_cancel
  from appointments a
  join businesses b on b.id = a.business_id
  join customers  c on c.id = a.customer_id
  where a.cancel_token = p_token;
$$;

-- Cancel. Within 24 hours the customer must accept the 50% fee (p_accept_fee).
create or replace function public.cancel_appointment_with_policy(p_token uuid, p_accept_fee boolean default false)
returns boolean
language plpgsql volatile security definer set search_path = public
as $$
declare a appointments%rowtype;
begin
  select * into a from appointments where cancel_token = p_token and status = 'booked' and starts_at > now();
  if not found then return false; end if;
  if a.starts_at - now() < interval '24 hours' then
    if not p_accept_fee then raise exception 'LATE_CANCEL_FEE'; end if;
    update appointments set status = 'cancelled', late_cancel = true where id = a.id;
  else
    update appointments set status = 'cancelled' where id = a.id;
  end if;
  return true;
end;
$$;

-- The old one-step cancel now follows the same policy (no fee acceptance = no late cancel).
create or replace function public.cancel_appointment_by_token(p_token uuid)
returns boolean
language sql volatile security definer set search_path = public
as $$ select public.cancel_appointment_with_policy(p_token, false); $$;

create or replace function public.cancel_my_appointment(p_id uuid)
returns boolean
language plpgsql volatile security definer set search_path = public
as $$
declare v_token uuid;
begin
  select a.cancel_token into v_token from appointments a join customers c on c.id = a.customer_id
  where a.id = p_id and c.user_id = auth.uid();
  if v_token is null then return false; end if;
  return public.cancel_appointment_with_policy(v_token, false);
end;
$$;

-- Move to another free time. More than 24h before: any bookable day.
-- Between 24h and 2h before: only another time on the same day. Under 2h: not possible.
create or replace function public.reschedule_appointment_by_token(p_token uuid, p_starts_at timestamptz)
returns boolean
language plpgsql volatile security definer set search_path = public
as $$
declare
  a     appointments%rowtype;
  v_tz  text;
  v_day date;
begin
  select * into a from appointments where cancel_token = p_token and status = 'booked' and starts_at > now();
  if not found or a.service_id is null then raise exception 'NOT_FOUND'; end if;
  select timezone into v_tz from businesses where id = a.business_id;
  if a.starts_at - now() < interval '2 hours' then raise exception 'TOO_LATE_TO_MOVE'; end if;
  v_day := (p_starts_at at time zone v_tz)::date;
  if a.starts_at - now() < interval '24 hours' and v_day <> (a.starts_at at time zone v_tz)::date then
    raise exception 'SAME_DAY_ONLY';
  end if;
  if not exists (select 1 from get_available_slots(a.business_id, a.service_id, v_day) s where s = p_starts_at) then
    raise exception 'SLOT_TAKEN';
  end if;
  update appointments set starts_at = p_starts_at, ends_at = p_starts_at + (a.ends_at - a.starts_at)
  where id = a.id;
  return true;
exception
  when exclusion_violation then raise exception 'SLOT_TAKEN';
end;
$$;

-- 7. Availability for a range of days in one call ---------------
create or replace function public.get_day_availability(p_business_id uuid, p_service_id uuid, p_from date, p_to date)
returns table (day date, first_slot timestamptz, slot_count int)
language plpgsql stable security definer set search_path = public
as $$
declare d date;
begin
  if p_to < p_from or p_to - p_from > 62 then raise exception 'INVALID_RANGE'; end if;
  for d in select generate_series(p_from, p_to, interval '1 day')::date loop
    if exists (select 1 from working_hours w where w.business_id = p_business_id and w.weekday = extract(dow from d)::int) then
      day := d;
      select min(s), count(*)::int into first_slot, slot_count from get_available_slots(p_business_id, p_service_id, d) s;
      return next;
    end if;
  end loop;
end;
$$;

-- Grants ----------------------------------------------------------
revoke execute on function public.limit_waitlist_joins() from public, anon, authenticated;
revoke execute on function public.register_push_token(text, text) from public, anon;
grant  execute on function public.register_push_token(text, text) to authenticated;
revoke execute on function public.schedule_appointment_notifications() from public, anon, authenticated;
revoke execute on function public.send_due_notifications() from public, anon, authenticated;
grant  execute on function public.get_appointment_by_token(uuid) to anon, authenticated;
revoke execute on function public.cancel_appointment_with_policy(uuid, boolean) from public;
grant  execute on function public.cancel_appointment_with_policy(uuid, boolean) to anon, authenticated;
grant  execute on function public.cancel_appointment_by_token(uuid) to anon, authenticated;
revoke execute on function public.cancel_my_appointment(uuid) from public, anon;
grant  execute on function public.cancel_my_appointment(uuid) to authenticated;
revoke execute on function public.reschedule_appointment_by_token(uuid, timestamptz) from public;
grant  execute on function public.reschedule_appointment_by_token(uuid, timestamptz) to anon, authenticated;
revoke execute on function public.get_day_availability(uuid, uuid, date, date) from public;
grant  execute on function public.get_day_availability(uuid, uuid, date, date) to anon, authenticated;
revoke execute on function public.owner_create_appointment(uuid, date, time, text, text, text) from public, anon;
grant  execute on function public.owner_create_appointment(uuid, date, time, text, text, text) to authenticated;
revoke execute on function public.delete_my_account() from public, anon;
grant  execute on function public.delete_my_account() to authenticated;
