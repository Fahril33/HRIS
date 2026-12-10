import type {
  Attendance,
  DeductionBreakdown,
  EmployeeShift,
  EssRequest,
  JobPosting,
  MonthlyDeduction,
  RegionTimezone,
  UserRole,
} from '@hris/shared';

export interface AuthMeRegion {
  id: string;
  code: string;
  name: string;
  timezone: RegionTimezone;
  work_days: number[];
}

export interface AuthMeWorkLocation {
  id: string;
  name: string;
  address: string | null;
  latitude: number;
  longitude: number;
  radius_meters: number;
}

export interface AuthMeProfile {
  id: string;
  employee_code: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  role: UserRole;
  region_id: string | null;
  work_location_id: string | null;
  position: string | null;
  base_salary: number | null;
  annual_leave_quota: number;
  is_flexible_location: boolean;
  contract_start: string | null;
  contract_end: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  region: AuthMeRegion | null;
  work_location: AuthMeWorkLocation | null;
}

export interface AttendanceRecord extends Attendance {
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
    position: string | null;
  } | null;
  work_location?: {
    id: string;
    name: string;
  } | null;
  shift?: {
    id: string;
    name: string;
    start_time: string;
    end_time: string;
    is_overnight: boolean;
  } | null;
}

export interface EmployeeShiftRecord extends EmployeeShift {
  shift?: {
    id: string;
    name: string;
    start_time: string;
    end_time: string;
    is_overnight: boolean;
    late_tolerance_minutes: number;
  } | null;
}

export interface EssRequestRecord extends EssRequest {
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
    position: string | null;
  } | null;
}

export interface MonthlyDeductionRecord extends Omit<MonthlyDeduction, 'breakdown_json'> {
  breakdown_json: DeductionBreakdown | Record<string, unknown>;
  employee?: {
    id: string;
    employee_code: string;
    full_name: string;
    position: string | null;
    base_salary: number | null;
  } | null;
  region?: {
    id: string;
    code: string;
    name: string;
  } | null;
}

export interface PublicJobPosting extends JobPosting {
  region: {
    id: string;
    code: string;
    name: string;
    timezone: RegionTimezone;
    is_active: boolean;
  } | null;
}

export interface PublicJobsResponse {
  jobs: PublicJobPosting[];
  regions: Array<{
    id: string;
    code: string;
    name: string;
    timezone: RegionTimezone;
  }>;
}

export interface CvUploadUrlResponse {
  path: string;
  signed_url: string;
  token: string;
}

export interface PublicApplyResponse {
  id: string;
  job_posting_id: string;
  region_id: string;
  stage: string;
  created_at: string;
}
