/**
 * Hand-maintained Database type for `@supabase/supabase-js` generics.
 * Mirrors supabase/migrations. Regenerate/compare with
 * `supabase gen types typescript --linked` when the schema changes.
 */
import type { UserRole } from '../constants/roles';
import type {
  ApplicantStage,
  AttendanceStatus,
  DeductionCalcType,
  DeductionCategory,
  DeductionStatus,
  EssStatus,
  EssType,
  JobPostingStatus,
} from '../constants/statuses';
import type { Region } from '../schemas/region';
import type { WorkLocation } from '../schemas/work-location';
import type { UserProfile } from '../schemas/employee';
import type { Holiday } from '../schemas/holiday';
import type { EmployeeShift, Shift } from '../schemas/shift';
import type { Attendance, ClockRpcResult, ServerTime } from '../schemas/attendance';
import type { EssRequest } from '../schemas/ess';
import type { DeductionRule, MonthlyDeduction } from '../schemas/deduction';
import type { Applicant, JobPosting } from '../schemas/recruitment';
import type { AuditLog } from '../schemas/audit';

type Generated = 'id' | 'created_at' | 'updated_at';

type TableDef<Row, Required extends keyof Row = never> = {
  Row: Row;
  Insert: Partial<Omit<Row, Generated>> & Pick<Row, Required>;
  Update: Partial<Omit<Row, 'id' | 'created_at'>>;
  Relationships: [];
};

export interface Database {
  public: {
    Tables: {
      regions: TableDef<Region, 'code' | 'name' | 'timezone'>;
      work_locations: TableDef<WorkLocation, 'region_id' | 'name' | 'latitude' | 'longitude'>;
      users_profile: TableDef<UserProfile, 'employee_code' | 'full_name' | 'auth_email'> & {
        Insert: { id: string };
      };
      holidays: TableDef<Holiday, 'holiday_date' | 'name'>;
      shifts: TableDef<Shift, 'region_id' | 'name' | 'start_time' | 'end_time'>;
      employee_shifts: TableDef<EmployeeShift, 'employee_id'>;
      attendances: TableDef<Attendance, 'employee_id' | 'region_id' | 'attendance_date'>;
      ess_requests: TableDef<EssRequest, 'employee_id' | 'region_id' | 'type' | 'start_date' | 'end_date' | 'reason'>;
      deduction_rules: TableDef<DeductionRule, 'rule_name' | 'category' | 'calc_type' | 'amount'>;
      monthly_deductions: TableDef<MonthlyDeduction, 'employee_id' | 'region_id' | 'period_month' | 'period_year'>;
      job_postings: TableDef<JobPosting, 'region_id' | 'title' | 'description'>;
      applicants: TableDef<
        Applicant,
        'job_posting_id' | 'full_name' | 'nik' | 'phone' | 'cv_path'
      >;
      audit_logs: {
        Row: AuditLog;
        Insert: Partial<Omit<AuditLog, 'id' | 'created_at'>> & Pick<AuditLog, 'action' | 'table_name'>;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      submit_clock_in: {
        Args: { p_lat: number; p_lng: number; p_accuracy_m: number; p_photo_path: string; p_notes?: string | null };
        Returns: ClockRpcResult;
      };
      submit_clock_out: {
        Args: { p_lat: number; p_lng: number; p_accuracy_m: number; p_photo_path: string; p_notes?: string | null };
        Returns: ClockRpcResult;
      };
      get_server_time: { Args: { p_region_id?: string | null }; Returns: ServerTime };
      get_my_role: { Args: Record<string, never>; Returns: UserRole | null };
      get_my_region_id: { Args: Record<string, never>; Returns: string | null };
      get_login_email: { Args: { p_employee_code: string }; Returns: string | null };
      resolve_employee_shift: {
        Args: { p_employee_id: string; p_date: string };
        Returns: { shift_id: string | null; is_off_day: boolean }[];
      };
      get_leave_balance: {
        Args: { p_employee_id?: string | null; p_year?: number | null };
        Returns: { year: number; quota: number; used: number; pending: number; remaining: number };
      };
      mark_daily_absences: { Args: { p_reference?: string }; Returns: number };
      mark_no_clock_out: { Args: { p_reference?: string }; Returns: number };
    };
    Enums: {
      user_role: UserRole;
      attendance_status: AttendanceStatus;
      ess_type: EssType;
      ess_status: EssStatus;
      deduction_category: DeductionCategory;
      deduction_calc_type: DeductionCalcType;
      deduction_status: DeductionStatus;
      job_posting_status: JobPostingStatus;
      applicant_stage: ApplicantStage;
    };
    CompositeTypes: Record<string, never>;
  };
}

export type TableName = keyof Database['public']['Tables'];
export type TableRow<T extends TableName> = Database['public']['Tables'][T]['Row'];
export type TableInsert<T extends TableName> = Database['public']['Tables'][T]['Insert'];
export type TableUpdate<T extends TableName> = Database['public']['Tables'][T]['Update'];
