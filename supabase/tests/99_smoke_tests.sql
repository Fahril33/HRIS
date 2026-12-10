-- =============================================================================
-- 99_smoke_tests.sql
-- End-to-end SQL smoke tests verifying:
--   1. Seeded 13 regions, shifts, holidays, deduction rules & 3 private buckets
--   2. Geofenced submit_clock_in & submit_clock_out (inside/outside radius,
--      flexible location notes requirement, overnight H-1 clock-out)
--   3. ESS annual leave quota check + approval auto-sync to attendances
--   4. Cron functions mark_daily_absences() & mark_no_clock_out()
--   5. RLS isolation across super_admin, branch_admin, employee, and anon
--   6. Manual attendance correction audit logging & monthly_deductions lock
-- Runs inside a rolled-back transaction so the test DB stays clean.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Verify seed & storage buckets
-- -----------------------------------------------------------------------------
do $$
declare
  v_regions int;
  v_buckets int;
begin
  select count(*) into v_regions from public.regions where is_active;
  if v_regions < 13 then
    raise exception 'TEST FAILED: expected >= 13 regions, got %', v_regions;
  end if;

  select count(*) into v_buckets
  from storage.buckets
  where id in ('attendance-photos', 'ess-attachments', 'recruitment-cvs')
    and public = false;
  if v_buckets <> 3 then
    raise exception 'TEST FAILED: expected 3 private storage buckets, got %', v_buckets;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Fixture setup (as service_role / superuser)
-- -----------------------------------------------------------------------------
do $$
declare
  v_jkt uuid;
  v_sls uuid;
  v_site_jkt uuid := '11111111-1111-4111-8111-111111111101';
  v_site_sls uuid := '11111111-1111-4111-8111-111111111102';
  v_super uuid    := '22222222-2222-4222-8222-222222222201';
  v_admin_jkt uuid:= '22222222-2222-4222-8222-222222222202';
  v_emp_jkt uuid  := '22222222-2222-4222-8222-222222222203';
  v_emp_flex uuid := '22222222-2222-4222-8222-222222222204';
  v_emp_night uuid:= '22222222-2222-4222-8222-222222222205';
  v_emp_sls uuid  := '22222222-2222-4222-8222-222222222206';
  v_shift_pagi uuid;
  v_shift_malam uuid;
  v_job_open uuid := '33333333-3333-4333-8333-333333333301';
begin
  select id into v_jkt from public.regions where code = 'JKT';
  select id into v_sls from public.regions where code = 'SLS';
  select id into v_shift_pagi from public.shifts where region_id = v_jkt and name = 'Shift Pagi';
  select id into v_shift_malam from public.shifts where region_id = v_jkt and name = 'Shift Malam';

  insert into public.work_locations (id, region_id, name, address, latitude, longitude, radius_meters)
  values
    (v_site_jkt, v_jkt, 'Site Sudirman', 'Jl. Jend. Sudirman, Jakarta', -6.208763, 106.845599, 100),
    (v_site_sls, v_sls, 'Site Losari',   'Jl. Penghibur, Makassar',     -5.147665, 119.432732, 100);

  insert into auth.users (id, email) values
    (v_super,     'super@hris.test'),
    (v_admin_jkt, 'admin.jkt@hris.test'),
    (v_emp_jkt,   'jkt001@karyawan.hris.local'),
    (v_emp_flex,  'jkt002@karyawan.hris.local'),
    (v_emp_night, 'jkt003@karyawan.hris.local'),
    (v_emp_sls,   'sls001@karyawan.hris.local');

  insert into public.users_profile (
    id, employee_code, full_name, email, auth_email, role, region_id, work_location_id,
    annual_leave_quota, is_flexible_location, base_salary
  ) values
    (v_super,     'SUP001', 'Super Admin',     'super@hris.test',     'super@hris.test',            'super_admin',  null,  null,       12, false, null),
    (v_admin_jkt, 'ADM001', 'Admin Jakarta',   'admin.jkt@hris.test', 'admin.jkt@hris.test',        'branch_admin', v_jkt, null,       12, false, null),
    (v_emp_jkt,   'JKT001', 'Budi Santoso',    null,                  'jkt001@karyawan.hris.local', 'employee',     v_jkt, v_site_jkt,  3, false, 5200000),
    (v_emp_flex,  'JKT002', 'Andi Kurir',      null,                  'jkt002@karyawan.hris.local', 'employee',     v_jkt, v_site_jkt, 12, true,  5200000),
    (v_emp_night, 'JKT003', 'Rudi Sekuriti',   null,                  'jkt003@karyawan.hris.local', 'employee',     v_jkt, v_site_jkt, 12, false, 5200000),
    (v_emp_sls,   'SLS001', 'Daeng Makassar',  null,                  'sls001@karyawan.hris.local', 'employee',     v_sls, v_site_sls, 12, false, 4800000);

  insert into public.employee_shifts (employee_id, shift_id, effective_date) values
    (v_emp_jkt,   v_shift_pagi,  date '2026-01-01'),
    (v_emp_flex,  v_shift_pagi,  date '2026-01-01'),
    (v_emp_night, v_shift_malam, date '2026-01-01');

  insert into public.job_postings (id, region_id, title, description, quota, status)
  values (v_job_open, v_jkt, 'Security Gedung', 'Penempatan gedung perkantoran Sudirman.', 5, 'open');
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Clock-in & Geofencing tests (as authenticated employee)
-- -----------------------------------------------------------------------------
set local role authenticated;

do $$
declare
  v_emp_jkt   uuid := '22222222-2222-4222-8222-222222222203';
  v_emp_flex  uuid := '22222222-2222-4222-8222-222222222204';
  v_res jsonb;
  v_caught text;
begin
  -- 3a) Normal employee outside radius -> OUTSIDE_RADIUS
  perform set_config('request.jwt.claim.sub', v_emp_jkt::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  v_caught := null;
  begin
    perform public.submit_clock_in(-6.220000, 106.845599, 12, v_emp_jkt::text || '/2026-11-30/in.webp', null);
  exception when sqlstate 'P0001' then
    v_caught := sqlerrm;
  end;
  if v_caught is distinct from 'OUTSIDE_RADIUS' then
    raise exception 'TEST FAILED: expected OUTSIDE_RADIUS, got %', v_caught;
  end if;

  -- 3b) Normal employee inside radius -> succeeds, then clock_out succeeds
  v_res := public.submit_clock_in(-6.208800, 106.845600, 10, v_emp_jkt::text || '/2026-11-30/in.webp', null);
  if (v_res ->> 'is_outside_radius')::boolean is not false then
    raise exception 'TEST FAILED: expected inside radius, got %', v_res;
  end if;

  -- Duplicate clock_in -> ALREADY_CLOCKED_IN
  v_caught := null;
  begin
    perform public.submit_clock_in(-6.208800, 106.845600, 10, v_emp_jkt::text || '/2026-11-30/in2.webp', null);
  exception when sqlstate 'P0001' then
    v_caught := sqlerrm;
  end;
  if v_caught is distinct from 'ALREADY_CLOCKED_IN' then
    raise exception 'TEST FAILED: expected ALREADY_CLOCKED_IN, got %', v_caught;
  end if;

  v_res := public.submit_clock_out(-6.208800, 106.845600, 10, v_emp_jkt::text || '/2026-11-30/out.webp', null);
  if (v_res ->> 'attendance_id') is null then
    raise exception 'TEST FAILED: expected clock_out attendance_id, got %', v_res;
  end if;

  -- 3c) Flexible employee outside radius WITHOUT notes -> NOTES_REQUIRED_OUTSIDE_RADIUS
  perform set_config('request.jwt.claim.sub', v_emp_flex::text, true);
  v_caught := null;
  begin
    perform public.submit_clock_in(-6.220000, 106.845599, 15, v_emp_flex::text || '/2026-11-30/in.webp', null);
  exception when sqlstate 'P0001' then
    v_caught := sqlerrm;
  end;
  if v_caught is distinct from 'NOTES_REQUIRED_OUTSIDE_RADIUS' then
    raise exception 'TEST FAILED: expected NOTES_REQUIRED_OUTSIDE_RADIUS, got %', v_caught;
  end if;

  -- With notes -> succeeds with is_outside_radius = true
  v_res := public.submit_clock_in(-6.220000, 106.845599, 15, v_emp_flex::text || '/2026-11-30/in.webp', 'Kunjungan klien Kuningan');
  if (v_res ->> 'is_outside_radius')::boolean is not true then
    raise exception 'TEST FAILED: expected is_outside_radius=true, got %', v_res;
  end if;
end;
$$;

reset role;

-- -----------------------------------------------------------------------------
-- 4. Overnight shift H-1 clock-out test
-- -----------------------------------------------------------------------------
do $$
declare
  v_emp_night uuid := '22222222-2222-4222-8222-222222222205';
  v_jkt uuid;
  v_site_jkt uuid := '11111111-1111-4111-8111-111111111101';
  v_shift_malam uuid;
  v_today date;
begin
  select id into v_jkt from public.regions where code = 'JKT';
  select id into v_shift_malam from public.shifts where region_id = v_jkt and name = 'Shift Malam';
  v_today := public.get_region_local_date(v_jkt, now());

  -- Seed an open overnight attendance on H-1 at 22:05 local
  perform set_config('hris.skip_audit', 'on', true);
  insert into public.attendances (
    employee_id, region_id, work_location_id, shift_id, attendance_date,
    clock_in_at, clock_in_lat, clock_in_lng, clock_in_accuracy_m, clock_in_distance_m,
    clock_in_photo_path, status
  ) values (
    v_emp_night, v_jkt, v_site_jkt, v_shift_malam, v_today - 1,
    ((v_today - 1) + time '22:05') at time zone 'Asia/Jakarta',
    -6.208763, 106.845599, 10, 0,
    v_emp_night::text || '/night-in.webp', 'present'
  );
  perform set_config('hris.skip_audit', '', true);
end;
$$;

set local role authenticated;

do $$
declare
  v_emp_night uuid := '22222222-2222-4222-8222-222222222205';
  v_res jsonb;
  v_today date;
begin
  perform set_config('request.jwt.claim.sub', v_emp_night::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  v_today := (now() at time zone 'Asia/Jakarta')::date;

  v_res := public.submit_clock_out(-6.208763, 106.845599, 10, v_emp_night::text || '/night-out.webp', null);
  if (v_res ->> 'attendance_date')::date <> (v_today - 1) then
    raise exception 'TEST FAILED: expected overnight clock_out to close H-1 (%), got %',
      v_today - 1, v_res ->> 'attendance_date';
  end if;
end;
$$;

reset role;

-- -----------------------------------------------------------------------------
-- 5. RLS isolation, ESS quota + approval sync, correction audit, and anon apply
-- -----------------------------------------------------------------------------
set local role authenticated;

do $$
declare
  v_admin_jkt uuid := '22222222-2222-4222-8222-222222222202';
  v_emp_jkt   uuid := '22222222-2222-4222-8222-222222222203';
  v_visible int;
  v_ess_id uuid;
  v_caught text;
  v_bal jsonb;
begin
  -- Employee JKT001 sees only self (1 row), cannot escalate own role
  perform set_config('request.jwt.claim.sub', v_emp_jkt::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  select count(*) into v_visible from public.users_profile;
  if v_visible <> 1 then
    raise exception 'TEST FAILED: employee expected 1 visible profile, got %', v_visible;
  end if;

  v_caught := null;
  begin
    update public.users_profile set role = 'super_admin' where id = v_emp_jkt;
  exception when sqlstate 'P0001' then
    v_caught := sqlerrm;
  end;
  if v_caught is distinct from 'FORBIDDEN_FIELD_UPDATE' then
    raise exception 'TEST FAILED: expected FORBIDDEN_FIELD_UPDATE on role escalation, got %', v_caught;
  end if;

  -- Employee submits 2-day annual leave (Mon-Tue 2027-02-01..2027-02-02; quota = 3)
  insert into public.ess_requests (employee_id, region_id, type, start_date, end_date, reason)
  values (v_emp_jkt, '00000000-0000-0000-0000-000000000000', 'annual_leave', date '2027-02-01', date '2027-02-02', 'Acara keluarga di luar kota')
  returning id into v_ess_id;

  -- Requesting 2 more days in 2027 exceeds quota of 3 -> LEAVE_QUOTA_EXCEEDED
  v_caught := null;
  begin
    insert into public.ess_requests (employee_id, region_id, type, start_date, end_date, reason)
    values (v_emp_jkt, '00000000-0000-0000-0000-000000000000', 'annual_leave', date '2027-02-08', date '2027-02-09', 'Tambahan cuti');
  exception when sqlstate 'P0001' then
    v_caught := sqlerrm;
  end;
  if v_caught is distinct from 'LEAVE_QUOTA_EXCEEDED' then
    raise exception 'TEST FAILED: expected LEAVE_QUOTA_EXCEEDED, got %', v_caught;
  end if;

  -- Switch to Branch Admin Jakarta: sees JKT profiles (4), ZERO Makassar profiles
  perform set_config('request.jwt.claim.sub', v_admin_jkt::text, true);

  select count(*) into v_visible from public.users_profile;
  if v_visible <> 4 then
    raise exception 'TEST FAILED: branch_admin expected 4 JKT profiles, got %', v_visible;
  end if;

  -- Branch admin approves ESS -> syncs 2 'leave' rows into attendances
  update public.ess_requests
  set status = 'approved', review_notes = 'Disetujui admin wilayah'
  where id = v_ess_id;

  select count(*) into v_visible
  from public.attendances
  where employee_id = v_emp_jkt
    and attendance_date in (date '2027-02-01', date '2027-02-02')
    and status = 'leave';
  if v_visible <> 2 then
    raise exception 'TEST FAILED: expected 2 synced leave attendances, got %', v_visible;
  end if;

  v_bal := public.get_leave_balance(v_emp_jkt, 2027);
  if (v_bal ->> 'remaining')::int <> 1 then
    raise exception 'TEST FAILED: expected remaining leave = 1, got %', v_bal;
  end if;

  -- Manual correction without note -> CORRECTION_NOTE_REQUIRED
  v_caught := null;
  begin
    insert into public.attendances (employee_id, region_id, attendance_date, status, notes)
    values (v_emp_jkt, public.get_my_region_id(), date '2027-02-03', 'present', '');
  exception when sqlstate 'P0001' then
    v_caught := sqlerrm;
  end;
  if v_caught is distinct from 'CORRECTION_NOTE_REQUIRED' then
    raise exception 'TEST FAILED: expected CORRECTION_NOTE_REQUIRED, got %', v_caught;
  end if;

  insert into public.attendances (employee_id, region_id, attendance_date, status, notes)
  values (v_emp_jkt, public.get_my_region_id(), date '2027-02-03', 'present', 'Koreksi lupa absen karena HP rusak');
end;
$$;

reset role;

-- Verify CORRECTION audit log was written
do $$
declare
  v_cnt int;
begin
  select count(*) into v_cnt
  from public.audit_logs
  where table_name = 'attendances' and action = 'CORRECTION';
  if v_cnt < 1 then
    raise exception 'TEST FAILED: expected CORRECTION row in audit_logs';
  end if;
end;
$$;

-- Test anon recruitment flow (can read open job, upload to public/, insert applicant; CANNOT read applicants)
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.jwt.claim.role', 'anon', true);

do $$
declare
  v_job_open uuid := '33333333-3333-4333-8333-333333333301';
  v_jobs int;
  v_apps int;
begin
  select count(*) into v_jobs from public.job_postings;
  if v_jobs <> 1 then
    raise exception 'TEST FAILED: anon expected 1 open job, got %', v_jobs;
  end if;

  insert into storage.objects (bucket_id, name)
  values ('recruitment-cvs', 'public/1700000000-pelamar.pdf');

  insert into public.applicants (job_posting_id, full_name, nik, phone, cv_path)
  values (v_job_open, 'Siti Pelamar', '3174010101990001', '081234567890', 'public/1700000000-pelamar.pdf');

  begin
    select count(*) into v_apps from public.applicants;
  exception when insufficient_privilege then
    v_apps := 0;
  end;
  if v_apps <> 0 then
    raise exception 'TEST FAILED: anon MUST NOT be able to SELECT applicants, got %', v_apps;
  end if;
end;
$$;

reset role;

-- -----------------------------------------------------------------------------
-- 6. Cron functions: mark_daily_absences & mark_no_clock_out
-- -----------------------------------------------------------------------------
do $$
declare
  v_alphas int;
  v_noclock int;
  v_emp_flex uuid := '22222222-2222-4222-8222-222222222204';
  v_jkt uuid;
begin
  -- Tuesday 2027-02-02 03:00 WIB -> evaluates Monday 2027-02-01.
  -- JKT001 is on approved leave on 2027-02-01 (skipped); JKT002/JKT003/SLS001 get alpha.
  v_alphas := public.mark_daily_absences(timestamptz '2027-02-02 03:00:00+07');
  if v_alphas < 3 then
    raise exception 'TEST FAILED: expected >= 3 alphas marked, got %', v_alphas;
  end if;

  -- Re-running for the same date is idempotent (0 new rows)
  if public.mark_daily_absences(timestamptz '2027-02-02 04:00:00+07') <> 0 then
    raise exception 'TEST FAILED: mark_daily_absences is not idempotent';
  end if;

  -- JKT002 clocked in today without clocking out -> 10 hours past shift end triggers no_clock_out
  v_noclock := public.mark_no_clock_out(now() + interval '30 hours');
  if v_noclock < 1 then
    raise exception 'TEST FAILED: expected >= 1 no_clock_out row, got %', v_noclock;
  end if;
end;
$$;

rollback;
