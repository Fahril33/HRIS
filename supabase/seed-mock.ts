/**
 * Idempotent relational mock data seeder for all pages (D1..D9, M1..M6, /karir).
 * Connects to Supabase using SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from apps/api/.env.
 *
 * Run:
 *   pnpm db:seed-mock
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const EMAIL_DOMAIN = process.env.EMPLOYEE_EMAIL_DOMAIN || 'karyawan.hris.local';

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Load apps/api/.env first.');
  process.exit(1);
}

const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Minimal valid 1x1 JPEG (~631 bytes, << 120 KB limit) for attendance photo previews
const SAMPLE_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
);

// Minimal valid PDF (< 1 KB, << 2 MB limit) for ESS sick notes & recruitment CVs
const buildSamplePdf = (label: string): Buffer =>
  Buffer.from(
    `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length ${44 + label.length} >> stream
BT /F1 14 Tf 30 100 Td (${label.replace(/[()\\]/g, '')}) Tj ET
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000241 00000 n 
0000000360 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
430
%%EOF`,
    'utf8',
  );

// -----------------------------------------------------------------------------
// Date helpers (UTC+7 Jakarta calendar arithmetic)
// -----------------------------------------------------------------------------
const toDateStr = (d: Date): string => d.toISOString().slice(0, 10);

function addDays(base: Date, days: number): Date {
  const copy = new Date(base.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

function getJakartaToday(): Date {
  const nowStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return new Date(`${nowStr}T00:00:00Z`);
}

function makeTimestamptz(dateStr: string, hhmm: string, tzOffset = '+07:00'): string {
  return new Date(`${dateStr}T${hhmm}:00${tzOffset}`).toISOString();
}

const isSunday = (d: Date): boolean => d.getUTCDay() === 0;

function nextWorkingDate(from: Date, offsetDays: number, holidaySet: Set<string>): string {
  let cursor = addDays(from, offsetDays);
  while (isSunday(cursor) || holidaySet.has(toDateStr(cursor))) {
    cursor = addDays(cursor, offsetDays >= 0 ? 1 : -1);
  }
  return toDateStr(cursor);
}

// -----------------------------------------------------------------------------
// Auth user helper (idempotent by auth_email)
// -----------------------------------------------------------------------------
async function listAllAuthUsers(client: SupabaseClient) {
  const map = new Map<string, string>();
  let page = 1;
  while (true) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    for (const u of data.users) {
      if (u.email) map.set(u.email.toLowerCase(), u.id);
    }
    if (data.users.length < 200) break;
    page += 1;
  }
  return map;
}

async function ensureAuthUser(
  authEmailMap: Map<string, string>,
  email: string,
  password: string,
  fullName: string,
): Promise<string> {
  const key = email.toLowerCase();
  const existing = authEmailMap.get(key);
  if (existing) return existing;

  const { data, error } = await sb.auth.admin.createUser({
    email: key,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (error || !data.user) {
    throw new Error(`Failed creating auth user ${key}: ${error?.message}`);
  }
  authEmailMap.set(key, data.user.id);
  return data.user.id;
}

async function uploadFile(bucket: string, path: string, data: Buffer, contentType: string) {
  const { error } = await sb.storage.from(bucket).upload(path, data, {
    contentType,
    upsert: true,
  });
  if (error) {
    console.warn(`[warn] upload ${bucket}/${path}: ${error.message}`);
  }
}

async function main() {
  const today = getJakartaToday();
  const todayStr = toDateStr(today);
  console.log(`[seed-mock] Seeding relational mock data relative to Jakarta date ${todayStr}...`);

  // ---------------------------------------------------------------------------
  // 1. Regions (13 operational regions)
  // ---------------------------------------------------------------------------
  const regionsPayload = [
    { code: 'JKT', name: 'DKI Jakarta & Sekitarnya', timezone: 'Asia/Jakarta', work_days: [1, 2, 3, 4, 5, 6], is_active: true },
    { code: 'JBK', name: 'Jawa Barat & Banten', timezone: 'Asia/Jakarta', work_days: [1, 2, 3, 4, 5, 6], is_active: true },
    { code: 'JTG', name: 'Jawa Tengah & DIY', timezone: 'Asia/Jakarta', work_days: [1, 2, 3, 4, 5, 6], is_active: true },
    { code: 'JTM', name: 'Jawa Timur', timezone: 'Asia/Jakarta', work_days: [1, 2, 3, 4, 5, 6], is_active: true },
    { code: 'SBU', name: 'Sumatera Bagian Utara', timezone: 'Asia/Jakarta', work_days: [1, 2, 3, 4, 5, 6], is_active: true },
    { code: 'SBT', name: 'Sumatera Bagian Tengah', timezone: 'Asia/Jakarta', work_days: [1, 2, 3, 4, 5, 6], is_active: true },
    { code: 'SBS', name: 'Sumatera Bagian Selatan', timezone: 'Asia/Jakarta', work_days: [1, 2, 3, 4, 5, 6], is_active: true },
    { code: 'KLB', name: 'Kalimantan Barat & Tengah', timezone: 'Asia/Jakarta', work_days: [1, 2, 3, 4, 5, 6], is_active: true },
    { code: 'KLT', name: 'Kalimantan Timur & Selatan', timezone: 'Asia/Makassar', work_days: [1, 2, 3, 4, 5, 6], is_active: true },
    { code: 'BNT', name: 'Bali & Nusa Tenggara', timezone: 'Asia/Makassar', work_days: [1, 2, 3, 4, 5, 6], is_active: true },
    { code: 'SLS', name: 'Sulawesi Selatan & Barat', timezone: 'Asia/Makassar', work_days: [1, 2, 3, 4, 5, 6], is_active: true },
    { code: 'SLU', name: 'Sulawesi Utara & Tengah', timezone: 'Asia/Makassar', work_days: [1, 2, 3, 4, 5, 6], is_active: true },
    { code: 'FMI', name: 'Maluku & Papua', timezone: 'Asia/Jayapura', work_days: [1, 2, 3, 4, 5, 6], is_active: true },
  ];

  const { data: regions, error: regErr } = await sb
    .from('regions')
    .upsert(regionsPayload, { onConflict: 'code' })
    .select('id, code, timezone');
  if (regErr || !regions) throw regErr;

  const regionByCode = new Map(regions.map((r) => [r.code, r]));
  const jkt = regionByCode.get('JKT')!;
  const jbk = regionByCode.get('JBK')!;
  const jtm = regionByCode.get('JTM')!;
  const bnt = regionByCode.get('BNT')!;
  const sls = regionByCode.get('SLS')!;

  // ---------------------------------------------------------------------------
  // 2. Shifts (3 default shifts per region)
  // ---------------------------------------------------------------------------
  const shiftTemplates = [
    { name: 'Shift Pagi', start_time: '08:00:00', end_time: '17:00:00', late_tolerance_minutes: 15, is_overnight: false, is_active: true },
    { name: 'Shift Siang', start_time: '14:00:00', end_time: '22:00:00', late_tolerance_minutes: 15, is_overnight: false, is_active: true },
    { name: 'Shift Malam', start_time: '22:00:00', end_time: '06:00:00', late_tolerance_minutes: 15, is_overnight: true, is_active: true },
  ];

  const shiftsPayload = regions.flatMap((r) =>
    shiftTemplates.map((s) => ({ region_id: r.id, ...s })),
  );
  const { data: shifts, error: shiftErr } = await sb
    .from('shifts')
    .upsert(shiftsPayload, { onConflict: 'region_id,name' })
    .select('id, region_id, name');
  if (shiftErr || !shifts) throw shiftErr;

  const findShift = (regionId: string, name: string) =>
    shifts.find((s) => s.region_id === regionId && s.name === name)!.id;

  // ---------------------------------------------------------------------------
  // 3. Holidays (2026 + 2027 national & regional)
  // ---------------------------------------------------------------------------
  const holidaysPayload = [
    { region_id: null, holiday_date: '2026-12-25', name: 'Hari Raya Natal 2026' },
    { region_id: null, holiday_date: '2027-01-01', name: 'Tahun Baru 2027 Masehi' },
    { region_id: null, holiday_date: '2027-03-10', name: 'Hari Raya Idul Fitri 1448 H' },
    { region_id: null, holiday_date: '2027-05-01', name: 'Hari Buruh Internasional' },
    { region_id: null, holiday_date: '2027-08-17', name: 'Hari Kemerdekaan RI' },
    { region_id: jkt.id, holiday_date: '2027-06-22', name: 'HUT DKI Jakarta (Regional)' },
    { region_id: jtm.id, holiday_date: '2027-05-31', name: 'Hari Jadi Kota Surabaya (Regional)' },
  ];

  // Partial / NULLS NOT DISTINCT constraint works with upsert ignoreDuplicates or manual check
  const { data: existingHolidays } = await sb.from('holidays').select('region_id, holiday_date');
  const holidayKeys = new Set(
    (existingHolidays ?? []).map((h) => `${h.region_id ?? 'NAT'}|${h.holiday_date}`),
  );
  const newHolidays = holidaysPayload.filter(
    (h) => !holidayKeys.has(`${h.region_id ?? 'NAT'}|${h.holiday_date}`),
  );
  if (newHolidays.length > 0) {
    const { error: hErr } = await sb.from('holidays').insert(newHolidays);
    if (hErr) throw hErr;
  }
  const holidaySet = new Set(holidaysPayload.map((h) => h.holiday_date));

  // ---------------------------------------------------------------------------
  // 4. Work Locations (D2 Geofencing)
  // ---------------------------------------------------------------------------
  const locationsPayload = [
    { region_id: jkt.id, name: 'Menara Sudirman (Client A)', address: 'Jl. Jend. Sudirman Kav. 52, Jakarta Selatan', latitude: -6.208763, longitude: 106.845599, radius_meters: 150, is_active: true },
    { region_id: jkt.id, name: 'Kawasan Industri Pulogadung', address: 'Jl. Raya Bekasi Km 21, Jakarta Timur', latitude: -6.1912, longitude: 106.9065, radius_meters: 200, is_active: true },
    { region_id: jkt.id, name: 'RS Mitra Kemayoran (Client C)', address: 'Jl. HBR Motik, Kemayoran, Jakarta Pusat', latitude: -6.1508, longitude: 106.8549, radius_meters: 100, is_active: true },
    { region_id: jbk.id, name: 'Gudang MM2100 Cikarang', address: 'Kawasan Industri MM2100 Blok B-4, Bekasi', latitude: -6.3005, longitude: 107.0938, radius_meters: 250, is_active: true },
    { region_id: jtm.id, name: 'Pabrik Rungkut SIER Surabaya', address: 'Jl. Rungkut Industri Raya No. 18, Surabaya', latitude: -7.3264, longitude: 112.7621, radius_meters: 200, is_active: true },
    { region_id: bnt.id, name: 'Nusa Dua Resort Bali', address: 'Kawasan ITDC Lot NW-2, Badung, Bali', latitude: -8.7985, longitude: 115.2269, radius_meters: 150, is_active: true },
    { region_id: sls.id, name: 'Kantor Cabang Losari Makassar', address: 'Jl. Penghibur No. 24, Makassar', latitude: -5.147665, longitude: 119.432732, radius_meters: 120, is_active: true },
  ];

  const { data: workLocs, error: locErr } = await sb
    .from('work_locations')
    .upsert(locationsPayload, { onConflict: 'region_id,name' })
    .select('id, region_id, name, latitude, longitude');
  if (locErr || !workLocs) throw locErr;

  const locByName = new Map(workLocs.map((l) => [l.name, l]));

  // ---------------------------------------------------------------------------
  // 5. Deduction Rules (D3)
  // ---------------------------------------------------------------------------
  const { data: existingRules } = await sb.from('deduction_rules').select('rule_name, region_id');
  const ruleKeys = new Set((existingRules ?? []).map((r) => `${r.region_id ?? 'GLOBAL'}|${r.rule_name}`));
  const rulesToInsert = [
    { region_id: null, rule_name: 'Potongan Alpha (100% Gaji Harian)', category: 'alpha', calc_type: 'percentage_daily', amount: 100, min_threshold: null, max_threshold: null, is_active: true },
    { region_id: null, rule_name: 'Terlambat Tier 1 (1–30 Menit)', category: 'late', calc_type: 'fixed_amount', amount: 25000, min_threshold: 1, max_threshold: 30, is_active: true },
    { region_id: null, rule_name: 'Terlambat Tier 2 (31–60 Menit)', category: 'late', calc_type: 'fixed_amount', amount: 50000, min_threshold: 31, max_threshold: 60, is_active: true },
    { region_id: null, rule_name: 'Terlambat Tier 3 (>60 Menit)', category: 'late', calc_type: 'fixed_amount', amount: 100000, min_threshold: 61, max_threshold: null, is_active: true },
    { region_id: null, rule_name: 'Pulang Cepat (Per Menit)', category: 'early_leave', calc_type: 'per_minute', amount: 1000, min_threshold: 1, max_threshold: null, is_active: true },
    { region_id: null, rule_name: 'Tidak Absen Pulang (50% Gaji Harian)', category: 'no_clock_out', calc_type: 'percentage_daily', amount: 50, min_threshold: null, max_threshold: null, is_active: true },
    { region_id: null, rule_name: 'Izin Tidak Dibayar (100% Gaji Harian)', category: 'unpaid_leave', calc_type: 'percentage_daily', amount: 100, min_threshold: null, max_threshold: null, is_active: true },
    { region_id: jkt.id, rule_name: 'Override DKI: Terlambat Tier 1 (1–30 Menit)', category: 'late', calc_type: 'fixed_amount', amount: 30000, min_threshold: 1, max_threshold: 30, is_active: true },
  ].filter((r) => !ruleKeys.has(`${r.region_id ?? 'GLOBAL'}|${r.rule_name}`));

  if (rulesToInsert.length > 0) {
    const { error: ruleErr } = await sb.from('deduction_rules').insert(rulesToInsert);
    if (ruleErr) throw ruleErr;
  }

  // ---------------------------------------------------------------------------
  // 6. Demo Users & Employees (Auth + users_profile + employee_shifts)
  // ---------------------------------------------------------------------------
  const authUsersMap = await listAllAuthUsers(sb);

  // Pick up existing super_admin (do NOT clobber user's SUP001)
  const { data: existingProfiles } = await sb
    .from('users_profile')
    .select('id, employee_code, role');
  const superAdmin = (existingProfiles ?? []).find((p) => p.role === 'super_admin');
  let superAdminId = superAdmin?.id;
  if (!superAdminId) {
    superAdminId = await ensureAuthUser(authUsersMap, 'superadmin@absensipro.id', 'Password123!', 'Super Admin');
    await sb.from('users_profile').upsert({
      id: superAdminId,
      employee_code: 'SUP001',
      full_name: 'Super Admin',
      email: 'superadmin@absensipro.id',
      auth_email: 'superadmin@absensipro.id',
      role: 'super_admin',
      region_id: null,
      is_active: true,
    }, { onConflict: 'id' });
  }

  const accountsSpec = [
    {
      employee_code: 'ADM-JKT',
      full_name: 'Hendra Wijaya (Admin JKT)',
      email: 'admin.jkt@absensipro.id',
      auth_email: 'admin.jkt@absensipro.id',
      phone: '081210000001',
      role: 'branch_admin',
      region_id: jkt.id,
      work_location_id: null,
      position: 'Koordinator Wilayah DKI',
      base_salary: 8500000,
      is_flexible_location: false,
      contract_start: '2025-01-01',
      contract_end: '2027-12-31',
      shift_name: null,
    },
    {
      employee_code: 'ADM-JTM',
      full_name: 'Ratna Sari (Admin JTM)',
      email: 'admin.jtm@absensipro.id',
      auth_email: 'admin.jtm@absensipro.id',
      phone: '081210000002',
      role: 'branch_admin',
      region_id: jtm.id,
      work_location_id: null,
      position: 'Koordinator Wilayah Jatim',
      base_salary: 8000000,
      is_flexible_location: false,
      contract_start: '2025-02-01',
      contract_end: '2027-12-31',
      shift_name: null,
    },
    {
      employee_code: 'JKT001',
      full_name: 'Budi Santoso',
      email: 'budi.santoso@absensipro.id',
      auth_email: `jkt001@${EMAIL_DOMAIN}`,
      phone: '081290001001',
      role: 'employee',
      region_id: jkt.id,
      work_location_id: locByName.get('Menara Sudirman (Client A)')!.id,
      position: 'Security Officer Senior',
      base_salary: 5400000,
      is_flexible_location: false,
      contract_start: '2026-01-01',
      contract_end: '2027-06-30',
      shift_name: 'Shift Pagi',
    },
    {
      employee_code: 'JKT002',
      full_name: 'Andi Pratama',
      email: null,
      auth_email: `jkt002@${EMAIL_DOMAIN}`,
      phone: '081290001002',
      role: 'employee',
      region_id: jkt.id,
      work_location_id: locByName.get('Menara Sudirman (Client A)')!.id,
      position: 'Kurir & Messenger Mobile',
      base_salary: 4900000,
      is_flexible_location: true,
      contract_start: '2026-03-01',
      contract_end: '2027-03-01',
      shift_name: 'Shift Pagi',
    },
    {
      employee_code: 'JKT003',
      full_name: 'Rudi Hartono',
      email: null,
      auth_email: `jkt003@${EMAIL_DOMAIN}`,
      phone: '081290001003',
      role: 'employee',
      region_id: jkt.id,
      work_location_id: locByName.get('Kawasan Industri Pulogadung')!.id,
      position: 'Danru Security Malam',
      base_salary: 5800000,
      is_flexible_location: false,
      contract_start: '2026-01-01',
      contract_end: toDateStr(addDays(today, 12)), // Contract expiring <= 30 days alert!
      shift_name: 'Shift Malam',
    },
    {
      employee_code: 'JKT004',
      full_name: 'Siti Aminah',
      email: 'siti.aminah@absensipro.id',
      auth_email: `jkt004@${EMAIL_DOMAIN}`,
      phone: '081290001004',
      role: 'employee',
      region_id: jkt.id,
      work_location_id: locByName.get('RS Mitra Kemayoran (Client C)')!.id,
      position: 'Housekeeping Medis',
      base_salary: 4700000,
      is_flexible_location: false,
      contract_start: '2026-02-15',
      contract_end: '2027-02-15',
      shift_name: 'Shift Pagi',
    },
    {
      employee_code: 'JKT005',
      full_name: 'Dewi Lestari',
      email: 'dewi.lestari@absensipro.id',
      auth_email: `jkt005@${EMAIL_DOMAIN}`,
      phone: '081290001005',
      role: 'employee',
      region_id: jkt.id,
      work_location_id: locByName.get('Menara Sudirman (Client A)')!.id,
      position: 'Front Desk Receptionist',
      base_salary: 5200000,
      is_flexible_location: false,
      contract_start: '2025-12-20',
      contract_end: toDateStr(addDays(today, 22)), // Contract expiring <= 30 days alert!
      shift_name: 'Shift Pagi',
    },
    {
      employee_code: 'JBK001',
      full_name: 'Dedi Kurniawan',
      email: null,
      auth_email: `jbk001@${EMAIL_DOMAIN}`,
      phone: '081290002001',
      role: 'employee',
      region_id: jbk.id,
      work_location_id: locByName.get('Gudang MM2100 Cikarang')!.id,
      position: 'Operator Gudang & Logistik',
      base_salary: 5200000,
      is_flexible_location: false,
      contract_start: '2026-01-10',
      contract_end: '2027-07-10',
      shift_name: 'Shift Siang',
    },
    {
      employee_code: 'JTM001',
      full_name: 'Rina Wijaya',
      email: 'rina.wijaya@absensipro.id',
      auth_email: `jtm001@${EMAIL_DOMAIN}`,
      phone: '081290003001',
      role: 'employee',
      region_id: jtm.id,
      work_location_id: locByName.get('Pabrik Rungkut SIER Surabaya')!.id,
      position: 'Quality Control Line A',
      base_salary: 4850000,
      is_flexible_location: false,
      contract_start: '2026-01-01',
      contract_end: '2027-12-31',
      shift_name: 'Shift Pagi',
    },
    {
      employee_code: 'SLS001',
      full_name: 'Daeng Arif',
      email: null,
      auth_email: `sls001@${EMAIL_DOMAIN}`,
      phone: '081290004001',
      role: 'employee',
      region_id: sls.id,
      work_location_id: locByName.get('Kantor Cabang Losari Makassar')!.id,
      position: 'Teknisi Maintenance',
      base_salary: 4600000,
      is_flexible_location: true,
      contract_start: '2026-04-01',
      contract_end: '2027-04-01',
      shift_name: 'Shift Pagi',
    },
  ] as const;

  const userByCode = new Map<string, { id: string; region_id: string; work_location_id: string | null; base_salary: number; shift_id: string | null }>();

  for (const spec of accountsSpec) {
    // Check if employee_code already exists (maybe with another auth_email)
    const { data: existingProf } = await sb
      .from('users_profile')
      .select('id, auth_email')
      .eq('employee_code', spec.employee_code)
      .maybeSingle();

    const userId = existingProf
      ? existingProf.id
      : await ensureAuthUser(authUsersMap, spec.auth_email, 'Password123!', spec.full_name);

    const { error: profErr } = await sb.from('users_profile').upsert(
      {
        id: userId,
        employee_code: spec.employee_code,
        full_name: spec.full_name,
        email: spec.email,
        auth_email: existingProf?.auth_email ?? spec.auth_email,
        phone: spec.phone,
        role: spec.role,
        region_id: spec.region_id,
        work_location_id: spec.work_location_id,
        position: spec.position,
        base_salary: spec.base_salary,
        annual_leave_quota: 12,
        is_flexible_location: spec.is_flexible_location,
        contract_start: spec.contract_start,
        contract_end: spec.contract_end,
        is_active: true,
      },
      { onConflict: 'id' },
    );
    if (profErr) throw profErr;

    const shiftId = spec.shift_name ? findShift(spec.region_id, spec.shift_name) : null;
    userByCode.set(spec.employee_code, {
      id: userId,
      region_id: spec.region_id,
      work_location_id: spec.work_location_id,
      base_salary: spec.base_salary,
      shift_id: shiftId,
    });

    if (shiftId) {
      const { data: existingShiftAssign } = await sb
        .from('employee_shifts')
        .select('id')
        .eq('employee_id', userId)
        .eq('effective_date', '2026-01-01')
        .maybeSingle();
      if (!existingShiftAssign) {
        const { error: esErr } = await sb.from('employee_shifts').insert({
          employee_id: userId,
          shift_id: shiftId,
          effective_date: '2026-01-01',
          is_off_day: false,
        });
        if (esErr) throw esErr;
      }
    }
  }

  // Add one daily shift override (JKT004 Shift Siang on next working day)
  const jkt004 = userByCode.get('JKT004')!;
  const overrideDate = nextWorkingDate(today, 2, holidaySet);
  const { data: existingOv } = await sb
    .from('employee_shifts')
    .select('id')
    .eq('employee_id', jkt004.id)
    .eq('specific_date', overrideDate)
    .maybeSingle();
  if (!existingOv) {
    await sb.from('employee_shifts').insert({
      employee_id: jkt004.id,
      shift_id: findShift(jkt.id, 'Shift Siang'),
      specific_date: overrideDate,
      is_off_day: false,
    });
  }

  // ---------------------------------------------------------------------------
  // 7. Attendances + Real Private Bucket Selfies (D1, D7, M2, M3)
  // ---------------------------------------------------------------------------
  const employeeCodes = ['JKT001', 'JKT002', 'JKT003', 'JKT004', 'JKT005', 'JBK001', 'JTM001', 'SLS001'];

  // Upload sample photo once per employee per sample day
  const jkt001 = userByCode.get('JKT001')!;
  const jkt002 = userByCode.get('JKT002')!;
  const jkt003 = userByCode.get('JKT003')!;
  const jkt005 = userByCode.get('JKT005')!;
  const jbk001 = userByCode.get('JBK001')!;
  const jtm001 = userByCode.get('JTM001')!;
  const sls001 = userByCode.get('SLS001')!;

  const samplePhotoIn = `${jkt001.id}/${todayStr}/sample-in.jpg`;
  const samplePhotoOut = `${jkt001.id}/${todayStr}/sample-out.jpg`;
  await uploadFile('attendance-photos', samplePhotoIn, SAMPLE_JPEG, 'image/jpeg');
  await uploadFile('attendance-photos', samplePhotoOut, SAMPLE_JPEG, 'image/jpeg');

  const attendanceRows: Array<Record<string, unknown>> = [];

  // Historical days (past 14 working days, NOT today) so every employee has rich M3 & D7 history
  for (let offset = 1; offset <= 16; offset++) {
    const d = addDays(today, -offset);
    if (isSunday(d)) continue;
    const dStr = toDateStr(d);
    if (holidaySet.has(dStr)) continue;

    for (let idx = 0; idx < employeeCodes.length; idx++) {
      const code = employeeCodes[idx]!;
      const emp = userByCode.get(code)!;
      const loc = workLocs.find((l) => l.id === emp.work_location_id)!;
      const tzOff = emp.region_id === sls.id ? '+08:00' : '+07:00';

      // Create deterministic mix of statuses across employees & days
      const mod = (offset + idx) % 11;
      let status = 'present';
      let lateMinutes = 0;
      let earlyMinutes = 0;
      let isOutside = false;
      let notes: string | null = null;
      let inTime = '07:54';
      let outTime: string | null = '17:06';

      if (emp.shift_id === findShift(jkt.id, 'Shift Malam')) {
        inTime = '21:55';
        outTime = '06:05';
      } else if (emp.shift_id === findShift(jbk.id, 'Shift Siang')) {
        inTime = '13:52';
        outTime = '22:04';
      }

      if (mod === 2) {
        status = 'late';
        lateMinutes = 22;
        inTime = emp.shift_id === findShift(jbk.id, 'Shift Siang') ? '14:37' : '08:37';
      } else if (mod === 5) {
        status = 'late';
        lateMinutes = 45;
        inTime = '09:00';
      } else if (mod === 7 && code === 'JKT004') {
        status = 'early_leave';
        earlyMinutes = 30;
        outTime = '16:30';
      } else if (mod === 8 && code === 'JKT004') {
        status = 'alpha';
        outTime = null;
        notes = 'Otomatis ditandai alpha oleh sistem';
      } else if (mod === 9 && code === 'JBK001') {
        status = 'no_clock_out';
        outTime = null;
      } else if (mod === 4 && (code === 'JKT002' || code === 'SLS001')) {
        isOutside = true;
        notes = 'Kunjungan pengiriman dokumen klien di lapangan';
      }

      const inPhotoPath = `${emp.id}/${dStr}/in.jpg`;
      const outPhotoPath = `${emp.id}/${dStr}/out.jpg`;
      if (offset <= 3 && status !== 'alpha') {
        await uploadFile('attendance-photos', inPhotoPath, SAMPLE_JPEG, 'image/jpeg');
        if (outTime) await uploadFile('attendance-photos', outPhotoPath, SAMPLE_JPEG, 'image/jpeg');
      }

      if (status === 'alpha') {
        attendanceRows.push({
          employee_id: emp.id,
          region_id: emp.region_id,
          work_location_id: emp.work_location_id,
          shift_id: emp.shift_id,
          attendance_date: dStr,
          status: 'alpha',
          late_minutes: 0,
          early_leave_minutes: 0,
          is_outside_radius: false,
          notes,
        });
      } else {
        attendanceRows.push({
          employee_id: emp.id,
          region_id: emp.region_id,
          work_location_id: emp.work_location_id,
          shift_id: emp.shift_id,
          attendance_date: dStr,
          clock_in_at: makeTimestamptz(dStr, inTime, tzOff),
          clock_in_lat: Number(loc.latitude) + (isOutside ? 0.012 : 0.0001),
          clock_in_lng: Number(loc.longitude) + (isOutside ? 0.008 : 0.0001),
          clock_in_accuracy_m: 12.5,
          clock_in_distance_m: isOutside ? 1420 : 18.4,
          clock_in_photo_path: offset <= 3 ? inPhotoPath : samplePhotoIn,
          clock_out_at: outTime
            ? makeTimestamptz(
                emp.shift_id === findShift(jkt.id, 'Shift Malam') ? toDateStr(addDays(d, 1)) : dStr,
                outTime,
                tzOff,
              )
            : null,
          clock_out_lat: outTime ? Number(loc.latitude) + 0.0001 : null,
          clock_out_lng: outTime ? Number(loc.longitude) + 0.0001 : null,
          clock_out_accuracy_m: outTime ? 14.0 : null,
          clock_out_distance_m: outTime ? 15.2 : null,
          clock_out_photo_path: outTime ? (offset <= 3 ? outPhotoPath : samplePhotoOut) : null,
          late_minutes: lateMinutes,
          early_leave_minutes: earlyMinutes,
          status,
          is_outside_radius: isOutside,
          notes,
        });
      }
    }
  }

  // TODAY's live attendance mix for D1 Dashboard KPI:
  // - JKT001: NOT clocked in yet -> user can test Live Selfie Clock In as JKT001!
  // - JKT002: Clocked in outside radius (flexible) WITHOUT clock-out -> user can test Clock Out as JKT002!
  // - JKT004, JKT005, JBK001, JTM001, SLS001: already clocked in (present/late) for live feed!
  const todaySamples = [
    { emp: jkt002, inTime: '08:04', status: 'present', late: 0, outside: true, notes: 'Antar kontrak ke client SCBD' },
    { emp: jkt004, inTime: '08:28', status: 'late', late: 13, outside: false, notes: null },
    { emp: jkt005, inTime: '07:51', status: 'present', late: 0, outside: false, notes: null },
    { emp: jbk001, inTime: '07:58', status: 'present', late: 0, outside: false, notes: null },
    { emp: jtm001, inTime: '08:32', status: 'late', late: 17, outside: false, notes: null },
    { emp: sls001, inTime: '07:55', status: 'present', late: 0, outside: true, notes: 'Pengecekan panel kantor cabang' },
  ];

  for (const s of todaySamples) {
    const loc = workLocs.find((l) => l.id === s.emp.work_location_id)!;
    const tzOff = s.emp.region_id === sls.id ? '+08:00' : '+07:00';
    const inPhoto = `${s.emp.id}/${todayStr}/today-in.jpg`;
    await uploadFile('attendance-photos', inPhoto, SAMPLE_JPEG, 'image/jpeg');

    attendanceRows.push({
      employee_id: s.emp.id,
      region_id: s.emp.region_id,
      work_location_id: s.emp.work_location_id,
      shift_id: s.emp.shift_id,
      attendance_date: todayStr,
      clock_in_at: makeTimestamptz(todayStr, s.inTime, tzOff),
      clock_in_lat: Number(loc.latitude) + (s.outside ? 0.011 : 0.0001),
      clock_in_lng: Number(loc.longitude) + (s.outside ? 0.007 : 0.0001),
      clock_in_accuracy_m: 11.2,
      clock_in_distance_m: s.outside ? 1310 : 14.8,
      clock_in_photo_path: inPhoto,
      late_minutes: s.late,
      early_leave_minutes: 0,
      status: s.status,
      is_outside_radius: s.outside,
      notes: s.notes,
    });
  }

  const { error: attErr } = await sb
    .from('attendances')
    .upsert(attendanceRows, { onConflict: 'employee_id,attendance_date', ignoreDuplicates: true });
  if (attErr) throw attErr;

  // ---------------------------------------------------------------------------
  // 8. ESS Requests + Private Bucket Attachments (D8 & M4)
  // ---------------------------------------------------------------------------
  const sickPdfJkt004 = `${jkt004.id}/surat-dokter-mock.pdf`;
  const sickPdfJkt005 = `${jkt005.id}/surat-dokter-dewi.pdf`;
  await uploadFile('ess-attachments', sickPdfJkt004, buildSamplePdf('Surat Keterangan Dokter - Siti Aminah'), 'application/pdf');
  await uploadFile('ess-attachments', sickPdfJkt005, buildSamplePdf('Surat Keterangan Dokter - Dewi Lestari'), 'application/pdf');

  const { data: existingEss } = await sb.from('ess_requests').select('employee_id, type, start_date');
  const essKeySet = new Set((existingEss ?? []).map((e) => `${e.employee_id}|${e.type}|${e.start_date}`));

  const dOvertime = nextWorkingDate(today, 0, holidaySet);
  const dSickPending = nextWorkingDate(today, 1, holidaySet);
  const dLeaveStart = nextWorkingDate(today, 4, holidaySet);
  const dLeaveEnd = nextWorkingDate(new Date(`${dLeaveStart}T00:00:00Z`), 1, holidaySet);
  const dPermitPending = nextWorkingDate(today, 3, holidaySet);
  const dPastApprovedStart = nextWorkingDate(today, -18, holidaySet);
  const dPastApprovedEnd = nextWorkingDate(new Date(`${dPastApprovedStart}T00:00:00Z`), 1, holidaySet);
  const dPastSick = nextWorkingDate(today, -17, holidaySet);
  const dRejectedUnpaid = nextWorkingDate(today, 5, holidaySet);

  const essCandidates = [
    {
      employee_id: jkt001.id,
      region_id: jkt.id,
      type: 'overtime',
      start_date: dOvertime,
      end_date: dOvertime,
      start_time: '18:00:00',
      end_time: '21:00:00',
      reason: 'Pengawalan lembur audit inventaris gedung Menara Sudirman',
      attachment_path: null,
      status: 'pending',
    },
    {
      employee_id: jkt004.id,
      region_id: jkt.id,
      type: 'sick',
      start_date: dSickPending,
      end_date: dSickPending,
      reason: 'Demam tinggi & istirahat sesuai surat dokter klinik',
      attachment_path: sickPdfJkt004,
      status: 'pending',
    },
    {
      employee_id: jbk001.id,
      region_id: jbk.id,
      type: 'annual_leave',
      start_date: dLeaveStart,
      end_date: dLeaveEnd,
      reason: 'Keperluan keluarga di Bandung (cuti tahunan)',
      attachment_path: null,
      status: 'pending',
    },
    {
      employee_id: jtm001.id,
      region_id: jtm.id,
      type: 'paid_permit',
      start_date: dPermitPending,
      end_date: dPermitPending,
      reason: 'Mengurus perpanjangan dokumen kependudukan di Disdukcapil',
      attachment_path: null,
      status: 'pending',
    },
    {
      employee_id: sls001.id,
      region_id: sls.id,
      type: 'annual_leave',
      start_date: dPastApprovedStart,
      end_date: dPastApprovedEnd,
      reason: 'Cuti tahunan acara keluarga di Parepare',
      attachment_path: null,
      status: 'approved',
      reviewed_by: superAdminId,
      reviewed_at: new Date().toISOString(),
      review_notes: 'Disetujui, pekerjaan telah didelegasikan',
    },
    {
      employee_id: jkt005.id,
      region_id: jkt.id,
      type: 'sick',
      start_date: dPastSick,
      end_date: dPastSick,
      reason: 'Sakit flu berat dengan surat keterangan dokter',
      attachment_path: sickPdfJkt005,
      status: 'approved',
      reviewed_by: userByCode.get('ADM-JKT')!.id,
      reviewed_at: new Date().toISOString(),
      review_notes: 'Lekas sembuh',
    },
    {
      employee_id: jkt002.id,
      region_id: jkt.id,
      type: 'unpaid_leave',
      start_date: dRejectedUnpaid,
      end_date: dRejectedUnpaid,
      reason: 'Izin keperluan pribadi mendadak',
      attachment_path: null,
      status: 'rejected',
      reviewed_by: userByCode.get('ADM-JKT')!.id,
      reviewed_at: new Date().toISOString(),
      review_notes: 'Jadwal pengiriman padat, mohon ajukan ulang minggu depan',
    },
  ];

  for (const ess of essCandidates) {
    if (essKeySet.has(`${ess.employee_id}|${ess.type}|${ess.start_date}`)) continue;
    const { error: eErr } = await sb.from('ess_requests').insert(ess);
    if (eErr) {
      console.warn(`[warn] ess_requests insert (${ess.type} ${ess.start_date}): ${eErr.message}`);
    }
  }

  // ---------------------------------------------------------------------------
  // 9. Monthly Deductions — Finalized (Prev Month) & Draft (Current Month) (D3, D5, M5)
  // ---------------------------------------------------------------------------
  const curMonth = today.getUTCMonth() + 1;
  const curYear = today.getUTCFullYear();
  const prevMonth = curMonth === 1 ? 12 : curMonth - 1;
  const prevYear = curMonth === 1 ? curYear - 1 : curYear;

  const monthlyRows: Array<Record<string, unknown>> = [];

  for (let i = 0; i < employeeCodes.length; i++) {
    const code = employeeCodes[i]!;
    const emp = userByCode.get(code)!;
    const dailyRate = Math.round((emp.base_salary / 26) * 100) / 100;
    const alphaCount = code === 'JKT004' ? 1 : 0;
    const lateMins = i % 2 === 0 ? 42 : 18;
    const noClockOut = code === 'JBK001' ? 1 : 0;

    const alphaAmt = alphaCount * dailyRate;
    const lateAmt = lateMins > 30 ? 50000 : 25000;
    const ncoAmt = noClockOut * Math.round(dailyRate * 0.5);
    const prevTotal = Math.round((alphaAmt + lateAmt + ncoAmt) * 100) / 100;

    // Previous month: FINALIZED (shows in M5 Slip Gaji & D5 Admin Slip Gaji!)
    monthlyRows.push({
      employee_id: emp.id,
      region_id: emp.region_id,
      period_month: prevMonth,
      period_year: prevYear,
      working_days_basis: 26,
      total_alpha: alphaCount,
      total_late_minutes: lateMins,
      total_early_leave_minutes: 0,
      total_no_clock_out: noClockOut,
      total_unpaid_leave: 0,
      total_deduction_amount: prevTotal,
      breakdown_json: {
        daily_rate: dailyRate,
        generated_at: new Date().toISOString(),
        items: [
          ...(alphaCount > 0
            ? [{ category: 'alpha', rule_id: null, rule_name: 'Potongan Alpha (100% Gaji Harian)', calc_type: 'percentage_daily', occurrences: alphaCount, minutes: 0, amount: alphaAmt }]
            : []),
          { category: 'late', rule_id: null, rule_name: lateMins > 30 ? 'Terlambat Tier 2 (31–60 Menit)' : 'Terlambat Tier 1 (1–30 Menit)', calc_type: 'fixed_amount', occurrences: 1, minutes: lateMins, amount: lateAmt },
          ...(noClockOut > 0
            ? [{ category: 'no_clock_out', rule_id: null, rule_name: 'Tidak Absen Pulang (50% Gaji Harian)', calc_type: 'percentage_daily', occurrences: noClockOut, minutes: 0, amount: ncoAmt }]
            : []),
        ],
      },
      manual_adjustment: 0,
      adjustment_note: null,
      status: 'finalized',
      finalized_by: superAdminId,
      finalized_at: new Date().toISOString(),
    });

    // Current month: DRAFT (ready for D3 Generator, Adjustment & Finalize!)
    const curLateMins = code === 'JKT004' ? 52 : 20;
    const curLateAmt = curLateMins > 30 ? 50000 : 25000;
    const curAlpha = code === 'JKT004' ? 1 : 0;
    const curAlphaAmt = curAlpha * dailyRate;
    const adj = code === 'JKT001' ? -15000 : 0;
    const curTotal = Math.max(0, Math.round((curAlphaAmt + curLateAmt + adj) * 100) / 100);

    monthlyRows.push({
      employee_id: emp.id,
      region_id: emp.region_id,
      period_month: curMonth,
      period_year: curYear,
      working_days_basis: 26,
      total_alpha: curAlpha,
      total_late_minutes: curLateMins,
      total_early_leave_minutes: code === 'JKT004' ? 30 : 0,
      total_no_clock_out: 0,
      total_unpaid_leave: 0,
      total_deduction_amount: curTotal,
      breakdown_json: {
        daily_rate: dailyRate,
        generated_at: new Date().toISOString(),
        items: [
          ...(curAlpha > 0
            ? [{ category: 'alpha', rule_id: null, rule_name: 'Potongan Alpha (100% Gaji Harian)', calc_type: 'percentage_daily', occurrences: curAlpha, minutes: 0, amount: curAlphaAmt }]
            : []),
          { category: 'late', rule_id: null, rule_name: curLateMins > 30 ? 'Terlambat Tier 2 (31–60 Menit)' : 'Terlambat Tier 1 (1–30 Menit)', calc_type: 'fixed_amount', occurrences: 1, minutes: curLateMins, amount: curLateAmt },
        ],
      },
      manual_adjustment: adj,
      adjustment_note: adj !== 0 ? 'Keringanan keterlambatan akibat gangguan jaringan lobi' : null,
      status: 'draft',
      finalized_by: null,
      finalized_at: null,
    });
  }

  const { error: mdErr } = await sb
    .from('monthly_deductions')
    .upsert(monthlyRows, { onConflict: 'employee_id,period_month,period_year', ignoreDuplicates: true });
  if (mdErr) throw mdErr;

  // ---------------------------------------------------------------------------
  // 10. Job Postings & Applicants across all 5 pipeline stages (D4 & /karir)
  // ---------------------------------------------------------------------------
  const { data: existingJobs } = await sb.from('job_postings').select('id, title, region_id');
  const jobMap = new Map((existingJobs ?? []).map((j) => [`${j.region_id}|${j.title}`, j.id]));

  const jobsSpec = [
    {
      region_id: jkt.id,
      title: 'Security Gedung Perkantoran (Sudirman)',
      description: 'Bertanggung jawab atas keamanan area lobi, kontrol akses tamu, dan patroli rutin gedung perkantoran area Sudirman SCBD.',
      requirements: 'Minimal SMA/SMK, memiliki sertifikat Gada Pratama diutamakan, siap kerja sistem shift.',
      quota: 5,
      status: 'open',
      closes_at: toDateStr(addDays(today, 30)),
      created_by: superAdminId,
    },
    {
      region_id: jkt.id,
      title: 'Kurir & Messenger Operasional',
      description: 'Pengantaran dokumen kontrak dan logistik antar kantor klien di area Jabodetabek menggunakan kendaraan operasional.',
      requirements: 'Memiliki SIM C aktif, memahami rute Jabodetabek, terbiasa menggunakan aplikasi absensi mobile.',
      quota: 8,
      status: 'open',
      closes_at: toDateStr(addDays(today, 25)),
      created_by: superAdminId,
    },
    {
      region_id: jbk.id,
      title: 'Operator Gudang & Logistik MM2100',
      description: 'Menangani penerimaan barang, pengepakan, dan stok opname harian di gudang klien kawasan industri Cikarang.',
      requirements: 'Minimal SMA/SMK, teliti, bersedia kerja shift pagi/siang.',
      quota: 4,
      status: 'open',
      closes_at: toDateStr(addDays(today, 20)),
      created_by: superAdminId,
    },
    {
      region_id: jtm.id,
      title: 'Staff Cleaning Service Industri',
      description: 'Menjaga kebersihan area produksi dan kantor manajemen di kawasan industri Rungkut Surabaya.',
      requirements: 'Jujur, cekatan, penempatan Surabaya Timur.',
      quota: 6,
      status: 'draft',
      closes_at: null,
      created_by: userByCode.get('ADM-JTM')!.id,
    },
  ];

  for (const job of jobsSpec) {
    const key = `${job.region_id}|${job.title}`;
    if (jobMap.has(key)) continue;
    const { data: inserted, error: jErr } = await sb
      .from('job_postings')
      .insert(job)
      .select('id')
      .single();
    if (jErr) throw jErr;
    jobMap.set(key, inserted.id);
  }

  const jobSecId = jobMap.get(`${jkt.id}|Security Gedung Perkantoran (Sudirman)`)!;
  const jobKurirId = jobMap.get(`${jkt.id}|Kurir & Messenger Operasional`)!;
  const jobGudangId = jobMap.get(`${jbk.id}|Operator Gudang & Logistik MM2100`)!;

  const applicantsSpec = [
    {
      job_posting_id: jobSecId,
      full_name: 'Fajar Nugroho',
      nik: '3174011205960001',
      email: 'fajar.nugroho@mail.test',
      phone: '081388001101',
      education: 'SMA / Gada Pratama',
      cv_path: 'public/cv-fajar-nugroho.pdf',
      stage: 'applied',
      notes: 'Baru mendaftar via portal karir',
    },
    {
      job_posting_id: jobSecId,
      full_name: 'Bagus Prakoso',
      nik: '3174012207940002',
      email: 'bagus.prakoso@mail.test',
      phone: '081388001102',
      education: 'SMK Teknik',
      cv_path: 'public/cv-bagus-prakoso.pdf',
      stage: 'screening',
      notes: 'Berkas KTP & sertifikat Gada Pratama lengkap',
    },
    {
      job_posting_id: jobKurirId,
      full_name: 'Dimas Saputra',
      nik: '3175021503980003',
      email: 'dimas.saputra@mail.test',
      phone: '081388001103',
      education: 'SMA IPS',
      cv_path: 'public/cv-dimas-saputra.pdf',
      stage: 'interview',
      notes: 'Jadwal interview besok pukul 10:00 WIB',
    },
    {
      job_posting_id: jobSecId,
      full_name: 'Wahyu Ramadhan',
      nik: '3174030809950004',
      email: 'wahyu.ramadhan@mail.test',
      phone: '081388001104',
      education: 'SMA + Pengalaman Security 3 Tahun',
      cv_path: 'public/cv-wahyu-ramadhan.pdf',
      stage: 'accepted',
      notes: 'Siap dikonversi menjadi karyawan penempatan Sudirman',
    },
    {
      job_posting_id: jobGudangId,
      full_name: 'Eko Prasetyo',
      nik: '3216051104970005',
      email: 'eko.prasetyo@mail.test',
      phone: '081388001105',
      education: 'SMK Logistik',
      cv_path: 'public/cv-eko-prasetyo.pdf',
      stage: 'accepted',
      notes: 'Lolos tes fisik & wawancara user gudang MM2100',
    },
    {
      job_posting_id: jobKurirId,
      full_name: 'Hadi Susanto',
      nik: '3174091911920006',
      email: null,
      phone: '081388001106',
      education: 'SMP',
      cv_path: 'public/cv-hadi-susanto.pdf',
      stage: 'rejected',
      notes: 'Belum memiliki SIM C aktif',
    },
  ];

  for (const app of applicantsSpec) {
    await uploadFile('recruitment-cvs', app.cv_path, buildSamplePdf(`Curriculum Vitae - ${app.full_name}`), 'application/pdf');
    const { data: existingApp } = await sb
      .from('applicants')
      .select('id')
      .eq('job_posting_id', app.job_posting_id)
      .eq('nik', app.nik)
      .maybeSingle();
    if (!existingApp) {
      const { error: aErr } = await sb.from('applicants').insert(app);
      if (aErr) throw aErr;
    }
  }

  // ---------------------------------------------------------------------------
  // 11. Audit Logs sample entries (D9)
  // ---------------------------------------------------------------------------
  const { data: existingAudits } = await sb.from('audit_logs').select('id').limit(5);
  if ((existingAudits?.length ?? 0) < 3) {
    await sb.from('audit_logs').insert([
      {
        actor_id: userByCode.get('ADM-JKT')!.id,
        region_id: jkt.id,
        action: 'CORRECTION',
        table_name: 'attendances',
        record_id: jkt004.id,
        old_data: { status: 'alpha', notes: 'Otomatis ditandai alpha oleh sistem' },
        new_data: { status: 'permit', notes: 'Koreksi izin keluarga disetujui koordinator' },
      },
      {
        actor_id: superAdminId,
        region_id: jkt.id,
        action: 'FINALIZE',
        table_name: 'monthly_deductions',
        record_id: `${prevYear}-${String(prevMonth).padStart(2, '0')}`,
        old_data: { status: 'draft', period_month: prevMonth, period_year: prevYear },
        new_data: { status: 'finalized', period_month: prevMonth, period_year: prevYear },
      },
    ]);
  }

  console.log('[seed-mock] DONE! Summary:');
  console.log('  - Regions: 13 | Work Locations: 7 | Shifts: 39 | Holidays: 7 | Deduction Rules: 8');
  console.log('  - Demo Accounts (password semua akun baru: Password123!):');
  console.log('      Admin Wilayah JKT : ADM-JKT / admin.jkt@absensipro.id');
  console.log('      Admin Wilayah JTM : ADM-JTM / admin.jtm@absensipro.id');
  console.log('      Karyawan (Siap Clock-In)  : JKT001 (Budi Santoso)');
  console.log('      Karyawan (Kurir Fleksibel): JKT002 (Andi Pratama - sudah Clock-In, siap Clock-Out)');
  console.log('      Karyawan (Shift Malam)    : JKT003 (kontrak habis <= 30 hari)');
  console.log('      Karyawan Lainnya          : JKT004, JKT005, JBK001, JTM001, SLS001');
}

main().catch((err) => {
  console.error('[seed-mock] FAILED:', err);
  process.exit(1);
});
