import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Clock, Moon, Pencil, Plus, Power, Trash2, Users } from 'lucide-react';
import type { Region } from '@hris/shared';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Modal, QueryErrorState, Select, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import {
  formatDateShort,
  formatEmployeeIdentityCode,
  formatEmployeeOptionLabel,
  formatShortShiftTime,
  getLocalTodayIso,
} from './format';
import type { EmployeeWithRelations, ShiftWithRegion } from './types';

interface EmployeeSchedulesData {
  user_id: string;
  default_shift: {
    id: string;
    code: string;
    name: string;
    start_time: string;
    end_time: string;
  } | null;
  weekly_schedules: Array<{ day_of_week: number; shift_id: string | null }>;
  date_overrides: Array<{ schedule_date: string; shift_id: string | null; note: string | null }>;
}

const DAY_LABELS: Record<number, string> = {
  1: 'Senin',
  2: 'Selasa',
  3: 'Rabu',
  4: 'Kamis',
  5: 'Jumat',
  6: 'Sabtu',
  7: 'Minggu',
};

export interface ShiftsTabPanelProps {
  regionId: string | null;
  regions: Region[];
  employees: EmployeeWithRelations[];
}

function toClockTime(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '00:00:00';
  return trimmed.length === 5 ? `${trimmed}:00` : trimmed;
}

export function ShiftsTabPanel({ regionId, regions, employees }: ShiftsTabPanelProps) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { user, isSuperAdmin } = useAuth();
  const { activeTimezone } = useRegionFilter();
  const localToday = getLocalTodayIso(activeTimezone);

  // Master Shift modal state
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [deleteShiftTarget, setDeleteShiftTarget] = useState<ShiftWithRegion | null>(null);
  const [toggleShiftTarget, setToggleShiftTarget] = useState<{
    shift: ShiftWithRegion & {
      satker_id?: string | null;
      code?: string;
      check_in_start?: string;
      check_in_end?: string;
      break_start?: string | null;
      break_end?: string | null;
      work_minutes_target?: number;
      is_cross_day?: boolean;
    };
    nextActive: boolean;
  } | null>(null);
  const [shiftForm, setShiftForm] = useState({
    id: '' as string,
    satker_id: regionId ?? user?.region_id ?? '',
    code: '',
    name: '',
    check_in_start: '07:00',
    start_time: '08:00',
    check_in_end: '09:00',
    break_start: '12:00',
    break_end: '13:00',
    end_time: '17:00',
    work_minutes_target: '480',
    late_tolerance_minutes: '15',
    is_cross_day: false,
    is_active: true,
  });

  // Default / Override / Bulk modals
  const [defaultModalOpen, setDefaultModalOpen] = useState(false);
  const [defaultForm, setDefaultForm] = useState({
    employee_id: '',
    shift_id: '',
  });

  const [overrideModalOpen, setOverrideModalOpen] = useState(false);
  const [overrideForm, setOverrideForm] = useState({
    employee_id: '',
    specific_date: localToday,
    shift_id: '',
    is_off_day: false,
    note: '',
  });

  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState({
    shift_id: '',
    employee_ids: [] as string[],
  });

  const [weeklyModalOpen, setWeeklyModalOpen] = useState(false);
  const [loadingWeeklyEmp, setLoadingWeeklyEmp] = useState(false);
  const [weeklyForm, setWeeklyForm] = useState<{
    employee_id: string;
    days: Record<number, string>;
  }>({
    employee_id: '',
    days: { 1: '', 2: '', 3: '', 4: '', 5: '', 6: '', 7: '' },
  });

  const handleWeeklyEmployeeChange = async (empId: string) => {
    setWeeklyForm({
      employee_id: empId,
      days: { 1: '', 2: '', 3: '', 4: '', 5: '', 6: '', 7: '' },
    });
    if (!empId) return;
    setLoadingWeeklyEmp(true);
    try {
      const data = await apiClient.get<EmployeeSchedulesData>(`/employees/${empId}/schedules`);
      const nextDays: Record<number, string> = { 1: '', 2: '', 3: '', 4: '', 5: '', 6: '', 7: '' };
      for (const item of data.weekly_schedules ?? []) {
        if (item.day_of_week >= 1 && item.day_of_week <= 7) {
          nextDays[item.day_of_week] = item.shift_id ?? '';
        }
      }
      setWeeklyForm((prev) => (prev.employee_id === empId ? { ...prev, days: nextDays } : prev));
    } catch {
      toast.error('Gagal memuat jadwal mingguan', 'Jadwal karyawan tidak dapat dimuat otomatis.');
    } finally {
      setLoadingWeeklyEmp(false);
    }
  };

  const [scheduleEmployeeFilter, setScheduleEmployeeFilter] = useState('');
  const selectedScheduleEmployeeId = scheduleEmployeeFilter || employees[0]?.id || '';

  // Queries
  const {
    data: shifts = [],
    isLoading: isLoadingShifts,
    isError: isErrorShifts,
    error: shiftsError,
    refetch: refetchShifts,
    isFetching: fetchingShifts,
  } = useQuery({
    queryKey: ['shifts', regionId],
    queryFn: () =>
      apiClient.get<ShiftWithRegion[]>('/shifts', {
        query: { satker_id: regionId ?? undefined, limit: 100 },
      }),
  });

  const { data: employeeScheduleData, isLoading: isLoadingSchedules } = useQuery({
    queryKey: ['employee-schedules', selectedScheduleEmployeeId],
    queryFn: () =>
      apiClient.get<EmployeeSchedulesData>(`/employees/${selectedScheduleEmployeeId}/schedules`),
    enabled: Boolean(selectedScheduleEmployeeId),
  });

  const satkersMap = useMemo(() => {
    const map = new Map<string, string>();
    regions.forEach((r) => map.set(r.id, `${r.code} — ${r.name}`));
    return map;
  }, [regions]);

  const shiftsMap = useMemo(() => {
    const map = new Map<string, ShiftWithRegion>();
    shifts.forEach((s) => map.set(s.id, s));
    return map;
  }, [shifts]);

  // Shift CRUD
  const saveShiftMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        satker_id: shiftForm.satker_id || null,
        code: shiftForm.code.trim(),
        name: shiftForm.name.trim(),
        check_in_start: toClockTime(shiftForm.check_in_start),
        start_time: toClockTime(shiftForm.start_time),
        check_in_end: toClockTime(shiftForm.check_in_end),
        break_start: shiftForm.break_start.trim() ? toClockTime(shiftForm.break_start) : null,
        break_end: shiftForm.break_end.trim() ? toClockTime(shiftForm.break_end) : null,
        end_time: toClockTime(shiftForm.end_time),
        work_minutes_target: Number(shiftForm.work_minutes_target),
        late_tolerance_minutes: Number(shiftForm.late_tolerance_minutes || 0),
        is_cross_day: shiftForm.is_cross_day,
        is_active: shiftForm.is_active,
      };
      if (shiftForm.id) {
        return apiClient.put(`/shifts/${shiftForm.id}`, payload);
      }
      return apiClient.post('/shifts', payload);
    },
    onSuccess: () => {
      toast.success(shiftForm.id ? 'Master shift diperbarui' : 'Master shift dibuat');
      setShiftModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['shifts'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-shifts'] });
    },
    onError: (err) => {
      const detailMsg =
        err instanceof ApiClientError && err.details
          ? (Object.values(err.details).find((v) => typeof v === 'string') as string | undefined)
          : undefined;
      toast.error(
        'Gagal menyimpan shift',
        detailMsg ?? (err instanceof ApiClientError ? err.message : 'Periksa isian shift'),
      );
    },
  });

  const deleteShiftMutation = useMutation({
    mutationFn: (shiftId: string) => apiClient.del(`/shifts/${shiftId}`),
    onSuccess: () => {
      toast.success('Shift dihapus permanen');
      setDeleteShiftTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['shifts'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-shifts'] });
    },
    onError: (err) => {
      toast.error(
        'Gagal menghapus shift',
        err instanceof ApiClientError ? err.message : 'Shift masih dirujuk oleh karyawan, jadwal, atau absensi.',
      );
    },
  });

  const toggleShiftStatusMutation = useMutation({
    mutationFn: async ({
      shift,
      nextActive,
    }: NonNullable<typeof toggleShiftTarget>) => {
      const payload = {
        satker_id: shift.satker_id ?? shift.region_id ?? null,
        code: (shift.code ?? '').trim(),
        name: shift.name,
        check_in_start: toClockTime(formatShortShiftTime(shift.check_in_start ?? '07:00')),
        start_time: toClockTime(formatShortShiftTime(shift.start_time)),
        check_in_end: toClockTime(formatShortShiftTime(shift.check_in_end ?? '09:00')),
        break_start: shift.break_start ? toClockTime(formatShortShiftTime(shift.break_start)) : null,
        break_end: shift.break_end ? toClockTime(formatShortShiftTime(shift.break_end)) : null,
        end_time: toClockTime(formatShortShiftTime(shift.end_time)),
        work_minutes_target: Number(shift.work_minutes_target ?? 480),
        late_tolerance_minutes: Number(shift.late_tolerance_minutes ?? 15),
        is_cross_day: Boolean(shift.is_cross_day ?? shift.is_overnight),
        is_active: nextActive,
      };
      return apiClient.put(`/shifts/${shift.id}`, payload);
    },
    onSuccess: (_data, vars) => {
      toast.success(vars.nextActive ? 'Shift diaktifkan kembali' : 'Shift dinonaktifkan');
      setToggleShiftTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['shifts'] });
      void queryClient.invalidateQueries({ queryKey: ['employee-shifts'] });
    },
    onError: (err) => {
      toast.error(
        'Gagal mengubah status shift',
        err instanceof ApiClientError ? err.message : 'Shift mungkin masih dirujuk oleh karyawan atau jadwal.',
      );
    },
  });

  // Default Shift Assignment via PUT /employees/{id}
  const assignDefaultMutation = useMutation({
    mutationFn: () =>
      apiClient.put(`/employees/${defaultForm.employee_id}`, {
        default_shift_id: defaultForm.shift_id,
      }),
    onSuccess: () => {
      toast.success('Shift default karyawan disimpan');
      setDefaultModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['employee-schedules'] });
      void queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => {
      toast.error('Gagal menyimpan shift default', err instanceof ApiClientError ? err.message : 'Terjadi kesalahan');
    },
  });

  // Daily Override via PUT /employees/{id}/schedules/overrides
  const assignOverrideMutation = useMutation({
    mutationFn: () =>
      apiClient.put(`/employees/${overrideForm.employee_id}/schedules/overrides`, {
        overrides: [
          {
            schedule_date: overrideForm.specific_date,
            shift_id: overrideForm.is_off_day ? null : overrideForm.shift_id || null,
            note: overrideForm.note.trim() || null,
          },
        ],
      }),
    onSuccess: () => {
      toast.success('Override jadwal harian disimpan');
      setOverrideModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['employee-schedules'] });
    },
    onError: (err) => {
      toast.error('Gagal menyimpan override', err instanceof ApiClientError ? err.message : 'Terjadi kesalahan');
    },
  });

  // Weekly Schedule via PUT /employees/{id}/schedules/weekly
  const saveWeeklyMutation = useMutation({
    mutationFn: () =>
      apiClient.put(`/employees/${weeklyForm.employee_id}/schedules/weekly`, {
        schedules: [1, 2, 3, 4, 5, 6, 7].map((day) => ({
          day_of_week: day,
          shift_id: weeklyForm.days[day] || null,
        })),
      }),
    onSuccess: () => {
      toast.success('Jadwal mingguan karyawan disimpan');
      setWeeklyModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['employee-schedules'] });
    },
    onError: (err) => {
      toast.error('Gagal menyimpan jadwal mingguan', err instanceof ApiClientError ? err.message : 'Terjadi kesalahan');
    },
  });

  // Bulk Shift Assignment via PUT /employees/{id}
  const assignBulkMutation = useMutation({
    mutationFn: async () => {
      await Promise.all(
        bulkForm.employee_ids.map((empId) =>
          apiClient.put(`/employees/${empId}`, {
            default_shift_id: bulkForm.shift_id,
          }),
        ),
      );
      return { assigned_count: bulkForm.employee_ids.length };
    },
    onSuccess: (res) => {
      toast.success(`Shift berhasil ditetapkan ke ${res.assigned_count} karyawan`);
      setBulkModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['employee-schedules'] });
      void queryClient.invalidateQueries({ queryKey: ['employees'] });
    },
    onError: (err) => {
      toast.error('Gagal menetapkan shift massal', err instanceof ApiClientError ? err.message : 'Terjadi kesalahan');
    },
  });

  // Employees matching selected shift satker for bulk assignment
  const selectedBulkShift = useMemo(
    () => shifts.find((s) => s.id === bulkForm.shift_id) ?? null,
    [shifts, bulkForm.shift_id],
  );
  const eligibleBulkEmployees = useMemo(
    () =>
      employees.filter((e) => {
        const isActiveEmp = e.account_status ? e.account_status === 'ACTIVE' : e.is_active;
        const empSatkerId = e.satker?.id ?? e.region_id;
        const shiftSatkerId = (selectedBulkShift as (ShiftWithRegion & { satker_id?: string | null }) | null)?.satker_id ?? selectedBulkShift?.region_id;
        return isActiveEmp && (!shiftSatkerId || !empSatkerId || empSatkerId === shiftSatkerId);
      }),
    [employees, selectedBulkShift],
  );

  // Shifts matching selected employee satker for default/override modals
  const getShiftsForEmployee = (empId: string) => {
    const emp = employees.find((e) => e.id === empId);
    const empSatkerId = emp?.satker?.id ?? emp?.region_id;
    if (!empSatkerId) return shifts;
    return shifts.filter((s) => {
      const shiftSatkerId = (s as ShiftWithRegion & { satker_id?: string | null }).satker_id ?? s.region_id;
      return !shiftSatkerId || shiftSatkerId === empSatkerId;
    });
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Master Shift Section */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Master Shift Kerja</CardTitle>
            <p className="font-body text-body-sm text-outline">
              Definisi jam masuk, jam pulang, toleransi keterlambatan, dan opsi shift lintas hari (overnight).
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => {
              setShiftForm({
                id: '',
                satker_id: regionId ?? user?.region_id ?? '',
                code: '',
                name: '',
                check_in_start: '07:00',
                start_time: '08:00',
                check_in_end: '09:00',
                break_start: '12:00',
                break_end: '13:00',
                end_time: '17:00',
                work_minutes_target: '480',
                late_tolerance_minutes: '15',
                is_cross_day: false,
                is_active: true,
              });
              setShiftModalOpen(true);
            }}
          >
            Tambah Shift
          </Button>
        </CardHeader>

        <CardContent className="p-0">
          {isLoadingShifts ? (
            <div className="p-6 flex flex-col gap-3">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div key={idx} className="h-12 rounded bg-surface-muted animate-pulse" />
              ))}
            </div>
          ) : isErrorShifts ? (
            <QueryErrorState
              title="Gagal memuat master shift"
              message={
                shiftsError instanceof ApiClientError
                  ? shiftsError.message
                  : 'Daftar shift tidak dapat dimuat dari server.'
              }
              onRetry={() => void refetchShifts()}
              isRetrying={fetchingShifts}
            />
          ) : shifts.length === 0 ? (
            <div className="p-8 text-center font-body text-body-sm text-outline">
              Belum ada master shift untuk wilayah ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-muted border-b border-border">
                  <tr>
                    <th className="px-4 py-3 font-label text-label-md text-on-surface-muted">Shift</th>
                    <th className="px-4 py-3 font-label text-label-md text-on-surface-muted">Satker</th>
                    <th className="px-4 py-3 font-label text-label-md text-on-surface-muted">Jam Kerja</th>
                    <th className="px-4 py-3 font-label text-label-md text-on-surface-muted">Toleransi Telat</th>
                    <th className="px-4 py-3 font-label text-label-md text-on-surface-muted">Status</th>
                    <th className="px-4 py-3 font-label text-label-md text-on-surface-muted text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {shifts.map((shift) => {
                    const s = shift as ShiftWithRegion & {
                      satker_id?: string | null;
                      code?: string;
                      check_in_start?: string;
                      check_in_end?: string;
                      break_start?: string | null;
                      break_end?: string | null;
                      work_minutes_target?: number;
                      is_cross_day?: boolean;
                    };
                    const satkerLabel = s.satker_id
                      ? (satkersMap.get(s.satker_id) ?? s.region?.name ?? 'Satker')
                      : 'Global (Semua Satker)';
                    const isCrossDay = s.is_cross_day ?? s.is_overnight;
                    return (
                    <tr key={shift.id} className="hover:bg-surface">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {s.code && (
                            <span className="font-mono text-mono-sm text-outline bg-surface-muted px-1.5 py-0.5 rounded">
                              {s.code}
                            </span>
                          )}
                          <span className="font-label text-label-md text-on-surface-card">{shift.name}</span>
                          {isCrossDay && (
                            <Badge variant="accent" icon={<Moon className="w-3 h-3" />}>
                              Lintas Hari
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-body text-body-sm text-on-surface-muted">
                        {satkerLabel}
                      </td>
                      <td className="px-4 py-3 font-mono text-mono-sm text-on-surface tabular-nums">
                        {formatShortShiftTime(shift.start_time)} – {formatShortShiftTime(shift.end_time)}
                      </td>
                      <td className="px-4 py-3 font-body text-body-sm text-on-surface tabular-nums">
                        {shift.late_tolerance_minutes} menit
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={shift.is_active ? 'success' : 'muted'}>
                          {shift.is_active ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            leftIcon={<Pencil className="w-3.5 h-3.5" />}
                            onClick={() => {
                              setShiftForm({
                                id: s.id,
                                satker_id: s.satker_id ?? s.region_id ?? '',
                                code: s.code ?? '',
                                name: s.name,
                                check_in_start: formatShortShiftTime(s.check_in_start ?? '07:00'),
                                start_time: formatShortShiftTime(s.start_time),
                                check_in_end: formatShortShiftTime(s.check_in_end ?? '09:00'),
                                break_start: s.break_start ? formatShortShiftTime(s.break_start) : '',
                                break_end: s.break_end ? formatShortShiftTime(s.break_end) : '',
                                end_time: formatShortShiftTime(s.end_time),
                                work_minutes_target: String(s.work_minutes_target ?? 480),
                                late_tolerance_minutes: String(s.late_tolerance_minutes ?? 15),
                                is_cross_day: s.is_cross_day ?? s.is_overnight ?? false,
                                is_active: s.is_active,
                              });
                              setShiftModalOpen(true);
                            }}
                          >
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            data-testid={`shift-toggle-${s.id}`}
                            title={shift.is_active ? 'Nonaktifkan Shift' : 'Aktifkan Shift'}
                            className={shift.is_active ? 'text-warning hover:bg-warning-bg' : 'text-success hover:bg-success-bg'}
                            leftIcon={<Power className="w-3.5 h-3.5" />}
                            onClick={() =>
                              setToggleShiftTarget({ shift: s, nextActive: !shift.is_active })
                            }
                          >
                            {shift.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            data-testid={`shift-delete-${s.id}`}
                            title="Hapus Permanen Shift"
                            className="text-error hover:bg-error-bg"
                            leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                            onClick={() => setDeleteShiftTarget(shift)}
                          >
                            Hapus
                          </Button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Employee Shift Schedules Section */}
      <Card>
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>Penugasan & Jadwal Shift Karyawan</CardTitle>
            <p className="font-body text-body-sm text-outline">
              Tetapkan shift default, override harian (atau hari libur/off), maupun penugasan massal per wilayah.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Pilih karyawan jadwal"
              wrapperClassName="w-60"
              value={selectedScheduleEmployeeId}
              onChange={(e) => setScheduleEmployeeFilter(e.target.value)}
              options={
                employees.length === 0
                  ? [{ value: '', label: 'Tidak ada karyawan' }]
                  : employees.map((e) => ({
                      value: e.id,
                      label: formatEmployeeOptionLabel(e),
                    }))
              }
            />
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Clock className="w-4 h-4" />}
              onClick={() => {
                const targetEmp = employees.find((e) => e.id === selectedScheduleEmployeeId) ?? employees[0];
                const matchingShifts = targetEmp ? getShiftsForEmployee(targetEmp.id) : shifts;
                setDefaultForm({
                  employee_id: targetEmp?.id ?? '',
                  shift_id: matchingShifts[0]?.id ?? '',
                });
                setDefaultModalOpen(true);
              }}
            >
              Atur Default
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<CalendarClock className="w-4 h-4" />}
              onClick={() => {
                const targetEmp = employees.find((e) => e.id === selectedScheduleEmployeeId) ?? employees[0];
                const defaultId = employeeScheduleData?.default_shift?.id ?? '';
                const dayMap: Record<number, string> = { 1: defaultId, 2: defaultId, 3: defaultId, 4: defaultId, 5: defaultId, 6: '', 7: '' };
                if (employeeScheduleData?.weekly_schedules?.length) {
                  for (const ws of employeeScheduleData.weekly_schedules) {
                    dayMap[ws.day_of_week] = ws.shift_id ?? '';
                  }
                }
                setWeeklyForm({
                  employee_id: targetEmp?.id ?? '',
                  days: dayMap,
                });
                setWeeklyModalOpen(true);
              }}
            >
              Jadwal Mingguan
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<CalendarClock className="w-4 h-4" />}
              onClick={() => {
                const targetEmp = employees.find((e) => e.id === selectedScheduleEmployeeId) ?? employees[0];
                const matchingShifts = targetEmp ? getShiftsForEmployee(targetEmp.id) : shifts;
                setOverrideForm({
                  employee_id: targetEmp?.id ?? '',
                  specific_date: localToday,
                  shift_id: matchingShifts[0]?.id ?? '',
                  is_off_day: false,
                  note: '',
                });
                setOverrideModalOpen(true);
              }}
            >
              Override / Hari Off
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Users className="w-4 h-4" />}
              onClick={() => {
                setBulkForm({
                  shift_id: shifts[0]?.id ?? '',
                  employee_ids: [],
                });
                setBulkModalOpen(true);
              }}
            >
              Tetapkan Massal
            </Button>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {!selectedScheduleEmployeeId ? (
            <div className="p-8 text-center font-body text-body-sm text-outline">
              Pilih karyawan untuk melihat jadwal shift.
            </div>
          ) : isLoadingSchedules ? (
            <div className="p-6 flex flex-col gap-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-12 rounded bg-surface-muted animate-pulse" />
              ))}
            </div>
          ) : !employeeScheduleData ? (
            <div className="p-8 text-center font-body text-body-sm text-outline">
              Belum ada jadwal shift untuk karyawan ini.
            </div>
          ) : (
            <div className="p-5 flex flex-col gap-5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-border bg-surface p-3.5">
                <div className="flex flex-col">
                  <span className="font-label text-label-sm text-outline">Shift Default Karyawan</span>
                  <span className="font-title text-title-sm text-on-surface-card">
                    {employeeScheduleData.default_shift
                      ? `${employeeScheduleData.default_shift.name} (${formatShortShiftTime(employeeScheduleData.default_shift.start_time)} – ${formatShortShiftTime(employeeScheduleData.default_shift.end_time)})`
                      : 'Belum ditetapkan'}
                  </span>
                </div>
                <Badge variant={employeeScheduleData.default_shift ? 'success' : 'muted'}>
                  {employeeScheduleData.default_shift ? employeeScheduleData.default_shift.code : 'Default Kosong'}
                </Badge>
              </div>

              {(employeeScheduleData.weekly_schedules ?? []).length > 0 && (
                <div className="flex flex-col gap-2">
                  <span className="font-label text-label-md text-on-surface">Jadwal Mingguan</span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                    {(employeeScheduleData.weekly_schedules ?? []).map((ws) => {
                      const sh = ws.shift_id ? shiftsMap.get(ws.shift_id) : null;
                      return (
                        <div key={ws.day_of_week} className="rounded border border-border bg-surface-card p-2.5 flex flex-col gap-1">
                          <span className="font-label text-label-sm text-outline">
                            {DAY_LABELS[ws.day_of_week] ?? `Hari ${ws.day_of_week}`}
                          </span>
                          <span className="font-body text-body-sm text-on-surface">
                            {ws.shift_id ? (sh?.name ?? 'Shift') : 'OFF / Libur'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2">
                <span className="font-label text-label-md text-on-surface">Override Tanggal Khusus</span>
                {(employeeScheduleData.date_overrides ?? []).length === 0 ? (
                  <p className="font-body text-body-sm text-outline">
                    Belum ada override tanggal khusus.
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-border rounded">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-surface-muted border-b border-border">
                        <tr>
                          <th className="px-4 py-2.5 font-label text-label-md text-on-surface-muted">Tanggal</th>
                          <th className="px-4 py-2.5 font-label text-label-md text-on-surface-muted">Shift</th>
                          <th className="px-4 py-2.5 font-label text-label-md text-on-surface-muted">Catatan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {employeeScheduleData.date_overrides.map((ov) => {
                          const sh = ov.shift_id ? shiftsMap.get(ov.shift_id) : null;
                          return (
                            <tr key={ov.schedule_date}>
                              <td className="px-4 py-2.5 font-mono text-mono-sm text-on-surface tabular-nums">
                                {formatDateShort(ov.schedule_date)}
                              </td>
                              <td className="px-4 py-2.5 font-body text-body-sm">
                                {ov.shift_id ? (
                                  <Badge variant="accent">
                                    {sh ? `${sh.name} (${formatShortShiftTime(sh.start_time)}–${formatShortShiftTime(sh.end_time)})` : ov.shift_id}
                                  </Badge>
                                ) : (
                                  <Badge variant="warning">OFF / Libur</Badge>
                                )}
                              </td>
                              <td className="px-4 py-2.5 font-body text-body-sm text-outline">
                                {ov.note ?? '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Master Shift Create/Edit Modal */}
      <Modal
        open={shiftModalOpen}
        onClose={() => setShiftModalOpen(false)}
        size="lg"
        title={shiftForm.id ? 'Edit Master Shift' : 'Tambah Master Shift'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setShiftModalOpen(false)}>
              Batal
            </Button>
            <Button
              type="submit"
              form="master-shift-form"
              variant="primary"
              loading={saveShiftMutation.isPending}
            >
              Simpan Shift
            </Button>
          </>
        }
      >
        <form
          id="master-shift-form"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!shiftForm.code.trim() || shiftForm.code.trim().length > 20) {
              toast.error('Validasi gagal', 'Kode shift wajib diisi (maksimal 20 karakter).');
              return;
            }
            if (!shiftForm.name.trim() || shiftForm.name.trim().length > 100) {
              toast.error('Validasi gagal', 'Nama shift wajib diisi (maksimal 100 karakter).');
              return;
            }
            const targetMinutes = Number(shiftForm.work_minutes_target);
            if (!Number.isFinite(targetMinutes) || targetMinutes < 60 || targetMinutes > 1440) {
              toast.error('Validasi gagal', 'Target menit kerja harus antara 60 sampai 1440 menit.');
              return;
            }
            const tolerance = Number(shiftForm.late_tolerance_minutes || 0);
            if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 120) {
              toast.error('Validasi gagal', 'Toleransi terlambat harus antara 0 sampai 120 menit.');
              return;
            }
            saveShiftMutation.mutate();
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label="Satker (Opsional / Global)"
              disabled={!isSuperAdmin}
              hint={!isSuperAdmin ? 'HRD hanya dapat mengelola shift pada Satkernya.' : undefined}
              value={shiftForm.satker_id}
              onChange={(e) => setShiftForm((p) => ({ ...p, satker_id: e.target.value }))}
              options={[
                { value: '', label: 'Semua Satker (Global)' },
                ...regions.map((r) => ({ value: r.id, label: `${r.code} — ${r.name}` })),
              ]}
            />
            <Input
              label="Kode Shift"
              required
              maxLength={20}
              placeholder="Contoh: PAGI"
              value={shiftForm.code}
              onChange={(e) => setShiftForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
            />
            <Input
              label="Nama Shift"
              required
              maxLength={100}
              placeholder="Contoh: Shift Pagi"
              value={shiftForm.name}
              onChange={(e) => setShiftForm((p) => ({ ...p, name: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Buka Check-In"
              type="time"
              required
              value={shiftForm.check_in_start}
              onChange={(e) => setShiftForm((p) => ({ ...p, check_in_start: e.target.value }))}
            />
            <Input
              label="Jam Masuk (Start)"
              type="time"
              required
              value={shiftForm.start_time}
              onChange={(e) => setShiftForm((p) => ({ ...p, start_time: e.target.value }))}
            />
            <Input
              label="Tutup Check-In"
              type="time"
              required
              value={shiftForm.check_in_end}
              onChange={(e) => setShiftForm((p) => ({ ...p, check_in_end: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="Mulai Istirahat"
              type="time"
              value={shiftForm.break_start}
              onChange={(e) => setShiftForm((p) => ({ ...p, break_start: e.target.value }))}
            />
            <Input
              label="Selesai Istirahat"
              type="time"
              value={shiftForm.break_end}
              onChange={(e) => setShiftForm((p) => ({ ...p, break_end: e.target.value }))}
            />
            <Input
              label="Jam Pulang (End)"
              type="time"
              required
              value={shiftForm.end_time}
              onChange={(e) => setShiftForm((p) => ({ ...p, end_time: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Target Kerja (Menit)"
              type="number"
              inputMode="numeric"
              step={1}
              required
              min={60}
              max={1440}
              hint="60–1440 menit (8 jam = 480)"
              value={shiftForm.work_minutes_target}
              onChange={(e) => setShiftForm((p) => ({ ...p, work_minutes_target: e.target.value }))}
            />
            <Input
              label="Toleransi Terlambat (Menit)"
              type="number"
              inputMode="numeric"
              step={1}
              min={0}
              max={120}
              hint="0–120 menit"
              value={shiftForm.late_tolerance_minutes}
              onChange={(e) => setShiftForm((p) => ({ ...p, late_tolerance_minutes: e.target.value }))}
            />
          </div>

          <label className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={shiftForm.is_cross_day}
              onChange={(e) => setShiftForm((p) => ({ ...p, is_cross_day: e.target.checked }))}
              className="rounded border-border text-accent focus:ring-accent"
            />
            <span>Shift lintas hari / overnight (jam selesai di hari berikutnya)</span>
          </label>
          <label className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={shiftForm.is_active}
              onChange={(e) => setShiftForm((p) => ({ ...p, is_active: e.target.checked }))}
              className="rounded border-border text-accent focus:ring-accent"
            />
            <span>Shift aktif digunakan</span>
          </label>
        </form>
      </Modal>

      {/* Default Shift Assignment Modal */}
      <Modal
        open={defaultModalOpen}
        onClose={() => setDefaultModalOpen(false)}
        size="sm"
        title="Atur Shift Default Karyawan"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDefaultModalOpen(false)}>
              Batal
            </Button>
            <Button
              type="submit"
              form="default-shift-form"
              variant="primary"
              loading={assignDefaultMutation.isPending}
            >
              Simpan Shift Default
            </Button>
          </>
        }
      >
        <form
          id="default-shift-form"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!defaultForm.employee_id || !defaultForm.shift_id) {
              toast.error('Validasi gagal', 'Pilih karyawan dan shift.');
              return;
            }
            assignDefaultMutation.mutate();
          }}
        >
          <Select
            label="Karyawan"
            required
            value={defaultForm.employee_id}
            onChange={(e) => {
              const empId = e.target.value;
              const avail = getShiftsForEmployee(empId);
              setDefaultForm((p) => ({
                ...p,
                employee_id: empId,
                shift_id: avail[0]?.id ?? '',
              }));
            }}
            options={employees.map((e) => ({
              value: e.id,
              label: formatEmployeeOptionLabel(e),
            }))}
          />
          <Select
            label="Shift (Sesuai Satker Karyawan)"
            required
            value={defaultForm.shift_id}
            onChange={(e) => setDefaultForm((p) => ({ ...p, shift_id: e.target.value }))}
            options={getShiftsForEmployee(defaultForm.employee_id).map((s) => ({
              value: s.id,
              label: `${s.name} (${formatShortShiftTime(s.start_time)}–${formatShortShiftTime(s.end_time)})`,
            }))}
          />
        </form>
      </Modal>

      {/* Daily Override / Off-Day Modal */}
      <Modal
        open={overrideModalOpen}
        onClose={() => setOverrideModalOpen(false)}
        size="sm"
        title="Override Shift Harian / Hari Off"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOverrideModalOpen(false)}>
              Batal
            </Button>
            <Button
              type="submit"
              form="override-shift-form"
              variant="primary"
              loading={assignOverrideMutation.isPending}
            >
              Simpan Override
            </Button>
          </>
        }
      >
        <form
          id="override-shift-form"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!overrideForm.employee_id || !overrideForm.specific_date) {
              toast.error('Validasi gagal', 'Pilih karyawan dan tanggal.');
              return;
            }
            if (!overrideForm.is_off_day && !overrideForm.shift_id) {
              toast.error('Validasi gagal', 'Pilih shift pengganti.');
              return;
            }
            assignOverrideMutation.mutate();
          }}
        >
          <p className="font-body text-body-sm text-outline rounded border border-border bg-surface px-3 py-2">
            Menyimpan override pada tanggal yang sama akan menggantikan override sebelumnya untuk karyawan tersebut.
          </p>
          <Select
            label="Karyawan"
            required
            value={overrideForm.employee_id}
            onChange={(e) => {
              const empId = e.target.value;
              const avail = getShiftsForEmployee(empId);
              setOverrideForm((p) => ({
                ...p,
                employee_id: empId,
                shift_id: avail[0]?.id ?? '',
              }));
            }}
            options={employees.map((e) => ({
              value: e.id,
              label: formatEmployeeOptionLabel(e),
            }))}
          />
          <Input
            label="Tanggal Khusus"
            type="date"
            required
            value={overrideForm.specific_date}
            onChange={(e) => setOverrideForm((p) => ({ ...p, specific_date: e.target.value }))}
          />
          <label className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={overrideForm.is_off_day}
              onChange={(e) => setOverrideForm((p) => ({ ...p, is_off_day: e.target.checked }))}
              className="rounded border-border text-accent focus:ring-accent"
            />
            <span>Tandai sebagai Hari Off / Libur Karyawan</span>
          </label>
          {!overrideForm.is_off_day && (
            <Select
              label="Shift Pengganti"
              required
              value={overrideForm.shift_id}
              onChange={(e) => setOverrideForm((p) => ({ ...p, shift_id: e.target.value }))}
              options={getShiftsForEmployee(overrideForm.employee_id).map((s) => ({
                value: s.id,
                label: `${s.name} (${formatShortShiftTime(s.start_time)}–${formatShortShiftTime(s.end_time)})`,
              }))}
            />
          )}
          <Input
            label="Catatan (Opsional)"
            placeholder="Contoh: Tukar shift / Libur khusus"
            value={overrideForm.note}
            onChange={(e) => setOverrideForm((p) => ({ ...p, note: e.target.value }))}
          />
        </form>
      </Modal>

      {/* Bulk Shift Assignment Modal */}
      <Modal
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        size="md"
        title="Tetapkan Shift Massal"
        description="Pilih shift lalu centang karyawan dalam Satker yang sama. Shift default sebelumnya akan ditimpa."
        footer={
          <>
            <Button variant="secondary" onClick={() => setBulkModalOpen(false)}>
              Batal
            </Button>
            <Button
              type="submit"
              form="bulk-shift-form"
              variant="primary"
              disabled={bulkForm.employee_ids.length === 0}
              loading={assignBulkMutation.isPending}
            >
              Tetapkan ({bulkForm.employee_ids.length} Karyawan)
            </Button>
          </>
        }
      >
        <form
          id="bulk-shift-form"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!bulkForm.shift_id || bulkForm.employee_ids.length === 0) {
              toast.error('Validasi gagal', 'Pilih shift dan minimal 1 karyawan.');
              return;
            }
            assignBulkMutation.mutate();
          }}
        >
          <Select
            label="Shift Target"
            required
            value={bulkForm.shift_id}
            onChange={(e) =>
              setBulkForm((p) => ({ ...p, shift_id: e.target.value, employee_ids: [] }))
            }
            options={shifts.map((s) => ({
              value: s.id,
              label: `${s.name} (${formatShortShiftTime(s.start_time)}–${formatShortShiftTime(s.end_time)})`,
            }))}
          />

          <div className="flex items-center justify-between">
            <span className="font-label text-label-md text-on-surface">
              Karyawan Tersedia ({eligibleBulkEmployees.length})
            </span>
            <button
              type="button"
              onClick={() =>
                setBulkForm((p) => ({
                  ...p,
                  employee_ids:
                    p.employee_ids.length === eligibleBulkEmployees.length
                      ? []
                      : eligibleBulkEmployees.map((e) => e.id),
                }))
              }
              className="font-label text-label-sm text-accent hover:underline"
            >
              {bulkForm.employee_ids.length === eligibleBulkEmployees.length
                ? 'Batal Pilih Semua'
                : 'Pilih Semua'}
            </button>
          </div>

          <div className="max-h-60 overflow-y-auto border border-border rounded divide-y divide-border">
            {eligibleBulkEmployees.length === 0 ? (
              <p className="p-4 text-center font-body text-body-sm text-outline">
                Tidak ada karyawan aktif di wilayah shift ini.
              </p>
            ) : (
              eligibleBulkEmployees.map((emp) => {
                const checked = bulkForm.employee_ids.includes(emp.id);
                return (
                  <label
                    key={emp.id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-surface cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setBulkForm((p) => ({
                            ...p,
                            employee_ids: e.target.checked
                              ? [...p.employee_ids, emp.id]
                              : p.employee_ids.filter((id) => id !== emp.id),
                          }))
                        }
                        className="rounded border-border text-accent focus:ring-accent"
                      />
                      <span className="font-label text-label-md text-on-surface truncate">
                        {emp.full_name}
                      </span>
                    </span>
                    <span className="font-mono text-mono-sm text-outline shrink-0">
                      {formatEmployeeIdentityCode(emp, '-')}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </form>
      </Modal>

      {/* Weekly Schedule Modal */}
      <Modal
        open={weeklyModalOpen}
        onClose={() => setWeeklyModalOpen(false)}
        size="md"
        title="Atur Jadwal Mingguan Karyawan"
        description="Tentukan shift per hari (Senin–Minggu) atau pilih Libur/OFF."
        footer={
          <>
            <Button variant="secondary" onClick={() => setWeeklyModalOpen(false)}>
              Batal
            </Button>
            <Button
              type="submit"
              form="weekly-schedule-form"
              variant="primary"
              disabled={loadingWeeklyEmp}
              loading={saveWeeklyMutation.isPending}
            >
              Simpan Jadwal Mingguan
            </Button>
          </>
        }
      >
        <form
          id="weekly-schedule-form"
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!weeklyForm.employee_id) {
              toast.error('Validasi gagal', 'Pilih karyawan terlebih dahulu.');
              return;
            }
            saveWeeklyMutation.mutate();
          }}
        >
          <Select
            label="Karyawan"
            required
            value={weeklyForm.employee_id}
            onChange={(e) => void handleWeeklyEmployeeChange(e.target.value)}
            options={employees.map((e) => ({
              value: e.id,
              label: formatEmployeeOptionLabel(e),
            }))}
          />
          {loadingWeeklyEmp ? (
            <div className="py-4 text-center font-body text-body-sm text-outline">
              Memuat jadwal mingguan karyawan...
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                <Select
                  key={day}
                  label={DAY_LABELS[day] ?? `Hari ${day}`}
                  value={weeklyForm.days[day] ?? ''}
                  onChange={(e) =>
                    setWeeklyForm((p) => ({
                      ...p,
                      days: { ...p.days, [day]: e.target.value },
                    }))
                  }
                  options={[
                    { value: '', label: 'OFF / Libur' },
                    ...getShiftsForEmployee(weeklyForm.employee_id).map((s) => ({
                      value: s.id,
                      label: `${s.name} (${formatShortShiftTime(s.start_time)}–${formatShortShiftTime(s.end_time)})`,
                    })),
                  ]}
                />
              ))}
            </div>
          )}
        </form>
      </Modal>

      {/* Toggle / Deactivate Shift Confirmation */}
      <Modal
        open={Boolean(toggleShiftTarget)}
        onClose={() => setToggleShiftTarget(null)}
        title={toggleShiftTarget?.nextActive ? 'Aktifkan Shift?' : 'Nonaktifkan Shift?'}
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setToggleShiftTarget(null)}>
              Batal
            </Button>
            <Button
              variant={toggleShiftTarget?.nextActive ? 'primary' : 'danger'}
              size="sm"
              data-testid="modal-shift-toggle-confirm-btn"
              loading={toggleShiftStatusMutation.isPending}
              onClick={() => toggleShiftTarget && toggleShiftStatusMutation.mutate(toggleShiftTarget)}
            >
              {toggleShiftTarget?.nextActive ? 'Aktifkan' : 'Nonaktifkan'}
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          {toggleShiftTarget?.nextActive
            ? `Shift ${toggleShiftTarget.shift.name} akan diaktifkan kembali agar bisa dipakai pada jadwal karyawan.`
            : `Shift ${toggleShiftTarget?.shift.name ?? ''} akan dinonaktifkan. Penonaktifan ditolak jika masih dirujuk sebagai shift default atau jadwal aktif karyawan.`}
        </p>
      </Modal>

      {/* Hard Delete Shift Confirmation */}
      <Modal
        open={Boolean(deleteShiftTarget)}
        onClose={() => setDeleteShiftTarget(null)}
        title="Hapus Shift Permanen?"
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDeleteShiftTarget(null)}>
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              data-testid="modal-shift-delete-confirm-btn"
              loading={deleteShiftMutation.isPending}
              onClick={() => deleteShiftTarget && deleteShiftMutation.mutate(deleteShiftTarget.id)}
            >
              Ya, Hapus Permanen
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          Shift <strong>{deleteShiftTarget?.name}</strong> akan dihapus permanen dari database. Penghapusan ditolak jika shift masih dirujuk oleh karyawan, jadwal, atau riwayat absensi.
        </p>
      </Modal>
    </div>
  );
}
