import type {
  Attendance,
  AttendanceStatus,
  EmployeeShift,
  EssRequest,
  Holiday,
  Region,
  RegionTimezone,
  Shift,
  UserProfile,
  WorkLocation,
} from '@hris/shared';

export interface RegionRef {
  id: string;
  code: string;
  name: string;
  timezone?: RegionTimezone;
}

export interface WorkLocationRef {
  id: string;
  name: string;
}

export interface EmployeeRef {
  id: string;
  employee_code: string;
  full_name: string;
  position: string | null;
  avatar_url?: string | null;
  region_id?: string | null;
}

export interface ShiftRef {
  id: string;
  name: string;
  start_time: string;
  end_time: string;
  is_overnight: boolean;
  is_lepas_shift?: boolean;
  late_tolerance_minutes?: number;
}

export interface EmployeeWithRelations extends Omit<UserProfile, 'position'> {
  nik?: string | null;
  bank_account_number?: string | null;
  bank_name?: string | null;
  bank_account_name?: string | null;
  profile_completeness_pct?: number;
  missing_fields?: string[];
  position?: string | { id: string; code?: string; name: string } | null;
  account_status?: 'PENDING_APPROVAL' | 'ACTIVE' | 'INACTIVE' | 'REJECTED' | string;
  is_location_locked?: boolean;
  is_shift_locked?: boolean;
  join_date?: string | null;
  verified_at?: string | null;
  has_compensation?: boolean;
  satker?: { id: string; code: string; name: string; timezone?: string } | null;
  default_shift?: { id: string; code: string; name: string; start_time?: string; end_time?: string } | null;
  region?: RegionRef | null;
  work_location?: WorkLocationRef | null;
}

export interface EmployeeCreateResponse extends EmployeeWithRelations {
  generated_password?: string;
}

export interface WorkLocationWithRegion extends WorkLocation {
  region?: RegionRef | null;
}

export interface HolidayWithRegion extends Holiday {
  region?: Omit<RegionRef, 'timezone'> | null;
}

export interface ShiftWithRegion extends Shift {
  region?: Omit<RegionRef, 'timezone'> | null;
}

export interface EmployeeShiftWithRelations extends EmployeeShift {
  shift?: ShiftRef | null;
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
    region_id: string | null;
  } | null;
}

export interface AttendanceWithRelations extends Attendance {
  work_mode?: string;
  clock_in_notes?: string | null;
  clock_out_notes?: string | null;
  correction_reason?: string | null;
  employee?: EmployeeRef | null;
  work_location?: WorkLocationRef | null;
  shift?: ShiftRef | null;
  reviewed_at?: string | null;
  reviewed_by?: string | null;
  review_note?: string | null;
}

export interface EssRequestWithEmployee extends EssRequest {
  employee?: EmployeeRef | null;
}

export interface SignedUrlResponse {
  signed_url: string;
  expires_in: number;
}

export type RegionLookupMap = Map<string, Region>;

export const ATTENDANCE_STATUS_BADGE_VARIANT: Record<
  AttendanceStatus,
  'success' | 'warning' | 'error' | 'accent' | 'muted' | 'default'
> = {
  present: 'success',
  late: 'warning',
  early_leave: 'warning',
  late_early_leave: 'warning',
  alpha: 'error',
  no_clock_out: 'error',
  leave: 'accent',
  sick: 'accent',
  permit: 'accent',
  unpaid_leave: 'muted',
  holiday: 'default',
  off: 'muted',
};

export const ATTENDANCE_SHORT_CODE: Record<AttendanceStatus, string> = {
  present: 'H',
  late: 'T',
  early_leave: 'PC',
  late_early_leave: 'TP',
  alpha: 'A',
  no_clock_out: 'NA',
  leave: 'C',
  sick: 'S',
  permit: 'I',
  unpaid_leave: 'CB',
  holiday: 'L',
  off: 'O',
};
