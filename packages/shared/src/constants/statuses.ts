/**
 * Status enums. Values MUST stay in sync with PostgreSQL enum types.
 */
export const ATTENDANCE_STATUSES = [
  'present',
  'late',
  'early_leave',
  'late_early_leave',
  'alpha',
  'no_clock_out',
  'leave',
  'sick',
  'permit',
  'unpaid_leave',
  'holiday',
  'off',
] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: 'Hadir',
  late: 'Terlambat',
  early_leave: 'Pulang Cepat',
  late_early_leave: 'Terlambat & Pulang Cepat',
  alpha: 'Alpha',
  no_clock_out: 'Tidak Absen Pulang',
  leave: 'Cuti',
  sick: 'Sakit',
  permit: 'Izin',
  unpaid_leave: 'Izin Tidak Dibayar',
  holiday: 'Libur',
  off: 'Off',
};

export const ESS_TYPES = ['annual_leave', 'paid_permit', 'unpaid_leave', 'sick', 'overtime'] as const;
export type EssType = (typeof ESS_TYPES)[number];

export const ESS_TYPE_LABELS: Record<EssType, string> = {
  annual_leave: 'Cuti Tahunan',
  paid_permit: 'Izin Dibayar',
  unpaid_leave: 'Izin Tidak Dibayar',
  sick: 'Sakit',
  overtime: 'Lembur',
};

/** ESS types that consume whole days and are synced into `attendances` when approved. */
export const ESS_ABSENCE_TYPES = [
  'annual_leave',
  'paid_permit',
  'unpaid_leave',
  'sick',
] as const satisfies readonly EssType[];

/** Mapping ESS type -> attendance status written on approval. */
export const ESS_TO_ATTENDANCE_STATUS: Record<(typeof ESS_ABSENCE_TYPES)[number], AttendanceStatus> = {
  annual_leave: 'leave',
  paid_permit: 'permit',
  unpaid_leave: 'unpaid_leave',
  sick: 'sick',
};

export const ESS_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export type EssStatus = (typeof ESS_STATUSES)[number];

export const ESS_STATUS_LABELS: Record<EssStatus, string> = {
  pending: 'Menunggu',
  approved: 'Disetujui',
  rejected: 'Ditolak',
  cancelled: 'Dibatalkan',
};

export const DEDUCTION_CATEGORIES = [
  'alpha',
  'late',
  'early_leave',
  'no_clock_out',
  'unpaid_leave',
] as const;
export type DeductionCategory = (typeof DEDUCTION_CATEGORIES)[number];

export const DEDUCTION_CATEGORY_LABELS: Record<DeductionCategory, string> = {
  alpha: 'Alpha',
  late: 'Terlambat',
  early_leave: 'Pulang Cepat',
  no_clock_out: 'Tidak Absen Pulang',
  unpaid_leave: 'Izin Tidak Dibayar',
};

export const DEDUCTION_CALC_TYPES = ['fixed_amount', 'per_minute', 'percentage_daily'] as const;
export type DeductionCalcType = (typeof DEDUCTION_CALC_TYPES)[number];

export const DEDUCTION_CALC_TYPE_LABELS: Record<DeductionCalcType, string> = {
  fixed_amount: 'Nominal Tetap',
  per_minute: 'Per Menit',
  percentage_daily: '% Gaji Harian',
};

export const DEDUCTION_STATUSES = ['draft', 'finalized'] as const;
export type DeductionStatus = (typeof DEDUCTION_STATUSES)[number];

export const JOB_POSTING_STATUSES = ['draft', 'open', 'closed'] as const;
export type JobPostingStatus = (typeof JOB_POSTING_STATUSES)[number];

export const APPLICANT_STAGES = ['applied', 'screening', 'interview', 'accepted', 'rejected'] as const;
export type ApplicantStage = (typeof APPLICANT_STAGES)[number];

export const APPLICANT_STAGE_LABELS: Record<ApplicantStage, string> = {
  applied: 'Melamar',
  screening: 'Screening',
  interview: 'Interview',
  accepted: 'Diterima',
  rejected: 'Ditolak',
};

export const AUDIT_ACTIONS = ['INSERT', 'UPDATE', 'DELETE', 'CORRECTION', 'FINALIZE', 'CONVERT'] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/**
 * HRIS Attendance API v2 status enums (hris-attendance-api/docs/openapi.yaml).
 */
export const ACCOUNT_STATUSES = ['PENDING_APPROVAL', 'ACTIVE', 'INACTIVE', 'REJECTED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const ACCOUNT_STATUS_LABELS: Record<AccountStatus, string> = {
  PENDING_APPROVAL: 'Menunggu Verifikasi',
  ACTIVE: 'Aktif',
  INACTIVE: 'Nonaktif',
  REJECTED: 'Ditolak',
};

export const WORK_MODES = ['WFO', 'WFH', 'BUSINESS_TRIP'] as const;
export type WorkMode = (typeof WORK_MODES)[number];

export const WORK_MODE_LABELS: Record<WorkMode, string> = {
  WFO: 'Work From Office',
  WFH: 'Work From Home',
  BUSINESS_TRIP: 'Dinas Luar',
};

export const V2_ATTENDANCE_STATUSES = [
  'PRESENT',
  'LATE',
  'EARLY_LEAVE',
  'LATE_AND_EARLY_LEAVE',
  'LEAVE',
  'SICK',
  'ABSENT',
] as const;
export type V2AttendanceStatus = (typeof V2_ATTENDANCE_STATUSES)[number];

export const V2_ATTENDANCE_STATUS_LABELS: Record<V2AttendanceStatus, string> = {
  PRESENT: 'Hadir',
  LATE: 'Terlambat',
  EARLY_LEAVE: 'Pulang Cepat',
  LATE_AND_EARLY_LEAVE: 'Terlambat & Pulang Cepat',
  LEAVE: 'Cuti',
  SICK: 'Sakit',
  ABSENT: 'Alpha',
};

export const LEAVE_CATEGORIES = ['LEAVE', 'SICK'] as const;
export type LeaveCategory = (typeof LEAVE_CATEGORIES)[number];

export const LEAVE_CATEGORY_LABELS: Record<LeaveCategory, string> = {
  LEAVE: 'Cuti / Izin',
  SICK: 'Sakit',
};

export const APPROVAL_STATUSES = [
  'PENDING_HRD',
  'PENDING_SUPERADMIN',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  PENDING_HRD: 'Menunggu HRD',
  PENDING_SUPERADMIN: 'Menunggu Super Admin',
  APPROVED: 'Disetujui',
  REJECTED: 'Ditolak',
  CANCELLED: 'Dibatalkan',
};

export const INDONESIA_TIMEZONES = ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'] as const;
export type IndonesiaTimezone = (typeof INDONESIA_TIMEZONES)[number];
