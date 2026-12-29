import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Search, ShieldAlert, X } from 'lucide-react';
import {
  ATTENDANCE_STATUSES,
  ATTENDANCE_STATUS_LABELS,
  AttendanceCorrectionSchema,
  DEFAULT_TIMEZONE,
  type Region,
} from '@hris/shared';
import { Badge, Button, Card, Input, Select, Textarea, UserAvatar, useToast } from '@/components/ui';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import { cn } from '@/lib/cn';
import {
  formatRiskFlagDescription,
  formatRiskFlagLabel,
  toBackendAttendanceStatus,
  toRfc3339InTimezone,
} from './attendanceAdapter';
import {
  formatEmployeeIdentityCode,
  formatTimeInputValue,
  getLocalTodayIso,
} from './format';
import type { AttendanceWithRelations, EmployeeWithRelations } from './types';

export interface AttendanceCorrectionPanelProps {
  attendance: AttendanceWithRelations | null;
  defaultDate?: string;
  defaultEmployeeId?: string;
  employees: EmployeeWithRelations[];
  regionsMap: Map<string, Region>;
  onClose: () => void;
  onSuccess?: () => void;
}

interface FormValues {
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

export function AttendanceCorrectionPanel({
  attendance,
  defaultDate,
  defaultEmployeeId,
  employees,
  regionsMap,
  onClose,
  onSuccess,
}: AttendanceCorrectionPanelProps) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { activeTimezone } = useRegionFilter();
  const todayIso = getLocalTodayIso(activeTimezone);

  const [employeeSearch, setEmployeeSearch] = useState('');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(
    () => attendance?.employee_id || defaultEmployeeId || employees[0]?.id || '',
  );

  // Sync selection if parent opens panel for a specific record/cell.
  useEffect(() => {
    if (attendance?.employee_id) {
      setSelectedEmployeeId(attendance.employee_id);
    } else if (defaultEmployeeId) {
      setSelectedEmployeeId(defaultEmployeeId);
    } else if (!selectedEmployeeId && employees[0]?.id) {
      setSelectedEmployeeId(employees[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attendance?.id, attendance?.employee_id, defaultEmployeeId]);

  const filteredEmployees = useMemo(() => {
    const q = employeeSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((e) =>
      [e.full_name, e.nik, e.employee_code, e.satker?.name, e.region?.name]
        .filter((v): v is string => typeof v === 'string' && v.length > 0)
        .some((v) => v.toLowerCase().includes(q)),
    );
  }, [employees, employeeSearch]);

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === selectedEmployeeId) ?? null,
    [employees, selectedEmployeeId],
  );

  const isEditingSelected = Boolean(
    attendance && attendance.employee_id === selectedEmployeeId,
  );

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormValues>({
    defaultValues: {
      attendance_date: defaultDate ?? todayIso,
      clock_in_time: '08:00',
      clock_out_time: '17:00',
      clock_out_next_day: false,
      work_mode: 'WFO',
      status: 'present',
      notes: '',
    },
  });

  useEffect(() => {
    if (isEditingSelected && attendance) {
      const tz = regionsMap.get(attendance.region_id)?.timezone ?? activeTimezone;
      const clockOutDate = getIsoDateInTimezone(attendance.clock_out_at, tz);
      const isCrossDay = Boolean(
        clockOutDate && attendance.attendance_date && clockOutDate > attendance.attendance_date,
      );
      const rawWorkMode = attendance.work_mode;
      const resolvedWorkMode: FormValues['work_mode'] =
        rawWorkMode === 'WFH' || rawWorkMode === 'BUSINESS_TRIP' ? rawWorkMode : 'WFO';
      reset({
        attendance_date: attendance.attendance_date,
        clock_in_time: formatTimeInputValue(attendance.clock_in_at, tz),
        clock_out_time: formatTimeInputValue(attendance.clock_out_at, tz),
        clock_out_next_day: isCrossDay,
        work_mode: resolvedWorkMode,
        status: attendance.status,
        notes: attendance.notes ?? '',
      });
    } else {
      reset({
        attendance_date: defaultDate ?? todayIso,
        clock_in_time: '08:00',
        clock_out_time: '17:00',
        clock_out_next_day: false,
        work_mode: 'WFO',
        status: 'present',
        notes: '',
      });
    }
  }, [isEditingSelected, attendance, defaultDate, todayIso, regionsMap, activeTimezone, reset]);

  const mutation = useMutation({
    mutationFn: async (values: FormValues) => {
      if (!selectedEmployeeId) {
        throw new Error('Pilih karyawan terlebih dahulu.');
      }
      const validated = AttendanceCorrectionSchema.parse({
        attendance_id: isEditingSelected ? attendance?.id : undefined,
        employee_id: selectedEmployeeId,
        attendance_date: values.attendance_date,
        clock_in_time: values.clock_in_time ? values.clock_in_time : null,
        clock_out_time: values.clock_out_time ? values.clock_out_time : null,
        clock_out_next_day: values.clock_out_next_day,
        status: values.status,
        notes: values.notes,
      });

      const emp = employees.find((e) => e.id === validated.employee_id);
      const tz =
        (isEditingSelected && attendance
          ? regionsMap.get(attendance.region_id)?.timezone
          : undefined) ??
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
      toast.success('Koreksi absensi disimpan', 'Perubahan tercatat di audit log.');
      void queryClient.invalidateQueries({ queryKey: ['attendances'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-kpi'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
      onSuccess?.();
      onClose();
    },
    onError: (err) => {
      const message =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Gagal menyimpan koreksi absensi';
      toast.error('Koreksi gagal', message);
    },
  });

  const onSubmit = handleSubmit((values) => {
    if (!selectedEmployeeId) {
      toast.error('Karyawan belum dipilih', 'Pilih karyawan dari daftar sebelah kiri.');
      return;
    }
    const validated = AttendanceCorrectionSchema.safeParse({
      attendance_id: isEditingSelected ? attendance?.id : undefined,
      employee_id: selectedEmployeeId,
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
    <Card className="overflow-hidden" data-testid="inline-attendance-correction-panel">
      {/* Compact Header matching Penugasan & Jadwal Shift */}
      <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-title text-title-md text-on-surface-card truncate">
            Koreksi Manual Absensi
          </h2>
          <p className="font-body text-[12px] text-outline truncate">
            Pilih karyawan di daftar kiri, lalu isi atau perbarui catatan kehadiran. Semua perubahan tercatat di audit log.
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Tutup panel koreksi manual"
          disabled={mutation.isPending}
          onClick={onClose}
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)]">
        {/* Left: Searchable Employee List */}
        <aside className="flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r border-border bg-surface/40">
          <div className="p-3 flex flex-col gap-2 border-b border-border">
            <Input
              aria-label="Cari karyawan untuk koreksi"
              placeholder="Cari nama, NIK, atau kode..."
              leftIcon={<Search className="w-4 h-4" />}
              value={employeeSearch}
              onChange={(e) => setEmployeeSearch(e.target.value)}
            />
            <span className="font-body text-[12px] text-outline tabular-nums">
              {filteredEmployees.length} karyawan
            </span>
          </div>

          {filteredEmployees.length === 0 ? (
            <p className="p-4 font-body text-body-sm text-outline text-center">
              {employees.length === 0
                ? 'Belum ada karyawan pada wilayah ini.'
                : 'Tidak ada karyawan yang cocok dengan pencarian.'}
            </p>
          ) : (
            <ul
              role="listbox"
              aria-label="Daftar karyawan koreksi absensi"
              className="overflow-y-auto max-h-60 lg:max-h-[480px] divide-y divide-border"
            >
              {filteredEmployees.map((emp) => {
                const isSelected = emp.id === selectedEmployeeId;
                return (
                  <li
                    key={emp.id}
                    role="option"
                    aria-selected={isSelected}
                    className={cn(
                      'transition-colors',
                      isSelected
                        ? 'bg-accent-bg border-l-[3px] border-l-accent pl-0'
                        : 'hover:bg-surface-muted',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedEmployeeId(emp.id)}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                    >
                      <UserAvatar
                        src={emp.avatar_url}
                        name={emp.full_name}
                        size="xs"
                        variant={isSelected ? 'brand' : 'muted'}
                        previewable={false}
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className={cn(
                            'font-label text-label-md truncate',
                            isSelected ? 'text-on-accent-bg font-semibold' : 'text-on-surface-card',
                          )}
                        >
                          {emp.full_name}
                        </div>
                        <div className="font-body text-[12px] text-outline truncate">
                          <span className="font-mono">{formatEmployeeIdentityCode(emp, '-')}</span>
                          {emp.satker?.name ? ` · ${emp.satker.name}` : ''}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Right: Correction Form */}
        <section className="min-w-0 p-4 sm:p-5 flex flex-col gap-4" aria-label="Form koreksi absensi">
          {!selectedEmployee ? (
            <div className="py-10 text-center font-body text-body-sm text-outline">
              Pilih karyawan di daftar sebelah kiri untuk mulai mengoreksi absensi.
            </div>
          ) : (
            <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
              {/* Employee Identity Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
                <div className="flex items-center gap-2.5 min-w-0">
                  <UserAvatar
                    src={selectedEmployee.avatar_url}
                    name={selectedEmployee.full_name}
                    size="md"
                    variant="brand"
                  />
                  <div className="min-w-0">
                    <div className="font-title text-title-md text-on-surface-card truncate">
                      {selectedEmployee.full_name}
                    </div>
                    <div className="font-body text-[12px] text-outline truncate">
                      {selectedEmployee.satker?.name ??
                        selectedEmployee.region?.name ??
                        'Wilayah Aktif'}{' '}
                      ·{' '}
                      <span className="font-mono">
                        {formatEmployeeIdentityCode(selectedEmployee, '-')}
                      </span>
                    </div>
                  </div>
                </div>
                <Badge variant={isEditingSelected ? 'warning' : 'accent'} size="sm">
                  {isEditingSelected ? 'Ubah Catatan' : 'Koreksi Baru'}
                </Badge>
              </div>

              {isEditingSelected &&
                attendance &&
                (attendance.needs_review || (attendance.risk_flags?.length ?? 0) > 0) && (
                  <div className="rounded border border-warning/40 bg-warning-bg px-3 py-2 text-body-sm text-on-warning-bg flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="flex flex-col gap-0.5">
                      <span className="font-label text-label-sm">Catatan Perlu Tinjauan HRD</span>
                      <span>
                        {(attendance.risk_flags?.length ?? 0) > 0
                          ? (attendance.risk_flags ?? [])
                              .map((f) => `${formatRiskFlagLabel(f)}: ${formatRiskFlagDescription(f)}`)
                              .join(' ')
                          : 'Koreksi ini akan otomatis menutup status perlu tinjauan HRD.'}
                      </span>
                    </div>
                  </div>
                )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <Input
                  label="Tanggal Absensi"
                  type="date"
                  required
                  error={errors.attendance_date?.message}
                  {...register('attendance_date', { required: 'Tanggal wajib diisi' })}
                />
                <Select
                  label="Status Kehadiran"
                  required
                  options={ATTENDANCE_STATUSES.filter((s) => s !== 'holiday' && s !== 'off').map(
                    (st) => ({
                      value: st,
                      label: ATTENDANCE_STATUS_LABELS[st],
                    }),
                  )}
                  {...register('status')}
                />
                <Select
                  label="Mode Kerja"
                  required
                  options={[
                    { value: 'WFO', label: 'WFO (Kantor / Site)' },
                    { value: 'WFH', label: 'WFH (Kerja dari Rumah)' },
                    { value: 'BUSINESS_TRIP', label: 'Dinas Luar' },
                  ]}
                  {...register('work_mode')}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <Input
                  label="Jam Masuk"
                  type="time"
                  {...register('clock_in_time')}
                />
                <Input
                  label="Jam Pulang"
                  type="time"
                  {...register('clock_out_time')}
                />
              </div>

              <label className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface cursor-pointer w-fit">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-[#0B63CE] cursor-pointer"
                  {...register('clock_out_next_day')}
                />
                <span>Jam pulang berada di hari berikutnya (shift malam / lintas hari)</span>
              </label>

              <Textarea
                label="Alasan Koreksi"
                required
                rows={3}
                maxLength={500}
                placeholder="Jelaskan alasan koreksi (min. 5 karakter, mis. lupa absen pulang karena tugas lapangan)..."
                error={errors.notes?.message}
                {...register('notes', {
                  required: 'Alasan koreksi wajib diisi.',
                  minLength: { value: 5, message: 'Alasan koreksi minimal 5 karakter.' },
                })}
              />

              <div className="pt-3 border-t border-border flex items-center justify-end gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={mutation.isPending}
                  onClick={onClose}
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  data-testid="inline-correction-submit-btn"
                  loading={mutation.isPending}
                >
                  Simpan Koreksi
                </Button>
              </div>
            </form>
          )}
        </section>
      </div>
    </Card>
  );
}
