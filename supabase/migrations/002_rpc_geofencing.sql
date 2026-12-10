-- =============================================================================
-- 002_rpc_geofencing.sql
-- Geofencing helpers, shift resolution and clock-in/clock-out RPCs.
-- All timestamps come from PostgreSQL now() and are converted to the region's
-- IANA timezone (AT TIME ZONE). Errors are raised with a stable code in MESSAGE
-- (see packages/shared/src/constants/app.ts → RPC_ERROR_CODES).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Haversine distance in meters (identical to packages/shared haversineMeters)
-- -----------------------------------------------------------------------------
create or replace function public.haversine_m(
  p_lat1 double precision,
  p_lng1 double precision,
  p_lat2 double precision,
  p_lng2 double precision
)
returns double precision
language sql
immutable
strict
parallel safe
as $$
  select 2 * 6371000 * asin(least(1, sqrt(
    power(sin(radians(p_lat2 - p_lat1) / 2), 2)
    + cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(radians(p_lng2 - p_lng1) / 2), 2)
  )));
$$;

-- -----------------------------------------------------------------------------
-- Context helpers
-- -----------------------------------------------------------------------------
-- True when running as a trusted backend role (service_role, postgres, cron),
-- i.e. not as an end-user PostgREST role. SECURITY INVOKER on purpose.
create or replace function public.is_privileged_context()
returns boolean
language sql
stable
as $$
  select current_user not in ('authenticated', 'anon');
$$;

-- True when the request carries no end-user identity and is not anon/authenticated
-- (service_role key, SQL editor, pg_cron). Safe inside SECURITY DEFINER functions.
create or replace function public.is_service_request()
returns boolean
language sql
stable
as $$
  select auth.uid() is null
     and coalesce(nullif(auth.role(), ''), 'service_role') not in ('anon', 'authenticated');
$$;

-- Local date of an instant for a region.
create or replace function public.get_region_local_date(p_region_id uuid, p_ts timestamptz default now())
returns date
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select (p_ts at time zone r.timezone)::date from public.regions r where r.id = p_region_id;
$$;

-- -----------------------------------------------------------------------------
-- Shift resolution: daily override (specific_date) > latest default (effective_date)
-- -----------------------------------------------------------------------------
create or replace function public.resolve_employee_shift(p_employee_id uuid, p_date date)
returns table (shift_id uuid, is_off_day boolean)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
begin
  return query
    select es.shift_id, es.is_off_day
    from public.employee_shifts es
    where es.employee_id = p_employee_id and es.specific_date = p_date;
  if found then
    return;
  end if;

  return query
    select es.shift_id, false
    from public.employee_shifts es
    join public.shifts s on s.id = es.shift_id and s.is_active
    where es.employee_id = p_employee_id and es.effective_date <= p_date
    order by es.effective_date desc
    limit 1;
end;
$$;

-- Working day = not overridden as off day, not a (national/regional) holiday,
-- and ISO weekday in regions.work_days. An explicit shift override always wins.
create or replace function public.is_working_day(p_employee_id uuid, p_date date)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_off boolean;
  v_region uuid;
  v_days smallint[];
begin
  select es.is_off_day into v_off
  from public.employee_shifts es
  where es.employee_id = p_employee_id and es.specific_date = p_date;
  if found then
    return not v_off;
  end if;

  select p.region_id, r.work_days into v_region, v_days
  from public.users_profile p
  join public.regions r on r.id = p.region_id
  where p.id = p_employee_id;
  if v_region is null then
    return false;
  end if;

  if exists (
    select 1 from public.holidays h
    where h.holiday_date = p_date and (h.region_id is null or h.region_id = v_region)
  ) then
    return false;
  end if;

  return extract(isodow from p_date)::smallint = any (v_days);
end;
$$;

create or replace function public.count_working_days(p_employee_id uuid, p_start date, p_end date)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select count(*)::integer
  from generate_series(p_start, p_end, interval '1 day') as d
  where public.is_working_day(p_employee_id, d::date);
$$;

-- -----------------------------------------------------------------------------
-- Server time (for watermark — never trust the device clock)
-- -----------------------------------------------------------------------------
create or replace function public.get_server_time(p_region_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := now();
  v_tz text;
begin
  select r.timezone into v_tz
  from public.regions r
  where r.id = coalesce(p_region_id, (select p.region_id from public.users_profile p where p.id = auth.uid()));
  v_tz := coalesce(v_tz, 'Asia/Jakarta');

  return jsonb_build_object(
    'server_time', v_now,
    'local_time', to_char(v_now at time zone v_tz, 'YYYY-MM-DD"T"HH24:MI:SS'),
    'local_date', (v_now at time zone v_tz)::date,
    'timezone', v_tz
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- NIK → login email (used by the backend Auth proxy with service_role only)
-- -----------------------------------------------------------------------------
create or replace function public.get_login_email(p_employee_code text)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.auth_email
  from public.users_profile p
  where p.employee_code = upper(btrim(p_employee_code)) and p.is_active;
$$;

-- -----------------------------------------------------------------------------
-- Shared validation for clock-in / clock-out
-- -----------------------------------------------------------------------------
create or replace function public._assert_clock_input(
  p_uid uuid,
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m double precision,
  p_photo_path text
)
returns void
language plpgsql
immutable
as $$
declare
  c_max_accuracy constant double precision := 100;
begin
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'INVALID_COORDINATES' using errcode = 'P0001';
  end if;
  if p_accuracy_m is null or p_accuracy_m < 0 or p_accuracy_m > c_max_accuracy then
    raise exception 'GPS_ACCURACY_TOO_LOW' using errcode = 'P0001',
      detail = json_build_object('accuracy_m', p_accuracy_m, 'max_accuracy_m', c_max_accuracy)::text;
  end if;
  if p_photo_path is null
     or p_photo_path not like p_uid::text || '/%'
     or position('..' in p_photo_path) > 0
     or p_photo_path !~ '\.(webp|jpe?g)$' then
    raise exception 'INVALID_PHOTO_PATH' using errcode = 'P0001';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- submit_clock_in
-- -----------------------------------------------------------------------------
create or replace function public.submit_clock_in(
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m double precision,
  p_photo_path text,
  p_notes text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.users_profile%rowtype;
  v_loc public.work_locations%rowtype;
  v_tz text;
  v_now timestamptz := now();
  v_local timestamp;
  v_date date;
  v_prev_shift public.shifts%rowtype;
  v_shift public.shifts%rowtype;
  v_shift_id uuid;
  v_distance double precision;
  v_outside boolean;
  v_late integer := 0;
  v_status public.attendance_status;
  v_existing public.attendances%rowtype;
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_id uuid;
  v_prev_skip text;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;

  select * into v_profile from public.users_profile where id = v_uid;
  if not found then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not v_profile.is_active then
    raise exception 'PROFILE_INACTIVE' using errcode = 'P0001';
  end if;
  if v_profile.work_location_id is null then
    raise exception 'NO_WORK_LOCATION' using errcode = 'P0001';
  end if;

  select * into v_loc from public.work_locations where id = v_profile.work_location_id;
  if not found or not v_loc.is_active then
    raise exception 'WORK_LOCATION_INACTIVE' using errcode = 'P0001';
  end if;

  perform public._assert_clock_input(v_uid, p_lat, p_lng, p_accuracy_m, p_photo_path);

  select r.timezone into v_tz from public.regions r where r.id = v_profile.region_id;
  v_local := v_now at time zone v_tz;
  v_date := v_local::date;

  -- Overnight carry-over: a (late) clock-in after midnight belongs to yesterday's
  -- overnight shift if that shift has not ended yet and has no clock-in.
  select s.* into v_prev_shift
  from public.resolve_employee_shift(v_uid, v_date - 1) r
  join public.shifts s on s.id = r.shift_id
  where not r.is_off_day;
  if found and v_prev_shift.is_overnight and v_local::time < v_prev_shift.end_time
     and not exists (
       select 1 from public.attendances a
       where a.employee_id = v_uid and a.attendance_date = v_date - 1 and a.clock_in_at is not null
     ) then
    v_date := v_date - 1;
  end if;

  select r.shift_id into v_shift_id
  from public.resolve_employee_shift(v_uid, v_date) r
  where not r.is_off_day;
  if v_shift_id is not null then
    select * into v_shift from public.shifts where id = v_shift_id;
  end if;

  if exists (
    select 1 from public.ess_requests e
    where e.employee_id = v_uid and e.status = 'approved' and e.type <> 'overtime'
      and v_date between e.start_date and e.end_date
  ) then
    raise exception 'ON_APPROVED_LEAVE' using errcode = 'P0001';
  end if;

  v_distance := public.haversine_m(p_lat, p_lng, v_loc.latitude::double precision, v_loc.longitude::double precision);
  v_outside := v_distance > v_loc.radius_meters;
  if v_outside and not v_profile.is_flexible_location then
    raise exception 'OUTSIDE_RADIUS' using errcode = 'P0001',
      detail = json_build_object('distance_m', round(v_distance::numeric, 2), 'radius_m', v_loc.radius_meters)::text;
  end if;
  if v_outside and v_notes is null then
    raise exception 'NOTES_REQUIRED_OUTSIDE_RADIUS' using errcode = 'P0001';
  end if;

  if v_shift_id is not null then
    v_late := greatest(
      0,
      floor(extract(epoch from (v_local - (v_date + v_shift.start_time))) / 60)::integer
        - v_shift.late_tolerance_minutes
    );
  end if;
  v_status := case when v_late > 0 then 'late' else 'present' end;

  select * into v_existing
  from public.attendances
  where employee_id = v_uid and attendance_date = v_date
  for update;

  if found then
    if v_existing.clock_in_at is not null then
      raise exception 'ALREADY_CLOCKED_IN' using errcode = 'P0001';
    end if;
    if v_existing.status in ('leave', 'sick', 'permit', 'unpaid_leave') then
      raise exception 'ON_APPROVED_LEAVE' using errcode = 'P0001';
    end if;
    -- Row pre-created by system (alpha / holiday / off) → convert into real attendance.
    v_prev_skip := current_setting('hris.skip_audit', true);
    perform set_config('hris.skip_audit', 'on', true);
    update public.attendances set
      work_location_id = v_loc.id,
      shift_id = v_shift_id,
      clock_in_at = v_now,
      clock_in_lat = p_lat,
      clock_in_lng = p_lng,
      clock_in_accuracy_m = p_accuracy_m,
      clock_in_distance_m = round(v_distance::numeric, 2),
      clock_in_photo_path = p_photo_path,
      late_minutes = v_late,
      early_leave_minutes = 0,
      status = v_status,
      is_outside_radius = v_outside,
      notes = v_notes
    where id = v_existing.id
    returning id into v_id;
    perform set_config('hris.skip_audit', coalesce(v_prev_skip, ''), true);
  else
    v_prev_skip := current_setting('hris.skip_audit', true);
    perform set_config('hris.skip_audit', 'on', true);
    begin
      insert into public.attendances (
        employee_id, region_id, work_location_id, shift_id, attendance_date,
        clock_in_at, clock_in_lat, clock_in_lng, clock_in_accuracy_m, clock_in_distance_m, clock_in_photo_path,
        late_minutes, status, is_outside_radius, notes
      ) values (
        v_uid, v_profile.region_id, v_loc.id, v_shift_id, v_date,
        v_now, p_lat, p_lng, p_accuracy_m, round(v_distance::numeric, 2), p_photo_path,
        v_late, v_status, v_outside, v_notes
      )
      returning id into v_id;
    exception when unique_violation then
      perform set_config('hris.skip_audit', coalesce(v_prev_skip, ''), true);
      raise exception 'ALREADY_CLOCKED_IN' using errcode = 'P0001';
    end;
    perform set_config('hris.skip_audit', coalesce(v_prev_skip, ''), true);
  end if;

  return jsonb_build_object(
    'attendance_id', v_id,
    'attendance_date', v_date,
    'server_time', v_now,
    'local_time', to_char(v_local, 'YYYY-MM-DD"T"HH24:MI:SS'),
    'timezone', v_tz,
    'status', v_status,
    'late_minutes', v_late,
    'early_leave_minutes', 0,
    'distance_m', round(v_distance::numeric, 2),
    'is_outside_radius', v_outside
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- submit_clock_out (supports overnight shifts: open attendance today or H-1)
-- -----------------------------------------------------------------------------
create or replace function public.submit_clock_out(
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m double precision,
  p_photo_path text,
  p_notes text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.users_profile%rowtype;
  v_loc public.work_locations%rowtype;
  v_att public.attendances%rowtype;
  v_shift public.shifts%rowtype;
  v_tz text;
  v_now timestamptz := now();
  v_local timestamp;
  v_today date;
  v_shift_end timestamp;
  v_distance double precision;
  v_outside boolean;
  v_early integer := 0;
  v_status public.attendance_status;
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_prev_skip text;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
  end if;

  select * into v_profile from public.users_profile where id = v_uid;
  if not found then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not v_profile.is_active then
    raise exception 'PROFILE_INACTIVE' using errcode = 'P0001';
  end if;

  perform public._assert_clock_input(v_uid, p_lat, p_lng, p_accuracy_m, p_photo_path);

  select r.timezone into v_tz from public.regions r where r.id = v_profile.region_id;
  v_local := v_now at time zone v_tz;
  v_today := v_local::date;

  select a.* into v_att
  from public.attendances a
  left join public.shifts s on s.id = a.shift_id
  where a.employee_id = v_uid
    and a.clock_in_at is not null
    and a.clock_out_at is null
    and a.status <> 'no_clock_out'
    and (
      a.attendance_date = v_today
      or (a.attendance_date = v_today - 1 and coalesce(s.is_overnight, false))
    )
  order by a.attendance_date desc
  limit 1
  for update of a;

  if not found then
    if exists (
      select 1 from public.attendances a
      where a.employee_id = v_uid and a.attendance_date = v_today and a.clock_out_at is not null
    ) then
      raise exception 'ALREADY_CLOCKED_OUT' using errcode = 'P0001';
    end if;
    raise exception 'NO_OPEN_ATTENDANCE' using errcode = 'P0001';
  end if;

  select * into v_loc
  from public.work_locations
  where id = coalesce(v_att.work_location_id, v_profile.work_location_id);
  if not found then
    raise exception 'NO_WORK_LOCATION' using errcode = 'P0001';
  end if;

  v_distance := public.haversine_m(p_lat, p_lng, v_loc.latitude::double precision, v_loc.longitude::double precision);
  v_outside := v_distance > v_loc.radius_meters;
  if v_outside and not v_profile.is_flexible_location then
    raise exception 'OUTSIDE_RADIUS' using errcode = 'P0001',
      detail = json_build_object('distance_m', round(v_distance::numeric, 2), 'radius_m', v_loc.radius_meters)::text;
  end if;
  if v_outside and v_notes is null then
    raise exception 'NOTES_REQUIRED_OUTSIDE_RADIUS' using errcode = 'P0001';
  end if;

  if v_att.shift_id is not null then
    select * into v_shift from public.shifts where id = v_att.shift_id;
    v_shift_end := v_att.attendance_date + v_shift.end_time
      + case when v_shift.is_overnight then interval '1 day' else interval '0' end;
    v_early := greatest(0, floor(extract(epoch from (v_shift_end - v_local)) / 60)::integer);
  end if;

  v_status := case
    when v_att.late_minutes > 0 and v_early > 0 then 'late_early_leave'
    when v_att.late_minutes > 0 then 'late'
    when v_early > 0 then 'early_leave'
    else 'present'
  end;

  v_prev_skip := current_setting('hris.skip_audit', true);
  perform set_config('hris.skip_audit', 'on', true);
  update public.attendances set
    clock_out_at = v_now,
    clock_out_lat = p_lat,
    clock_out_lng = p_lng,
    clock_out_accuracy_m = p_accuracy_m,
    clock_out_distance_m = round(v_distance::numeric, 2),
    clock_out_photo_path = p_photo_path,
    early_leave_minutes = v_early,
    status = v_status,
    is_outside_radius = v_att.is_outside_radius or v_outside,
    notes = case
      when v_notes is null then v_att.notes
      else concat_ws(' | ', v_att.notes, 'Pulang: ' || v_notes)
    end
  where id = v_att.id;
  perform set_config('hris.skip_audit', coalesce(v_prev_skip, ''), true);

  return jsonb_build_object(
    'attendance_id', v_att.id,
    'attendance_date', v_att.attendance_date,
    'server_time', v_now,
    'local_time', to_char(v_local, 'YYYY-MM-DD"T"HH24:MI:SS'),
    'timezone', v_tz,
    'status', v_status,
    'late_minutes', v_att.late_minutes,
    'early_leave_minutes', v_early,
    'distance_m', round(v_distance::numeric, 2),
    'is_outside_radius', v_att.is_outside_radius or v_outside
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Annual leave balance (quota − approved; pending shown separately)
-- -----------------------------------------------------------------------------
create or replace function public.get_leave_balance(
  p_employee_id uuid default null,
  p_year integer default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_emp uuid := coalesce(p_employee_id, auth.uid());
  v_year integer;
  v_target public.users_profile%rowtype;
  v_caller public.users_profile%rowtype;
  v_used integer;
  v_pending integer;
begin
  select * into v_target from public.users_profile where id = v_emp;
  if not found then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0001';
  end if;

  if v_uid is null then
    if not public.is_service_request() then
      raise exception 'NOT_AUTHENTICATED' using errcode = 'P0001';
    end if;
  elsif v_uid <> v_emp then
    select * into v_caller from public.users_profile where id = v_uid and is_active;
    if not found or not (
      v_caller.role = 'super_admin'
      or (v_caller.role = 'branch_admin' and v_caller.region_id = v_target.region_id)
    ) then
      raise exception 'FORBIDDEN_FIELD_UPDATE' using errcode = 'P0001';
    end if;
  end if;

  v_year := coalesce(
    p_year,
    extract(year from (now() at time zone coalesce(
      (select r.timezone from public.regions r where r.id = v_target.region_id), 'Asia/Jakarta')))::integer
  );

  select
    coalesce(sum(total_days) filter (where status = 'approved'), 0),
    coalesce(sum(total_days) filter (where status = 'pending'), 0)
  into v_used, v_pending
  from public.ess_requests
  where employee_id = v_emp
    and type = 'annual_leave'
    and status in ('approved', 'pending')
    and extract(year from start_date) = v_year;

  return jsonb_build_object(
    'year', v_year,
    'quota', v_target.annual_leave_quota,
    'used', v_used,
    'pending', v_pending,
    'remaining', v_target.annual_leave_quota - v_used
  );
end;
$$;
