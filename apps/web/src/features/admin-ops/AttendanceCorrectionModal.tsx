import { useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ATTENDANCE_STATUSES,
  ATTENDANCE_STATUS_LABELS,
  AttendanceCorrectionSchema,
  DEFAULT_TIMEZONE,
  type AttendanceCorrection,
  type Region,
} from '@hris/shared';
import { Button, Input, Modal, Select, Textarea, useToast } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import {
  clearFormDraft,
  hasFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '@/core/storage/formDraftCache';
import {
  formatRiskFlagDescription,
  formatRiskFlagLabel,
  toBackendAttendanceStatus,
  toRfc3339InTimezone,
} from './attendanceAdapter';
import {
  formatEmployeeIdentityCode,
  formatEmployeeOptionLabel,
  formatTimeInputValue,
  getLocalTodayIso,
} from './format';
import type { AttendanceWithRelations, EmployeeWithRelations } from './types';

export interface AttendanceCorrectionModalProps {
  open: boolean;
  attendance: AttendanceWithRelations | null;
  defaultDate?: string;
  defaultEmployeeId?: string;
  employees: EmployeeWithRelations[];
  regionsMap: Map<string, Region>;
  onClose: () => void;
  onSuccess?: () => void;
}

interface FormValues {
  employee_id: string;
  attendance_date: string;
  clock_in_time: string;
  clock_out_time: string;
  clock_out_next_day: boolean;
  work_mode: 'WFO' | 'WFH' | 'BUSINESS_TRIP';
  status: (typeof ATTENDANCE_STATUSES)[number];
  notes: string;
}

function getIsoDateInTimezone(isoTimestamp: string | null | undefined, tz: string): string | null {
  if (!isoTimestamp) return null;
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function AttendanceCorrectionModal({
  open,
  attendance,
  defaultDate,
  defaultEmployeeId,
  employees,
  regionsMap,
  onClose,
  onSuccess,
}: AttendanceCorrectionModalProps) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeTimezone } = useRegionFilter();
  const todayIso = getLocalTodayIso(activeTimezone);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    defaultValues: {
      employee_id: '',
      attendance_date: defaultDate ?? todayIso,
      clock_in_time: '',
      clock_out_time: '',
      clock_out_next_day: false,
      work_mode: 'WFO',
      status: 'present',
      notes: '',
    },
  });

  const draftKey = attendance
    ? `modal:attendance-correction:edit:${attendance.id}`
    : 'modal:attendance-correction:create';
  const hydratedKeyRef = useRef<string | null>(null);
  const baselineRef = useRef<string>('');

  useEffect(() => {
    if (!open) {
      hydratedKeyRef.current = null;
      return;
    }
    // Never reset an already-hydrated open form when background employees/regionsMap refetch runs.
    if (hydratedKeyRef.current === draftKey) {
      return;
    }
    const base: FormValues = attendance
      ? (() => {
          const tz = regionsMap.get(attendance.region_id)?.timezone ?? activeTimezone;
          const clockOutDate = getIsoDateInTimezone(attendance.clock_out_at, tz);
          const isCrossDay = Boolean(
            clockOutDate && attendance.attendance_date && clockOutDate > attendance.attendance_date,
          );
          const rawWorkMode = (attendance as AttendanceWithRelations & { work_mode?: string }).work_mode;
          const resolvedWorkMode: FormValues['work_mode'] =
            rawWorkMode === 'WFH' || rawWorkMode === 'BUSINESS_TRIP' ? rawWorkMode : 'WFO';
          return {
            employee_id: attendance.employee_id,
            attendance_date: attendance.attendance_date,
            clock_in_time: formatTimeInputValue(attendance.clock_in_at, tz),
            clock_out_time: formatTimeInputValue(attendance.clock_out_at, tz),
            clock_out_next_day: isCrossDay,
            work_mode: resolvedWorkMode,
            status: attendance.status,
            notes: attendance.notes ?? '',
          };
        })()
      : {
          employee_id: defaultEmployeeId ?? employees[0]?.id ?? '',
          attendance_date: defaultDate ?? todayIso,
          clock_in_time: '08:00',
          clock_out_time: '17:00',
          clock_out_next_day: false,
          work_mode: 'WFO',
          status: 'present',
          notes: '',
        };
    baselineRef.current = JSON.stringify(base);
    reset(hasFormDraft(draftKey) ? loadFormDraft(draftKey, base) : base);
    hydratedKeyRef.current = draftKey;
  }, [open, attendance, defaultDate, defaultEmployeeId, employees, regionsMap, activeTimezone, todayIso, reset, draftKey]);

  useEffect(() => {
    if (!open) return;
    const subscription = watch((values) => {
      if (hydratedKeyRef.current !== draftKey) return;
      if (JSON.stringify(values) === baselineRef.current) {
        clearFormDraft(draftKey);
      } else {
        saveFormDraft(draftKey, values as Record<string, unknown>);
      }
    });
    return () => subscription.unsubscribe();
  }, [open, watch, draftKey]);

  const mutation = useMutation({
    mutationFn: async (values: FormValues) => {
      const validated = AttendanceCorrectionSchema.parse({
        attendance_id: attendance?.id,
        employee_id: values.employee_id,
        attendance_date: values.attendance_date,
        clock_in_time: values.clock_in_time ? values.clock_in_time : null,
        clock_out_time: values.clock_out_time ? values.clock_out_time : null,
        clock_out_next_day: values.clock_out_next_day,
        status: values.status,
        notes: values.notes,
      });

      const emp = employees.find((e) => e.id === validated.employee_id);
      const tz =
        (attendance ? regionsMap.get(attendance.region_id)?.timezone : undefined) ??
        (emp?.satker?.timezone as Region['timezone'] | undefined) ??
        (emp?.region_id ? regionsMap.get(emp.region_id)?.timezone : undefined) ??
        DEFAULT_TIMEZONE;

      const payload = {
        user_id: validated.employee_id,
        attendance_date: validated.attendance_date,
        status: toBackendAttendanceStatus(validated.status) ?? 'PRESENT',
        work_mode: values.work_mode || 'WFO',
        clock_in_at: validated.clock_in_time
          ? toRfc3339InTimezone(validated.attendance_date, validated.clock_in_time, tz, false)
          : null,
        clock_out_at: validated.clock_out_time
          ? toRfc3339InTimezone(
              validated.attendance_date,
              validated.clock_out_time,
              tz,
              validated.clock_out_next_day,
            )
          : null,
        correction_reason: validated.notes.trim(),
      };

      return apiClient.post<AttendanceWithRelations>('/attendances/corrections', payload, {
        criticalOperation: 'mutation',
      });
    },
    onSuccess: () => {
      clearFormDraft(draftKey);
      toast.success('Koreksi absensi disimpan', 'Perubahan tercatat di audit log.');
      void queryClient.invalidateQueries({ queryKey: ['attendances'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-kpi'] });
      void queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
      onSuccess?.();
      onClose();
    },
    onError: (err) => {
      const message =
        err instanceof ApiClientError ? err.message : 'Gagal menyimpan koreksi absensi';
      toast.error('Koreksi gagal', message);
    },
  });

  const onSubmit = handleSubmit((values) => {
    const validated = AttendanceCorrectionSchema.safeParse({
      attendance_id: attendance?.id,
      employee_id: values.employee_id,
      attendance_date: values.attendance_date,
      clock_in_time: values.clock_in_time ? values.clock_in_time : null,
      clock_out_time: values.clock_out_time ? values.clock_out_time : null,
      clock_out_next_day: values.clock_out_next_day,
      status: values.status,
      notes: values.notes,
    });

    if (!validated.success) {
      toast.error('Validasi gagal', validated.error.issues[0]?.message ?? 'Periksa isian form.');
      return;
    }

    if (mutation.isPending) return;
    mutation.mutate(values);
  });

  return (
    <Modal
      open={open}
      onClose={() => !mutation.isPending && onClose()}
      preventClose={mutation.isPending}
      size="md"
      title={attendance ? 'Koreksi Data Absensi' : 'Tambah Koreksi Absensi Manual'}
      description="Setiap koreksi manual disimpan dengan stempel waktu wilayah dan dicatat di Audit Log."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Batal
          </Button>
          <Button
            type="submit"
            form="attendance-correction-form"
            data-testid="modal-correction-submit-btn"
            loading={mutation.isPending}
          >
            Simpan Koreksi
          </Button>
        </>
      }
    >
      <form id="attendance-correction-form" noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        {attendance ? (
          <div className="p-3 rounded border border-border bg-surface">
            <p className="font-label text-label-md text-on-surface">
              {attendance.employee?.full_name ?? 'Karyawan'}
            </p>
            <p className="font-mono text-mono-sm text-outline">
              NIK / Kode: {formatEmployeeIdentityCode(attendance.employee, '-')}
            </p>
            {(attendance.needs_review || (attendance.risk_flags?.length ?? 0) > 0) && (
              <div className="mt-2 pt-2 border-t border-border text-body-sm text-on-warning-bg bg-warning-bg/70 rounded px-2.5 py-1.5">
                <span className="font-label text-label-sm block">Perlu Tinjauan HRD</span>
                {(attendance.risk_flags?.length ?? 0) > 0 ? (
                  <span>
                    {(attendance.risk_flags ?? [])
                      .map((f) => `${formatRiskFlagLabel(f)} (${formatRiskFlagDescription(f)})`)
                      .join(' · ')}
                  </span>
                ) : (
                  <span>Catatan ini ditandai otomatis oleh server untuk diverifikasi.</span>
                )}
              </div>
            )}
            <input type="hidden" {...register('employee_id')} />
          </div>
        ) : (
          <Select
            label="Karyawan"
            required
            {...register('employee_id', { required: 'Pilih karyawan' })}
            error={errors.employee_id?.message}
            options={employees.map((e) => ({
              value: e.id,
              label: formatEmployeeOptionLabel(e),
            }))}
          />
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Input
            label="Tanggal Absensi"
            type="date"
            required
            readOnly={Boolean(attendance)}
            className={attendance ? 'bg-surface-muted text-outline cursor-not-allowed' : undefined}
            hint={attendance ? 'Tanggal terkunci saat mengoreksi absensi eksisting.' : undefined}
            {...register('attendance_date', { required: 'Tanggal wajib diisi' })}
            error={errors.attendance_date?.message}
          />

          <Select
            label="Status Kehadiran"
            required
            {...register('status')}
            options={ATTENDANCE_STATUSES.filter((st) => st !== 'holiday' && st !== 'off').map((st) => ({
              value: st,
              label: ATTENDANCE_STATUS_LABELS[st],
            }))}
          />

          <Select
            label="Mode Kerja"
            required
            {...register('work_mode')}
            options={[
              { value: 'WFO', label: 'WFO (Kantor / Site)' },
              { value: 'WFH', label: 'WFH' },
              { value: 'BUSINESS_TRIP', label: 'Dinas Luar' },
            ]}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Jam Masuk (Lokal Wilayah)"
            type="time"
            hint="Kosongkan jika tidak ada absen masuk"
            {...register('clock_in_time')}
          />

          <Input
            label="Jam Pulang (Lokal Wilayah)"
            type="time"
            hint="Kosongkan jika belum/tidak absen pulang"
            {...register('clock_out_time')}
          />
        </div>

        <label className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface cursor-pointer">
          <input
            type="checkbox"
            className="rounded border-border text-accent focus:ring-accent"
            {...register('clock_out_next_day')}
          />
          <span>Jam pulang di hari berikutnya (shift lintas hari / overnight)</span>
        </label>

        <Textarea
          label="Catatan Koreksi"
          required
          rows={3}
          placeholder="Contoh: Lupa absen pulang karena kendala sinyal di area basement, diverifikasi supervisor."
          hint="Wajib minimal 5 karakter untuk keperluan audit."
          {...register('notes', {
            required: 'Catatan koreksi wajib diisi',
            minLength: { value: 5, message: 'Catatan koreksi minimal 5 karakter' },
          })}
          error={errors.notes?.message}
        />
      </form>
    </Modal>
  );
}
