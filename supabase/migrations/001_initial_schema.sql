-- =============================================================================
-- 001_initial_schema.sql
-- HRIS Outsourcing Multi-Wilayah — core schema (13 tables)
-- Target: Supabase PostgreSQL 15+
-- =============================================================================

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pgcrypto') then
    create extension if not exists pgcrypto;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Enum types (keep in sync with packages/shared/src/constants/*.ts)
-- -----------------------------------------------------------------------------
create type public.user_role as enum ('super_admin', 'branch_admin', 'employee');

create type public.attendance_status as enum (
  'present', 'late', 'early_leave', 'late_early_leave', 'alpha', 'no_clock_out',
  'leave', 'sick', 'permit', 'unpaid_leave', 'holiday', 'off'
);

create type public.ess_type as enum ('annual_leave', 'paid_permit', 'unpaid_leave', 'sick', 'overtime');
create type public.ess_status as enum ('pending', 'approved', 'rejected', 'cancelled');

create type public.deduction_category as enum ('alpha', 'late', 'early_leave', 'no_clock_out', 'unpaid_leave');
create type public.deduction_calc_type as enum ('fixed_amount', 'per_minute', 'percentage_daily');
create type public.deduction_status as enum ('draft', 'finalized');

create type public.job_posting_status as enum ('draft', 'open', 'closed');
create type public.applicant_stage as enum ('applied', 'screening', 'interview', 'accepted', 'rejected');

-- -----------------------------------------------------------------------------
-- Generic updated_at trigger
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. regions
-- -----------------------------------------------------------------------------
create table public.regions (
  id          uuid primary key default gen_random_uuid(),
  code        text not null,
  name        text not null,
  timezone    text not null default 'Asia/Jakarta',
  work_days   smallint[] not null default '{1,2,3,4,5,6}',
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint regions_code_key unique (code),
  constraint regions_code_format check (code ~ '^[A-Z0-9_-]{2,16}$'),
  constraint regions_name_not_blank check (length(btrim(name)) > 0),
  constraint regions_timezone_check check (timezone in ('Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura')),
  constraint regions_work_days_check check (
    cardinality(work_days) between 1 and 7 and work_days <@ '{1,2,3,4,5,6,7}'::smallint[]
  )
);
comment on table public.regions is 'Wilayah operasional (13+), masing-masing dengan zona waktu IANA.';
comment on column public.regions.work_days is 'ISO weekday hari kerja default (1=Senin .. 7=Minggu).';

create index regions_is_active_idx on public.regions (is_active);

-- -----------------------------------------------------------------------------
-- 2. work_locations (site / titik penempatan klien)
-- -----------------------------------------------------------------------------
create table public.work_locations (
  id             uuid primary key default gen_random_uuid(),
  region_id      uuid not null references public.regions (id) on delete restrict,
  name           text not null,
  address        text,
  latitude       numeric(9, 6) not null,
  longitude      numeric(9, 6) not null,
  radius_meters  integer not null default 100,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint work_locations_region_name_key unique (region_id, name),
  constraint work_locations_lat_check check (latitude between -90 and 90),
  constraint work_locations_lng_check check (longitude between -180 and 180),
  constraint work_locations_radius_check check (radius_meters between 10 and 5000),
  constraint work_locations_name_not_blank check (length(btrim(name)) > 0)
);
create index work_locations_region_active_idx on public.work_locations (region_id, is_active);

-- -----------------------------------------------------------------------------
-- 3. users_profile (1:1 with auth.users)
-- -----------------------------------------------------------------------------
create table public.users_profile (
  id                    uuid primary key references auth.users (id) on delete cascade,
  employee_code         text not null,
  full_name             text not null,
  email                 text,
  auth_email            text not null,
  phone                 text,
  role                  public.user_role not null default 'employee',
  region_id             uuid references public.regions (id) on delete restrict,
  work_location_id      uuid references public.work_locations (id) on delete set null,
  position              text,
  base_salary           numeric(12, 2),
  annual_leave_quota    integer not null default 12,
  is_flexible_location  boolean not null default false,
  contract_start        date,
  contract_end          date,
  is_active             boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint users_profile_employee_code_key unique (employee_code),
  constraint users_profile_auth_email_key unique (auth_email),
  constraint users_profile_employee_code_format check (employee_code ~ '^[A-Z0-9._-]{3,32}$'),
  constraint users_profile_full_name_not_blank check (length(btrim(full_name)) > 0),
  constraint users_profile_base_salary_check check (base_salary is null or base_salary >= 0),
  constraint users_profile_leave_quota_check check (annual_leave_quota between 0 and 60),
  constraint users_profile_contract_check check (
    contract_start is null or contract_end is null or contract_end >= contract_start
  ),
  constraint users_profile_region_required check (role = 'super_admin' or region_id is not null)
);
comment on column public.users_profile.employee_code is 'NIK karyawan (unik, uppercase). Bisa dipakai untuk login.';
comment on column public.users_profile.auth_email is 'Email login di auth.users (asli atau sintetis <nik>@domain).';

create unique index users_profile_email_key on public.users_profile (lower(email)) where email is not null;
create index users_profile_region_active_idx on public.users_profile (region_id, is_active);
create index users_profile_region_role_idx on public.users_profile (region_id, role);
create index users_profile_work_location_idx on public.users_profile (work_location_id);
create index users_profile_contract_end_idx on public.users_profile (contract_end) where is_active and contract_end is not null;
create index users_profile_full_name_idx on public.users_profile (lower(full_name));

-- -----------------------------------------------------------------------------
-- 4. holidays (region_id NULL = libur nasional)
-- -----------------------------------------------------------------------------
create table public.holidays (
  id            uuid primary key default gen_random_uuid(),
  region_id     uuid references public.regions (id) on delete cascade,
  holiday_date  date not null,
  name          text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint holidays_region_date_key unique nulls not distinct (region_id, holiday_date),
  constraint holidays_name_not_blank check (length(btrim(name)) > 0)
);
create index holidays_date_idx on public.holidays (holiday_date, region_id);

-- -----------------------------------------------------------------------------
-- 5. shifts
-- -----------------------------------------------------------------------------
create table public.shifts (
  id                      uuid primary key default gen_random_uuid(),
  region_id               uuid not null references public.regions (id) on delete cascade,
  name                    text not null,
  start_time              time not null,
  end_time                time not null,
  late_tolerance_minutes  integer not null default 15,
  is_overnight            boolean not null default false,
  is_active               boolean not null default true,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint shifts_region_name_key unique (region_id, name),
  constraint shifts_tolerance_check check (late_tolerance_minutes between 0 and 240),
  constraint shifts_overnight_check check (
    (is_overnight and end_time < start_time) or (not is_overnight and end_time > start_time)
  )
);
create index shifts_region_active_idx on public.shifts (region_id, is_active);

-- -----------------------------------------------------------------------------
-- 6. employee_shifts (default assignment via effective_date, override via specific_date)
-- -----------------------------------------------------------------------------
create table public.employee_shifts (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references public.users_profile (id) on delete cascade,
  shift_id        uuid references public.shifts (id) on delete restrict,
  effective_date  date,
  specific_date   date,
  is_off_day      boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint employee_shifts_one_date check ((effective_date is null) <> (specific_date is null)),
  constraint employee_shifts_default_has_shift check (
    specific_date is not null or (shift_id is not null and not is_off_day)
  ),
  constraint employee_shifts_override_valid check (is_off_day or shift_id is not null)
);
create unique index employee_shifts_override_key
  on public.employee_shifts (employee_id, specific_date) where specific_date is not null;
create unique index employee_shifts_default_key
  on public.employee_shifts (employee_id, effective_date) where effective_date is not null;
create index employee_shifts_shift_idx on public.employee_shifts (shift_id);

-- -----------------------------------------------------------------------------
-- 7. ess_requests (created before attendances because attendances references it)
-- -----------------------------------------------------------------------------
create table public.ess_requests (
  id               uuid primary key default gen_random_uuid(),
  employee_id      uuid not null references public.users_profile (id) on delete cascade,
  region_id        uuid not null references public.regions (id) on delete restrict,
  type             public.ess_type not null,
  start_date       date not null,
  end_date         date not null,
  start_time       time,
  end_time         time,
  total_days       integer,
  total_hours      numeric(5, 2),
  reason           text not null,
  attachment_path  text,
  status           public.ess_status not null default 'pending',
  reviewed_by      uuid references public.users_profile (id) on delete set null,
  reviewed_at      timestamptz,
  review_notes     text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint ess_requests_date_range check (end_date >= start_date),
  constraint ess_requests_reason_not_blank check (length(btrim(reason)) > 0),
  constraint ess_requests_overtime_times check (
    type <> 'overtime' or (start_time is not null and end_time is not null and start_date = end_date)
  ),
  constraint ess_requests_total_hours_check check (total_hours is null or total_hours between 0 and 24),
  constraint ess_requests_total_days_check check (total_days is null or total_days >= 0),
  constraint ess_requests_review_consistency check (
    status in ('pending', 'cancelled') or reviewed_at is not null
  )
);
create index ess_requests_region_status_idx on public.ess_requests (region_id, status, start_date);
create index ess_requests_employee_idx on public.ess_requests (employee_id, start_date desc);
create index ess_requests_employee_range_idx on public.ess_requests (employee_id, status, start_date, end_date);

-- -----------------------------------------------------------------------------
-- 8. attendances
-- -----------------------------------------------------------------------------
create table public.attendances (
  id                    uuid primary key default gen_random_uuid(),
  employee_id           uuid not null references public.users_profile (id) on delete cascade,
  region_id             uuid not null references public.regions (id) on delete restrict,
  work_location_id      uuid references public.work_locations (id) on delete set null,
  shift_id              uuid references public.shifts (id) on delete set null,
  attendance_date       date not null,

  clock_in_at           timestamptz,
  clock_in_lat          numeric(9, 6),
  clock_in_lng          numeric(9, 6),
  clock_in_accuracy_m   numeric(8, 2),
  clock_in_distance_m   numeric(10, 2),
  clock_in_photo_path   text,

  clock_out_at          timestamptz,
  clock_out_lat         numeric(9, 6),
  clock_out_lng         numeric(9, 6),
  clock_out_accuracy_m  numeric(8, 2),
  clock_out_distance_m  numeric(10, 2),
  clock_out_photo_path  text,

  late_minutes          integer not null default 0,
  early_leave_minutes   integer not null default 0,
  status                public.attendance_status not null default 'present',
  is_outside_radius     boolean not null default false,
  notes                 text,
  ess_request_id        uuid references public.ess_requests (id) on delete set null,
  corrected_by          uuid references public.users_profile (id) on delete set null,
  corrected_at          timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint attendances_employee_date_key unique (employee_id, attendance_date),
  constraint attendances_clock_order check (
    clock_out_at is null or clock_in_at is null or clock_out_at >= clock_in_at
  ),
  constraint attendances_late_check check (late_minutes >= 0),
  constraint attendances_early_check check (early_leave_minutes >= 0)
);
create index attendances_region_date_idx on public.attendances (region_id, attendance_date);
create index attendances_location_date_idx on public.attendances (work_location_id, attendance_date);
create index attendances_employee_date_idx on public.attendances (employee_id, attendance_date desc);
create index attendances_region_date_status_idx on public.attendances (region_id, attendance_date, status);
create index attendances_open_idx on public.attendances (attendance_date)
  where clock_in_at is not null and clock_out_at is null;

-- -----------------------------------------------------------------------------
-- 9. deduction_rules (region_id NULL = global, non-NULL = override wilayah)
-- -----------------------------------------------------------------------------
create table public.deduction_rules (
  id             uuid primary key default gen_random_uuid(),
  region_id      uuid references public.regions (id) on delete cascade,
  rule_name      text not null,
  category       public.deduction_category not null,
  calc_type      public.deduction_calc_type not null,
  amount         numeric(12, 2) not null,
  min_threshold  integer,
  max_threshold  integer,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint deduction_rules_amount_check check (amount >= 0),
  constraint deduction_rules_percentage_check check (calc_type <> 'percentage_daily' or amount <= 100),
  constraint deduction_rules_threshold_check check (
    (min_threshold is null or min_threshold >= 0)
    and (max_threshold is null or max_threshold >= 0)
    and (min_threshold is null or max_threshold is null or max_threshold >= min_threshold)
  ),
  constraint deduction_rules_name_not_blank check (length(btrim(rule_name)) > 0)
);
create index deduction_rules_lookup_idx on public.deduction_rules (category, region_id, is_active);

-- -----------------------------------------------------------------------------
-- 10. monthly_deductions
-- -----------------------------------------------------------------------------
create table public.monthly_deductions (
  id                         uuid primary key default gen_random_uuid(),
  employee_id                uuid not null references public.users_profile (id) on delete cascade,
  region_id                  uuid not null references public.regions (id) on delete restrict,
  period_month               smallint not null,
  period_year                smallint not null,
  working_days_basis         integer not null default 0,
  total_alpha                integer not null default 0,
  total_late_minutes         integer not null default 0,
  total_early_leave_minutes  integer not null default 0,
  total_no_clock_out         integer not null default 0,
  total_unpaid_leave         integer not null default 0,
  total_deduction_amount     numeric(12, 2) not null default 0,
  breakdown_json             jsonb not null default '{}'::jsonb,
  manual_adjustment          numeric(12, 2) not null default 0,
  adjustment_note            text,
  status                     public.deduction_status not null default 'draft',
  finalized_by               uuid references public.users_profile (id) on delete set null,
  finalized_at               timestamptz,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  constraint monthly_deductions_employee_period_key unique (employee_id, period_month, period_year),
  constraint monthly_deductions_month_check check (period_month between 1 and 12),
  constraint monthly_deductions_year_check check (period_year between 2020 and 2100),
  constraint monthly_deductions_totals_check check (
    working_days_basis >= 0 and total_alpha >= 0 and total_late_minutes >= 0
    and total_early_leave_minutes >= 0 and total_no_clock_out >= 0 and total_unpaid_leave >= 0
    and total_deduction_amount >= 0
  ),
  constraint monthly_deductions_finalized_check check (status <> 'finalized' or finalized_at is not null),
  constraint monthly_deductions_adjustment_note check (
    manual_adjustment = 0 or length(btrim(coalesce(adjustment_note, ''))) > 0
  )
);
create index monthly_deductions_region_period_idx
  on public.monthly_deductions (region_id, period_year, period_month, status);

-- -----------------------------------------------------------------------------
-- 11. job_postings
-- -----------------------------------------------------------------------------
create table public.job_postings (
  id            uuid primary key default gen_random_uuid(),
  region_id     uuid not null references public.regions (id) on delete restrict,
  title         text not null,
  description   text not null,
  requirements  text,
  quota         integer not null default 1,
  status        public.job_posting_status not null default 'draft',
  closes_at     date,
  created_by    uuid references public.users_profile (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint job_postings_quota_check check (quota between 1 and 10000),
  constraint job_postings_title_not_blank check (length(btrim(title)) > 0)
);
create index job_postings_region_status_idx on public.job_postings (region_id, status);
create index job_postings_open_idx on public.job_postings (created_at desc) where status = 'open';

-- -----------------------------------------------------------------------------
-- 12. applicants
-- -----------------------------------------------------------------------------
create table public.applicants (
  id                     uuid primary key default gen_random_uuid(),
  job_posting_id         uuid not null references public.job_postings (id) on delete cascade,
  region_id              uuid not null references public.regions (id) on delete restrict,
  full_name              text not null,
  nik                    text not null,
  email                  text,
  phone                  text not null,
  education              text,
  cv_path                text not null,
  stage                  public.applicant_stage not null default 'applied',
  notes                  text,
  converted_employee_id  uuid references public.users_profile (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint applicants_posting_nik_key unique (job_posting_id, nik),
  constraint applicants_nik_format check (nik ~ '^[0-9]{16}$'),
  constraint applicants_cv_path_check check (cv_path ~ '^public/[A-Za-z0-9_.-]+$'),
  constraint applicants_full_name_not_blank check (length(btrim(full_name)) > 0)
);
create index applicants_posting_stage_idx on public.applicants (job_posting_id, stage);
create index applicants_region_stage_idx on public.applicants (region_id, stage, created_at desc);

-- -----------------------------------------------------------------------------
-- 13. audit_logs
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  actor_id    uuid,
  region_id   uuid,
  action      text not null,
  table_name  text not null,
  record_id   text,
  old_data    jsonb,
  new_data    jsonb,
  created_at  timestamptz not null default now()
);
comment on table public.audit_logs is 'Jejak audit. actor_id sengaja tanpa FK agar log tetap ada walau user dihapus.';
create index audit_logs_region_created_idx on public.audit_logs (region_id, created_at desc);
create index audit_logs_table_record_idx on public.audit_logs (table_name, record_id);
create index audit_logs_actor_created_idx on public.audit_logs (actor_id, created_at desc);

-- -----------------------------------------------------------------------------
-- updated_at triggers
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'regions', 'work_locations', 'users_profile', 'holidays', 'shifts', 'employee_shifts',
    'ess_requests', 'attendances', 'deduction_rules', 'monthly_deductions', 'job_postings', 'applicants'
  ]
  loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      t || '_set_updated_at', t
    );
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Region consistency guards
-- -----------------------------------------------------------------------------
create or replace function public.enforce_profile_region_consistency()
returns trigger
language plpgsql
as $$
declare
  v_loc_region uuid;
begin
  new.employee_code := upper(btrim(new.employee_code));
  new.auth_email := lower(btrim(new.auth_email));
  if new.email is not null then
    new.email := nullif(lower(btrim(new.email)), '');
  end if;

  if new.work_location_id is not null then
    select region_id into v_loc_region from public.work_locations where id = new.work_location_id;
    if v_loc_region is distinct from new.region_id then
      raise exception 'WORK_LOCATION_REGION_MISMATCH'
        using errcode = 'P0001', detail = 'Titik penempatan harus berada di wilayah yang sama dengan karyawan.';
    end if;
  end if;
  return new;
end;
$$;

create trigger users_profile_region_consistency
  before insert or update of region_id, work_location_id, employee_code, auth_email, email
  on public.users_profile
  for each row execute function public.enforce_profile_region_consistency();

create or replace function public.enforce_employee_shift_region()
returns trigger
language plpgsql
as $$
declare
  v_shift_region uuid;
  v_emp_region uuid;
begin
  if new.shift_id is null then
    return new;
  end if;
  select region_id into v_shift_region from public.shifts where id = new.shift_id;
  select region_id into v_emp_region from public.users_profile where id = new.employee_id;
  if v_shift_region is distinct from v_emp_region then
    raise exception 'SHIFT_REGION_MISMATCH'
      using errcode = 'P0001', detail = 'Shift harus berasal dari wilayah karyawan.';
  end if;
  return new;
end;
$$;

create trigger employee_shifts_region_consistency
  before insert or update of shift_id, employee_id
  on public.employee_shifts
  for each row execute function public.enforce_employee_shift_region();
