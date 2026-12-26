#!/usr/bin/env node
/**
 * Idempotent Sulawesi Tengah QA Data Seeder for HRIS Frontend Testing.
 *
 * SAFETY GUARD:
 * - Only touches accounts whose email ends with `.test` (`@company.test`, `@sulteng.test`).
 * - Never modifies or deletes real production user accounts.
 * - Uses only public documented HTTP API contracts consumed by `apps/web`.
 */

const API_BASE = (process.env.SEED_API_BASE || 'https://api.yudhanusantara.com/api/v1').replace(/\/+$/, '');
const SUPER_ADMIN_EMAIL = process.env.E2E_SUPER_ADMIN_EMAIL || 'qa.superadmin@company.test';
const SUPER_ADMIN_PASSWORD = process.env.E2E_SUPER_ADMIN_PASSWORD || 'J9#pW3y6N!c8R4vL';
const QA_HRD_EMAIL = process.env.E2E_HRD_EMAIL || 'qa.hrd@company.test';
const QA_HRD_PASSWORD = process.env.E2E_HRD_PASSWORD || 'B6!qT9n4Z$w2K7sM';
const QA_EMP_EMAIL = process.env.E2E_EMPLOYEE_EMAIL || 'qa.employee@company.test';
const QA_EMP_PASSWORD = process.env.E2E_EMPLOYEE_PASSWORD || 'f7R!2mQ9vL4#xP8c';
const QA_REG_EMAIL = process.env.E2E_REG_EMAIL || 'qa.registration@company.test';
const QA_REG_PASSWORD = process.env.E2E_REG_PASSWORD || 'T4stOnly!Q8zM2rV9';
const SULTENG_PASSWORD = process.env.SEED_SULTENG_PASSWORD || 'SultengQA!2026';

// Valid 1x1 teal PNG (68 bytes) for synthetic daily report photo attachments.
const TINY_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

function assertTestEmail(email) {
  if (!email || !email.toLowerCase().endsWith('.test')) {
    throw new Error(`SAFETY BLOCK: Refusing to mutate non-.test account: ${email}`);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function apiRequest(path, { method = 'GET', token, body, isFormData = false } = {}, attempt = 0) {
  const url = `${API_BASE}${path}`;
  const headers = {
    Accept: 'application/json',
    'X-Request-Locale': 'id-ID',
    'X-Request-Timezone': 'Asia/Makassar',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !isFormData) headers['Content-Type'] = 'application/json';

  const res = await fetch(url, {
    method,
    headers,
    body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
  });

  if (res.status === 429 && attempt < 6) {
    const retryAfterSec = Number(res.headers.get('retry-after')) || 12;
    const waitMs = Math.min(65_000, Math.max(5_000, retryAfterSec * 1000));
    logStep(`Rate limited (429) on ${method} ${path}`, `waiting ${Math.round(waitMs / 1000)}s (attempt ${attempt + 1}/6)`);
    await sleep(waitMs);
    return apiRequest(path, { method, token, body, isFormData }, attempt + 1);
  }

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }

  if (!res.ok) {
    const err = new Error(
      `${method} ${path} -> ${res.status}: ${json?.error?.message || json?.message || text.slice(0, 200)}`,
    );
    err.status = res.status;
    err.code = json?.error?.code || json?.code;
    err.body = json;
    throw err;
  }

  return json?.data !== undefined ? json.data : json;
}

async function login(email, password) {
  const data = await apiRequest('/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  const token = data?.tokens?.access_token || data?.access_token || data?.token;
  if (!token) throw new Error(`Login succeeded for ${email} but no access_token returned`);
  return { token, user: data.user };
}

function logStep(label, detail = '') {
  console.log(`[SEED] ${label}${detail ? ` — ${detail}` : ''}`);
}

const SULTENG_SATKERS = [
  {
    code: 'ST-PALU-01',
    name: 'Kantor Wilayah Palu',
    address: 'Jl. Sam Ratulangi No. 45, Besusu Barat, Kec. Palu Timur, Kota Palu, Sulawesi Tengah',
    timezone: 'Asia/Makassar',
    latitude: -0.898611,
    longitude: 119.870833,
    radius_meters: 150,
    is_active: true,
    config: {
      require_selfie: true,
      allow_wfh: true,
      allow_early_clock_out: false,
      default_late_tolerance_minutes: 15,
      cutoff_day: 25,
      late_fine_tiers: [],
    },
  },
  {
    code: 'ST-DONGGALA',
    name: 'Unit Operasional Donggala',
    address: 'Jl. Trans Sulawesi No. 18, Kel. Boya, Kec. Banawa, Kab. Donggala, Sulawesi Tengah',
    timezone: 'Asia/Makassar',
    latitude: -0.679167,
    longitude: 119.744167,
    radius_meters: 200,
    is_active: true,
    config: {
      require_selfie: true,
      allow_wfh: true,
      allow_early_clock_out: false,
      default_late_tolerance_minutes: 15,
      cutoff_day: 25,
      late_fine_tiers: [],
    },
  },
  {
    code: 'ST-SIGI',
    name: 'Unit Lapangan Sigi Biromaru',
    address: 'Jl. Guru Tua No. 7, Desa Bora, Kec. Sigi Biromaru, Kab. Sigi, Sulawesi Tengah',
    timezone: 'Asia/Makassar',
    latitude: -1.011944,
    longitude: 119.908611,
    radius_meters: 200,
    is_active: true,
    config: {
      require_selfie: true,
      allow_wfh: false,
      allow_early_clock_out: false,
      default_late_tolerance_minutes: 10,
      cutoff_day: 25,
      late_fine_tiers: [],
    },
  },
  {
    code: 'ST-POSO',
    name: 'Pos Cabang Poso',
    address: 'Jl. Pulau Sumatera No. 12, Gebangrejo, Kec. Poso Kota, Kab. Poso, Sulawesi Tengah',
    timezone: 'Asia/Makassar',
    latitude: -1.395833,
    longitude: 120.7525,
    radius_meters: 150,
    is_active: true,
    config: {
      require_selfie: true,
      allow_wfh: true,
      allow_early_clock_out: false,
      default_late_tolerance_minutes: 15,
      cutoff_day: 25,
      late_fine_tiers: [],
    },
  },
];

const SULTENG_POSITIONS = [
  { code: 'STAF-OPS', name: 'Staf Operasional Lapangan', description: 'Pelaksana operasional lapangan area Sulawesi Tengah', is_active: true },
  { code: 'SUP-WIL', name: 'Koordinator Wilayah', description: 'Pengawas operasional dan koordinasi Satker wilayah', is_active: true },
  { code: 'ADM-SDM', name: 'Administrasi SDM & Payroll', description: 'Pengelola kepegawaian, absensi, dan penggajian Satker', is_active: true },
  { code: 'TEK-JAR', name: 'Teknisi Jaringan & Sarana', description: 'Pemeliharaan perangkat lapangan dan jaringan cabang', is_active: true },
];

const SULTENG_SHIFTS = [
  {
    satker_code: null,
    code: 'SULTENG-REG',
    name: 'Shift Reguler WITA',
    check_in_start: '06:30:00',
    start_time: '08:00:00',
    check_in_end: '10:00:00',
    break_start: '12:00:00',
    break_end: '13:00:00',
    end_time: '17:00:00',
    work_minutes_target: 480,
    late_tolerance_minutes: 15,
    is_cross_day: false,
    is_active: true,
  },
  {
    satker_code: null,
    code: 'SULTENG-PAGI',
    name: 'Shift Pagi Lapangan',
    check_in_start: '05:30:00',
    start_time: '07:00:00',
    check_in_end: '08:30:00',
    break_start: '11:30:00',
    break_end: '12:30:00',
    end_time: '15:00:00',
    work_minutes_target: 420,
    late_tolerance_minutes: 10,
    is_cross_day: false,
    is_active: true,
  },
  {
    satker_code: null,
    code: 'SULTENG-SIANG',
    name: 'Shift Siang Operasional',
    check_in_start: '11:30:00',
    start_time: '13:00:00',
    check_in_end: '14:30:00',
    break_start: '17:00:00',
    break_end: '18:00:00',
    end_time: '21:00:00',
    work_minutes_target: 420,
    late_tolerance_minutes: 15,
    is_cross_day: false,
    is_active: true,
  },
];

const SULTENG_EMPLOYEES = [
  {
    email: 'hrd.palu@sulteng.test',
    full_name: 'Dewi Kartika Tadulako',
    nik: '7271015204910001',
    employee_code: 'STG-HRD-001',
    phone: '081245010001',
    role: 'HRD',
    satker_code: 'ST-PALU-01',
    position_code: 'ADM-SDM',
    shift_code: 'SULTENG-REG',
    is_location_locked: true,
    is_shift_locked: true,
    join_date: '2024-02-01',
    comp: { base: 6200000, allowance: 1200000, bpjsKesEmp: 62000, bpjsKesComp: 248000, bpjsTkEmp: 124000, bpjsTkComp: 263000 },
  },
  {
    email: 'hrd.donggala@sulteng.test',
    full_name: 'Hendra Kaili Putra',
    nik: '7203081507890002',
    employee_code: 'STG-HRD-002',
    phone: '081245010002',
    role: 'HRD',
    satker_code: 'ST-DONGGALA',
    position_code: 'SUP-WIL',
    shift_code: 'SULTENG-REG',
    is_location_locked: true,
    is_shift_locked: true,
    join_date: '2024-03-15',
    comp: { base: 5800000, allowance: 1000000, bpjsKesEmp: 58000, bpjsKesComp: 232000, bpjsTkEmp: 116000, bpjsTkComp: 246000 },
  },
  {
    email: 'andi.palu@sulteng.test',
    full_name: 'Andi Pratama Palu',
    nik: '7271031108950003',
    employee_code: 'STG-EMP-001',
    phone: '081245010003',
    role: 'EMPLOYEE',
    satker_code: 'ST-PALU-01',
    position_code: 'STAF-OPS',
    shift_code: 'SULTENG-REG',
    is_location_locked: true,
    is_shift_locked: true,
    join_date: '2024-06-01',
    comp: { base: 4200000, allowance: 750000, bpjsKesEmp: 42000, bpjsKesComp: 168000, bpjsTkEmp: 84000, bpjsTkComp: 178000 },
  },
  {
    email: 'siti.palu@sulteng.test',
    full_name: 'Siti Rahmawati Besusu',
    nik: '7271026003960004',
    employee_code: 'STG-EMP-002',
    phone: '081245010004',
    role: 'EMPLOYEE',
    satker_code: 'ST-PALU-01',
    position_code: 'TEK-JAR',
    shift_code: 'SULTENG-PAGI',
    is_location_locked: false,
    is_shift_locked: true,
    join_date: '2024-08-10',
    comp: { base: 4500000, allowance: 800000, bpjsKesEmp: 45000, bpjsKesComp: 180000, bpjsTkEmp: 90000, bpjsTkComp: 191000 },
  },
  {
    email: 'budi.donggala@sulteng.test',
    full_name: 'Budi Santoso Banawa',
    nik: '7203040511940005',
    employee_code: 'STG-EMP-003',
    phone: '081245010005',
    role: 'EMPLOYEE',
    satker_code: 'ST-DONGGALA',
    position_code: 'STAF-OPS',
    shift_code: 'SULTENG-REG',
    is_location_locked: true,
    is_shift_locked: true,
    join_date: '2025-01-06',
    comp: { base: 3900000, allowance: 650000, bpjsKesEmp: 39000, bpjsKesComp: 156000, bpjsTkEmp: 78000, bpjsTkComp: 165000 },
  },
  {
    email: 'rahmat.sigi@sulteng.test',
    full_name: 'Rahmat Hidayat Biromaru',
    nik: '7210012209930006',
    employee_code: 'STG-EMP-004',
    phone: '081245010006',
    role: 'EMPLOYEE',
    satker_code: 'ST-SIGI',
    position_code: 'TEK-JAR',
    shift_code: 'SULTENG-PAGI',
    is_location_locked: true,
    is_shift_locked: false,
    join_date: '2025-02-01',
    comp: { base: 4100000, allowance: 700000, bpjsKesEmp: 41000, bpjsKesComp: 164000, bpjsTkEmp: 82000, bpjsTkComp: 174000 },
  },
  {
    email: 'nurul.poso@sulteng.test',
    full_name: 'Nurul Aisyah Tentena',
    nik: '7202014805970007',
    employee_code: 'STG-EMP-005',
    phone: '081245010007',
    role: 'EMPLOYEE',
    satker_code: 'ST-POSO',
    position_code: 'STAF-OPS',
    shift_code: 'SULTENG-SIANG',
    is_location_locked: false,
    is_shift_locked: false,
    join_date: '2025-04-01',
    comp: { base: 4000000, allowance: 600000, bpjsKesEmp: 40000, bpjsKesComp: 160000, bpjsTkEmp: 80000, bpjsTkComp: 170000 },
  },
];

// 12 workdays in December 2026 (Mon–Fri) for rich Recap, Leaderboard, and Payroll data.
const DEC_WORKDAYS = [
  '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04',
  '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10',
  '2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16',
];

async function run() {
  const summary = {
    apiBase: API_BASE,
    satkers: [],
    positions: [],
    shifts: [],
    holidays: [],
    leaveTypes: [],
    employees: [],
    attendanceCount: 0,
    dailyReports: [],
    leaveRequests: [],
    compensations: 0,
    payslips: {},
    verifications: {},
    warnings: [],
  };

  logStep('Login Super Admin', SUPER_ADMIN_EMAIL);
  const superAdmin = await login(SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD);
  const saToken = superAdmin.token;

  // 1. SATKERS (Sulawesi Tengah)
  logStep('Seeding Satkers Sulawesi Tengah');
  const existingSatkers = await apiRequest('/satkers?include_inactive=true', { token: saToken });
  const satkerByCode = new Map((existingSatkers || []).map((s) => [s.code, s]));

  for (const def of SULTENG_SATKERS) {
    let satker = satkerByCode.get(def.code);
    if (!satker) {
      satker = await apiRequest('/satkers', { method: 'POST', token: saToken, body: def });
      satkerByCode.set(satker.code, satker);
      summary.satkers.push({ code: satker.code, name: satker.name, action: 'created' });
    } else {
      summary.satkers.push({ code: satker.code, name: satker.name, action: 'reused' });
    }
  }

  // 2. POSITIONS
  logStep('Seeding Positions');
  const existingPositions = await apiRequest('/positions?include_inactive=true', { token: saToken });
  const posByCode = new Map((existingPositions || []).map((p) => [p.code, p]));
  for (const def of SULTENG_POSITIONS) {
    let pos = posByCode.get(def.code);
    if (!pos) {
      pos = await apiRequest('/positions', { method: 'POST', token: saToken, body: def });
      posByCode.set(pos.code, pos);
      summary.positions.push({ code: pos.code, name: pos.name, action: 'created' });
    } else {
      summary.positions.push({ code: pos.code, name: pos.name, action: 'reused' });
    }
  }

  // 3. SHIFTS
  logStep('Seeding Master Shifts (WITA)');
  const existingShifts = await apiRequest('/shifts?include_inactive=true', { token: saToken });
  const shiftByCode = new Map((existingShifts || []).map((s) => [s.code, s]));
  for (const def of SULTENG_SHIFTS) {
    let shift = shiftByCode.get(def.code);
    if (!shift) {
      const payload = {
        satker_id: def.satker_code ? satkerByCode.get(def.satker_code)?.id || null : null,
        code: def.code,
        name: def.name,
        check_in_start: def.check_in_start,
        start_time: def.start_time,
        check_in_end: def.check_in_end,
        break_start: def.break_start,
        break_end: def.break_end,
        end_time: def.end_time,
        work_minutes_target: def.work_minutes_target,
        late_tolerance_minutes: def.late_tolerance_minutes,
        is_cross_day: def.is_cross_day,
        is_active: def.is_active,
      };
      shift = await apiRequest('/shifts', { method: 'POST', token: saToken, body: payload });
      shiftByCode.set(shift.code, shift);
      summary.shifts.push({ code: shift.code, name: shift.name, action: 'created' });
    } else {
      summary.shifts.push({ code: shift.code, name: shift.name, action: 'reused' });
    }
  }

  // 4. HOLIDAYS
  logStep('Seeding Holidays (2026–2027)');
  const existingHolidays2026 = await apiRequest('/holidays?year=2026', { token: saToken });
  const existingHolidays2027 = await apiRequest('/holidays?year=2027', { token: saToken });
  const holidayKeys = new Set(
    [...(existingHolidays2026 || []), ...(existingHolidays2027 || [])].map(
      (h) => `${h.holiday_date}|${h.satker_id || 'GLOBAL'}`,
    ),
  );
  const targetHolidays = [
    { holiday_date: '2026-12-25', name: 'Hari Raya Natal', satker_id: null },
    { holiday_date: '2027-01-01', name: 'Tahun Baru 2027 Masehi', satker_id: null },
    { holiday_date: '2026-04-13', name: 'Hari Jadi Provinsi Sulawesi Tengah', satker_id: satkerByCode.get('ST-PALU-01')?.id || null },
  ];
  for (const h of targetHolidays) {
    const key = `${h.holiday_date}|${h.satker_id || 'GLOBAL'}`;
    if (!holidayKeys.has(key)) {
      try {
        await apiRequest('/holidays', { method: 'POST', token: saToken, body: h });
        summary.holidays.push({ ...h, action: 'created' });
      } catch (err) {
        summary.warnings.push(`Holiday ${h.holiday_date}: ${err.message}`);
      }
    } else {
      summary.holidays.push({ ...h, action: 'reused' });
    }
  }

  // 5. LEAVE TYPES
  logStep('Checking/Seeding Leave Types');
  const existingLeaveTypes = await apiRequest('/leave-types?include_inactive=true', { token: saToken });
  const ltByCode = new Map((existingLeaveTypes || []).map((lt) => [lt.code, lt]));
  const desiredLeaveTypes = [
    { code: 'CT-STG', name: 'Cuti Tahunan Wilayah Sulteng', default_annual_quota: 12, is_paid: true, requires_superadmin: false, is_active: true },
    { code: 'CK-STG', name: 'Cuti Alasan Penting (2-Tahap)', default_annual_quota: 5, is_paid: true, requires_superadmin: true, is_active: true },
  ];
  for (const lt of desiredLeaveTypes) {
    if (!ltByCode.has(lt.code)) {
      const created = await apiRequest('/leave-types', { method: 'POST', token: saToken, body: lt });
      ltByCode.set(created.code, created);
      summary.leaveTypes.push({ code: created.code, action: 'created' });
    } else {
      summary.leaveTypes.push({ code: lt.code, action: 'reused' });
    }
  }
  const activeLeaveTypes = await apiRequest('/leave-types?is_active=true', { token: saToken });
  const primaryLeaveType =
    (activeLeaveTypes || []).find((l) => l.code === 'ANNUAL' || l.code === 'CT' || l.code === 'CT-STG') ||
    (activeLeaveTypes || [])[0];
  const twoStageLeaveType =
    (activeLeaveTypes || []).find((l) => l.requires_superadmin) ||
    ltByCode.get('CK-STG');

  // 6. EMPLOYEES (Sulawesi Tengah synthetic + existing QA)
  logStep('Fetching existing employees');
  const allEmployeesRes = await apiRequest('/employees?limit=200', { token: saToken });
  const allEmployees = Array.isArray(allEmployeesRes) ? allEmployeesRes : allEmployeesRes?.data || [];
  const empByEmail = new Map(allEmployees.map((e) => [String(e.email).toLowerCase(), e]));

  for (const def of SULTENG_EMPLOYEES) {
    assertTestEmail(def.email);
    let emp = empByEmail.get(def.email.toLowerCase());
    const satkerId = satkerByCode.get(def.satker_code)?.id;
    const positionId = posByCode.get(def.position_code)?.id;
    const shiftId = shiftByCode.get(def.shift_code)?.id;

    if (!emp) {
      const created = await apiRequest('/employees', {
        method: 'POST',
        token: saToken,
        body: {
          nik: def.nik,
          employee_code: def.employee_code,
          full_name: def.full_name,
          email: def.email,
          phone: def.phone,
          password: SULTENG_PASSWORD,
          role: def.role,
          satker_id: satkerId,
          position_id: positionId,
          default_shift_id: shiftId,
          is_location_locked: def.is_location_locked,
          is_shift_locked: def.is_shift_locked,
          join_date: def.join_date,
        },
      });
      emp = created?.employee || created;
      empByEmail.set(def.email.toLowerCase(), emp);
      summary.employees.push({ email: def.email, role: def.role, satker: def.satker_code, action: 'created' });
    } else {
      summary.employees.push({ email: def.email, role: def.role, satker: def.satker_code, action: 'reused' });
    }
  }

  // Ensure existing QA accounts are tracked (strictly `.test` only)
  const qaEmployee = empByEmail.get(QA_EMP_EMAIL.toLowerCase());
  const qaReg = empByEmail.get(QA_REG_EMAIL.toLowerCase());
  const qaHrd = empByEmail.get(QA_HRD_EMAIL.toLowerCase());

  const targetEmployeesForTransactions = [
    ...(qaEmployee ? [{ emp: qaEmployee, email: QA_EMP_EMAIL, password: QA_EMP_PASSWORD, area: 'Palu (QA Satker)', isQaCore: true }] : []),
    ...(qaReg ? [{ emp: qaReg, email: QA_REG_EMAIL, password: QA_REG_PASSWORD, area: 'Palu (QA Registrasi)', isQaCore: true }] : []),
    ...SULTENG_EMPLOYEES.filter((e) => e.role === 'EMPLOYEE').map((def) => ({
      emp: empByEmail.get(def.email.toLowerCase()),
      email: def.email,
      password: SULTENG_PASSWORD,
      area: def.satker_code,
      def,
    })),
  ].filter((x) => x.emp);

  // 7. WEEKLY SCHEDULES & SCHEDULE OVERRIDES
  logStep('Seeding Weekly Schedules & Schedule Overrides');
  const regShiftId = shiftByCode.get('SULTENG-REG')?.id;
  const pagiShiftId = shiftByCode.get('SULTENG-PAGI')?.id;
  const siangShiftId = shiftByCode.get('SULTENG-SIANG')?.id;

  for (const item of targetEmployeesForTransactions) {
    assertTestEmail(item.email);
    const defaultShiftId = item.def ? shiftByCode.get(item.def.shift_code)?.id : regShiftId;
    if (defaultShiftId) {
      try {
        await apiRequest(`/employees/${item.emp.id}/schedules/weekly`, {
          method: 'PUT',
          token: saToken,
          body: {
            schedules: [
              { day_of_week: 1, shift_id: defaultShiftId },
              { day_of_week: 2, shift_id: defaultShiftId },
              { day_of_week: 3, shift_id: defaultShiftId },
              { day_of_week: 4, shift_id: defaultShiftId },
              { day_of_week: 5, shift_id: defaultShiftId },
              { day_of_week: 6, shift_id: null },
              { day_of_week: 7, shift_id: null },
            ],
          },
        });
      } catch (err) {
        summary.warnings.push(`Weekly schedule ${item.email}: ${err.message}`);
      }
    }
    try {
      await apiRequest(`/employees/${item.emp.id}/schedules/overrides`, {
        method: 'PUT',
        token: saToken,
        body: {
          overrides: [
            {
              schedule_date: '2026-12-28',
              shift_id: pagiShiftId || defaultShiftId || null,
              note: 'Penugasan monitoring akhir tahun area Sulawesi Tengah',
            },
          ],
        },
      });
    } catch (err) {
      summary.warnings.push(`Override ${item.email}: ${err.message}`);
    }
  }

  // Log in HRD accounts early (with 429 retry) so Satker-scoped HRD operations use the right actor
  logStep('Logging in HRD accounts (QA, Palu, Donggala)');
  const qaHrdAuth = await login(QA_HRD_EMAIL, QA_HRD_PASSWORD);
  const hrdPaluAuth = await login('hrd.palu@sulteng.test', SULTENG_PASSWORD);
  const hrdDonggalaAuth = await login('hrd.donggala@sulteng.test', SULTENG_PASSWORD);

  const hrdTokenBySatkerCode = {
    'ST-PALU-01': hrdPaluAuth.token,
    'ST-DONGGALA': hrdDonggalaAuth.token,
    QA_TEST_2026: qaHrdAuth.token,
  };

  // 8. ATTENDANCE HISTORY (Dec 2026 — 12 workdays via /attendances/corrections)
  logStep('Seeding Attendance History (Dec 2026, 12 workdays per employee)');
  for (let idx = 0; idx < targetEmployeesForTransactions.length; idx++) {
    const item = targetEmployeesForTransactions[idx];
    assertTestEmail(item.email);
    const actorToken =
      (item.def?.satker_code ? hrdTokenBySatkerCode[item.def.satker_code] : qaHrdAuth.token) ||
      saToken;
    for (let d = 0; d < DEC_WORKDAYS.length; d++) {
      const dateStr = DEC_WORKDAYS[d];
      // Vary patterns across employees so Leaderboard rankings & Recap statuses are realistic
      let status = 'PRESENT';
      let workMode = 'WFO';
      let clockIn = `${dateStr}T07:50:00+08:00`;
      let clockOut = `${dateStr}T17:08:00+08:00`;
      let reason = `Data uji absensi area ${item.area}`;

      if ((idx + d) % 7 === 3) {
        status = 'LATE';
        clockIn = `${dateStr}T08:28:00+08:00`;
        clockOut = `${dateStr}T17:15:00+08:00`;
        reason = `Terlambat karena hujan deras di jalur Trans Sulawesi (${item.area})`;
      } else if ((idx + d) % 11 === 5) {
        status = 'PRESENT';
        workMode = 'BUSINESS_TRIP';
        clockIn = `${dateStr}T07:45:00+08:00`;
        clockOut = `${dateStr}T17:30:00+08:00`;
        reason = `Dinas luar koordinasi lapangan Palu — Donggala`;
      } else if ((idx + d) % 13 === 9 && idx > 0) {
        status = 'ABSENT';
        clockIn = null;
        clockOut = null;
        reason = `Simulasi ketidakhadiran untuk uji potongan payroll (${item.area})`;
      } else if ((idx + d) % 9 === 4 && item.area !== 'ST-SIGI') {
        status = 'PRESENT';
        workMode = 'WFH';
        clockIn = `${dateStr}T07:55:00+08:00`;
        clockOut = `${dateStr}T17:02:00+08:00`;
        reason = `Pelaporan administrasi jarak jauh (${item.area})`;
      }

      try {
        await apiRequest('/attendances/corrections', {
          method: 'POST',
          token: actorToken,
          body: {
            user_id: item.emp.id,
            attendance_date: dateStr,
            status,
            work_mode: workMode,
            clock_in_at: clockIn,
            clock_out_at: clockOut,
            correction_reason: reason,
          },
        });
        summary.attendanceCount += 1;
      } catch (err) {
        summary.warnings.push(`Attendance ${item.email} ${dateStr}: ${err.message}`);
      }
    }
  }

  // 9. DAILY REPORTS (SUBMITTED & DRAFT with photo attachments on max_allowed_date)
  logStep('Seeding Daily Reports (SUBMITTED & DRAFT with photo attachments)');
  const drSettings = await apiRequest('/daily-reports/settings', { token: saToken }).catch(() => null);
  const reportDate = drSettings?.max_allowed_date || '2026-12-26';

  const userTokens = new Map();
  for (let idx = 0; idx < targetEmployeesForTransactions.length; idx++) {
    const item = targetEmployeesForTransactions[idx];
    assertTestEmail(item.email);
    const shouldSubmit = idx % 2 === 0;
    const summaryText = shouldSubmit
      ? `Koordinasi operasional lapangan ${item.area} — target harian 100% tercapai • verifikasi perangkat selesai.`
      : `Draft laporan pemeliharaan sarana & dokumentasi lapangan ${item.area} (siap diedit/kirim).`;
    const reportItems = shouldSubmit
      ? [
          { time: '09:00', desc: `Apel pagi dan pengecekan perangkat operasional di ${item.area}.` },
          { time: '14:30', desc: `Kunjungan monitoring lapangan dan verifikasi titik geofence ${item.area}.` },
        ]
      : [
          { time: '10:15', desc: `Pemeriksaan inventaris dan sinkronisasi data kehadiran ${item.area}.` },
        ];

    try {
      const auth = await login(item.email, item.password);
      userTokens.set(item.email, auth.token);

      const existingReportsRes = await apiRequest('/daily-reports?limit=50', { token: auth.token });
      const existingReports = Array.isArray(existingReportsRes)
        ? existingReportsRes
        : existingReportsRes?.data || [];
      let rep = existingReports.find((r) => r.report_date === reportDate);

      if (!rep) {
        rep = await apiRequest('/daily-reports', {
          method: 'POST',
          token: auth.token,
          body: { report_date: reportDate, summary: summaryText },
        });
      }
      if (rep.status === 'DRAFT') {
        await apiRequest(`/daily-reports/${rep.id}`, {
          method: 'PATCH',
          token: auth.token,
          body: { summary: summaryText },
        });
        const detail = await apiRequest(`/daily-reports/${rep.id}`, { token: auth.token });
        const currentCount = detail?.items?.length || detail?.item_count || 0;
        if (currentCount === 0) {
          for (let i = 0; i < reportItems.length; i++) {
            const it = reportItems[i];
            const fd = new FormData();
            fd.append('description', it.desc);
            fd.append('activity_time', it.time);
            fd.append('photo', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), `kegiatan-${reportDate}-${i + 1}.png`);
            await apiRequest(`/daily-reports/${rep.id}/items`, {
              method: 'POST',
              token: auth.token,
              body: fd,
              isFormData: true,
            });
          }
        }
        if (shouldSubmit) {
          rep = await apiRequest(`/daily-reports/${rep.id}`, {
            method: 'PATCH',
            token: auth.token,
            body: { status: 'SUBMITTED' },
          });
        }
      }
      summary.dailyReports.push({ email: item.email, date: reportDate, status: rep.status });
    } catch (err) {
      summary.warnings.push(`DailyReports ${item.email}: ${err.message}`);
    }
  }

  // 10. ESS LEAVE REQUESTS (covering APPROVED, PENDING_SUPERADMIN, PENDING_HRD, REJECTED, CANCELLED)
  logStep('Seeding ESS Leave Requests across all approval statuses');

  async function ensureLeaveRequest({ email, category, leaveTypeId, startDate, endDate, reason, targetFlow, hrdToken }) {
    const token = userTokens.get(email);
    if (!token) return;
    const existing = await apiRequest('/leave-requests?limit=50', { token });
    const list = Array.isArray(existing) ? existing : existing?.data || [];
    let req = list.find((r) => r.start_date === startDate && r.end_date === endDate);
    let action = 'reused';

    if (!req) {
      const fd = new FormData();
      fd.append('category', category);
      if (category === 'LEAVE' && leaveTypeId) fd.append('leave_type_id', leaveTypeId);
      fd.append('start_date', startDate);
      fd.append('end_date', endDate);
      fd.append('reason', reason);

      req = await apiRequest('/leave-requests', {
        method: 'POST',
        token,
        body: fd,
        isFormData: true,
      });
      action = 'created';
    }

    // Advance state if still PENDING_HRD and targetFlow expects a further transition
    if (targetFlow === 'APPROVE_FULL') {
      if (req.status === 'PENDING_HRD' && hrdToken) {
        req = await apiRequest(`/leave-requests/${req.id}/review`, {
          method: 'POST',
          token: hrdToken,
          body: { action: 'APPROVE', note: 'Disetujui HRD Wilayah Sulawesi Tengah' },
        });
      }
      if (req.status === 'PENDING_SUPERADMIN') {
        req = await apiRequest(`/leave-requests/${req.id}/review`, {
          method: 'POST',
          token: saToken,
          body: { action: 'APPROVE', note: 'Disetujui final oleh Super Admin' },
        });
      }
    } else if (targetFlow === 'APPROVE_HRD_ONLY') {
      if (req.status === 'PENDING_HRD' && hrdToken) {
        req = await apiRequest(`/leave-requests/${req.id}/review`, {
          method: 'POST',
          token: hrdToken,
          body: { action: 'APPROVE', note: 'Diteruskan ke Super Admin untuk persetujuan final' },
        });
      }
    } else if (targetFlow === 'REJECT') {
      if (req.status === 'PENDING_HRD' && hrdToken) {
        req = await apiRequest(`/leave-requests/${req.id}/review`, {
          method: 'POST',
          token: hrdToken,
          body: { action: 'REJECT', note: 'Jadwal operasional wilayah sedang padat pada tanggal tersebut' },
        });
      }
    } else if (targetFlow === 'CANCEL') {
      if (req.status === 'PENDING_HRD') {
        req = await apiRequest(`/leave-requests/${req.id}/cancel`, {
          method: 'POST',
          token,
          body: {},
        });
      }
    }

    summary.leaveRequests.push({
      email,
      range: `${startDate}..${endDate}`,
      status: req.status,
      letter: req.letter_number || null,
      action,
    });
  }

  const essSpecs = [
    // QA Employee: 1 APPROVED (with PDF letter), 1 PENDING_HRD
    {
      email: QA_EMP_EMAIL,
      category: 'LEAVE',
      leaveTypeId: primaryLeaveType?.id,
      startDate: '2027-01-04',
      endDate: '2027-01-05',
      reason: 'Keperluan keluarga di Kota Palu (uji surat cuti PDF terbit)',
      targetFlow: 'APPROVE_FULL',
      hrdToken: qaHrdAuth?.token,
    },
    {
      email: QA_EMP_EMAIL,
      category: 'SICK',
      startDate: '2027-01-11',
      endDate: '2027-01-11',
      reason: 'Kontrol kesehatan rutin di RSUD Undata Palu (uji status menunggu HRD)',
      targetFlow: 'PENDING_HRD',
      hrdToken: qaHrdAuth?.token,
    },
    // Andi Palu: APPROVED + PENDING_SUPERADMIN (2-stage)
    {
      email: 'andi.palu@sulteng.test',
      category: 'LEAVE',
      leaveTypeId: primaryLeaveType?.id,
      startDate: '2027-01-06',
      endDate: '2027-01-07',
      reason: 'Cuti tahunan kunjungan keluarga ke Kabupaten Sigi',
      targetFlow: 'APPROVE_FULL',
      hrdToken: hrdPaluAuth?.token,
    },
    {
      email: 'andi.palu@sulteng.test',
      category: 'LEAVE',
      leaveTypeId: twoStageLeaveType?.id || primaryLeaveType?.id,
      startDate: '2027-01-18',
      endDate: '2027-01-19',
      reason: 'Urusan administrasi penting di Palu (uji antrean persetujuan Super Admin)',
      targetFlow: 'APPROVE_HRD_ONLY',
      hrdToken: hrdPaluAuth?.token,
    },
    // Siti Palu: REJECTED
    {
      email: 'siti.palu@sulteng.test',
      category: 'LEAVE',
      leaveTypeId: primaryLeaveType?.id,
      startDate: '2027-01-12',
      endDate: '2027-01-13',
      reason: 'Permohonan cuti di luar jadwal pemeliharaan jaringan',
      targetFlow: 'REJECT',
      hrdToken: hrdPaluAuth?.token,
    },
    // Budi Donggala: PENDING_HRD
    {
      email: 'budi.donggala@sulteng.test',
      category: 'LEAVE',
      leaveTypeId: primaryLeaveType?.id,
      startDate: '2027-01-14',
      endDate: '2027-01-15',
      reason: 'Cuti tahunan acara keluarga di Banawa, Donggala',
      targetFlow: 'PENDING_HRD',
      hrdToken: hrdDonggalaAuth?.token,
    },
    // Rahmat Sigi: CANCELLED
    {
      email: 'rahmat.sigi@sulteng.test',
      category: 'SICK',
      startDate: '2027-01-08',
      endDate: '2027-01-08',
      reason: 'Rencana kontrol medis di Biromaru (dibatalkan karena jadwal digeser)',
      targetFlow: 'CANCEL',
      hrdToken: saToken,
    },
    // Nurul Poso: APPROVED
    {
      email: 'nurul.poso@sulteng.test',
      category: 'LEAVE',
      leaveTypeId: primaryLeaveType?.id,
      startDate: '2027-01-20',
      endDate: '2027-01-21',
      reason: 'Cuti tahunan perjalanan keluarga Tentena — Poso',
      targetFlow: 'APPROVE_FULL',
      hrdToken: saToken,
    },
  ];

  for (const spec of essSpecs) {
    try {
      await ensureLeaveRequest(spec);
    } catch (err) {
      summary.warnings.push(`ESS ${spec.email} ${spec.startDate}: ${err.message}`);
    }
  }

  // 11. COMPENSATION (for QA + all Sulteng accounts, including HRD)
  logStep('Seeding Employee Compensations (UMR/Skala Sulawesi Tengah)');
  const compTargets = [
    ...(qaEmployee ? [{ id: qaEmployee.id, email: QA_EMP_EMAIL, comp: { base: 4300000, allowance: 700000, bpjsKesEmp: 43000, bpjsKesComp: 172000, bpjsTkEmp: 86000, bpjsTkComp: 182000 } }] : []),
    ...(qaReg ? [{ id: qaReg.id, email: QA_REG_EMAIL, comp: { base: 3800000, allowance: 550000, bpjsKesEmp: 38000, bpjsKesComp: 152000, bpjsTkEmp: 76000, bpjsTkComp: 161000 } }] : []),
    ...(qaHrd ? [{ id: qaHrd.id, email: QA_HRD_EMAIL, comp: { base: 6000000, allowance: 1100000, bpjsKesEmp: 60000, bpjsKesComp: 240000, bpjsTkEmp: 120000, bpjsTkComp: 255000 } }] : []),
    ...SULTENG_EMPLOYEES.map((def) => ({
      id: empByEmail.get(def.email.toLowerCase())?.id,
      email: def.email,
      comp: def.comp,
    })).filter((x) => x.id),
  ];

  for (const t of compTargets) {
    assertTestEmail(t.email);
    try {
      await apiRequest(`/employees/${t.id}/compensation`, {
        method: 'PUT',
        token: saToken,
        body: {
          base_salary_idr: t.comp.base,
          fixed_allowance_idr: t.comp.allowance,
          bpjs_kesehatan_employee_idr: t.comp.bpjsKesEmp,
          bpjs_kesehatan_company_idr: t.comp.bpjsKesComp,
          bpjs_tk_employee_idr: t.comp.bpjsTkEmp,
          bpjs_tk_company_idr: t.comp.bpjsTkComp,
          effective_from: '2026-01-01',
        },
      });
      summary.compensations += 1;
    } catch (err) {
      summary.warnings.push(`Compensation ${t.email}: ${err.message}`);
    }
  }

  // 12. PAYSLIPS (Nov 2026 PUBLISHED + Dec 2026 DRAFT, scoped ONLY to QA & Sulteng Satkers!)
  logStep('Generating & Publishing Payslips (scoped strictly to Sulteng & QA Satkers)');
  const targetSatkerIds = [
    ...SULTENG_SATKERS.map((s) => satkerByCode.get(s.code)?.id).filter(Boolean),
    ...(qaEmployee?.satker?.id ? [qaEmployee.satker.id] : qaEmployee?.satker_id ? [qaEmployee.satker_id] : []),
  ];
  const uniqueSatkerIds = [...new Set(targetSatkerIds)];

  let novGen = 0;
  let novPub = 0;
  let decGen = 0;
  for (const satkerId of uniqueSatkerIds) {
    try {
      const gNov = await apiRequest('/payslips/generate', {
        method: 'POST',
        token: saToken,
        body: { period_year: 2026, period_month: 11, satker_id: satkerId },
      });
      novGen += gNov?.generated_count || 0;

      const pNov = await apiRequest('/payslips/publish', {
        method: 'POST',
        token: saToken,
        body: { period_year: 2026, period_month: 11, satker_id: satkerId },
      });
      novPub += pNov?.published_count || 0;

      const gDec = await apiRequest('/payslips/generate', {
        method: 'POST',
        token: saToken,
        body: { period_year: 2026, period_month: 12, satker_id: satkerId },
      });
      decGen += gDec?.generated_count || 0;
    } catch (err) {
      summary.warnings.push(`Payslips satker ${satkerId}: ${err.message}`);
    }
  }
  summary.payslips = {
    satkersProcessed: uniqueSatkerIds.length,
    nov2026Generated: novGen,
    nov2026Published: novPub,
    dec2026DraftGenerated: decGen,
  };

  // 13. VERIFY CROSS-MODULE RELATIONS
  logStep('Verifying seeded relations across modules');
  try {
    const lb = await apiRequest('/leaderboard?period=2026-12&scope=all&limit=20', { token: saToken });
    summary.verifications.leaderboardDec2026Entries = lb?.entries?.length ?? 0;
  } catch (err) {
    summary.warnings.push(`Verify leaderboard: ${err.message}`);
  }

  try {
    const paluToken = userTokens.get('andi.palu@sulteng.test');
    if (paluToken) {
      const mySlips = await apiRequest('/payslips?limit=10', { token: paluToken });
      const slipList = Array.isArray(mySlips) ? mySlips : mySlips?.data || [];
      summary.verifications.andiPaluPublishedSlips = slipList.length;
    }
  } catch (err) {
    summary.warnings.push(`Verify payslips: ${err.message}`);
  }

  if (hrdPaluAuth?.token) {
    try {
      const hrdEmps = await apiRequest('/employees?limit=50', { token: hrdPaluAuth.token });
      const empList = Array.isArray(hrdEmps) ? hrdEmps : hrdEmps?.data || [];
      summary.verifications.hrdPaluVisibleEmployees = empList.length;
    } catch (err) {
      summary.warnings.push(`Verify HRD Palu RBAC: ${err.message}`);
    }
  }

  console.log('\n=== SEED SUMMARY ===');
  console.log(JSON.stringify(summary, null, 2));
}

run().catch((err) => {
  console.error('[SEED FATAL]', err);
  process.exit(1);
});
