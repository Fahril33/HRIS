-- =============================================================================
-- 003_rls_and_storage.sql
-- RBAC helper functions (SECURITY DEFINER, anti-recursion), Row Level Security
-- policies for all 13 tables, column/transition guards, audit trigger, and
-- Private Storage buckets + policies (UU PDP compliant).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Safe UUID parser (prevents cast errors in storage RLS expressions where
-- Postgres does not guarantee AND short-circuit order)
-- -----------------------------------------------------------------------------
create or replace function public.try_parse_uuid(p_text text)
returns uuid
language sql
immutable
parallel safe
as $$
  select case
    when p_text is not null
     and p_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then p_text::uuid
    else null
  end;
$$;

-- -----------------------------------------------------------------------------
-- RBAC helper functions (SECURITY DEFINER -> bypasses users_profile RLS to
-- prevent infinite recursion)
-- -----------------------------------------------------------------------------
create or replace function public.get_my_role()
returns public.user_role
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.role
  from public.users_profile p
  where p.id = auth.uid() and p.is_active;
$$;

create or replace function public.get_my_region_id()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.region_id
  from public.users_profile p
  where p.id = auth.uid() and p.is_active;
$$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.get_my_role() = 'super_admin', false);
$$;

create or replace function public.is_region_admin(p_region_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.users_profile p
    where p.id = auth.uid()
      and p.is_active
      and (
        p.role = 'super_admin'
        or (p.role = 'branch_admin' and p.region_id = p_region_id)
      )
  );
$$;

create or replace function public.get_user_region_id(p_user_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.region_id
  from public.users_profile p
  where p.id = p_user_id;
$$;

-- -----------------------------------------------------------------------------
-- Column & workflow guards (defense-in-depth alongside RLS)
-- -----------------------------------------------------------------------------

-- 1) Protect sensitive columns on users_profile from privilege escalation
create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role public.user_role;
  v_region uuid;
begin
  if public.is_service_request() then
    return new;
  end if;

  v_role := public.get_my_role();
  v_region := public.get_my_region_id();

  if v_role = 'super_admin' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if v_role = 'branch_admin' and new.region_id = v_region and new.role <> 'super_admin' then
      return new;
    end if;
    raise exception 'FORBIDDEN_FIELD_UPDATE' using errcode = 'P0001';
  end if;

  -- UPDATE
  if v_role = 'branch_admin' then
    if old.role = 'super_admin'
       or new.role = 'super_admin'
       or old.region_id is distinct from v_region
       or new.region_id is distinct from v_region
       or new.id is distinct from old.id
       or new.auth_email is distinct from old.auth_email then
      raise exception 'FORBIDDEN_FIELD_UPDATE' using errcode = 'P0001';
    end if;
    return new;
  end if;

  if v_role = 'employee' and old.id = auth.uid() then
    -- Employee may ONLY update their own phone number via direct table update
    if new.id is distinct from old.id
       or new.employee_code is distinct from old.employee_code
       or new.full_name is distinct from old.full_name
       or new.email is distinct from old.email
       or new.auth_email is distinct from old.auth_email
       or new.role is distinct from old.role
       or new.region_id is distinct from old.region_id
       or new.work_location_id is distinct from old.work_location_id
       or new.position is distinct from old.position
       or new.base_salary is distinct from old.base_salary
       or new.annual_leave_quota is distinct from old.annual_leave_quota
       or new.is_flexible_location is distinct from old.is_flexible_location
       or new.contract_start is distinct from old.contract_start
       or new.contract_end is distinct from old.contract_end
       or new.is_active is distinct from old.is_active then
      raise exception 'FORBIDDEN_FIELD_UPDATE' using errcode = 'P0001';
    end if;
    return new;
  end if;

  raise exception 'FORBIDDEN_FIELD_UPDATE' using errcode = 'P0001';
end;
$$;

create trigger users_profile_protect_columns
  before insert or update on public.users_profile
  for each row execute function public.protect_profile_columns();

-- 2) Enforce manual attendance correction notes & stamp corrected_by/corrected_at
create or replace function public.enforce_attendance_correction()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- System writes (submit_clock_in, submit_clock_out, ESS sync, cron) set hris.skip_audit = 'on'
  if coalesce(current_setting('hris.skip_audit', true), '') = 'on' then
    return new;
  end if;

  -- Direct service_role seed/system writes without corrected_by are allowed unless notes check needed
  if public.is_service_request() and new.corrected_by is null then
    return new;
  end if;

  if length(btrim(coalesce(new.notes, ''))) < 5 then
    raise exception 'CORRECTION_NOTE_REQUIRED'
      using errcode = 'P0001', detail = 'Catatan koreksi minimal 5 karakter.';
  end if;

  new.corrected_by := coalesce(auth.uid(), new.corrected_by);
  new.corrected_at := now();
  return new;
end;
$$;

create trigger attendances_enforce_correction
  before insert or update on public.attendances
  for each row execute function public.enforce_attendance_correction();

-- 3) ESS request computation, quota & overlap checks, and transition guard
create or replace function public.before_write_ess_request()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile public.users_profile%rowtype;
  v_role public.user_role;
  v_days integer;
  v_start_min integer;
  v_end_min integer;
  v_used integer;
  v_pending integer;
begin
  if tg_op = 'INSERT' then
    if not public.is_service_request() and not public.is_super_admin() then
      v_role := public.get_my_role();
      if v_role = 'employee' then
        new.employee_id := auth.uid();
        new.status := 'pending';
        new.reviewed_by := null;
        new.reviewed_at := null;
        new.review_notes := null;
      end if;
    end if;

    -- Lock employee profile row to serialize concurrent quota checks
    select * into v_profile
    from public.users_profile
    where id = new.employee_id
    for update;

    if not found then
      raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0001';
    end if;
    if not v_profile.is_active then
      raise exception 'PROFILE_INACTIVE' using errcode = 'P0001';
    end if;

    new.region_id := v_profile.region_id;

    if new.type = 'overtime' then
      v_start_min := extract(hour from new.start_time)::int * 60 + extract(minute from new.start_time)::int;
      v_end_min := extract(hour from new.end_time)::int * 60 + extract(minute from new.end_time)::int;
      if v_end_min <= v_start_min then
        v_end_min := v_end_min + 1440;
      end if;
      new.total_hours := round(((v_end_min - v_start_min)::numeric / 60.0), 2);
      new.total_days := 0;
    else
      v_days := public.count_working_days(new.employee_id, new.start_date, new.end_date);
      if v_days <= 0 then
        raise exception 'NO_WORKING_DAYS' using errcode = 'P0001';
      end if;
      new.total_days := v_days;
      new.total_hours := null;

      if exists (
        select 1
        from public.ess_requests e
        where e.employee_id = new.employee_id
          and e.type <> 'overtime'
          and e.status in ('pending', 'approved')
          and daterange(e.start_date, e.end_date, '[]') && daterange(new.start_date, new.end_date, '[]')
      ) then
        raise exception 'OVERLAPPING_REQUEST' using errcode = 'P0001';
      end if;

      if new.type = 'annual_leave' and new.status in ('pending', 'approved') then
        select
          coalesce(sum(total_days) filter (where status = 'approved'), 0),
          coalesce(sum(total_days) filter (where status = 'pending'), 0)
        into v_used, v_pending
        from public.ess_requests
        where employee_id = new.employee_id
          and type = 'annual_leave'
          and status in ('approved', 'pending')
          and extract(year from start_date) = extract(year from new.start_date);

        if (v_used + v_pending + v_days) > v_profile.annual_leave_quota then
          raise exception 'LEAVE_QUOTA_EXCEEDED' using errcode = 'P0001',
            detail = json_build_object(
              'quota', v_profile.annual_leave_quota,
              'used', v_used,
              'pending', v_pending,
              'requested', v_days
            )::text;
        end if;
      end if;
    end if;

    if new.status in ('approved', 'rejected') and new.reviewed_at is null then
      new.reviewed_at := now();
      new.reviewed_by := coalesce(new.reviewed_by, auth.uid());
    end if;

    return new;
  end if;

  -- UPDATE
  if old.status <> 'pending' then
    raise exception 'INVALID_STATUS_TRANSITION'
      using errcode = 'P0001', detail = 'Pengajuan yang sudah diproses tidak dapat diubah.';
  end if;

  -- Immutable request fields after creation
  if new.employee_id is distinct from old.employee_id
     or new.region_id is distinct from old.region_id
     or new.type is distinct from old.type
     or new.start_date is distinct from old.start_date
     or new.end_date is distinct from old.end_date
     or new.start_time is distinct from old.start_time
     or new.end_time is distinct from old.end_time
     or new.total_days is distinct from old.total_days
     or new.total_hours is distinct from old.total_hours then
    raise exception 'FORBIDDEN_FIELD_UPDATE' using errcode = 'P0001';
  end if;

  if not public.is_service_request() and not public.is_region_admin(old.region_id) then
    -- Employee can only cancel their own pending request
    if old.employee_id = auth.uid() and new.status = 'cancelled' then
      new.reviewed_by := null;
      new.reviewed_at := null;
      return new;
    end if;
    raise exception 'INVALID_STATUS_TRANSITION' using errcode = 'P0001';
  end if;

  if new.status in ('approved', 'rejected') then
    if new.status = 'approved' and new.type = 'annual_leave' then
      select * into v_profile from public.users_profile where id = new.employee_id for update;
      select coalesce(sum(total_days), 0) into v_used
      from public.ess_requests
      where employee_id = new.employee_id
        and id <> new.id
        and type = 'annual_leave'
        and status = 'approved'
        and extract(year from start_date) = extract(year from new.start_date);

      if (v_used + coalesce(new.total_days, 0)) > v_profile.annual_leave_quota then
        raise exception 'LEAVE_QUOTA_EXCEEDED' using errcode = 'P0001';
      end if;
    end if;

    new.reviewed_by := coalesce(new.reviewed_by, auth.uid());
    new.reviewed_at := coalesce(new.reviewed_at, now());
  end if;

  return new;
end;
$$;

create trigger ess_requests_before_write
  before insert or update on public.ess_requests
  for each row execute function public.before_write_ess_request();

-- 4) Monthly deductions finalization lock (only super_admin / service_role can finalize)
create or replace function public.protect_monthly_deductions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'finalized' then
      raise exception 'PERIOD_FINALIZED' using errcode = 'P0001';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' and old.status = 'finalized' then
    raise exception 'PERIOD_FINALIZED' using errcode = 'P0001';
  end if;

  if new.status = 'finalized' and (tg_op = 'INSERT' or old.status <> 'finalized') then
    if not public.is_service_request() and not public.is_super_admin() then
      raise exception 'FORBIDDEN_FIELD_UPDATE'
        using errcode = 'P0001', detail = 'Hanya Super Admin yang dapat mengunci periode potongan.';
    end if;
    new.finalized_by := coalesce(new.finalized_by, auth.uid());
    new.finalized_at := coalesce(new.finalized_at, now());
  end if;

  return new;
end;
$$;

create trigger monthly_deductions_protect
  before insert or update or delete on public.monthly_deductions
  for each row execute function public.protect_monthly_deductions();

-- 5) Applicants public insert guard (auto-populate region_id & enforce open job_posting)
create or replace function public.before_insert_applicant()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_posting public.job_postings%rowtype;
  v_today date;
begin
  select * into v_posting from public.job_postings where id = new.job_posting_id;
  if not found or v_posting.status <> 'open' then
    raise exception 'JOB_POSTING_NOT_OPEN' using errcode = 'P0001';
  end if;

  v_today := public.get_region_local_date(v_posting.region_id, now());
  if v_posting.closes_at is not null and v_today > v_posting.closes_at then
    raise exception 'JOB_POSTING_NOT_OPEN' using errcode = 'P0001';
  end if;

  new.region_id := v_posting.region_id;
  if new.email is not null then
    new.email := nullif(lower(btrim(new.email)), '');
  end if;

  if not public.is_service_request() and not public.is_region_admin(v_posting.region_id) then
    new.stage := 'applied';
    new.notes := null;
    new.converted_employee_id := null;
  end if;

  return new;
end;
$$;

create trigger applicants_before_insert
  before insert on public.applicants
  for each row execute function public.before_insert_applicant();

-- -----------------------------------------------------------------------------
-- Generic audit trigger
-- -----------------------------------------------------------------------------
create or replace function public.audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else null end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else null end;
  v_row jsonb := coalesce(v_new, v_old);
  v_action text := tg_op;
  v_actor uuid := auth.uid();
  v_region uuid;
  v_record_id text;
begin
  if coalesce(current_setting('hris.skip_audit', true), '') = 'on' then
    return coalesce(new, old);
  end if;

  v_record_id := v_row ->> 'id';
  v_region := public.try_parse_uuid(v_row ->> 'region_id');

  if tg_table_name = 'attendances' and (v_new ->> 'corrected_by') is not null then
    v_action := 'CORRECTION';
    v_actor := coalesce(v_actor, public.try_parse_uuid(v_new ->> 'corrected_by'));
  elsif tg_table_name = 'monthly_deductions'
        and tg_op = 'UPDATE'
        and (v_old ->> 'status') = 'draft'
        and (v_new ->> 'status') = 'finalized' then
    v_action := 'FINALIZE';
    v_actor := coalesce(v_actor, public.try_parse_uuid(v_new ->> 'finalized_by'));
  end if;

  insert into public.audit_logs (actor_id, region_id, action, table_name, record_id, old_data, new_data)
  values (v_actor, v_region, v_action, tg_table_name, v_record_id, v_old, v_new);

  return coalesce(new, old);
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'work_locations', 'users_profile', 'attendances',
    'ess_requests', 'deduction_rules', 'monthly_deductions'
  ]
  loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_trigger()',
      t || '_audit_trigger', t
    );
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Enable Row Level Security on ALL 13 tables
-- -----------------------------------------------------------------------------
alter table public.regions enable row level security;
alter table public.work_locations enable row level security;
alter table public.users_profile enable row level security;
alter table public.holidays enable row level security;
alter table public.shifts enable row level security;
alter table public.employee_shifts enable row level security;
alter table public.attendances enable row level security;
alter table public.ess_requests enable row level security;
alter table public.deduction_rules enable row level security;
alter table public.monthly_deductions enable row level security;
alter table public.job_postings enable row level security;
alter table public.applicants enable row level security;
alter table public.audit_logs enable row level security;

-- 1. regions
create policy regions_super_admin_all on public.regions
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

create policy regions_member_select on public.regions
  for select to authenticated
  using (id = public.get_my_region_id());

create policy regions_public_open_jobs_select on public.regions
  for select to anon
  using (
    is_active and exists (
      select 1 from public.job_postings jp
      where jp.region_id = regions.id and jp.status = 'open'
    )
  );

-- 2. work_locations
create policy work_locations_super_admin_all on public.work_locations
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

create policy work_locations_branch_admin_all on public.work_locations
  for all to authenticated
  using (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id())
  with check (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id());

create policy work_locations_employee_select on public.work_locations
  for select to authenticated
  using (
    id = (select p.work_location_id from public.users_profile p where p.id = auth.uid())
  );

-- 3. users_profile
create policy users_profile_super_admin_all on public.users_profile
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

create policy users_profile_branch_admin_all on public.users_profile
  for all to authenticated
  using (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id())
  with check (
    public.get_my_role() = 'branch_admin'
    and region_id = public.get_my_region_id()
    and role <> 'super_admin'
  );

create policy users_profile_employee_select_self on public.users_profile
  for select to authenticated
  using (id = auth.uid());

create policy users_profile_employee_update_self on public.users_profile
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- 4. holidays (NULL = national)
create policy holidays_super_admin_all on public.holidays
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

create policy holidays_branch_admin_manage_region on public.holidays
  for all to authenticated
  using (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id())
  with check (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id());

create policy holidays_member_select on public.holidays
  for select to authenticated
  using (region_id is null or region_id = public.get_my_region_id());

-- 5. shifts
create policy shifts_super_admin_all on public.shifts
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

create policy shifts_branch_admin_all on public.shifts
  for all to authenticated
  using (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id())
  with check (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id());

create policy shifts_employee_select on public.shifts
  for select to authenticated
  using (region_id = public.get_my_region_id());

-- 6. employee_shifts
create policy employee_shifts_super_admin_all on public.employee_shifts
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

create policy employee_shifts_branch_admin_all on public.employee_shifts
  for all to authenticated
  using (
    public.get_my_role() = 'branch_admin'
    and public.get_user_region_id(employee_id) = public.get_my_region_id()
  )
  with check (
    public.get_my_role() = 'branch_admin'
    and public.get_user_region_id(employee_id) = public.get_my_region_id()
  );

create policy employee_shifts_employee_select on public.employee_shifts
  for select to authenticated
  using (employee_id = auth.uid());

-- 7. attendances (employees write ONLY via submit_clock_in / submit_clock_out RPCs)
create policy attendances_super_admin_all on public.attendances
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

create policy attendances_branch_admin_select on public.attendances
  for select to authenticated
  using (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id());

create policy attendances_branch_admin_insert on public.attendances
  for insert to authenticated
  with check (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id());

create policy attendances_branch_admin_update on public.attendances
  for update to authenticated
  using (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id())
  with check (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id());

create policy attendances_employee_select on public.attendances
  for select to authenticated
  using (employee_id = auth.uid());

-- 8. ess_requests
create policy ess_requests_super_admin_all on public.ess_requests
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

create policy ess_requests_branch_admin_select on public.ess_requests
  for select to authenticated
  using (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id());

create policy ess_requests_branch_admin_update on public.ess_requests
  for update to authenticated
  using (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id())
  with check (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id());

create policy ess_requests_employee_select on public.ess_requests
  for select to authenticated
  using (employee_id = auth.uid());

create policy ess_requests_employee_insert on public.ess_requests
  for insert to authenticated
  with check (employee_id = auth.uid());

create policy ess_requests_employee_cancel on public.ess_requests
  for update to authenticated
  using (employee_id = auth.uid() and status = 'pending')
  with check (employee_id = auth.uid() and status = 'cancelled');

-- 9. deduction_rules
create policy deduction_rules_super_admin_all on public.deduction_rules
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

create policy deduction_rules_member_select on public.deduction_rules
  for select to authenticated
  using (region_id is null or region_id = public.get_my_region_id());

-- 10. monthly_deductions
create policy monthly_deductions_super_admin_all on public.monthly_deductions
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

create policy monthly_deductions_branch_admin_select on public.monthly_deductions
  for select to authenticated
  using (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id());

create policy monthly_deductions_branch_admin_insert on public.monthly_deductions
  for insert to authenticated
  with check (
    public.get_my_role() = 'branch_admin'
    and region_id = public.get_my_region_id()
    and status = 'draft'
  );

create policy monthly_deductions_branch_admin_update on public.monthly_deductions
  for update to authenticated
  using (
    public.get_my_role() = 'branch_admin'
    and region_id = public.get_my_region_id()
    and status = 'draft'
  )
  with check (
    public.get_my_role() = 'branch_admin'
    and region_id = public.get_my_region_id()
    and status = 'draft'
  );

create policy monthly_deductions_employee_select on public.monthly_deductions
  for select to authenticated
  using (employee_id = auth.uid() and status = 'finalized');

-- 11. job_postings
create policy job_postings_super_admin_all on public.job_postings
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

create policy job_postings_branch_admin_all on public.job_postings
  for all to authenticated
  using (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id())
  with check (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id());

create policy job_postings_public_open_select on public.job_postings
  for select to anon, authenticated
  using (status = 'open');

-- 12. applicants (anon may ONLY INSERT; no anon SELECT)
create policy applicants_super_admin_all on public.applicants
  for all to authenticated
  using (public.is_super_admin())
  with check (public.is_super_admin());

create policy applicants_branch_admin_all on public.applicants
  for all to authenticated
  using (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id())
  with check (public.get_my_role() = 'branch_admin' and region_id = public.get_my_region_id());

create policy applicants_public_insert on public.applicants
  for insert to anon, authenticated
  with check (cv_path ~ '^public/[A-Za-z0-9_.-]+$');

-- 13. audit_logs (super_admin read-only)
create policy audit_logs_super_admin_select on public.audit_logs
  for select to authenticated
  using (public.is_super_admin());

-- -----------------------------------------------------------------------------
-- Table & Function privileges for Supabase PostgREST roles
-- -----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated, service_role;

revoke all on all tables in schema public from anon;
grant select on public.regions, public.job_postings to anon;
grant insert on public.applicants to anon;

grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Lock down sensitive SECURITY DEFINER RPCs from anon/authenticated enumeration
revoke all on function public.get_login_email(text) from public, anon, authenticated;
grant execute on function public.get_login_email(text) to service_role;

revoke all on function public._assert_clock_input(uuid, double precision, double precision, double precision, text) from public, anon;
grant execute on function public._assert_clock_input(uuid, double precision, double precision, double precision, text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Private Storage Buckets & Object Policies (UU PDP compliant)
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('attendance-photos', 'attendance-photos', false, 122880, array['image/webp', 'image/jpeg']),
  ('ess-attachments',   'ess-attachments',   false, 2097152, array['application/pdf', 'image/jpeg', 'image/png']),
  ('recruitment-cvs',   'recruitment-cvs',   false, 2097152, array['application/pdf', 'image/jpeg'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

do $$
begin
  execute 'alter table storage.objects enable row level security';
exception
  when insufficient_privilege then
    raise notice 'storage.objects RLS already managed by storage admin';
end;
$$;

-- Drop before create so re-running migration is idempotent
drop policy if exists storage_attendance_photos_insert on storage.objects;
drop policy if exists storage_attendance_photos_select on storage.objects;
drop policy if exists storage_ess_attachments_insert on storage.objects;
drop policy if exists storage_ess_attachments_select on storage.objects;
drop policy if exists storage_recruitment_cvs_public_insert on storage.objects;
drop policy if exists storage_recruitment_cvs_admin_select on storage.objects;

-- attendance-photos: employee uploads & reads own <uid>/...; region admin & super_admin read
create policy storage_attendance_photos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'attendance-photos'
    and public.try_parse_uuid((storage.foldername(name))[1]) = auth.uid()
  );

create policy storage_attendance_photos_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'attendance-photos'
    and (
      public.try_parse_uuid((storage.foldername(name))[1]) = auth.uid()
      or public.is_super_admin()
      or (
        public.get_my_role() = 'branch_admin'
        and public.get_user_region_id(public.try_parse_uuid((storage.foldername(name))[1])) = public.get_my_region_id()
      )
    )
  );

-- ess-attachments: employee uploads & reads own <uid>/...; region admin & super_admin read
create policy storage_ess_attachments_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'ess-attachments'
    and public.try_parse_uuid((storage.foldername(name))[1]) = auth.uid()
  );

create policy storage_ess_attachments_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'ess-attachments'
    and (
      public.try_parse_uuid((storage.foldername(name))[1]) = auth.uid()
      or public.is_super_admin()
      or (
        public.get_my_role() = 'branch_admin'
        and public.get_user_region_id(public.try_parse_uuid((storage.foldername(name))[1])) = public.get_my_region_id()
      )
    )
  );

-- recruitment-cvs: anon/authenticated may ONLY INSERT into public/...; admins read via Signed URL
create policy storage_recruitment_cvs_public_insert on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'recruitment-cvs'
    and (storage.foldername(name))[1] = 'public'
    and array_length(storage.foldername(name), 1) = 1
  );

create policy storage_recruitment_cvs_admin_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'recruitment-cvs'
    and public.get_my_role() in ('super_admin', 'branch_admin')
  );
