import type {
  Applicant,
  DeductionRule,
  EssRequest,
  JobPosting,
  MonthlyDeduction,
  UserProfile,
} from '@hris/shared';

export interface RegionRef {
  id: string;
  code: string;
  name: string;
  timezone?: string;
}

export interface MonthlyDeductionEmployeeRef {
  id: string;
  employee_code: string;
  full_name: string;
  position: string | null;
  base_salary: number | null;
}

export interface MonthlyDeductionWithRelations extends MonthlyDeduction {
  employee?: MonthlyDeductionEmployeeRef | null;
  region?: RegionRef | null;
}

export interface DeductionRuleWithRegion extends DeductionRule {
  region?: RegionRef | null;
}

export interface GenerateDeductionsResult {
  generated_count: number;
  period_month: number;
  period_year: number;
  rows: MonthlyDeductionWithRelations[];
}

export interface FinalizeDeductionsResult {
  finalized_count: number;
  period_month: number;
  period_year: number;
}

export interface JobPostingWithRegion extends JobPosting {
  region?: RegionRef | null;
}

export interface ApplicantWithRelations extends Applicant {
  job_posting?: { id: string; title: string } | null;
  region?: RegionRef | null;
}

export interface ConvertApplicantResult {
  employee: UserProfile;
  applicant: Applicant;
  generated_password?: string;
}

export interface EssEmployeeRef {
  id: string;
  employee_code: string;
  full_name: string;
  position: string | null;
}

export interface EssRequestWithEmployee extends EssRequest {
  employee?: EssEmployeeRef | null;
}

export interface SignedUrlResponse {
  signed_url: string;
  expires_in: number;
}
