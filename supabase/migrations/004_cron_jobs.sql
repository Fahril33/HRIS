-- =============================================================================
-- 004_cron_jobs.sql
-- Automated attendance synchronization (ESS -> attendances), daily alpha sweep,
-- no_clock_out sweep (including overnight shifts), and pg_cron schedules.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Sync approved ESS (annual_leave / paid_permit / unpaid_leave / sick) into
--    public.attendances automatically on approval (or direct approved insert).
-- -----------------------------------------------------------------------------
create or replace function public.sync_approved_ess_to_attendance()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status public.attendance_status;
  v_profile public.users_profile%rowtype;
  v_day date;
  v_shift_id uuid;
  v_prev_skip text;
begin
  if new.status <> 'approved' or new.type = 'overtime' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'approved' then
    return new;
  end if;

  v_status := case new.type
    when 'annual_leave' then 'leave'::public.attendance_status
    when 'paid_permit'  then 'permit'::public.attendance_status
    when 'unpaid_leave' then 'unpaid_leave'::public.attendance_status
    when 'sick'         then 'sick'::public.attendance_status
  end;

  select * into v_profile from public.users_profile where id = new.employee_id;

  v_prev_skip := current_setting('hris.skip_audit', true);
  perform set_config('hris.skip_audit', 'on', true);
  for v_day in
    select d::date
    from generate_series(new.start_date, new.end_date, interval '1 day') as d
    where public.is_working_day(new.employee_id, d::date)
  loop
    select r.shift_id into v_shift_id
    from public.resolve_employee_shift(new.employee_id, v_day) r
    where not r.is_off_day;

    insert into public.attendances (
      employee_id, region_id, work_location_id, shift_id, attendance_date,
      status, ess_request_id, notes
    ) values (
      new.employee_id, new.region_id, v_profile.work_location_id, v_shift_id, v_day,
      v_status, new.id, new.reason
    )
    on conflict (employee_id, attendance_date) do update set
      status = excluded.status,
      ess_request_id = excluded.ess_request_id,
      notes = coalesce(public.attendances.notes, excluded.notes)
    where public.attendances.clock_in_at is null;
  end loop;
  perform set_config('hris.skip_audit', coalesce(v_prev_skip, ''), true);

  return new;
end;
$$;

create trigger ess_requests_sync_attendance
  after insert or update of status on public.ess_requests
  for each row execute function public.sync_approved_ess_to_attendance();

-- -----------------------------------------------------------------------------
-- 2. Daily alpha sweep (idempotent, timezone-aware across WIB / WITA / WIT)
--    Evaluates each active region's local YESTERDAY (once local time >= 01:00
--    so late overnight shifts starting before midnight have already begun).
-- -----------------------------------------------------------------------------
create or replace function public.mark_daily_absences(p_reference timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_region record;
  v_local timestamp;
  v_target_date date;
  v_inserted integer := 0;
  v_rowcount integer;
  v_prev_skip text;
begin
  v_prev_skip := current_setting('hris.skip_audit', true);
  perform set_config('hris.skip_audit', 'on', true);

  for v_region in
    select id, timezone from public.regions where is_active
  loop
    v_local := p_reference at time zone v_region.timezone;
    -- Wait until at least 01:00 local time before closing out yesterday
    if v_local::time < time '01:00' then
      continue;
    end if;

    v_target_date := (v_local::date) - 1;

    insert into public.attendances (
      employee_id, region_id, work_location_id, shift_id, attendance_date, status, notes
    )
    select
      p.id,
      p.region_id,
      p.work_location_id,
      sh.shift_id,
      v_target_date,
      'alpha'::public.attendance_status,
      'Otomatis ditandai alpha oleh sistem'
    from public.users_profile p
    left join lateral public.resolve_employee_shift(p.id, v_target_date) sh on true
    where p.region_id = v_region.id
      and p.is_active
      and p.role = 'employee'
      and (p.contract_start is null or p.contract_start <= v_target_date)
      and (p.contract_end is null or p.contract_end >= v_target_date)
      and coalesce(sh.is_off_day, false) = false
      and public.is_working_day(p.id, v_target_date)
      and not exists (
        select 1 from public.ess_requests e
        where e.employee_id = p.id
          and e.status = 'approved'
          and e.type <> 'overtime'
          and v_target_date between e.start_date and e.end_date
      )
      and not exists (
        select 1 from public.attendances a
        where a.employee_id = p.id
          and a.attendance_date = v_target_date
      )
    on conflict (employee_id, attendance_date) do nothing;

    get diagnostics v_rowcount = row_count;
    v_inserted := v_inserted + v_rowcount;
  end loop;

  perform set_config('hris.skip_audit', coalesce(v_prev_skip, ''), true);
  return v_inserted;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Open-attendance no_clock_out sweep (supports overnight shifts + 4h grace)
-- -----------------------------------------------------------------------------
create or replace function public.mark_no_clock_out(p_reference timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  c_grace interval := interval '4 hours';
  v_updated integer := 0;
  v_prev_skip text;
begin
  v_prev_skip := current_setting('hris.skip_audit', true);
  perform set_config('hris.skip_audit', 'on', true);

  with overdue as (
    select a.id
    from public.attendances a
    join public.regions r on r.id = a.region_id
    left join public.shifts s on s.id = a.shift_id
    where a.clock_in_at is not null
      and a.clock_out_at is null
      and a.status not in ('no_clock_out', 'alpha', 'leave', 'sick', 'permit', 'unpaid_leave', 'holiday', 'off')
      and (p_reference at time zone r.timezone) > (
        case
          when s.id is not null then
            (a.attendance_date + s.end_time
              + case when s.is_overnight then interval '1 day' else interval '0' end)
            + c_grace
          else
            -- Fallback when employee has no shift assigned: end of attendance_date + 4h
            (a.attendance_date + time '23:59:59') + c_grace
        end
      )
  )
  update public.attendances a
  set status = 'no_clock_out'
  from overdue o
  where a.id = o.id;

  get diagnostics v_updated = row_count;
  perform set_config('hris.skip_audit', coalesce(v_prev_skip, ''), true);
  return v_updated;
end;
$$;

-- Restrict cron functions to service_role / postgres only
revoke all on function public.mark_daily_absences(timestamptz) from public, anon, authenticated;
grant execute on function public.mark_daily_absences(timestamptz) to service_role;

revoke all on function public.mark_no_clock_out(timestamptz) from public, anon, authenticated;
grant execute on function public.mark_no_clock_out(timestamptz) to service_role;

-- -----------------------------------------------------------------------------
-- 4. pg_cron schedules (gracefully skipped when pg_cron extension is unavailable,
--    e.g., plain Postgres CI containers; idempotent on re-run).
--    Hourly / 30-min cadence covers WIB (UTC+7), WITA (UTC+8), and WIT (UTC+9).
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;

    if exists (select 1 from cron.job where jobname = 'hris-mark-absences') then
      perform cron.unschedule('hris-mark-absences');
    end if;
    perform cron.schedule(
      'hris-mark-absences',
      '15 * * * *',
      $job$select public.mark_daily_absences();$job$
    );

    if exists (select 1 from cron.job where jobname = 'hris-no-clock-out') then
      perform cron.unschedule('hris-no-clock-out');
    end if;
    perform cron.schedule(
      'hris-no-clock-out',
      '*/30 * * * *',
      $job$select public.mark_no_clock_out();$job$
    );
  else
    raise notice 'pg_cron extension is not installed on this Postgres instance; skipping cron.schedule registration.';
  end if;
exception
  when others then
    raise notice 'Skipping pg_cron registration: %', sqlerrm;
end;
$$;
