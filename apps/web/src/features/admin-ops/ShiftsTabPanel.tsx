import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Clock, Moon, Pencil, Plus, Power, Search, Sparkles, Trash2, Users } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { Region } from '@hris/shared';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, InfoTooltip, Input, Modal, QueryErrorState, Select, UserAvatar, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useRegionFilter } from '@/core/region/RegionFilterContext';
import {
  clearFormDraft,
  hasFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '@/core/storage/formDraftCache';
import { generateShiftCode } from './codeGenerators';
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

const SHORT_DAY_LABELS: Record<number, string> = {
  1: 'Sen',
  2: 'Sel',
  3: 'Rab',
  4: 'Kam',
  5: 'Jum',
  6: 'Sab',
  7: 'Min',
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

function parseMinutesOfDay(value: string): number | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

function calculateWorkMinutesTarget(
  startTime: string,
  endTime: string,
  breakStart: string,
  breakEnd: string,
  isCrossDay: boolean,
): number | null {
  const start = parseMinutesOfDay(startTime);
  const end = parseMinutesOfDay(endTime);
  if (start === null || end === null) return null;

  let gross = end - start;
  if (isCrossDay && gross <= 0) {
    gross += 1440;
  } else if (!isCrossDay && gross <= 0) {
    return null;
  }

  let breakMinutes = 0;
  if (breakStart.trim() && breakEnd.trim()) {
    const bStart = parseMinutesOfDay(breakStart);
    const bEnd = parseMinutesOfDay(breakEnd);
    if (bStart !== null && bEnd !== null) {
      let diff = bEnd - bStart;
      if (isCrossDay && diff <= 0) diff += 1440;
      if (diff > 0 && diff < gross) {
        breakMinutes = diff;
      }
    }
  }

  return Math.max(0, gross - breakMinutes);
}

function formatMinutesAsHours(totalMinutes: number): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return '0 menit';
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins} menit`;
  if (mins === 0) return `${hours} jam`;
  return `${hours} jam ${mins} menit`;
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
  const [deleteOverrideTarget, setDeleteOverrideTarget] = useState<{
    employeeId: string;
    scheduleDate: string;
    shiftLabel: string;
  } | null>(null);
  const [bulkConfirmPending, setBulkConfirmPending] = useState(false);
  const weeklyLoadSeqRef = useRef(0);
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
    is_lepas_shift: false,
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
    is_paid_off: false,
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

  // Draft persistence for all 5 Shift modals (cleared only on successful save)
  const shiftDraftKey = shiftForm.id ? `modal:shift:edit:${shiftForm.id}` : 'modal:shift:create';
  const shiftHydratedRef = useRef<string | null>(null);
  const shiftBaselineRef = useRef<string>('');
  const [autoCalcTarget, setAutoCalcTarget] = useState(true);
  const computedWorkMinutes = useMemo(
    () =>
      calculateWorkMinutesTarget(
        shiftForm.start_time,
        shiftForm.end_time,
        shiftForm.break_start,
        shiftForm.break_end,
        shiftForm.is_cross_day,
      ),
    [
      shiftForm.start_time,
      shiftForm.end_time,
      shiftForm.break_start,
      shiftForm.break_end,
      shiftForm.is_cross_day,
    ],
  );
  const updateShiftTime = (
    patch: Partial<Pick<typeof shiftForm, 'start_time' | 'end_time' | 'break_start' | 'break_end' | 'is_cross_day'>>,
  ) => {
    setShiftForm((prev) => {
      const next = { ...prev, ...patch };
      // Auto-detect overnight shift whenever start/end time changes (user can still toggle manually).
      if (('start_time' in patch || 'end_time' in patch) && !('is_cross_day' in patch)) {
        const startMin = parseMinutesOfDay(next.start_time);
        const endMin = parseMinutesOfDay(next.end_time);
        if (startMin !== null && endMin !== null) {
          next.is_cross_day = endMin <= startMin;
        }
      }
      if (autoCalcTarget) {
        const calc = calculateWorkMinutesTarget(
          next.start_time,
          next.end_time,
          next.break_start,
          next.break_end,
          next.is_cross_day,
        );
        if (calc !== null && calc >= 60 && calc <= 1440) {
          next.work_minutes_target = String(calc);
        }
      }
      return next;
    });
  };
  const defaultHydratedRef = useRef(false);
  const overrideHydratedRef = useRef(false);
  const bulkHydratedRef = useRef(false);
  const weeklyHydratedRef = useRef<string | null>(null);
  const weeklyBaselineRef = useRef<string>('');

  useEffect(() => {
    if (!shiftModalOpen || shiftHydratedRef.current !== shiftDraftKey) return;
    if (JSON.stringify(shiftForm) === shiftBaselineRef.current) {
      clearFormDraft(shiftDraftKey);
    } else {
      saveFormDraft(shiftDraftKey, shiftForm as unknown as Record<string, unknown>);
    }
  }, [shiftModalOpen, shiftDraftKey, shiftForm]);

  useEffect(() => {
    if (!defaultModalOpen || !defaultHydratedRef.current) return;
    saveFormDraft('modal:shift-default', defaultForm);
  }, [defaultModalOpen, defaultForm]);

  useEffect(() => {
    if (!overrideModalOpen || !overrideHydratedRef.current) return;
    saveFormDraft('modal:shift-override', overrideForm as unknown as Record<string, unknown>);
  }, [overrideModalOpen, overrideForm]);

  useEffect(() => {
    if (!bulkModalOpen || !bulkHydratedRef.current) return;
    saveFormDraft('modal:shift-bulk', bulkForm as unknown as Record<string, unknown>);
  }, [bulkModalOpen, bulkForm]);

  useEffect(() => {
    const key = weeklyForm.employee_id ? `modal:shift-weekly:${weeklyForm.employee_id}` : null;
    if (!weeklyModalOpen || !key || weeklyHydratedRef.current !== key) return;
    if (JSON.stringify(weeklyForm) === weeklyBaselineRef.current) {
      clearFormDraft(key);
    } else {
      saveFormDraft(key, weeklyForm as unknown as Record<string, unknown>);
    }
  }, [weeklyModalOpen, weeklyForm]);

  const handleWeeklyEmployeeChange = async (empId: string) => {
    const seq = ++weeklyLoadSeqRef.current;
    weeklyHydratedRef.current = null;
    setWeeklyForm({
      employee_id: empId,
      days: { 1: '', 2: '', 3: '', 4: '', 5: '', 6: '', 7: '' },
    });
    if (!empId) {
      setLoadingWeeklyEmp(false);
      return;
    }
    setLoadingWeeklyEmp(true);
    try {
      const data = await apiClient.get<EmployeeSchedulesData>(`/employees/${empId}/schedules`);
      if (weeklyLoadSeqRef.current !== seq) return;
      const nextDays: Record<number, string> = { 1: '', 2: '', 3: '', 4: '', 5: '', 6: '', 7: '' };
      for (const item of data.weekly_schedules ?? []) {
        if (item.day_of_week >= 1 && item.day_of_week <= 7) {
          const isPaidOff = Boolean((item as { is_paid_off?: boolean }).is_paid_off);
          nextDays[item.day_of_week] = isPaidOff ? '__PAID_OFF__' : (item.shift_id ?? '');
        }
      }
      const key = `modal:shift-weekly:${empId}`;
      const base = { employee_id: empId, days: nextDays };
      weeklyBaselineRef.current = JSON.stringify(base);
      const restored = hasFormDraft(key) ? loadFormDraft(key, base) : base;
      setWeeklyForm((prev) => {
        if (prev.employee_id !== empId || weeklyLoadSeqRef.current !== seq) return prev;
        weeklyHydratedRef.current = key;
        return restored;
      });
    } catch {
      if (weeklyLoadSeqRef.current !== seq) return;
      toast.error('Gagal memuat jadwal mingguan', 'Jadwal karyawan tidak dapat dimuat otomatis.');
    } finally {
      if (weeklyLoadSeqRef.current === seq) {
        setLoadingWeeklyEmp(false);
      }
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

  // ---- Master/detail assignment panel state & helpers ----
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [checkedEmployeeIds, setCheckedEmployeeIds] = useState<Set<string>>(() => new Set());

  const filteredScheduleEmployees = useMemo(() => {
    const q = employeeSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((e) =>
      [e.full_name, e.nik, e.employee_code, e.satker?.name, e.region?.name, e.default_shift?.name]
        .filter((v): v is string => typeof v === 'string' && v.length > 0)
        .some((v) => v.toLowerCase().includes(q)),
    );
  }, [employees, employeeSearch]);

  const selectedScheduleEmployee = useMemo(
    () => employees.find((e) => e.id === selectedScheduleEmployeeId) ?? null,
    [employees, selectedScheduleEmployeeId],
  );

  // Drop checked ids that no longer exist (e.g. after Satker filter change).
  useEffect(() => {
    setCheckedEmployeeIds((prev) => {
      if (prev.size === 0) return prev;
      const valid = new Set(employees.map((e) => e.id));
      const next = new Set([...prev].filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [employees]);

  const allVisibleChecked =
    filteredScheduleEmployees.length > 0 &&
    filteredScheduleEmployees.every((e) => checkedEmployeeIds.has(e.id));

  const toggleCheckedEmployee = (id: string) => {
    setCheckedEmployeeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllVisibleEmployees = () => {
    setCheckedEmployeeIds((prev) => {
      const next = new Set(prev);
      if (allVisibleChecked) {
        filteredScheduleEmployees.forEach((e) => next.delete(e.id));
      } else {
        filteredScheduleEmployees.forEach((e) => next.add(e.id));
      }
      return next;
    });
  };

  const effectiveWeek = useMemo(() => {
    const weeklyMap = new Map<number, { shift_id: string | null; is_paid_off: boolean }>();
    (employeeScheduleData?.weekly_schedules ?? []).forEach((ws) => {
      weeklyMap.set(ws.day_of_week, {
        shift_id: ws.shift_id,
        is_paid_off: Boolean((ws as { is_paid_off?: boolean }).is_paid_off),
      });
    });
    const def = employeeScheduleData?.default_shift ?? null;
    return [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => {
      const hasWeekly = weeklyMap.has(dayOfWeek);
      const entry = weeklyMap.get(dayOfWeek);
      const weeklyShiftId = entry?.shift_id ?? null;
      const isPaidOff = Boolean(entry?.is_paid_off);
      const source: 'weekly' | 'default' = hasWeekly ? 'weekly' : 'default';
      const isOff = hasWeekly && !weeklyShiftId && !isPaidOff;
      const sh = weeklyShiftId ? shiftsMap.get(weeklyShiftId) : null;
      const shiftName = isPaidOff
        ? 'Lepas Shift'
        : hasWeekly
          ? (sh?.name ?? (weeklyShiftId ? 'Shift' : null))
          : (def?.name ?? null);
      const start = hasWeekly ? sh?.start_time : def?.start_time;
      const end = hasWeekly ? sh?.end_time : def?.end_time;
      const timeRange =
        !isPaidOff && start && end ? `${formatShortShiftTime(start)}–${formatShortShiftTime(end)}` : null;
      const dayLabel = DAY_LABELS[dayOfWeek] ?? `Hari ${dayOfWeek}`;
      const tooltip = isPaidOff
        ? `${dayLabel}: Lepas Shift (tetap dihitung masuk)`
        : isOff
          ? `${dayLabel}: libur rutin`
          : shiftName
            ? `${dayLabel}: ${shiftName}${timeRange ? ` (${timeRange})` : ''} — ${source === 'weekly' ? 'jadwal rutin' : 'mengikuti shift default'}`
            : `${dayLabel}: belum ada shift`;
      return {
        dayOfWeek,
        dayLabel,
        shortLabel: SHORT_DAY_LABELS[dayOfWeek] ?? String(dayOfWeek),
        source,
        isOff,
        isPaidOff,
        shiftName,
        timeRange,
        tooltip,
      };
    });
  }, [employeeScheduleData, shiftsMap]);

  const weeklyWorkDays = effectiveWeek.filter((d) => !d.isOff && Boolean(d.shiftName)).length;

  const openBulkModal = () => {
    const base = {
      shift_id: shifts[0]?.id ?? '',
      employee_ids: [] as string[],
    };
    let restored = hasFormDraft('modal:shift-bulk') ? loadFormDraft('modal:shift-bulk', base) : base;
    if (checkedEmployeeIds.size > 0) {
      restored = { ...restored, employee_ids: [...checkedEmployeeIds] };
    }
    setBulkForm(restored);
    bulkHydratedRef.current = true;
    setBulkModalOpen(true);
  };

  const openDefaultModal = () => {
    const targetEmp = selectedScheduleEmployee ?? employees[0];
    const matchingShifts = targetEmp ? getShiftsForEmployee(targetEmp.id) : shifts;
    const base = {
      employee_id: targetEmp?.id ?? '',
      shift_id: targetEmp?.default_shift?.id ?? matchingShifts[0]?.id ?? '',
    };
    const restored = hasFormDraft('modal:shift-default')
      ? loadFormDraft('modal:shift-default', base)
      : base;
    setDefaultForm(restored.employee_id === base.employee_id ? restored : base);
    defaultHydratedRef.current = true;
    setDefaultModalOpen(true);
  };

  const openWeeklyModal = () => {
    const targetEmp = selectedScheduleEmployee ?? employees[0];
    const defaultId = employeeScheduleData?.default_shift?.id ?? '';
    const dayMap: Record<number, string> = {
      1: defaultId,
      2: defaultId,
      3: defaultId,
      4: defaultId,
      5: defaultId,
      6: '',
      7: '',
    };
    if (employeeScheduleData?.weekly_schedules?.length) {
      for (const ws of employeeScheduleData.weekly_schedules) {
        const isPaidOff = Boolean((ws as { is_paid_off?: boolean }).is_paid_off);
        dayMap[ws.day_of_week] = isPaidOff ? '__PAID_OFF__' : (ws.shift_id ?? '');
      }
    }
    const empId = targetEmp?.id ?? '';
    const key = empId ? `modal:shift-weekly:${empId}` : '';
    const base = { employee_id: empId, days: dayMap };
    weeklyBaselineRef.current = JSON.stringify(base);
    setWeeklyForm(key && hasFormDraft(key) ? loadFormDraft(key, base) : base);
    weeklyHydratedRef.current = key || null;
    setWeeklyModalOpen(true);
  };

  const openOverrideModal = () => {
    const targetEmp = selectedScheduleEmployee ?? employees[0];
    const matchingShifts = targetEmp ? getShiftsForEmployee(targetEmp.id) : shifts;
    const base = {
      employee_id: targetEmp?.id ?? '',
      specific_date: localToday,
      shift_id: matchingShifts[0]?.id ?? '',
      is_off_day: false,
      is_paid_off: false,
      note: '',
    };
    const restored = hasFormDraft('modal:shift-override')
      ? loadFormDraft('modal:shift-override', base)
      : base;
    setOverrideForm(restored.employee_id === base.employee_id ? restored : base);
    overrideHydratedRef.current = true;
    setOverrideModalOpen(true);
  };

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
        is_lepas_shift: shiftForm.is_lepas_shift,
        is_active: shiftForm.is_active,
      };
      if (shiftForm.id) {
        return apiClient.put(`/shifts/${shiftForm.id}`, payload);
      }
      return apiClient.post('/shifts', payload);
    },
    onSuccess: () => {
      clearFormDraft(shiftForm.id ? `modal:shift:edit:${shiftForm.id}` : 'modal:shift:create');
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
        is_lepas_shift: Boolean((shift as { is_lepas_shift?: boolean }).is_lepas_shift),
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
      clearFormDraft('modal:shift-default');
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
            shift_id:
              overrideForm.is_off_day || overrideForm.is_paid_off
                ? null
                : overrideForm.shift_id || null,
            is_paid_off: overrideForm.is_paid_off,
            note: overrideForm.note.trim() || null,
          },
        ],
      }),
    onSuccess: () => {
      clearFormDraft('modal:shift-override');
      toast.success('Override jadwal harian disimpan');
      setOverrideModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['employee-schedules'] });
    },
    onError: (err) => {
      toast.error('Gagal menyimpan override', err instanceof ApiClientError ? err.message : 'Terjadi kesalahan');
    },
  });

  // Delete Single Date Override via DELETE /employees/{id}/schedules/overrides/{date} (Wave 5A #76)
  const deleteOverrideMutation = useMutation({
    mutationFn: ({ employeeId, scheduleDate }: { employeeId: string; scheduleDate: string }) =>
      apiClient.del(`/employees/${employeeId}/schedules/overrides/${scheduleDate}`, {
        criticalOperation: 'mutation',
      }),
    onSuccess: () => {
      toast.success('Override jadwal dihapus', 'Pegawai kembali mengikuti jadwal mingguannya.');
      setDeleteOverrideTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['employee-schedules'] });
    },
    onError: (err) => {
      toast.error('Gagal menghapus override', err instanceof ApiClientError ? err.message : 'Terjadi kesalahan');
    },
  });

  // Weekly Schedule via PUT /employees/{id}/schedules/weekly
  const saveWeeklyMutation = useMutation({
    mutationFn: (vars: { employeeId: string; days: Record<number, string> }) =>
      apiClient.put(
        `/employees/${vars.employeeId}/schedules/weekly`,
        {
          schedules: [1, 2, 3, 4, 5, 6, 7].map((day) => {
            const val = vars.days[day] || '';
            if (val === '__PAID_OFF__') {
              return { day_of_week: day, shift_id: null, is_paid_off: true };
            }
            return { day_of_week: day, shift_id: val || null, is_paid_off: false };
          }),
        },
        { criticalOperation: 'mutation' },
      ),
    onSuccess: (_data, vars) => {
      if (vars.employeeId) {
        clearFormDraft(`modal:shift-weekly:${vars.employeeId}`);
      }
      toast.success('Jadwal mingguan karyawan disimpan');
      setWeeklyModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['employee-schedules'] });
    },
    onError: (err) => {
      toast.error('Gagal menyimpan jadwal mingguan', err instanceof ApiClientError ? err.message : 'Terjadi kesalahan');
    },
  });

  // Bulk Shift Assignment via PUT /employees/{id} (Promise.allSettled for partial-failure honesty)
  const assignBulkMutation = useMutation({
    mutationFn: async (vars: { shiftId: string; employeeIds: string[] }) => {
      const results = await Promise.allSettled(
        vars.employeeIds.map((empId) =>
          apiClient.put(
            `/employees/${empId}`,
            { default_shift_id: vars.shiftId },
            { criticalOperation: 'mutation', lockKey: `PUT:/employees/${empId}` },
          ),
        ),
      );
      const succeeded = results.filter((r) => r.status === 'fulfilled').length;
      const failed = results.length - succeeded;
      if (succeeded === 0 && failed > 0) {
        const firstRejected = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
        throw firstRejected?.reason ?? new Error('Gagal menetapkan shift massal');
      }
      return { assigned_count: succeeded, failed_count: failed };
    },
    onSuccess: (res) => {
      setBulkConfirmPending(false);
      if (res.failed_count > 0) {
        toast.warning(
          'Penetapan massal selesai sebagian',
          `${res.assigned_count} karyawan berhasil diperbarui, ${res.failed_count} gagal karena gangguan jaringan.`,
        );
      } else {
        clearFormDraft('modal:shift-bulk');
        setCheckedEmployeeIds(new Set());
        toast.success(`Shift berhasil ditetapkan ke ${res.assigned_count} karyawan`);
        setBulkModalOpen(false);
      }
    },
    onError: (err) => {
      setBulkConfirmPending(false);
      toast.error('Gagal menetapkan shift massal', err instanceof ApiClientError ? err.message : 'Terjadi kesalahan');
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['employee-schedules'] });
      void queryClient.invalidateQueries({ queryKey: ['employees'] });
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
              const key = 'modal:shift:create';
              const base = {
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
                is_lepas_shift: false,
                is_active: true,
              };
              shiftBaselineRef.current = JSON.stringify(base);
              const nextForm = hasFormDraft(key) ? loadFormDraft(key, base) : base;
              const expected = calculateWorkMinutesTarget(
                nextForm.start_time,
                nextForm.end_time,
                nextForm.break_start,
                nextForm.break_end,
                nextForm.is_cross_day,
              );
              setAutoCalcTarget(expected === null || nextForm.work_minutes_target === String(expected));
              setShiftForm(nextForm);
              shiftHydratedRef.current = key;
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
                          {Boolean((s as { is_lepas_shift?: boolean }).is_lepas_shift) && (
                            <Badge variant="success" size="sm">
                              Lepas Shift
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
                              const key = `modal:shift:edit:${s.id}`;
                              const base = {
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
                                is_lepas_shift: Boolean((s as { is_lepas_shift?: boolean }).is_lepas_shift),
                                is_active: s.is_active,
                              };
                              shiftBaselineRef.current = JSON.stringify(base);
                              const nextForm = hasFormDraft(key) ? loadFormDraft(key, base) : base;
                              const expected = calculateWorkMinutesTarget(
                                nextForm.start_time,
                                nextForm.end_time,
                                nextForm.break_start,
                                nextForm.break_end,
                                nextForm.is_cross_day,
                              );
                              setAutoCalcTarget(
                                expected === null || nextForm.work_minutes_target === String(expected),
                              );
                              setShiftForm(nextForm);
                              shiftHydratedRef.current = key;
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

      {/* Employee Shift Schedules Section — master/detail layout */}
      <Card className="overflow-hidden">
        {/* Compact header */}
        <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <CardTitle>Penugasan &amp; Jadwal Shift</CardTitle>
            <InfoTooltip
              align="left"
              label="Cara kerja jadwal shift"
              text="Urutan prioritas: (1) Pengecualian tanggal selalu dipakai bila ada, (2) jika tidak, sistem memakai Jadwal Rutin hari itu, (3) hari yang belum diatur memakai Shift Default. Centang beberapa karyawan untuk menetapkan Shift Default sekaligus."
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {checkedEmployeeIds.size > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setCheckedEmployeeIds(new Set())}>
                Batal Pilih
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Users className="w-4 h-4" />}
              onClick={openBulkModal}
            >
              {checkedEmployeeIds.size > 0
                ? `Tetapkan Shift (${checkedEmployeeIds.size})`
                : 'Tetapkan Massal'}
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)]">
          {/* Left: searchable employee list */}
          <aside className="flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r border-border bg-surface/40">
            <div className="p-3 flex flex-col gap-2 border-b border-border">
              <Input
                aria-label="Cari karyawan"
                placeholder="Cari nama, NIK, atau kode..."
                leftIcon={<Search className="w-4 h-4" />}
                value={employeeSearch}
                onChange={(e) => setEmployeeSearch(e.target.value)}
              />
              <div className="flex items-center justify-between gap-2 font-body text-[12px] text-outline">
                <span className="tabular-nums">
                  {filteredScheduleEmployees.length} karyawan
                  {checkedEmployeeIds.size > 0 ? ` · ${checkedEmployeeIds.size} dipilih` : ''}
                </span>
                {filteredScheduleEmployees.length > 0 && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      className="w-3.5 h-3.5 accent-[#0B63CE] cursor-pointer"
                      checked={allVisibleChecked}
                      onChange={toggleAllVisibleEmployees}
                    />
                    Pilih semua
                  </label>
                )}
              </div>
            </div>

            {filteredScheduleEmployees.length === 0 ? (
              <p className="p-4 font-body text-body-sm text-outline text-center">
                {employees.length === 0
                  ? 'Belum ada karyawan pada wilayah ini.'
                  : 'Tidak ada karyawan yang cocok dengan pencarian.'}
              </p>
            ) : (
              <ul
                role="listbox"
                aria-label="Daftar karyawan"
                className="overflow-y-auto max-h-64 lg:max-h-[560px] divide-y divide-border"
              >
                {filteredScheduleEmployees.map((emp) => {
                  const isSelected = emp.id === selectedScheduleEmployeeId;
                  const isChecked = checkedEmployeeIds.has(emp.id);
                  return (
                    <li
                      key={emp.id}
                      role="option"
                      aria-selected={isSelected}
                      className={cn(
                        'flex items-center gap-2 px-3 py-2 transition-colors',
                        isSelected
                          ? 'bg-accent-bg border-l-[3px] border-l-accent pl-[9px]'
                          : 'hover:bg-surface-muted',
                      )}
                    >
                      <label
                        title={`Pilih ${emp.full_name} untuk penetapan massal`}
                        className="flex items-center justify-center p-1 -ml-1 rounded cursor-pointer shrink-0 hover:bg-accent/10"
                      >
                        <input
                          type="checkbox"
                          aria-label={`Pilih ${emp.full_name} untuk penetapan massal`}
                          className="w-4 h-4 accent-[#0B63CE] cursor-pointer"
                          checked={isChecked}
                          onChange={() => toggleCheckedEmployee(emp.id)}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setScheduleEmployeeFilter(emp.id)}
                        className="min-w-0 flex-1 text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded py-0.5"
                      >
                        <div
                          className={cn(
                            'font-label text-label-md truncate',
                            isSelected ? 'text-on-accent-bg font-semibold' : 'text-on-surface-card',
                          )}
                        >
                          {emp.full_name}
                        </div>
                        <div className="font-body text-[12px] text-outline truncate">
                          {emp.default_shift ? (
                            <>
                              {emp.default_shift.name}
                              {emp.default_shift.start_time && emp.default_shift.end_time && (
                                <span className="font-mono tabular-nums">
                                  {' '}
                                  · {formatShortShiftTime(emp.default_shift.start_time)}–
                                  {formatShortShiftTime(emp.default_shift.end_time)}
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="text-on-warning-bg">Belum ada shift default</span>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>

          {/* Right: selected employee schedule */}
          <section className="min-w-0 p-4 flex flex-col gap-4" aria-label="Jadwal karyawan terpilih">
            {!selectedScheduleEmployee ? (
              <div className="py-10 text-center font-body text-body-sm text-outline">
                Pilih karyawan di daftar untuk melihat dan mengatur jadwalnya.
              </div>
            ) : (
              <>
                {/* Employee identity + actions */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar
                      src={selectedScheduleEmployee.avatar_url}
                      name={selectedScheduleEmployee.full_name}
                      size="md"
                      variant="brand"
                    />
                    <div className="min-w-0">
                      <div className="font-title text-title-md text-on-surface-card truncate">
                        {selectedScheduleEmployee.full_name}
                      </div>
                      <div className="font-body text-[12px] text-outline truncate">
                        {selectedScheduleEmployee.satker?.name ??
                          selectedScheduleEmployee.region?.name ??
                          'Wilayah Aktif'}{' '}
                        ·{' '}
                        <span className="font-mono">
                          {formatEmployeeIdentityCode(selectedScheduleEmployee, '-')}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Clock className="w-3.5 h-3.5" />}
                      onClick={openDefaultModal}
                    >
                      Shift Default
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<CalendarClock className="w-3.5 h-3.5" />}
                      disabled={!employeeScheduleData}
                      onClick={openWeeklyModal}
                    >
                      Jadwal Rutin
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Plus className="w-3.5 h-3.5" />}
                      onClick={openOverrideModal}
                    >
                      Pengecualian
                    </Button>
                  </div>
                </div>

                {isLoadingSchedules ? (
                  <div className="flex flex-col gap-2.5">
                    <div className="h-20 rounded bg-surface-muted animate-pulse" />
                    <div className="h-12 rounded bg-surface-muted animate-pulse" />
                  </div>
                ) : !employeeScheduleData ? (
                  <div className="py-8 text-center font-body text-body-sm text-outline">
                    Jadwal karyawan ini belum dapat dimuat.
                  </div>
                ) : (
                  <>
                    {/* Effective weekly schedule (default + routine merged) */}
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-label text-label-md text-on-surface-card">
                          Jadwal Efektif per Minggu
                        </h3>
                        <div className="flex items-center gap-3 font-body text-[12px] text-outline">
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-accent" aria-hidden="true" />
                            Rutin
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-outline/50" aria-hidden="true" />
                            Ikut Default
                          </span>
                        </div>
                      </div>
                      <ul className="divide-y divide-border rounded border border-border bg-surface-card overflow-hidden">
                        {effectiveWeek.map((day) => (
                          <li
                            key={day.dayOfWeek}
                            title={day.tooltip}
                            className={cn(
                              'flex items-center justify-between gap-3 px-3 py-2 text-body-sm',
                              day.isOff && 'bg-surface-muted/50',
                            )}
                          >
                            <div className="flex items-center gap-2 w-20 sm:w-24 shrink-0">
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'w-2 h-2 rounded-full shrink-0',
                                  day.source === 'weekly' ? 'bg-accent' : 'bg-outline/50',
                                )}
                              />
                              <span
                                className={cn(
                                  'font-label text-label-md',
                                  day.isOff ? 'text-outline' : 'text-on-surface-card',
                                )}
                              >
                                {day.dayLabel}
                              </span>
                            </div>

                            <div className="flex-1 min-w-0 truncate">
                              {day.isPaidOff ? (
                                <Badge variant="success" size="sm">
                                  Lepas Shift (L)
                                </Badge>
                              ) : day.isOff ? (
                                <Badge variant="muted" size="sm">
                                  Libur
                                </Badge>
                              ) : day.shiftName ? (
                                <span className="font-label text-label-md text-on-surface truncate">
                                  {day.shiftName}
                                </span>
                              ) : (
                                <span className="font-label text-label-sm text-on-warning-bg">
                                  Belum diatur
                                </span>
                              )}
                            </div>

                            <div className="shrink-0 text-right">
                              {!day.isOff && day.timeRange ? (
                                <span className="font-mono text-[12px] text-accent tabular-nums">
                                  {day.timeRange}
                                </span>
                              ) : (
                                <span className="font-mono text-[12px] text-outline">—</span>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                      <p className="font-body text-[12px] text-outline">
                        Shift default:{' '}
                        {employeeScheduleData.default_shift ? (
                          <span className="text-on-surface">
                            {employeeScheduleData.default_shift.name}{' '}
                            <span className="font-mono tabular-nums">
                              ({formatShortShiftTime(employeeScheduleData.default_shift.start_time)}–
                              {formatShortShiftTime(employeeScheduleData.default_shift.end_time)})
                            </span>
                          </span>
                        ) : (
                          <span className="text-on-warning-bg">belum ditetapkan</span>
                        )}
                        {' · '}
                        {weeklyWorkDays} hari kerja, {7 - weeklyWorkDays} hari libur
                      </p>
                    </div>

                    {/* Date overrides */}
                    <div className="flex flex-col gap-2 pt-3 border-t border-border">
                      <div className="flex items-center gap-2">
                        <h3 className="font-label text-label-md text-on-surface-card">
                          Pengecualian Tanggal
                        </h3>
                        <Badge
                          variant={(employeeScheduleData.date_overrides ?? []).length > 0 ? 'warning' : 'muted'}
                          size="sm"
                        >
                          {(employeeScheduleData.date_overrides ?? []).length}
                        </Badge>
                        <InfoTooltip
                          align="left"
                          label="Info pengecualian tanggal"
                          text="Menukar shift atau meliburkan karyawan pada 1 tanggal tertentu saja. Menghapusnya mengembalikan karyawan ke jadwal rutin."
                        />
                      </div>

                      {(employeeScheduleData.date_overrides ?? []).length === 0 ? (
                        <p className="font-body text-body-sm text-outline">
                          Tidak ada pengecualian. Karyawan mengikuti jadwal efektif di atas.
                        </p>
                      ) : (
                        <ul className="divide-y divide-border border border-border rounded">
                          {[...employeeScheduleData.date_overrides]
                            .sort((a, b) => a.schedule_date.localeCompare(b.schedule_date))
                            .map((ov) => {
                              const sh = ov.shift_id ? shiftsMap.get(ov.shift_id) : null;
                              const isPast = ov.schedule_date < localToday;
                              return (
                                <li
                                  key={ov.schedule_date}
                                  className={cn(
                                    'flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1 px-3 py-2',
                                    isPast && 'opacity-60',
                                  )}
                                >
                                  <span className="font-mono text-mono-sm text-on-surface tabular-nums whitespace-nowrap w-24 shrink-0">
                                    {formatDateShort(ov.schedule_date)}
                                  </span>
                                  {ov.shift_id ? (
                                    <Badge variant="accent" size="sm" className="shrink-0">
                                      {sh
                                        ? `${sh.name} ${formatShortShiftTime(sh.start_time)}–${formatShortShiftTime(sh.end_time)}`
                                        : 'Shift khusus'}
                                    </Badge>
                                  ) : (ov as { is_paid_off?: boolean }).is_paid_off ? (
                                    <Badge variant="success" size="sm" className="shrink-0">
                                      Lepas Shift (L)
                                    </Badge>
                                  ) : (
                                    <Badge variant="warning" size="sm" className="shrink-0">
                                      Libur
                                    </Badge>
                                  )}
                                  <span className="flex-1 min-w-0 font-body text-body-sm text-on-surface-muted truncate">
                                    {ov.note || '—'}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={deleteOverrideMutation.isPending}
                                    title="Hapus pengecualian dan kembalikan ke jadwal rutin"
                                    aria-label={`Hapus pengecualian ${ov.schedule_date}`}
                                    onClick={() =>
                                      setDeleteOverrideTarget({
                                        employeeId: selectedScheduleEmployeeId,
                                        scheduleDate: ov.schedule_date,
                                        shiftLabel: ov.shift_id
                                          ? (sh?.name ?? 'Shift khusus')
                                          : (ov as { is_paid_off?: boolean }).is_paid_off
                                            ? 'Lepas Shift (L)'
                                            : 'OFF / Libur',
                                      })
                                    }
                                    className="p-1.5 rounded text-error hover:bg-error-bg disabled:opacity-40 shrink-0"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                </li>
                              );
                            })}
                        </ul>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
          </section>
        </div>
      </Card>

      {/* Master Shift Create/Edit Modal */}
      <Modal
        open={shiftModalOpen}
        onClose={() => !saveShiftMutation.isPending && setShiftModalOpen(false)}
        preventClose={saveShiftMutation.isPending}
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
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="shift-code-input"
                  className="font-label text-label-md text-on-surface"
                >
                  Kode Shift <span className="text-error">*</span>
                </label>
                <button
                  type="button"
                  data-testid="shift-autogen-code-btn"
                  title="Generate kode shift otomatis"
                  onClick={() =>
                    setShiftForm((p) => ({
                      ...p,
                      code: generateShiftCode(p.name, p.start_time),
                    }))
                  }
                  className="inline-flex items-center gap-1 font-label text-[11px] text-accent hover:underline"
                >
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  Auto
                </button>
              </div>
              <Input
                id="shift-code-input"
                required
                maxLength={20}
                placeholder="Contoh: PAGI"
                value={shiftForm.code}
                onChange={(e) => setShiftForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
              />
            </div>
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
              onChange={(e) => updateShiftTime({ start_time: e.target.value })}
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
              onChange={(e) => updateShiftTime({ break_start: e.target.value })}
            />
            <Input
              label="Selesai Istirahat"
              type="time"
              value={shiftForm.break_end}
              onChange={(e) => updateShiftTime({ break_end: e.target.value })}
            />
            <Input
              label="Jam Pulang (End)"
              type="time"
              required
              value={shiftForm.end_time}
              onChange={(e) => updateShiftTime({ end_time: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="shift-work-minutes-target"
                  className="font-label text-label-md text-on-surface"
                >
                  Target Kerja (Menit)
                  <span className="text-error ml-0.5">*</span>
                </label>
                <InfoTooltip
                  align="left"
                  label="Penjelasan hitung otomatis target kerja"
                  text="Dihitung otomatis dari (Jam Pulang − Jam Masuk) dikurangi durasi istirahat. Jika shift lintas hari/overnight dicentang, otomatis ditambah 24 jam. Anda tetap dapat mengubahnya manual bila diperlukan."
                />
              </div>
              <Input
                id="shift-work-minutes-target"
                type="number"
                inputMode="numeric"
                step={1}
                required
                min={60}
                max={1440}
                hint={
                  computedWorkMinutes !== null
                    ? `= ${formatMinutesAsHours(Number(shiftForm.work_minutes_target) || 0)} (${autoCalcTarget ? 'otomatis' : `manual · saran ${computedWorkMinutes} menit`})`
                    : '60–1440 menit (8 jam = 480)'
                }
                value={shiftForm.work_minutes_target}
                onChange={(e) => {
                  setAutoCalcTarget(false);
                  setShiftForm((p) => ({ ...p, work_minutes_target: e.target.value }));
                }}
              />
              {computedWorkMinutes !== null &&
                shiftForm.work_minutes_target !== String(computedWorkMinutes) && (
                  <button
                    type="button"
                    onClick={() => {
                      setAutoCalcTarget(true);
                      setShiftForm((p) => ({
                        ...p,
                        work_minutes_target: String(computedWorkMinutes),
                      }));
                    }}
                    className="self-start font-label text-label-sm text-accent hover:underline"
                  >
                    Hitung Otomatis ({computedWorkMinutes} menit / {formatMinutesAsHours(computedWorkMinutes)})
                  </button>
                )}
            </div>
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

          <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface px-3 py-2">
            {shiftForm.is_cross_day ? (
              <Badge variant="accent" size="sm">
                <Moon className="w-3 h-3 mr-1" aria-hidden="true" />
                Shift Lintas Hari (Overnight)
              </Badge>
            ) : (
              <Badge variant="muted" size="sm">
                Shift Hari yang Sama
              </Badge>
            )}
            <span className="font-body text-[12px] text-outline">
              {shiftForm.is_cross_day
                ? 'Jam pulang otomatis dihitung di hari berikutnya.'
                : 'Jam masuk dan pulang berada di tanggal yang sama.'}
            </span>
            <InfoTooltip
              align="left"
              label="Info status shift lintas hari"
              text="Ditentukan otomatis oleh sistem dari perbandingan Jam Masuk dan Jam Pulang. Jika Jam Pulang lebih kecil atau sama dengan Jam Masuk (mis. 22:00 – 06:00), shift otomatis menjadi Lintas Hari (Overnight)."
            />
          </div>
          <label className="inline-flex items-start gap-2 font-body text-body-sm text-on-surface cursor-pointer rounded border border-border bg-surface px-3 py-2">
            <input
              type="checkbox"
              data-testid="shift-lepas-shift-checkbox"
              checked={shiftForm.is_lepas_shift}
              onChange={(e) => setShiftForm((p) => ({ ...p, is_lepas_shift: e.target.checked }))}
              className="mt-0.5 rounded border-border text-accent focus:ring-accent"
            />
            <span className="flex flex-col">
              <span className="font-label text-label-sm text-on-surface-card">
                Pola Lepas Shift (Dihitung Masuk)
              </span>
              <span className="text-[11px] text-outline">
                Khusus pegawai seperti satpam yang lepas shift keesokan harinya agar tetap dihitung hadir tanpa Alpha/potongan.
              </span>
            </span>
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
        onClose={() => !assignDefaultMutation.isPending && setDefaultModalOpen(false)}
        preventClose={assignDefaultMutation.isPending}
        size="sm"
        title="Atur Shift Default Karyawan"
        description="Shift cadangan yang otomatis dipakai jika hari kerja belum diatur di Jadwal Rutin mingguan dan tidak ada Pengecualian Tanggal."
        footer={
          <>
            <Button
              variant="secondary"
              disabled={assignDefaultMutation.isPending}
              onClick={() => setDefaultModalOpen(false)}
            >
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
        onClose={() => !assignOverrideMutation.isPending && setOverrideModalOpen(false)}
        preventClose={assignOverrideMutation.isPending}
        size="sm"
        title="Override Shift Harian / Hari Off"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={assignOverrideMutation.isPending}
              onClick={() => setOverrideModalOpen(false)}
            >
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
            if (!overrideForm.is_off_day && !overrideForm.is_paid_off && !overrideForm.shift_id) {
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
              onChange={(e) =>
                setOverrideForm((p) => ({
                  ...p,
                  is_off_day: e.target.checked,
                  is_paid_off: e.target.checked ? false : p.is_paid_off,
                }))
              }
              className="rounded border-border text-accent focus:ring-accent"
            />
            <span>Tandai sebagai Hari Off / Libur Karyawan</span>
          </label>
          <label className="inline-flex items-start gap-2 font-body text-body-sm text-on-surface cursor-pointer rounded border border-border bg-surface px-3 py-2">
            <input
              type="checkbox"
              data-testid="override-paid-off-checkbox"
              checked={overrideForm.is_paid_off}
              onChange={(e) =>
                setOverrideForm((p) => ({
                  ...p,
                  is_paid_off: e.target.checked,
                  is_off_day: e.target.checked ? false : p.is_off_day,
                }))
              }
              className="mt-0.5 rounded border-border text-accent focus:ring-accent"
            />
            <span className="flex flex-col">
              <span className="font-label text-label-sm text-on-surface-card">
                Lepas Shift — Dihitung Masuk (Paid Off)
              </span>
              <span className="text-[11px] text-outline">
                Bebas absen, tidak dihitung Alpha/potongan, dan tetap dihitung masuk di rekap (kode L).
              </span>
            </span>
          </label>
          {!overrideForm.is_off_day && !overrideForm.is_paid_off && (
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
        onClose={() => {
          if (assignBulkMutation.isPending) return;
          setBulkConfirmPending(false);
          setBulkModalOpen(false);
        }}
        preventClose={assignBulkMutation.isPending}
        size="md"
        title="Tetapkan Shift Massal"
        description="Pilih shift lalu centang karyawan dalam Satker yang sama. Shift default sebelumnya akan ditimpa."
        footer={
          <>
            <Button
              variant="secondary"
              disabled={assignBulkMutation.isPending}
              onClick={() => {
                setBulkConfirmPending(false);
                setBulkModalOpen(false);
              }}
            >
              Batal
            </Button>
            {bulkConfirmPending ? (
              <Button
                type="button"
                variant="danger"
                loading={assignBulkMutation.isPending}
                onClick={() => {
                  if (assignBulkMutation.isPending) return;
                  assignBulkMutation.mutate({
                    shiftId: bulkForm.shift_id,
                    employeeIds: [...bulkForm.employee_ids],
                  });
                }}
              >
                Konfirmasi Timpa ({bulkForm.employee_ids.length} Karyawan)
              </Button>
            ) : (
              <Button
                type="submit"
                form="bulk-shift-form"
                variant="primary"
                disabled={bulkForm.employee_ids.length === 0}
                loading={assignBulkMutation.isPending}
              >
                Tetapkan ({bulkForm.employee_ids.length} Karyawan)
              </Button>
            )}
          </>
        }
      >
        <form
          id="bulk-shift-form"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (assignBulkMutation.isPending) return;
            if (!bulkForm.shift_id || bulkForm.employee_ids.length === 0) {
              toast.error('Validasi gagal', 'Pilih shift dan minimal 1 karyawan.');
              return;
            }
            setBulkConfirmPending(true);
          }}
        >
          {bulkConfirmPending && (
            <div className="rounded border border-warning/40 bg-warning-bg px-3 py-2 text-body-sm text-on-warning-bg">
              Konfirmasi: Shift default untuk <strong>{bulkForm.employee_ids.length} karyawan</strong> akan ditimpa menjadi{' '}
              <strong>{selectedBulkShift?.name ?? 'shift terpilih'}</strong>. Klik <strong>Konfirmasi Timpa</strong> untuk melanjutkan.
            </div>
          )}
          <Select
            label="Shift Target"
            required
            disabled={assignBulkMutation.isPending}
            value={bulkForm.shift_id}
            onChange={(e) => {
              setBulkConfirmPending(false);
              setBulkForm((p) => ({ ...p, shift_id: e.target.value, employee_ids: [] }));
            }}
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
        onClose={() => !saveWeeklyMutation.isPending && setWeeklyModalOpen(false)}
        preventClose={saveWeeklyMutation.isPending}
        size="md"
        title="Atur Jadwal Mingguan Karyawan"
        description="Tentukan shift per hari (Senin–Minggu) atau pilih Libur/OFF."
        footer={
          <>
            <Button
              variant="secondary"
              disabled={saveWeeklyMutation.isPending}
              onClick={() => setWeeklyModalOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="weekly-schedule-form"
              variant="primary"
              disabled={loadingWeeklyEmp || !weeklyForm.employee_id}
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
            if (saveWeeklyMutation.isPending || loadingWeeklyEmp) return;
            if (!weeklyForm.employee_id) {
              toast.error('Validasi gagal', 'Pilih karyawan terlebih dahulu.');
              return;
            }
            saveWeeklyMutation.mutate({
              employeeId: weeklyForm.employee_id,
              days: { ...weeklyForm.days },
            });
          }}
        >
          <Select
            label="Karyawan"
            required
            disabled={saveWeeklyMutation.isPending}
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
                    { value: '__PAID_OFF__', label: 'Lepas Shift (Dihitung Masuk)' },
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
        onClose={() => !toggleShiftStatusMutation.isPending && setToggleShiftTarget(null)}
        preventClose={toggleShiftStatusMutation.isPending}
        title={toggleShiftTarget?.nextActive ? 'Aktifkan Shift?' : 'Nonaktifkan Shift?'}
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={toggleShiftStatusMutation.isPending}
              onClick={() => setToggleShiftTarget(null)}
            >
              Batal
            </Button>
            <Button
              variant={toggleShiftTarget?.nextActive ? 'primary' : 'danger'}
              size="sm"
              data-testid="modal-shift-toggle-confirm-btn"
              loading={toggleShiftStatusMutation.isPending}
              onClick={() => {
                if (toggleShiftStatusMutation.isPending || !toggleShiftTarget) return;
                toggleShiftStatusMutation.mutate(toggleShiftTarget);
              }}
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
        onClose={() => !deleteShiftMutation.isPending && setDeleteShiftTarget(null)}
        preventClose={deleteShiftMutation.isPending}
        title="Hapus Shift Permanen?"
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={deleteShiftMutation.isPending}
              onClick={() => setDeleteShiftTarget(null)}
            >
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              data-testid="modal-shift-delete-confirm-btn"
              loading={deleteShiftMutation.isPending}
              onClick={() => {
                if (deleteShiftMutation.isPending || !deleteShiftTarget) return;
                deleteShiftMutation.mutate(deleteShiftTarget.id);
              }}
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

      {/* Delete Single Date Override Confirmation */}
      <Modal
        open={Boolean(deleteOverrideTarget)}
        onClose={() => !deleteOverrideMutation.isPending && setDeleteOverrideTarget(null)}
        preventClose={deleteOverrideMutation.isPending}
        title="Hapus Override Tanggal Khusus?"
        size="sm"
        footer={
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={deleteOverrideMutation.isPending}
              onClick={() => setDeleteOverrideTarget(null)}
            >
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleteOverrideMutation.isPending}
              onClick={() => {
                if (deleteOverrideMutation.isPending || !deleteOverrideTarget) return;
                deleteOverrideMutation.mutate({
                  employeeId: deleteOverrideTarget.employeeId,
                  scheduleDate: deleteOverrideTarget.scheduleDate,
                });
              }}
            >
              Ya, Hapus Override
            </Button>
          </>
        }
      >
        <p className="font-body text-body-sm text-on-surface-muted">
          Override tanggal{' '}
          <strong>
            {deleteOverrideTarget ? formatDateShort(deleteOverrideTarget.scheduleDate) : ''}
          </strong>{' '}
          (<strong>{deleteOverrideTarget?.shiftLabel}</strong>) akan dihapus dan karyawan kembali mengikuti jadwal mingguannya.
        </p>
      </Modal>
    </div>
  );
}
