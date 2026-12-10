import { DEFAULT_TIMEZONE, type AttendanceStatus, type Region, type RegionTimezone } from '@hris/shared';
import type { AttendanceWithRelations, EmployeeWithRelations } from './types';

export interface BackendAttendanceDTO {
  id: string;
  user_id?: string;
  employee_id?: string;
  employee_name?: string | null;
  employee_code?: string | null;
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
  const computedOutside =
    typeof radiusLimit === 'number' && radiusLimit > 0
      ? (clockInDist !== null && clockInDist > radiusLimit) ||
        (clockOutDist !== null && clockOutDist > radiusLimit)
      : false;

  return {
    id: raw.id,
    employee_id: employeeId,
    region_id: regionId,
    work_location_id: raw.satker_id ?? null,
    shift_id: raw.shift_id ?? null,
    attendance_date: raw.attendance_date,
    status: normalizeAttendanceStatus(raw.status),
    clock_in_at: raw.clock_in_at ?? null,
    clock_in_lat: raw.clock_in_lat ?? null,
    clock_in_lng: raw.clock_in_lng ?? null,
    clock_in_accuracy_m: raw.clock_in_accuracy_m ?? raw.clock_in_accuracy_meters ?? null,
    clock_in_distance_m: clockInDist,
    clock_in_photo_path: raw.clock_in_photo_path ?? raw.clock_in_selfie_url ?? null,
    clock_out_at: raw.clock_out_at ?? null,
    clock_out_lat: raw.clock_out_lat ?? null,
    clock_out_lng: raw.clock_out_lng ?? null,
    clock_out_accuracy_m: raw.clock_out_accuracy_m ?? raw.clock_out_accuracy_meters ?? null,
    clock_out_distance_m: clockOutDist,
    clock_out_photo_path: raw.clock_out_photo_path ?? raw.clock_out_selfie_url ?? null,
    late_minutes: raw.late_minutes ?? 0,
    early_leave_minutes: raw.early_leave_minutes ?? 0,
    work_mode: raw.work_mode,
    work_duration_minutes: raw.work_duration_minutes ?? null,
    fine_amount_idr: raw.fine_amount_idr ?? 0,
    is_outside_radius: raw.is_outside_radius ?? computedOutside,
    ess_request_id: raw.leave_request_id ?? null,
    notes: raw.notes ?? raw.correction_reason ?? raw.clock_in_notes ?? raw.clock_out_notes ?? null,
    corrected_by: raw.corrected_by ?? null,
    corrected_at: raw.corrected_at ?? null,
    created_at: raw.created_at ?? raw.attendance_date,
    updated_at: raw.updated_at ?? raw.corrected_at ?? raw.attendance_date,
    employee: raw.employee ?? {
      id: employeeId,
      employee_code: matchedEmp?.nik || matchedEmp?.employee_code || raw.employee_code || '-',
      full_name: raw.employee_name ?? matchedEmp?.full_name ?? 'Karyawan',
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
