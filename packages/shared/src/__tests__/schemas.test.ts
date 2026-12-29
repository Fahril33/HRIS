import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApplicantPublicCreateSchema,
  AttendanceCorrectionSchema,
  ClockInPayloadSchema,
  DeductionAdjustmentSchema,
  DeductionRuleCreateSchema,
  EmployeeBulkImportSchema,
  EmployeeCreateSchema,
  SatkerRequestSchema,
  RegisterRequestSchema,
  EmployeeVerifyRequestSchema,
  WeeklyScheduleRequestSchema,
  LeaveTypeRequestSchema,
  UpsertCompensationRequestSchema,
  EssRequestCreateSchema,
  EssReviewSchema,
  LoginSchema,
  RegionCreateSchema,
  ShiftCreateSchema,
  WorkLocationCreateSchema,
} from '../index';

const UID_A = '11111111-1111-4111-8111-111111111111';
const UID_B = '22222222-2222-4222-8222-222222222222';

describe('Shared Zod Schemas across all HRIS features', () => {
  it('validates RegionCreateSchema & WorkLocationCreateSchema constraints', () => {
    const reg = RegionCreateSchema.parse({
      code: ' jkt ',
      name: 'DKI Jakarta',
      timezone: 'Asia/Jakarta',
    });
    assert.equal(reg.code, 'JKT');
    assert.deepEqual(reg.work_days, [1, 2, 3, 4, 5, 6]);

    assert.equal(
      WorkLocationCreateSchema.safeParse({
        region_id: UID_A,
        name: 'Site A',
        latitude: -6.2,
        longitude: 106.8,
        radius_meters: 5,
      }).success,
      false,
    );
  });

  it('validates EmployeeCreateSchema & EmployeeBulkImportSchema duplicate NIK detection', () => {
    assert.equal(
      EmployeeCreateSchema.safeParse({
        employee_code: 'JKT001',
        full_name: 'Budi',
        role: 'employee',
        region_id: null,
      }).success,
      false,
    );

    assert.equal(
      EmployeeCreateSchema.safeParse({
        employee_code: 'JKT001',
        full_name: 'Budi',
        role: 'employee',
        region_id: UID_A,
        contract_start: '2026-12-01',
        contract_end: '2026-11-01',
      }).success,
      false,
    );

    const bulkDup = EmployeeBulkImportSchema.safeParse({
      rows: [
        { employee_code: 'jkt001', full_name: 'A', region_code: 'JKT' },
        { employee_code: 'JKT001', full_name: 'B', region_code: 'JKT' },
      ],
    });
    assert.equal(bulkDup.success, false);
  });

  it('validates ShiftCreateSchema overnight constraints', () => {
    assert.equal(
      ShiftCreateSchema.safeParse({
        region_id: UID_A,
        name: 'Malam',
        start_time: '22:00',
        end_time: '06:00',
        is_overnight: false,
      }).success,
      false,
    );
    assert.equal(
      ShiftCreateSchema.safeParse({
        region_id: UID_A,
        name: 'Malam',
        start_time: '22:00',
        end_time: '06:00',
        is_overnight: true,
      }).success,
      true,
    );
  });

  it('validates ClockInPayloadSchema & AttendanceCorrectionSchema', () => {
    assert.equal(
      ClockInPayloadSchema.safeParse({
        lat: -6.2,
        lng: 106.8,
        accuracy_m: 150,
        photo_path: 'u/in.webp',
      }).success,
      true,
    );
    assert.equal(
      ClockInPayloadSchema.safeParse({
        lat: -6.2,
        lng: 106.8,
        accuracy_m: 151,
        photo_path: 'u/in.webp',
      }).success,
      false,
    );
    assert.equal(
      ClockInPayloadSchema.safeParse({
        lat: -6.2,
        lng: 106.8,
        accuracy_m: 12,
        photo_path: 'u/in.webp',
        is_outside_radius: true,
        is_flexible_location: true,
      }).success,
      false,
    );
    assert.equal(
      ClockInPayloadSchema.safeParse({
        lat: -6.2,
        lng: 106.8,
        accuracy_m: 12,
        photo_path: 'u/in.webp',
        is_outside_radius: true,
        is_flexible_location: true,
        notes: 'Kunjungan klien',
      }).success,
      true,
    );

    assert.equal(
      AttendanceCorrectionSchema.safeParse({
        employee_id: UID_B,
        attendance_date: '2026-11-30',
        status: 'present',
        notes: 'abc',
      }).success,
      false,
    );
  });

  it('validates EssRequestCreateSchema, EssReviewSchema, Deduction schemas, Login, and ApplicantPublicCreateSchema', () => {
    const ot = EssRequestCreateSchema.parse({
      type: 'overtime',
      start_date: '2026-11-30',
      end_date: '2026-11-30',
      start_time: '18:00',
      end_time: '21:30',
      reason: 'Lembur audit stok gudang',
    });
    assert.equal(ot.total_hours, 3.5);

    assert.equal(EssReviewSchema.safeParse({ status: 'rejected', review_notes: 'no' }).success, false);
    assert.equal(EssReviewSchema.safeParse({ status: 'approved' }).success, true);

    assert.equal(
      DeductionRuleCreateSchema.safeParse({
        region_id: null,
        rule_name: 'Alpha',
        category: 'alpha',
        calc_type: 'percentage_daily',
        amount: 120,
      }).success,
      false,
    );
    assert.equal(
      DeductionAdjustmentSchema.safeParse({ manual_adjustment: -25000, adjustment_note: 'ok' }).success,
      false,
    );

    assert.equal(LoginSchema.safeParse({ identifier: 'JKT001', password: 'Password123!' }).success, true);
    assert.equal(LoginSchema.safeParse({ identifier: 'JKT001', password: '   ' }).success, false);
    assert.equal(
      LoginSchema.safeParse({ identifier: '  user@example.com  ', password: 'Password123!' }).success,
      true,
    );
    assert.equal(
      ApplicantPublicCreateSchema.safeParse({
        job_posting_id: UID_A,
        full_name: 'Pelamar',
        nik: '12345',
        phone: '081234567890',
        cv_path: 'public/cv.pdf',
      }).success,
      false,
    );
  });

  it('validates v2 OpenAPI schemas (Satker, Register, Verify, WeeklySchedule, LeaveType, Compensation)', () => {
    assert.equal(
      SatkerRequestSchema.safeParse({
        code: 'STK-PLW-01',
        name: 'Kantor Pelayanan Palu',
        address: 'Jl. Moh. Yamin No. 12',
        timezone: 'Asia/Makassar',
        latitude: -0.8917,
        longitude: 119.8707,
        radius_meters: 100,
      }).success,
      true,
    );

    assert.equal(
      RegisterRequestSchema.safeParse({
        nik: '7271010101950001',
        full_name: 'Ahmad Fauzi',
        email: 'ahmad@example.com',
        phone: '081234567890',
        password: 'Password123!',
        satker_id: UID_A,
        position_id: UID_B,
      }).success,
      true,
    );

    assert.equal(EmployeeVerifyRequestSchema.safeParse({ action: 'APPROVE' }).success, true);
    assert.equal(
      WeeklyScheduleRequestSchema.safeParse({
        schedules: [
          { day_of_week: 1, shift_id: UID_A },
          { day_of_week: 7, shift_id: null },
        ],
      }).success,
      true,
    );
    assert.equal(
      LeaveTypeRequestSchema.safeParse({ code: 'ANNUAL', name: 'Cuti Tahunan', default_annual_quota: 12 }).success,
      true,
    );
    assert.equal(
      UpsertCompensationRequestSchema.safeParse({
        base_salary_idr: 3200000,
        fixed_allowance_idr: 300000,
        bpjs_kesehatan_employee_idr: 32000,
        bpjs_kesehatan_company_idr: 128000,
        bpjs_tk_employee_idr: 96000,
        bpjs_tk_company_idr: 199680,
        effective_from: '2027-01-01',
      }).success,
      true,
    );
  });
});
