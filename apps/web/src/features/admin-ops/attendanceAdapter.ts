import { DEFAULT_TIMEZONE, type AttendanceStatus, type Region, type RegionTimezone } from '@hris/shared';
import type { AttendanceWithRelations, EmployeeWithRelations } from './types';

export interface BackendAttendanceDTO {
  id: string;
  user_id?: string;
  employee_id?: string;
  employee_name?: string | null;
  employee_code?: string | null;
  employee_avatar_url?: string | null;
  position_name?: string | null;
  satker_id?: string;
  region_id?: string;
  satker_name?: string | null;
  satker_timezone?: RegionTimezone | null;
  shift_id?: string | null;
  shift_name?: string | null;
  attendance_date: string;
  work_mode?: string;
  status: string;
  clock_in_at?: string | null;
  clock_in_lat?: number | null;
  clock_in_lng?: number | null;
  clock_in_accuracy_meters?: number | null;
  clock_in_accuracy_m?: number | null;
  clock_in_distance_meters?: number | null;
  clock_in_distance_m?: number | null;
  clock_in_selfie_url?: string | null;
  clock_in_photo_path?: string | null;
  clock_in_notes?: string | null;
  clock_out_at?: string | null;
  clock_out_lat?: number | null;
  clock_out_lng?: number | null;
  clock_out_accuracy_meters?: number | null;
  clock_out_accuracy_m?: number | null;
  clock_out_distance_meters?: number | null;
  clock_out_distance_m?: number | null;
  clock_out_selfie_url?: string | null;
  clock_out_photo_path?: string | null;
  clock_out_notes?: string | null;
  late_minutes?: number;
  early_leave_minutes?: number;
  work_duration_minutes?: number | null;
  fine_amount_idr?: number;
  leave_request_id?: string | null;
  is_outside_radius?: boolean;
  needs_review?: boolean;
  risk_flags?: string[] | null;
  reviewed_at?: string | null;
  reviewed_by?: string | null;
  review_note?: string | null;
  is_corrected?: boolean;
  corrected_by?: string | null;
  corrected_at?: string | null;
  correction_reason?: string | null;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
  employee?: AttendanceWithRelations['employee'];
  work_location?: AttendanceWithRelations['work_location'];
  shift?: AttendanceWithRelations['shift'];
}

const BACKEND_TO_UI_STATUS: Record<string, AttendanceStatus> = {
  PRESENT: 'present',
  LATE: 'late',
  EARLY_LEAVE: 'early_leave',
  LATE_AND_EARLY_LEAVE: 'late_early_leave',
  LEAVE: 'leave',
  SICK: 'sick',
  ABSENT: 'alpha',
  PERMIT: 'permit',
  UNPAID_LEAVE: 'unpaid_leave',
  NO_CLOCK_OUT: 'no_clock_out',
  HOLIDAY: 'holiday',
  OFF: 'off',
  PAID_OFF: 'off',
  LEPAS_SHIFT: 'off',
  L: 'holiday',
};

const UI_TO_BACKEND_STATUS: Partial<Record<AttendanceStatus, string>> = {
  present: 'PRESENT',
  late: 'LATE',
  early_leave: 'EARLY_LEAVE',
  late_early_leave: 'LATE_AND_EARLY_LEAVE',
  leave: 'LEAVE',
  sick: 'SICK',
  alpha: 'ABSENT',
  permit: 'LEAVE',
  unpaid_leave: 'LEAVE',
  no_clock_out: 'ABSENT',
};

export function normalizeAttendanceStatus(status: string): AttendanceStatus {
  const upper = status.toUpperCase();
  if (upper in BACKEND_TO_UI_STATUS) {
    return BACKEND_TO_UI_STATUS[upper]!;
  }
  return status as AttendanceStatus;
}

export function toBackendAttendanceStatus(status: AttendanceStatus | ''): string | undefined {
  if (!status) return undefined;
  return UI_TO_BACKEND_STATUS[status] ?? status.toUpperCase();
}

export interface NormalizedAttendance extends AttendanceWithRelations {
  work_mode?: string;
  work_duration_minutes?: number | null;
  fine_amount_idr?: number;
  is_paid_off?: boolean;
  needs_review?: boolean;
  risk_flags?: string[];
  reviewed_at?: string | null;
  reviewed_by?: string | null;
  review_note?: string | null;
}

export const RISK_FLAG_LABELS: Record<string, string> = {
  BUSINESS_TRIP: 'Dinas Luar',
  IMPOSSIBLE_TRAVEL: 'Impossible Travel',
  OUTSIDE_RADIUS: 'Luar Radius',
};

const NON_CLOCK_STATUSES = new Set<AttendanceStatus>([
  'leave',
  'sick',
  'permit',
  'unpaid_leave',
  'alpha',
  'holiday',
  'off',
]);

export function isGeofenceExemptMode(workMode?: string | null): boolean {
  if (!workMode) return false;
  const upper = workMode.trim().toUpperCase();
  return upper === 'WFH' || upper === 'BUSINESS_TRIP';
}

export function formatWorkModeLabel(workMode?: string | null): string {
  if (!workMode) return '';
  switch (workMode.trim().toUpperCase()) {
    case 'WFO':
      return 'WFO';
    case 'WFH':
      return 'WFH';
    case 'BUSINESS_TRIP':
      return 'Dinas Luar';
    default:
      return workMode;
  }
}

export function formatAttendanceRadiusStatus(
  row: {
    status?: AttendanceStatus | string;
    work_mode?: string | null;
    is_outside_radius?: boolean;
    clock_in_at?: string | null;
    clock_out_at?: string | null;
  },
  compact = false,
): string {
  const hasClock = Boolean(row.clock_in_at || row.clock_out_at);
  if (!hasClock && row.status && NON_CLOCK_STATUSES.has(row.status as AttendanceStatus)) {
    return '—';
  }
  const upperMode = row.work_mode?.trim().toUpperCase();
  if (upperMode === 'WFH') {
    return compact ? 'WFH' : 'WFH (Bebas Radius)';
  }
  if (upperMode === 'BUSINESS_TRIP') {
    return compact ? 'Dinas Luar' : 'Dinas Luar (Bebas Radius)';
  }
  if (row.is_outside_radius) {
    return compact ? 'Luar' : 'Luar Radius';
  }
  if (!hasClock) {
    return '—';
  }
  return compact ? 'Dalam' : 'Dalam Radius';
}

export function formatRiskFlagLabel(flag: string): string {
  const key = flag.trim().toUpperCase();
  return RISK_FLAG_LABELS[key] ?? flag;
}

export function formatRiskFlagDescription(flag: string): string {
  switch (flag.trim().toUpperCase()) {
    case 'BUSINESS_TRIP':
      return 'Absensi mode Dinas Luar di luar kantor — perlu tinjauan penugasan HRD.';
    case 'IMPOSSIBLE_TRAVEL':
      return 'Anomali perpindahan titik masuk ke pulang (>5 km dengan kecepatan rata-rata >150 km/jam).';
    default:
      return `Penanda tinjauan: ${flag}`;
  }
}

export function formatAttendanceReviewSummary(
  needsReview?: boolean,
  riskFlags?: readonly string[] | null,
  reviewedAt?: string | null,
  reviewNote?: string | null,
): string {
  const flags = (riskFlags ?? []).filter((f) => typeof f === 'string' && f.trim().length > 0);
  const labels = flags.map(formatRiskFlagLabel).join(', ');
  if (needsReview) {
    return labels ? `Perlu Tinjauan (${labels})` : 'Perlu Tinjauan';
  }
  if (reviewedAt) {
    const base = labels ? `Sudah Ditinjau (${labels})` : 'Sudah Ditinjau';
    return reviewNote?.trim() ? `${base} — ${reviewNote.trim()}` : base;
  }
  return labels;
}

export function normalizeAttendanceRecord(
  raw: BackendAttendanceDTO,
  regionsMap?: Map<string, Region>,
  employeesMap?: Map<string, EmployeeWithRelations>,
): NormalizedAttendance {
  const employeeId = raw.user_id ?? raw.employee_id ?? '';
  const matchedEmp = employeeId ? employeesMap?.get(employeeId) : undefined;
  const regionId = raw.satker_id ?? raw.region_id ?? '';
  const satker = regionId ? (regionsMap?.get(regionId) as (Region & { radius_meters?: number }) | undefined) : undefined;
  const clockInDist = raw.clock_in_distance_m ?? raw.clock_in_distance_meters ?? null;
  const clockOutDist = raw.clock_out_distance_m ?? raw.clock_out_distance_meters ?? null;
  const radiusLimit = satker?.radius_meters;
  const normalizedWorkMode = raw.work_mode ? raw.work_mode.trim().toUpperCase() : undefined;
  const geofenceExempt = isGeofenceExemptMode(normalizedWorkMode);
  const hasClockActivity = Boolean(raw.clock_in_at || raw.clock_out_at);
  const hasOutsideRiskFlag =
    Array.isArray(raw.risk_flags) &&
    raw.risk_flags.some((f) => typeof f === 'string' && f.trim().toUpperCase() === 'OUTSIDE_RADIUS');
  const computedOutside =
    !geofenceExempt &&
    hasClockActivity &&
    typeof radiusLimit === 'number' &&
    radiusLimit > 0
      ? (clockInDist !== null && clockInDist > radiusLimit) ||
        (clockOutDist !== null && clockOutDist > radiusLimit)
      : false;
  const resolvedOutsideRadius = geofenceExempt
    ? false
    : raw.is_outside_radius !== undefined
      ? Boolean(raw.is_outside_radius)
      : hasOutsideRiskFlag || computedOutside;

  const cleanInNote = raw.clock_in_notes?.trim() || null;
  const cleanOutNote = raw.clock_out_notes?.trim() || null;
  const cleanCorrectionNote = raw.correction_reason?.trim() || null;
  const noteParts: string[] = [];
  if (cleanInNote) noteParts.push(`Masuk: ${cleanInNote}`);
  if (cleanOutNote) noteParts.push(`Pulang: ${cleanOutNote}`);
  if (cleanCorrectionNote) noteParts.push(`Koreksi: ${cleanCorrectionNote}`);
  const combinedNotes = noteParts.length > 0 ? noteParts.join(' | ') : (raw.notes?.trim() || null);

  const rawStatusUpper = String(raw.status ?? '').trim().toUpperCase();
  const isPaidOff =
    Boolean((raw as { is_paid_off?: boolean }).is_paid_off) ||
    rawStatusUpper === 'PAID_OFF' ||
    rawStatusUpper === 'LEPAS_SHIFT' ||
    rawStatusUpper === 'L';

  return {
    id: raw.id,
    employee_id: employeeId,
    region_id: regionId,
    work_location_id: raw.satker_id ?? null,
    shift_id: raw.shift_id ?? null,
    attendance_date: raw.attendance_date,
    status: normalizeAttendanceStatus(raw.status),
    is_paid_off: isPaidOff,
    clock_in_at: raw.clock_in_at ?? null,
    clock_in_lat: raw.clock_in_lat ?? null,
    clock_in_lng: raw.clock_in_lng ?? null,
    clock_in_accuracy_m: raw.clock_in_accuracy_m ?? raw.clock_in_accuracy_meters ?? null,
    clock_in_distance_m: clockInDist,
    clock_in_photo_path: raw.clock_in_photo_path ?? raw.clock_in_selfie_url ?? null,
    clock_in_notes: cleanInNote,
    clock_out_at: raw.clock_out_at ?? null,
    clock_out_lat: raw.clock_out_lat ?? null,
    clock_out_lng: raw.clock_out_lng ?? null,
    clock_out_accuracy_m: raw.clock_out_accuracy_m ?? raw.clock_out_accuracy_meters ?? null,
    clock_out_distance_m: clockOutDist,
    clock_out_photo_path: raw.clock_out_photo_path ?? raw.clock_out_selfie_url ?? null,
    clock_out_notes: cleanOutNote,
    correction_reason: cleanCorrectionNote,
    late_minutes: raw.late_minutes ?? 0,
    early_leave_minutes: raw.early_leave_minutes ?? 0,
    work_mode: normalizedWorkMode,
    work_duration_minutes: raw.work_duration_minutes ?? null,
    fine_amount_idr: raw.fine_amount_idr ?? 0,
    is_outside_radius: resolvedOutsideRadius,
    needs_review: Boolean(raw.needs_review),
    risk_flags: Array.isArray(raw.risk_flags)
      ? raw.risk_flags.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      : [],
    reviewed_at: raw.reviewed_at ?? null,
    reviewed_by: raw.reviewed_by ?? null,
    review_note: raw.review_note ?? null,
    ess_request_id: raw.leave_request_id ?? null,
    notes: combinedNotes,
    corrected_by: raw.corrected_by ?? null,
    corrected_at: raw.corrected_at ?? null,
    created_at: raw.created_at ?? raw.attendance_date,
    updated_at: raw.updated_at ?? raw.corrected_at ?? raw.attendance_date,
    employee: raw.employee ?? {
      id: employeeId,
      employee_code: matchedEmp?.nik || matchedEmp?.employee_code || raw.employee_code || '-',
      full_name: raw.employee_name ?? matchedEmp?.full_name ?? 'Karyawan',
      avatar_url: raw.employee_avatar_url ?? matchedEmp?.avatar_url ?? null,
      position:
        raw.position_name ??
        (typeof matchedEmp?.position === 'string'
          ? matchedEmp.position
          : matchedEmp?.position?.name ?? null),
      region_id: regionId || null,
    },
    work_location:
      raw.work_location ??
      (raw.satker_name || satker?.name
        ? { id: regionId, name: raw.satker_name ?? satker?.name ?? '-' }
        : null),
    shift:
      raw.shift ??
      (raw.shift_name
        ? {
            id: raw.shift_id ?? '',
            name: raw.shift_name,
            start_time: '',
            end_time: '',
            is_overnight: false,
          }
        : null),
  };
}

const TIMEZONE_OFFSETS: Record<RegionTimezone, string> = {
  'Asia/Jakarta': '+07:00',
  'Asia/Makassar': '+08:00',
  'Asia/Jayapura': '+09:00',
};

export function toRfc3339InTimezone(
  dateStr: string,
  timeStr: string,
  timezone: RegionTimezone = DEFAULT_TIMEZONE,
  nextDay = false,
): string {
  const offset = TIMEZONE_OFFSETS[timezone] ?? '+08:00';
  let targetDate = dateStr;
  if (nextDay) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + 1));
    targetDate = dt.toISOString().slice(0, 10);
  }
  const normalizedTime = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  return `${targetDate}T${normalizedTime}${offset}`;
}
