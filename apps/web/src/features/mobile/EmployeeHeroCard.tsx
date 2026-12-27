import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, CheckCircle2, Clock } from 'lucide-react';
import { Badge, UserAvatar } from '@/components/ui';
import type { NormalizedAttendance } from '@/features/admin-ops/attendanceAdapter';
import { formatTimeShort } from '@/features/mobile/formatters';
import { getTimeOfDayGreeting } from '@/features/mobile/employeeDashboardMetrics';

export interface EmployeeHeroCardProps {
  displayName: string;
  avatarUrl?: string | null;
  satkerName?: string | null;
  positionLabel?: string | null;
  timeZone: string;
  tzAbbr: string;
  todayAttendance: NormalizedAttendance | null;
  activeShift: { name: string; start_time: string; end_time: string } | null;
  canClockIn: boolean;
  canClockOut: boolean;
  isHoliday: boolean;
  holidayName?: string | null;
  isLoadingToday?: boolean;
}

export function EmployeeHeroCard({
  displayName,
  avatarUrl,
  satkerName,
  positionLabel,
  timeZone,
  tzAbbr,
  todayAttendance,
  activeShift,
  canClockIn,
  canClockOut,
  isHoliday,
  holidayName,
  isLoadingToday = false,
}: EmployeeHeroCardProps) {
  const firstName = displayName.trim().split(/\s+/)[0] || 'Rekan';
  const greeting = getTimeOfDayGreeting(new Date(), timeZone);
  const hasClockedIn = Boolean(todayAttendance?.clock_in_at);
  const hasClockedOut = Boolean(todayAttendance?.clock_out_at);

  const shiftLabel = activeShift
    ? `${activeShift.name} (${activeShift.start_time.slice(0, 5)}–${activeShift.end_time.slice(0, 5)})`
    : 'Jadwal Reguler';

  let statusHeadline = 'Siap Memulai Hari';
  let statusSubtext = shiftLabel;
  let ctaLabel: string | null = null;
  let badgeVariant: 'success' | 'warning' | 'muted' | 'accent' = 'muted';
  let badgeText = 'Hari Kerja';

  if (isLoadingToday) {
    statusHeadline = 'Memeriksa status hari ini...';
    statusSubtext = 'Menyelaraskan jadwal shift & absensi Anda.';
  } else if (hasClockedIn && hasClockedOut) {
    statusHeadline = 'Absensi Hari Ini Selesai';
    statusSubtext = `Masuk ${formatTimeShort(todayAttendance?.clock_in_at, timeZone)} · Pulang ${formatTimeShort(todayAttendance?.clock_out_at, timeZone)} ${tzAbbr}`;
    badgeVariant = 'success';
    badgeText = 'Tuntas';
  } else if (hasClockedIn) {
    statusHeadline = 'Sedang Bertugas';
    statusSubtext = `Masuk ${formatTimeShort(todayAttendance?.clock_in_at, timeZone)} ${tzAbbr} · ${shiftLabel}`;
    badgeVariant = 'success';
    badgeText = 'Aktif';
    if (canClockOut) ctaLabel = 'Absen Pulang';
  } else if (isHoliday) {
    statusHeadline = holidayName ? `Hari Libur: ${holidayName}` : 'Hari Libur';
    statusSubtext = 'Tidak ada jadwal kehadiran hari ini.';
    badgeVariant = 'accent';
    badgeText = 'Libur';
  } else if (canClockIn) {
    statusHeadline = 'Belum Absen Masuk';
    statusSubtext = shiftLabel;
    badgeVariant = 'warning';
    badgeText = 'Menunggu';
    ctaLabel = 'Absen Masuk';
  } else if (!activeShift) {
    statusHeadline = 'Hari Off / Tanpa Shift';
    statusSubtext = 'Tidak ada jadwal kerja aktif hari ini.';
    badgeVariant = 'muted';
    badgeText = 'Off';
  }

  return (
    <section
      aria-label="Ringkasan hari ini"
      className="rounded-md bg-surface-card border border-border border-t-2 border-t-brand-yn-blue p-4 md:p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
    >
      {/* Left: Personal Identity */}
      <div className="flex items-center justify-between md:justify-start gap-3 min-w-0">
        <div className="flex items-center gap-3 min-w-0">
          <UserAvatar
            src={avatarUrl}
            name={displayName}
            size="md"
            variant="brand"
            className="md:w-12 md:h-12"
          />
          <div className="min-w-0">
            <p className="font-body text-body-sm text-outline leading-tight">
              {greeting},
            </p>
            <h1 className="font-title text-title-lg text-on-surface-card truncate">
              {firstName}
            </h1>
            <p className="font-body text-body-sm text-on-surface-muted truncate">
              {[positionLabel, satkerName].filter(Boolean).join(' · ') || 'Portal Karyawan'}
            </p>
          </div>
        </div>

        <Badge
          variant={badgeVariant}
          size="sm"
          className="md:hidden shrink-0"
          icon={
            hasClockedIn && hasClockedOut ? (
              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
            ) : isHoliday ? (
              <CalendarDays className="w-3 h-3" aria-hidden="true" />
            ) : (
              <Clock className="w-3 h-3" aria-hidden="true" />
            )
          }
        >
          {badgeText}
        </Badge>
      </div>

      {/* Right: Today's Status & Primary Action (separated by divider, no nested card border) */}
      <div className="pt-3 md:pt-0 md:pl-5 border-t md:border-t-0 md:border-l border-border flex items-center justify-between gap-4 md:min-w-[320px] lg:min-w-[380px]">
        <div className="min-w-0 flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <span className="font-label text-label-md text-on-surface-card truncate">
              {statusHeadline}
            </span>
            <Badge variant={badgeVariant} size="sm" className="hidden md:inline-flex shrink-0">
              {badgeText}
            </Badge>
          </div>
          <span className="font-body text-body-sm text-on-surface-muted tabular-nums truncate">
            {statusSubtext}
          </span>
        </div>

        {ctaLabel && (
          <Link
            to="/m/absen"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-primary text-on-primary font-label text-label-sm hover:bg-primary/90 transition-colors duration-150 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <span>{ctaLabel}</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>
    </section>
  );
}
