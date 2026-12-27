import { useMemo } from 'react';
import { ATTENDANCE_STATUS_LABELS } from '@hris/shared';
import { Card, CardContent } from '@/components/ui';
import type { NormalizedAttendance } from '@/features/admin-ops/attendanceAdapter';
import { buildCalendarWeeks } from '@/features/mobile/employeeDashboardMetrics';

const WEEKDAY_HEADERS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

export interface MonthlyAttendanceCalendarProps {
  year: number;
  month: number;
  todayIso: string;
  byDay: Record<number, NormalizedAttendance>;
  onSelectRecord: (record: NormalizedAttendance) => void;
  className?: string;
}

function getDayStyle(att?: NormalizedAttendance): { cell: string; dot: string } {
  if (!att) {
    return {
      cell: 'text-on-surface-muted',
      dot: '',
    };
  }
  switch (att.status) {
    case 'present':
      return {
        cell: 'bg-success-bg/75 text-on-success-bg hover:bg-success-bg font-semibold',
        dot: 'bg-success',
      };
    case 'late':
    case 'early_leave':
    case 'late_early_leave':
      return {
        cell: 'bg-warning-bg/80 text-on-warning-bg hover:bg-warning-bg font-semibold',
        dot: 'bg-warning',
      };
    case 'leave':
    case 'sick':
    case 'permit':
    case 'unpaid_leave':
      return {
        cell: 'bg-accent-bg text-on-accent-bg hover:bg-accent-bg/80 font-semibold',
        dot: 'bg-accent',
      };
    case 'alpha':
    case 'no_clock_out':
      return {
        cell: 'bg-error-bg/80 text-on-error-bg hover:bg-error-bg font-semibold',
        dot: 'bg-error',
      };
    default:
      return {
        cell: 'bg-surface-muted text-outline hover:bg-surface-muted/80',
        dot: 'bg-outline/50',
      };
  }
}

export function MonthlyAttendanceCalendar({
  year,
  month,
  todayIso,
  byDay,
  onSelectRecord,
  className,
}: MonthlyAttendanceCalendarProps) {
  const weeks = useMemo(() => buildCalendarWeeks(year, month), [year, month]);

  return (
    <Card className={className}>
      <CardContent className="p-4 h-full flex flex-col justify-between gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-title text-title-sm text-on-surface-card">
            Kalender Kehadiran
          </h2>

          <div className="flex flex-wrap items-center gap-3 text-body-sm text-outline">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-success" aria-hidden="true" />
              Tepat
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-warning" aria-hidden="true" />
              Telat
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-accent" aria-hidden="true" />
              Izin/Cuti
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-error" aria-hidden="true" />
              Alpha
            </span>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center">
          {WEEKDAY_HEADERS.map((label) => (
            <div
              key={label}
              className="py-1 font-label text-label-sm text-outline"
            >
              {label}
            </div>
          ))}

          {weeks.flatMap((week, wIdx) =>
            week.map((cell, dIdx) => {
              if (cell.day === null) {
                return <div key={`empty-${wIdx}-${dIdx}`} className="h-10" aria-hidden="true" />;
              }
              const att = byDay[cell.day];
              const isToday = cell.isoDate === todayIso;
              const style = getDayStyle(att);
              const title = att
                ? `${cell.isoDate}: ${ATTENDANCE_STATUS_LABELS[att.status]}${
                    att.late_minutes > 0 ? ` (${att.late_minutes}m)` : ''
                  } — Klik untuk detail`
                : cell.isoDate ?? undefined;

              return (
                <button
                  key={cell.isoDate}
                  type="button"
                  disabled={!att}
                  title={title}
                  onClick={() => att && onSelectRecord(att)}
                  className={`h-10 rounded flex flex-col items-center justify-center gap-0.5 text-body-sm font-mono tabular-nums transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent ${style.cell} ${
                    isToday ? 'ring-2 ring-brand-yn-blue ring-offset-1' : ''
                  } ${att ? 'cursor-pointer' : 'cursor-default opacity-70'}`}
                >
                  <span className="leading-none">{cell.day}</span>
                  {style.dot && (
                    <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
                  )}
                </button>
              );
            }),
          )}
        </div>
      </CardContent>
    </Card>
  );
}
