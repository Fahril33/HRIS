-- Mock sites around Palu, Central Sulawesi. Historical codes are stable login identifiers.
-- PostgreSQL fixture for the Go HRIS. Run with psql, ON_ERROR_STOP=1 and
-- HRIS_FIXTURE_PASSWORD set in the environment. Pass -v apply_seed=on to
-- commit. Without it, all writes and checks run in a rollback transaction.
\if :{?apply_seed}
\else
\set apply_seed off
\endif
\getenv demo_password HRIS_FIXTURE_PASSWORD

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';
SELECT pg_advisory_xact_lock(6292612);

DO $$
BEGIN
  IF EXISTS (SELECT FROM satkers WHERE code LIKE 'SLS2612-%')
     OR EXISTS (SELECT FROM users WHERE email LIKE '%@sls2612.example.test') THEN
    RAISE EXCEPTION 'Fixture SLS2612 already exists. No rows inserted.';
  END IF;
END $$;

CREATE TEMP TABLE fixture_clock ON COMMIT DROP AS
SELECT now() AS instant, (now() AT TIME ZONE 'Asia/Makassar')::date AS today,
       (date_trunc('month', now() AT TIME ZONE 'Asia/Makassar') - interval '2 months 6 days')::date AS history_start;

CREATE TEMP TABLE fixture_passwords ON COMMIT DROP AS
SELECT crypt(:'demo_password', gen_salt('bf', 10)) AS demo_hash,
       crypt(encode(gen_random_bytes(32), 'hex'), gen_salt('bf', 10)) AS unavailable_hash
WHERE length(:'demo_password') BETWEEN 20 AND 72;

CREATE TEMP TABLE fixture_sites ON COMMIT DROP AS
SELECT row_number() OVER ()::int AS site_no, gen_random_uuid() AS id, *
FROM (VALUES
  ('MKS', 'Palu Timur', 'Pusat Layanan Kantor', 'Besusu Tengah, Palu Timur, Kota Palu', -0.8904, 119.8791, 125, true, false, 25),
  ('MKT', 'Palu Selatan', 'Gudang Distribusi', 'Birobuli Selatan, Palu Selatan, Kota Palu', -0.9330, 119.9005, 210, false, false, 25),
  ('MKP', 'Pantoloan', 'Depo Logistik', 'Pantoloan, Tawaeli, Kota Palu', -0.7104, 119.8550, 180, false, true, 25),
  ('GOW', 'Palu Barat', 'Pusat Layanan Terpadu', 'Lere, Palu Barat, Kota Palu', -0.8835, 119.8442, 110, true, false, 25),
  ('MAR', 'Mamboro', 'Depo Armada', 'Mamboro, Palu Utara, Kota Palu', -0.7980, 119.8890, 200, false, false, 25),
  ('TAK', 'Tatanga', 'Kantor Layanan', 'Tavanjuka, Tatanga, Kota Palu', -0.9235, 119.8535, 135, true, false, 25),
  ('PKP', 'Mantikulore', 'Gudang Operasional', 'Talise, Mantikulore, Kota Palu', -0.8730, 119.8750, 190, false, false, 25),
  ('BAR', 'Ulujadi', 'Pusat Operasional Area', 'Tipo, Ulujadi, Kota Palu', -0.8410, 119.8160, 150, false, true, 25),
  ('PAR', 'Sigi Biromaru', 'Kantor Layanan Pelanggan', 'Sigi Biromaru, Kabupaten Sigi', -0.9810, 119.9300, 115, true, true, 25),
  ('BON', 'Marawola', 'Kantor Operasional', 'Marawola, Kabupaten Sigi', -0.9860, 119.8750, 145, true, false, 25),
  ('BUL', 'Tanantovea', 'Pusat Logistik Area', 'Tanantovea, Kabupaten Donggala', -0.7310, 119.9260, 160, false, true, 25),
  ('PAL', 'Banawa', 'Pusat Layanan Area', 'Banawa, Kabupaten Donggala', -0.6760, 119.7490, 130, true, false, 25)
) AS s(code, area, client_type, address, lat, lng, radius, wfh, early_out, cutoff);

INSERT INTO satkers (id, code, name, address, timezone, latitude, longitude, radius_meters, config)
SELECT id, 'SLS2612-' || code, '[Mock] ' || client_type || ' ' || area,
       address || ' (lokasi simulasi)', 'Asia/Makassar', lat, lng, radius,
       jsonb_build_object('require_selfie', true, 'allow_wfh', wfh, 'allow_early_clock_out', early_out,
         'default_late_tolerance_minutes', 5, 'cutoff_day', cutoff,
         'late_fine_tiers', '[{"min_minutes":1,"max_minutes":14,"amount_idr":5000},
           {"min_minutes":15,"max_minutes":29,"amount_idr":10000},
           {"min_minutes":30,"max_minutes":120,"amount_idr":20000}]'::jsonb)
FROM fixture_sites;

CREATE TEMP TABLE fixture_positions ON COMMIT DROP AS
SELECT gen_random_uuid() AS id, p.*
FROM (VALUES
  ('SPV', 'Pengawas Lapangan'), ('SEC', 'Security'), ('DRV', 'Driver Operasional'),
  ('PRB', 'Pramubakti'), ('CLN', 'Tenaga Kebersihan'), ('PTS', 'Petugas PTSP'),
  ('LGK', 'Petugas Logistik'), ('ADM', 'Administrasi Kontrak')
) AS p(code, name);

INSERT INTO positions (id, code, name, description)
SELECT id, 'SLS2612-' || code, name || ' (Mock)', 'Jabatan simulasi penempatan outsourcing Sulawesi Tengah'
FROM fixture_positions;

CREATE TEMP TABLE fixture_shifts ON COMMIT DROP AS
SELECT gen_random_uuid() AS id, s.id AS site_id, spec.*
FROM fixture_sites s
CROSS JOIN (VALUES
  ('OFFICE', 'Jam Kantor', '07:00'::time, '08:00'::time, '09:30'::time, '12:00'::time, '13:00'::time, '17:00'::time, 480, 5, false),
  ('CLEAN', 'Kebersihan Pagi', '05:30', '06:30', '07:30', '10:30', '11:00', '15:00', 480, 5, false),
  ('GUARD-AM', 'Jaga Pagi', '05:00', '06:00', '07:15', '10:00', '11:00', '15:00', 480, 5, false),
  ('GUARD-PM', 'Jaga Sore', '13:00', '14:00', '15:15', '18:00', '19:00', '23:00', 480, 5, false),
  ('GUARD-NIGHT', 'Jaga Malam', '20:00', '21:00', '22:30', '01:00', '02:00', '06:00', 480, 10, true),
  ('FLEET', 'Armada dan Loading', '06:00', '07:00', '08:30', '11:30', '12:30', '16:00', 480, 10, false)
) AS spec(code, name, in_start, start_at, in_end, break_at, resume_at, end_at, target, tolerance, overnight);

INSERT INTO shifts (id, satker_id, code, name, check_in_start, start_time, check_in_end,
  break_start, break_end, end_time, work_minutes_target, late_tolerance_minutes, is_cross_day)
SELECT id, site_id, 'SLS2612-' || code, name, in_start, start_at, in_end,
       break_at, resume_at, end_at, target, tolerance, overnight
FROM fixture_shifts;

CREATE TEMP TABLE fixture_admins ON COMMIT DROP AS
SELECT gen_random_uuid() AS id, site_no, id AS site_id, lower(code) AS code
FROM fixture_sites
UNION ALL SELECT gen_random_uuid(), 0, NULL, 'global';

INSERT INTO users (id, nik, employee_code, full_name, email, password_hash, role,
  account_status, satker_id, join_date, created_at)
SELECT a.id, '990012120' || lpad(a.site_no::text, 7, '0'),
       'SLS2612-ADM-' || upper(a.code),
       CASE WHEN a.site_no = 0 THEN '[Mock] Admin Pusat Sulawesi Tengah'
            ELSE '[Mock] HRD ' || s.area END,
       CASE WHEN a.site_no = 0 THEN 'admin' ELSE 'hrd.' || a.code END || '@sls2612.example.test',
       CASE WHEN a.code IN ('global', 'mks') THEN pw.demo_hash ELSE pw.unavailable_hash END,
       (CASE WHEN a.site_no = 0 THEN 'SUPER_ADMIN' ELSE 'HRD' END)::user_role,
       'ACTIVE', a.site_id, c.history_start - 180, c.instant - interval '180 days'
FROM fixture_admins a
LEFT JOIN fixture_sites s ON s.id = a.site_id
CROSS JOIN fixture_passwords pw CROSS JOIN fixture_clock c;

CREATE TEMP TABLE fixture_workers ON COMMIT DROP AS
SELECT gen_random_uuid() AS id, s.site_no, s.id AS site_id, s.code AS site_code, n,
       (CASE WHEN n <= 3 THEN 'SPV' WHEN n <= 15 THEN 'SEC' WHEN n <= 21 THEN 'DRV'
             WHEN n <= 27 THEN 'PRB' WHEN n <= 36 THEN 'CLN' WHEN n <= 41 THEN 'PTS'
             WHEN n <= 46 THEN 'LGK' ELSE 'ADM' END) AS job,
       (CASE WHEN n <= 44 THEN 'ACTIVE' WHEN n <= 47 THEN 'PENDING_APPROVAL'
             WHEN n <= 49 THEN 'INACTIVE' ELSE 'REJECTED' END)::account_status AS status,
       a.id AS hrd_id
FROM fixture_sites s JOIN fixture_admins a ON a.site_id = s.id
CROSS JOIN generate_series(1, 50) n;

INSERT INTO users (id, nik, employee_code, full_name, email, password_hash, role,
  account_status, satker_id, position_id, default_shift_id, is_location_locked,
  is_shift_locked, join_date, verified_by, verified_at, created_at)
SELECT w.id, '990012121' || lpad((w.site_no * 100 + w.n)::text, 7, '0'),
       CASE WHEN w.status IN ('ACTIVE','INACTIVE') THEN 'SLS2612-' || w.site_code || '-' || lpad(w.n::text, 3, '0') END,
       (CASE WHEN w.n % 2 = 0 THEN names.female[1 + (w.n / 2 + w.site_no * 3) % 16]
             ELSE names.male[1 + (w.n / 2 + w.site_no * 5) % 16] END) || ' ' ||
       names.surnames[1 + (w.n * 7 + w.site_no * 5) % 20],
       lower(w.site_code) || '.' || lpad(w.n::text, 3, '0') || '@sls2612.example.test',
       CASE WHEN w.site_code = 'MKS' AND w.n IN (1, 4, 45, 48, 50) THEN pw.demo_hash ELSE pw.unavailable_hash END,
       'EMPLOYEE', w.status, w.site_id, p.id,
       CASE WHEN w.status IN ('ACTIVE','INACTIVE') THEN sh.id END,
       w.job NOT IN ('SPV','DRV'), w.job NOT IN ('SPV','DRV','LGK'),
       CASE WHEN w.status IN ('ACTIVE','INACTIVE') THEN c.history_start - (w.n * 4 + w.site_no) END,
       CASE WHEN w.status <> 'PENDING_APPROVAL' THEN w.hrd_id END,
       CASE WHEN w.status IN ('ACTIVE','INACTIVE') THEN c.history_start - interval '2 days'
            WHEN w.status = 'REJECTED' THEN c.instant - interval '1 day' END,
       CASE WHEN w.status IN ('ACTIVE','INACTIVE') THEN c.history_start - (w.n * 4 + w.site_no + 1)
            ELSE c.today - (w.n % 5 + 2) END::timestamp AT TIME ZONE 'Asia/Makassar'
FROM fixture_workers w
JOIN fixture_positions p ON p.code = w.job
JOIN fixture_shifts sh ON sh.site_id = w.site_id AND sh.code = CASE
  WHEN w.job = 'SEC' THEN (ARRAY['GUARD-AM','GUARD-PM','GUARD-NIGHT'])[1 + w.n % 3]
  WHEN w.job = 'CLN' THEN 'CLEAN'
  WHEN w.job IN ('DRV','LGK') THEN 'FLEET' ELSE 'OFFICE' END
CROSS JOIN fixture_passwords pw CROSS JOIN fixture_clock c
CROSS JOIN (SELECT
  ARRAY['Andi Rahmat','Muhammad Fadli','Rizal','Dimas','Fikri','Syahrul','Ilham','Hasan','Aditya','Arif','Yusuf','Rafi','Bayu','Taufik','Reza','Dedi'] AS male,
  ARRAY['Nur Aisyah','Andi Putri','Siti Rahma','Nurul','Dewi','Fitriani','Rina','Sri Wahyuni','Aulia','Nabila','Indah','Riska','Maya','Nurlina','Ulfa','Ayu'] AS female,
  ARRAY['Pratama','Ramadhan','Kurniawan','Maulana','Anwar','Hamzah','Saputra','Hidayat','Mahmud','Nugraha','Akbar','Wijaya','Permata','Fauziah','Ramadhani','Utami','Anggraini','Sari','Lestari','Wulandari'] AS surnames
) names;

INSERT INTO shift_weekly_schedules (user_id, day_of_week, shift_id)
SELECT w.id, d, CASE
  WHEN w.job = 'SEC' AND d <> 1 + (w.n + w.site_no) % 7 THEN u.default_shift_id
  WHEN w.job IN ('CLN','DRV','LGK') AND d <= 6 THEN u.default_shift_id
  WHEN w.job NOT IN ('SEC','CLN','DRV','LGK') AND d <= 5 THEN u.default_shift_id END
FROM fixture_workers w JOIN users u ON u.id = w.id
CROSS JOIN generate_series(1, 7) d
WHERE w.status IN ('ACTIVE','INACTIVE');

INSERT INTO shift_date_overrides (user_id, schedule_date, shift_id, note, created_by)
SELECT w.id, c.today + o.offset_days, CASE WHEN o.is_off THEN NULL ELSE sh.id END,
       CASE WHEN o.is_off THEN 'Libur pengganti setelah rotasi' ELSE 'Tukar giliran jaga dengan regu lain' END,
       w.hrd_id
FROM fixture_workers w CROSS JOIN fixture_clock c
CROSS JOIN (VALUES (-21,false), (-20,true), (-14,true), (2,false), (3,true)) o(offset_days,is_off)
JOIN fixture_shifts sh ON sh.site_id = w.site_id AND sh.code = 'GUARD-NIGHT'
WHERE w.n BETWEEN 4 AND 9;

INSERT INTO holidays (satker_id, holiday_date, name, created_by)
SELECT s.id, c.today + h.offset_days, h.name, a.id
FROM fixture_sites s JOIN fixture_admins a ON a.site_id = s.id
CROSS JOIN fixture_clock c
CROSS JOIN (VALUES (-54, '[Mock] Pemeliharaan fasilitas klien'),
                   (-19, '[Mock] Penutupan layanan internal'),
                   (6, '[Mock] Pemeliharaan akhir tahun')) h(offset_days, name);

CREATE TEMP TABLE fixture_workdays ON COMMIT DROP AS
SELECT w.id AS user_id, w.site_id, w.site_no, w.n, w.job, w.hrd_id, s.wfh, s.early_out, s.lat, s.lng, s.radius,
       d.day, sh.id AS shift_id, sh.tolerance, sh.overnight,
       (d.day + sh.start_at) AT TIME ZONE 'Asia/Makassar' AS shift_start,
       (d.day + sh.end_at + CASE WHEN sh.overnight THEN interval '1 day' ELSE interval '0' END) AT TIME ZONE 'Asia/Makassar' AS shift_end,
       (d.day + sh.break_at + CASE WHEN sh.break_at < sh.start_at AND sh.overnight THEN interval '1 day' ELSE interval '0' END) AT TIME ZONE 'Asia/Makassar' AS break_start,
       (d.day + sh.resume_at + CASE WHEN sh.resume_at < sh.start_at AND sh.overnight THEN interval '1 day' ELSE interval '0' END) AT TIME ZONE 'Asia/Makassar' AS break_end
FROM fixture_workers w JOIN fixture_sites s ON s.id = w.site_id
CROSS JOIN fixture_clock c
CROSS JOIN LATERAL generate_series(0, c.today - c.history_start + 21) g(offset_days)
CROSS JOIN LATERAL (SELECT c.history_start + g.offset_days AS day) d
JOIN shift_weekly_schedules wk ON wk.user_id = w.id AND wk.day_of_week = extract(isodow FROM d.day)
LEFT JOIN shift_date_overrides ov ON ov.user_id = w.id AND ov.schedule_date = d.day
JOIN fixture_shifts sh ON sh.id = CASE WHEN ov.user_id IS NOT NULL THEN ov.shift_id ELSE wk.shift_id END
LEFT JOIN holidays h ON h.satker_id = w.site_id AND h.holiday_date = d.day
WHERE w.status IN ('ACTIVE','INACTIVE') AND h.id IS NULL
  AND (w.status <> 'INACTIVE' OR d.day < c.today - 16);

INSERT INTO leave_types (code, name, default_annual_quota, is_paid, requires_superadmin)
VALUES ('SLS2612-ANNUAL', 'Cuti Tahunan (Mock)', 12, true, true),
       ('SLS2612-FAMILY', 'Cuti Keperluan Keluarga (Mock)', 3, true, true),
       ('SLS2612-PERSONAL', 'Cuti Pribadi (Mock)', 3, false, true);

CREATE TEMP TABLE fixture_leave ON COMMIT DROP AS
SELECT gen_random_uuid() AS id, w.id AS id_user, w.site_id, w.hrd_id, w.n,
       day.day, cases.category, cases.status, cases.reason,
       format('SLS2612-%s-%s', w.site_code, w.n) AS number
FROM fixture_workers w CROSS JOIN fixture_clock c
JOIN (VALUES
  (2, -38, 'LEAVE', 'APPROVED', 'Keperluan keluarga di luar kota'),
  (3, -12, 'SICK', 'APPROVED', 'Pemulihan kondisi kesehatan'),
  (7, -29, 'SICK', 'APPROVED', 'Istirahat pemulihan satu giliran kerja'),
  (19,  5, 'LEAVE', 'PENDING_HRD', 'Agenda keluarga yang sudah dijadwalkan'),
  (25,  9, 'LEAVE', 'PENDING_SUPERADMIN', 'Pendampingan kegiatan keluarga'),
  (29, 12, 'LEAVE', 'REJECTED', 'Permohonan bersamaan dengan jadwal layanan'),
  (35,  6, 'LEAVE', 'CANCELLED', 'Agenda keluarga dijadwal ulang'),
  (40, -24, 'LEAVE', 'APPROVED', 'Mengurus dokumen keluarga')
) cases(n, offset_days, category, status, reason) ON cases.n = w.n
CROSS JOIN LATERAL (
  SELECT min(g.day) AS day FROM fixture_workdays g
  WHERE g.user_id = w.id AND g.day >= c.today + cases.offset_days
) day;

INSERT INTO leave_requests (id, request_number, user_id, satker_id, category, leave_type_id,
  start_date, end_date, total_days, reason, status, hrd_reviewed_by, hrd_reviewed_at,
  hrd_note, superadmin_reviewed_by, superadmin_reviewed_at, superadmin_note, letter_number, created_at, updated_at)
SELECT l.id, 'LV-' || l.number, l.id_user, l.site_id, l.category::leave_category,
       CASE WHEN l.category = 'LEAVE' THEN t.id END,
       l.day, l.day, 1, l.reason, l.status::approval_status,
       CASE WHEN l.status IN ('APPROVED','PENDING_SUPERADMIN','REJECTED') THEN l.hrd_id END,
       CASE WHEN l.status IN ('APPROVED','PENDING_SUPERADMIN','REJECTED') THEN times.reviewed END,
       CASE WHEN l.status = 'REJECTED' THEN 'Kebutuhan personel layanan belum terpenuhi'
            WHEN l.status IN ('APPROVED','PENDING_SUPERADMIN') THEN 'Jadwal dan kuota diperiksa' END,
       CASE WHEN l.category = 'LEAVE' AND l.status = 'APPROVED' THEN a.id END,
       CASE WHEN l.category = 'LEAVE' AND l.status = 'APPROVED' THEN times.reviewed + interval '1 hour' END,
       CASE WHEN l.category = 'LEAVE' AND l.status = 'APPROVED' THEN 'Penugasan pengganti tersedia' END,
       CASE WHEN l.category = 'LEAVE' AND l.status = 'APPROVED' THEN 'SK-CUTI/' || l.number END,
       times.reviewed - interval '1 day',
       times.reviewed + CASE WHEN l.status = 'APPROVED' AND l.category = 'LEAVE' THEN interval '1 hour'
                             WHEN l.status = 'PENDING_HRD' THEN interval '-1 day' ELSE interval '0' END
FROM fixture_leave l
CROSS JOIN fixture_clock c
CROSS JOIN LATERAL (SELECT least((l.day - 1 + time '08:00') AT TIME ZONE 'Asia/Makassar', c.instant - interval '1 day') AS reviewed) times
JOIN fixture_admins a ON a.site_no = 0
JOIN leave_types t ON t.code = CASE WHEN l.n = 25 THEN 'SLS2612-FAMILY'
  WHEN l.n = 29 THEN 'SLS2612-PERSONAL' ELSE 'SLS2612-ANNUAL' END;

WITH samples AS (
  SELECT g.*, l.id AS leave_id, l.category,
         (g.n * 31 + g.site_no * 7 + (g.day - c.history_start) * 13) % 101 AS draw,
         c.instant, c.today
  FROM fixture_workdays g CROSS JOIN fixture_clock c
  LEFT JOIN fixture_leave l ON l.id_user = g.user_id AND l.day = g.day AND l.status = 'APPROVED'
  WHERE g.day <= c.today AND g.shift_start <= c.instant
), metrics AS (
  SELECT *,
         CASE WHEN draw BETWEEN 4 AND 21 THEN 2 + draw % 16
              WHEN draw BETWEEN 22 AND 24 THEN 15 + draw % 17 ELSE 0 END AS late,
         CASE WHEN early_out AND (draw BETWEEN 24 AND 30 OR draw = 47) THEN 8 + draw % 30 ELSE 0 END AS early,
         CASE WHEN leave_id IS NOT NULL THEN category
              WHEN draw < 4 AND shift_end < instant THEN 'ABSENT' END AS no_clock_status,
         CASE WHEN wfh AND job IN ('SPV','ADM','PTS') AND draw % 9 = 0 THEN 'WFH'
              WHEN job IN ('DRV','SPV') AND draw % 7 = 0 THEN 'BUSINESS_TRIP' ELSE 'WFO' END AS mode
  FROM samples
), punches AS (
  SELECT *,
         CASE WHEN no_clock_status IS NULL THEN shift_start +
           make_interval(mins => CASE WHEN late > 0 THEN late + tolerance ELSE -(2 + draw % 12) END) END AS punch_in,
         CASE WHEN no_clock_status IS NULL THEN shift_end +
           make_interval(mins => CASE WHEN early > 0 THEN -early ELSE draw % 11 END) END AS punch_out
  FROM metrics
), actual AS (
  SELECT *, CASE WHEN punch_out <= instant THEN punch_out END AS actual_out,
         (day < today AND no_clock_status IS NULL AND punch_out < instant - interval '1 hour' AND draw = 37) AS corrected
  FROM punches WHERE punch_in IS NULL OR punch_in <= instant
), gps AS (
  SELECT *, CASE mode WHEN 'WFH' THEN 0.024 + draw * 0.00003
                      WHEN 'BUSINESS_TRIP' THEN 0.09 + draw * 0.00007
                      ELSE (1 + draw % 45) * 0.000009 END AS lat_delta
  FROM actual
)
INSERT INTO attendances (user_id, satker_id, shift_id, attendance_date, work_mode, status,
  clock_in_at, clock_in_lat, clock_in_lng, clock_in_accuracy_meters, clock_in_distance_meters,
  clock_out_at, clock_out_lat, clock_out_lng, clock_out_accuracy_meters, clock_out_distance_meters,
  clock_in_notes, clock_out_notes, late_minutes, early_leave_minutes, work_duration_minutes, fine_amount_idr,
  leave_request_id, is_corrected, corrected_by, corrected_at, correction_reason, created_at, updated_at)
SELECT user_id, site_id, shift_id, day, mode::work_mode,
       (CASE WHEN no_clock_status IS NOT NULL THEN no_clock_status
             WHEN late > 0 AND early > 0 AND actual_out IS NOT NULL THEN 'LATE_AND_EARLY_LEAVE'
             WHEN late > 0 THEN 'LATE' WHEN early > 0 AND actual_out IS NOT NULL THEN 'EARLY_LEAVE'
             ELSE 'PRESENT' END)::attendance_status,
       punch_in, CASE WHEN punch_in IS NOT NULL THEN lat + lat_delta END,
       CASE WHEN punch_in IS NOT NULL THEN lng END,
       CASE WHEN punch_in IS NOT NULL THEN 4 + draw % 18 END,
       CASE WHEN punch_in IS NOT NULL THEN round((lat_delta * 111194.93)::numeric, 1) END,
       actual_out, CASE WHEN actual_out IS NOT NULL THEN lat + lat_delta * 0.92 END,
       CASE WHEN actual_out IS NOT NULL THEN lng END,
       CASE WHEN actual_out IS NOT NULL THEN 5 + draw % 22 END,
       CASE WHEN actual_out IS NOT NULL THEN round((lat_delta * 0.92 * 111194.93)::numeric, 1) END,
       CASE WHEN punch_in IS NOT NULL AND mode = 'BUSINESS_TRIP' THEN 'Distribusi dokumen dan koordinasi lokasi'
            WHEN punch_in IS NOT NULL AND mode = 'WFH' THEN 'Rekonsiliasi laporan operasional' END,
       CASE WHEN actual_out IS NOT NULL AND early > 0 THEN 'Pulang lebih awal dengan izin pengawas' END,
       CASE WHEN punch_in IS NOT NULL THEN late ELSE 0 END,
       CASE WHEN actual_out IS NOT NULL THEN early ELSE 0 END,
       CASE WHEN actual_out IS NOT NULL THEN floor(extract(epoch FROM
         (actual_out - punch_in - greatest(interval '0', least(actual_out, break_end) - greatest(punch_in, break_start)))) / 60)::int END,
       CASE WHEN punch_in IS NULL OR late = 0 THEN 0 WHEN late < 15 THEN 5000 WHEN late < 30 THEN 10000 ELSE 20000 END,
       leave_id, corrected, CASE WHEN corrected THEN hrd_id END,
       CASE WHEN corrected THEN actual_out + interval '1 hour' END,
       CASE WHEN corrected THEN 'Rekonsiliasi jam pulang berdasarkan catatan serah terima regu' END,
       coalesce(punch_in, least(shift_end, instant)),
       coalesce(CASE WHEN corrected THEN actual_out + interval '1 hour' END, actual_out, punch_in, least(shift_end, instant))
FROM gps;

INSERT INTO employee_compensations (user_id, base_salary_idr, fixed_allowance_idr,
  bpjs_kesehatan_employee_idr, bpjs_kesehatan_company_idr,
  bpjs_tk_employee_idr, bpjs_tk_company_idr, effective_from, updated_by)
SELECT w.id, pay.salary, pay.allowance, pay.salary / 100, pay.salary * 4 / 100,
       pay.salary * 3 / 100, pay.salary * 6 / 100, u.join_date, w.hrd_id
FROM fixture_workers w JOIN users u ON u.id = w.id
CROSS JOIN LATERAL (SELECT CASE w.job WHEN 'SPV' THEN 5000000 WHEN 'SEC' THEN 4100000
  WHEN 'DRV' THEN 4250000 WHEN 'ADM' THEN 4300000 ELSE 3950000 END + (w.n % 8) * 50000 AS salary,
  250000 + (w.n % 7) * 50000 AS allowance) pay
WHERE w.status IN ('ACTIVE','INACTIVE');

WITH periods AS (
  SELECT s.id AS site_id, (month_start + (s.cutoff - 1) * interval '1 day')::date AS ending,
         (month_start - interval '1 month' + s.cutoff * interval '1 day')::date AS starting,
         extract(year FROM month_start)::int AS yr, extract(month FROM month_start)::int AS mo, p.previous
  FROM fixture_sites s CROSS JOIN fixture_clock c CROSS JOIN generate_series(1, 2) p(previous)
  CROSS JOIN LATERAL (SELECT date_trunc('month', c.today) - p.previous * interval '1 month' AS month_start) d
), payroll AS (
  SELECT w.id, w.site_id, w.hrd_id, p.ending, p.starting, p.yr, p.mo, p.previous,
         count(*) FILTER (WHERE a.clock_in_at IS NOT NULL) AS presence,
         count(*) FILTER (WHERE a.late_minutes > 0) AS late_count,
         count(*) FILTER (WHERE a.status = 'LEAVE') AS leave_days,
         count(*) FILTER (WHERE a.status = 'SICK') AS sick_days,
         count(*) FILTER (WHERE a.status = 'ABSENT') AS absence,
         coalesce(sum(a.fine_amount_idr), 0) AS fines
  FROM fixture_workers w JOIN periods p ON p.site_id = w.site_id
  JOIN attendances a ON a.user_id = w.id AND a.attendance_date BETWEEN p.starting AND p.ending
  GROUP BY w.id, w.site_id, w.hrd_id, p.site_id, p.ending, p.starting, p.yr, p.mo, p.previous
)
INSERT INTO payslips (user_id, satker_id, period_year, period_month, period_start_date, period_end_date,
  total_present_days, total_late_count, total_leave_days, total_sick_days, total_absent_days,
  base_salary_idr, allowance_idr, late_deduction_idr, absent_deduction_idr,
  bpjs_kesehatan_employee_idr, bpjs_tk_employee_idr, net_salary_idr,
  breakdown_detail, is_published, generated_by, generated_at)
SELECT p.id, p.site_id, p.yr, p.mo, p.starting, p.ending, p.presence, p.late_count, p.leave_days, p.sick_days, p.absence,
       co.base_salary_idr, co.fixed_allowance_idr, p.fines, p.absence * (co.base_salary_idr / 25),
       co.bpjs_kesehatan_employee_idr, co.bpjs_tk_employee_idr,
       co.base_salary_idr + co.fixed_allowance_idr - p.fines - p.absence * (co.base_salary_idr / 25)
         - co.bpjs_kesehatan_employee_idr - co.bpjs_tk_employee_idr,
       jsonb_build_object('fixture', 'SLS2612', 'divisor_absensi', 25), p.previous = 2 OR w.n % 4 <> 0,
       p.hrd_id, (p.ending + 2 + time '10:00') AT TIME ZONE 'Asia/Makassar'
FROM payroll p JOIN employee_compensations co ON co.user_id = p.id JOIN fixture_workers w ON w.id = p.id;

-- Inert session history only. The random token bytes are never saved.
INSERT INTO refresh_tokens (user_id, token_hash, user_agent, ip_address, expires_at, revoked_at, created_at)
SELECT id, encode(digest(gen_random_bytes(32), 'sha256'), 'hex'), 'Fixture device', '192.0.2.30',
       c.instant - interval '1 day', c.instant - interval '2 days', c.instant - interval '8 days'
FROM fixture_workers CROSS JOIN fixture_clock c WHERE n IN (1, 12, 48);

INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data, ip_address, created_at)
SELECT corrected_by, 'ATTENDANCE_CORRECTED', 'attendance', a.id,
       jsonb_build_object('clock_out_at', a.clock_out_at - interval '10 minutes'),
       jsonb_build_object('clock_out_at', a.clock_out_at, 'reason', a.correction_reason),
       '192.0.2.40'::inet, a.corrected_at
FROM attendances a JOIN fixture_workers w ON w.id = a.user_id WHERE a.is_corrected
UNION ALL
SELECT w.hrd_id, 'EMPLOYEE_VERIFIED', 'user', w.id,
       jsonb_build_object('account_status', 'PENDING_APPROVAL'),
       jsonb_build_object('account_status', w.status), '192.0.2.40'::inet, u.verified_at
FROM fixture_workers w JOIN users u ON u.id = w.id WHERE w.status IN ('ACTIVE','REJECTED')
UNION ALL
SELECT coalesce(l.superadmin_reviewed_by, l.hrd_reviewed_by), 'LEAVE_REVIEWED', 'leave_request', l.id,
       jsonb_build_object('status', CASE WHEN l.superadmin_reviewed_by IS NULL THEN 'PENDING_HRD' ELSE 'PENDING_SUPERADMIN' END),
       jsonb_build_object('status', l.status), '192.0.2.40'::inet, l.updated_at
FROM leave_requests l JOIN fixture_workers w ON w.id = l.user_id WHERE l.hrd_reviewed_by IS NOT NULL
UNION ALL
SELECT p.generated_by, 'PAYSLIP_PUBLISHED', 'payslip', p.id,
       jsonb_build_object('is_published', false), jsonb_build_object('is_published', true),
       '192.0.2.40'::inet, p.generated_at
FROM payslips p JOIN fixture_workers w ON w.id = p.user_id WHERE p.is_published;

DO $$
BEGIN
  IF (SELECT count(*) FROM users WHERE email LIKE '%@sls2612.example.test') <> 613 THEN
    RAISE EXCEPTION 'Fixture user count differs from plan';
  END IF;
  IF EXISTS (
    SELECT FROM attendances a JOIN fixture_workers w ON w.id = a.user_id
    LEFT JOIN fixture_workdays d ON d.user_id = a.user_id AND d.day = a.attendance_date AND d.shift_id = a.shift_id
    LEFT JOIN fixture_leave l ON l.id = a.leave_request_id
    WHERE d.user_id IS NULL OR a.satker_id <> w.site_id OR a.clock_out_at > now()
       OR a.clock_in_at > now() OR (a.leave_request_id IS NOT NULL AND
          (l.id_user <> a.user_id OR l.day <> a.attendance_date OR l.status <> 'APPROVED'))
  ) THEN
    RAISE EXCEPTION 'Fixture attendance disagrees with schedule, site, timestamp or leave';
  END IF;
END $$;

SELECT 'users' AS entity, count(*) FROM users WHERE email LIKE '%@sls2612.example.test'
UNION ALL SELECT 'satkers', count(*) FROM fixture_sites
UNION ALL SELECT 'positions', count(*) FROM fixture_positions
UNION ALL SELECT 'shifts', count(*) FROM fixture_shifts
UNION ALL SELECT 'weekly_schedules', count(*) FROM shift_weekly_schedules x JOIN fixture_workers w ON w.id = x.user_id
UNION ALL SELECT 'date_overrides', count(*) FROM shift_date_overrides x JOIN fixture_workers w ON w.id = x.user_id
UNION ALL SELECT 'holidays', count(*) FROM holidays x JOIN fixture_sites s ON s.id = x.satker_id
UNION ALL SELECT 'leave_types', count(*) FROM leave_types WHERE code LIKE 'SLS2612-%'
UNION ALL SELECT 'leave_requests', count(*) FROM fixture_leave
UNION ALL SELECT 'attendances', count(*) FROM attendances x JOIN fixture_workers w ON w.id = x.user_id
UNION ALL SELECT 'compensations', count(*) FROM employee_compensations x JOIN fixture_workers w ON w.id = x.user_id
UNION ALL SELECT 'payslips', count(*) FROM payslips x JOIN fixture_workers w ON w.id = x.user_id
UNION ALL SELECT 'audit_logs', count(*) FROM audit_logs x WHERE x.actor_id IN (SELECT id FROM fixture_admins)
UNION ALL SELECT 'revoked_refresh_history', count(*) FROM refresh_tokens x JOIN fixture_workers w ON w.id = x.user_id;
SELECT status, count(*) FROM fixture_workers GROUP BY status ORDER BY status;
SELECT min(attendance_date), max(attendance_date)
FROM attendances x JOIN fixture_workers w ON w.id = x.user_id;

\if :apply_seed
COMMIT;
\else
ROLLBACK;
\endif
