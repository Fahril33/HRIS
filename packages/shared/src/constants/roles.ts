/**
 * Role & enum constants. Values MUST stay in sync with the PostgreSQL enum types
 * declared in supabase/migrations/001_initial_schema.sql.
 */
export const USER_ROLES = ['super_admin', 'branch_admin', 'employee'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ADMIN_ROLES = ['super_admin', 'branch_admin'] as const satisfies readonly UserRole[];
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  branch_admin: 'Admin Wilayah',
  employee: 'Karyawan',
};

export const isAdminRole = (role: UserRole | null | undefined): role is AdminRole =>
  role === 'super_admin' || role === 'branch_admin';

/**
 * HRIS Attendance API v2 roles (hris-attendance-api/docs/openapi.yaml).
 */
export const V2_USER_ROLES = ['SUPER_ADMIN', 'HRD', 'EMPLOYEE'] as const;
export type V2UserRole = (typeof V2_USER_ROLES)[number];

export const V2_ADMIN_ROLES = ['SUPER_ADMIN', 'HRD'] as const satisfies readonly V2UserRole[];
export type V2AdminRole = (typeof V2_ADMIN_ROLES)[number];

export const V2_USER_ROLE_LABELS: Record<V2UserRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  HRD: 'HRD',
  EMPLOYEE: 'Karyawan',
};

export const isV2AdminRole = (role: V2UserRole | string | null | undefined): role is V2AdminRole =>
  role === 'SUPER_ADMIN' || role === 'HRD';
