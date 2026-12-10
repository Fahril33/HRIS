-- =============================================================================
-- seed.sql
-- Idempotent baseline master data:
--   • 13 operational regions across WIB / WITA / WIT
--   • Default Pagi (08:00–17:00) & Malam Overnight (22:00–06:00) shifts per region
--   • Global default deduction rules (including tiered late deductions)
--   • National holidays 2027
-- Safe to re-run multiple times.
-- =============================================================================

begin;

select set_config('hris.skip_audit', 'on', true);

-- -----------------------------------------------------------------------------
-- 1. 13 Operational Regions (WIB / WITA / WIT)
-- -----------------------------------------------------------------------------
insert into public.regions (code, name, timezone, work_days, is_active)
values
  ('JKT', 'DKI Jakarta & Sekitarnya',   'Asia/Jakarta',  '{1,2,3,4,5,6}', true),
  ('JBK', 'Jawa Barat & Banten',        'Asia/Jakarta',  '{1,2,3,4,5,6}', true),
  ('JTG', 'Jawa Tengah & DIY',          'Asia/Jakarta',  '{1,2,3,4,5,6}', true),
  ('JTM', 'Jawa Timur',                 'Asia/Jakarta',  '{1,2,3,4,5,6}', true),
  ('SBU', 'Sumatera Bagian Utara',      'Asia/Jakarta',  '{1,2,3,4,5,6}', true),
  ('SBT', 'Sumatera Bagian Tengah',     'Asia/Jakarta',  '{1,2,3,4,5,6}', true),
  ('SBS', 'Sumatera Bagian Selatan',    'Asia/Jakarta',  '{1,2,3,4,5,6}', true),
  ('KLB', 'Kalimantan Barat & Tengah',  'Asia/Jakarta',  '{1,2,3,4,5,6}', true),
  ('KLT', 'Kalimantan Timur & Selatan', 'Asia/Makassar', '{1,2,3,4,5,6}', true),
  ('BNT', 'Bali & Nusa Tenggara',       'Asia/Makassar', '{1,2,3,4,5,6}', true),
  ('SLS', 'Sulawesi Selatan & Barat',   'Asia/Makassar', '{1,2,3,4,5,6}', true),
  ('SLU', 'Sulawesi Utara & Tengah',    'Asia/Makassar', '{1,2,3,4,5,6}', true),
  ('FMI', 'Maluku & Papua',             'Asia/Jayapura', '{1,2,3,4,5,6}', true)
on conflict (code) do update set
  name = excluded.name,
  timezone = excluded.timezone,
  work_days = excluded.work_days,
  is_active = excluded.is_active;

-- -----------------------------------------------------------------------------
-- 2. Default Shifts per Region
-- -----------------------------------------------------------------------------
insert into public.shifts (region_id, name, start_time, end_time, late_tolerance_minutes, is_overnight, is_active)
select r.id, s.name, s.start_time, s.end_time, s.tol, s.overnight, true
from public.regions r
cross join (
  values
    ('Shift Pagi',  time '08:00', time '17:00', 15, false),
    ('Shift Siang', time '14:00', time '22:00', 15, false),
    ('Shift Malam', time '22:00', time '06:00', 15, true)
) as s (name, start_time, end_time, tol, overnight)
on conflict (region_id, name) do update set
  start_time = excluded.start_time,
  end_time = excluded.end_time,
  late_tolerance_minutes = excluded.late_tolerance_minutes,
  is_overnight = excluded.is_overnight,
  is_active = excluded.is_active;

-- -----------------------------------------------------------------------------
-- 3. National Holidays 2027 (region_id IS NULL)
-- -----------------------------------------------------------------------------
insert into public.holidays (region_id, holiday_date, name)
values
  (null, date '2027-01-01', 'Tahun Baru 2027 Masehi'),
  (null, date '2027-01-08', 'Isra Mikraj Nabi Muhammad SAW'),
  (null, date '2027-02-06', 'Tahun Baru Imlek 2578 Kongzili'),
  (null, date '2027-03-08', 'Hari Suci Nyepi Tahun Baru Saka 1949'),
  (null, date '2027-03-10', 'Hari Raya Idul Fitri 1448 Hijriah'),
  (null, date '2027-03-11', 'Hari Raya Idul Fitri 1448 Hijriah (Hari ke-2)'),
  (null, date '2027-03-26', 'Wafat Yesus Kristus'),
  (null, date '2027-05-01', 'Hari Buruh Internasional'),
  (null, date '2027-05-06', 'Kenaikan Yesus Kristus'),
  (null, date '2027-05-17', 'Hari Raya Idul Adha 1448 Hijriah'),
  (null, date '2027-05-20', 'Hari Raya Waisak 2571 BE'),
  (null, date '2027-06-01', 'Hari Lahir Pancasila'),
  (null, date '2027-06-07', 'Tahun Baru Islam 1449 Hijriah'),
  (null, date '2027-08-16', 'Maulid Nabi Muhammad SAW'),
  (null, date '2027-08-17', 'Hari Kemerdekaan Republik Indonesia'),
  (null, date '2027-12-25', 'Hari Raya Natal')
on conflict (region_id, holiday_date) do update set
  name = excluded.name;

-- -----------------------------------------------------------------------------
-- 4. Global Default Deduction Rules (region_id IS NULL)
--    Re-run safe: replace global defaults by deterministic rule_name
-- -----------------------------------------------------------------------------
delete from public.deduction_rules
where region_id is null
  and rule_name in (
    'Potongan Alpha (100% Gaji Harian)',
    'Terlambat Tier 1 (1–30 Menit)',
    'Terlambat Tier 2 (31–60 Menit)',
    'Terlambat Tier 3 (>60 Menit)',
    'Pulang Cepat (Per Menit)',
    'Tidak Absen Pulang (50% Gaji Harian)',
    'Izin Tidak Dibayar (100% Gaji Harian)'
  );

insert into public.deduction_rules (
  region_id, rule_name, category, calc_type, amount, min_threshold, max_threshold, is_active
) values
  (null, 'Potongan Alpha (100% Gaji Harian)',     'alpha',        'percentage_daily', 100.00, null, null, true),
  (null, 'Terlambat Tier 1 (1–30 Menit)',         'late',         'fixed_amount',   25000.00,    1,   30, true),
  (null, 'Terlambat Tier 2 (31–60 Menit)',        'late',         'fixed_amount',   50000.00,   31,   60, true),
  (null, 'Terlambat Tier 3 (>60 Menit)',          'late',         'fixed_amount',  100000.00,   61, null, true),
  (null, 'Pulang Cepat (Per Menit)',              'early_leave',  'per_minute',      1000.00,    1, null, true),
  (null, 'Tidak Absen Pulang (50% Gaji Harian)',  'no_clock_out', 'percentage_daily',  50.00, null, null, true),
  (null, 'Izin Tidak Dibayar (100% Gaji Harian)', 'unpaid_leave', 'percentage_daily', 100.00, null, null, true);

commit;
