import { Badge, Button, Modal, UserAvatar } from '@/components/ui';

export interface LeaderboardMetrics {
  attendance_score: number;
  daily_report_score: number;
  present_days: number;
  on_time_days: number;
  late_days: number;
  absent_days: number;
  approved_leave_days: number;
  submitted_reports: number;
}

export interface LeaderboardEntry {
  rank: number;
  user_id: string;
  employee_code: string | null;
  full_name: string;
  avatar_url?: string | null;
  satker_name: string;
  final_score: number;
  metrics: LeaderboardMetrics;
}

export interface LeaderboardMyRank {
  rank: number | null;
  user_id: string;
  employee_code: string | null;
  full_name: string;
  avatar_url?: string | null;
  satker_name: string;
  final_score: number;
  is_eligible: boolean;
  metrics: LeaderboardMetrics;
}

export interface LeaderboardRules {
  attendance_weight: number;
  daily_report_weight: number;
  min_present_days: number;
}

export type LeaderboardDetailTarget = {
  rank: number | null;
  full_name: string;
  employee_code: string | null;
  avatar_url?: string | null;
  satker_name: string;
  final_score: number;
  is_eligible?: boolean;
  is_self?: boolean;
  metrics: LeaderboardMetrics;
};

interface LeaderboardDetailModalProps {
  entry: LeaderboardDetailTarget | null;
  rules?: LeaderboardRules;
  periodLabel?: string;
  onClose: () => void;
}

export function LeaderboardDetailModal({
  entry,
  rules,
  periodLabel,
  onClose,
}: LeaderboardDetailModalProps) {
  return (
    <Modal
      open={Boolean(entry)}
      onClose={onClose}
      title="Detail Kepatuhan"
      description={periodLabel ? `Periode ${periodLabel}` : undefined}
      size="sm"
      footer={
        <Button variant="secondary" size="sm" onClick={onClose}>
          Tutup
        </Button>
      }
    >
      {entry && (
        <div className="flex flex-col gap-3.5">
          {/* Identity summary */}
          <div className="flex items-center justify-between gap-3 rounded border border-border bg-surface p-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <UserAvatar
                src={entry.avatar_url}
                name={entry.full_name}
                size="md"
                variant={entry.is_self ? 'brand' : 'muted'}
              />
              <div className="min-w-0">
                <div className="font-label text-label-md text-on-surface-card truncate flex items-center gap-1.5">
                  <span className="truncate">{entry.full_name}</span>
                  {entry.is_self && (
                    <Badge variant="warning" size="sm">
                      Anda
                    </Badge>
                  )}
                </div>
                <div className="font-mono text-mono-sm text-outline truncate">
                  {entry.employee_code ?? '—'}
                </div>
                <div className="font-body text-body-sm text-on-surface-muted truncate">
                  {entry.satker_name || '—'}
                </div>
              </div>
            </div>
            <div className="flex flex-col items-end gap-1 shrink-0">
              <Badge variant={entry.rank && entry.rank <= 3 ? 'warning' : 'muted'} size="sm" className="tabular-nums">
                {entry.rank ? `#${entry.rank}` : '—'}
              </Badge>
              <Badge variant="success" size="sm" className="tabular-nums">
                Skor {entry.final_score.toFixed(1)}
              </Badge>
            </div>
          </div>

          {entry.is_eligible === false && rules && (
            <div className="rounded border border-warning/40 bg-warning-bg px-3 py-2 font-body text-body-sm text-on-warning-bg">
              Belum memenuhi syarat minimal {rules.min_present_days} hari hadir (saat ini{' '}
              {entry.metrics.present_days} hari).
            </div>
          )}

          {/* Score breakdown */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded border border-border bg-surface-card p-2.5">
              <div className="font-body text-body-sm text-outline">
                Skor Absensi{rules ? ` (${rules.attendance_weight}%)` : ''}
              </div>
              <div className="font-headline text-title-md text-on-surface-card tabular-nums mt-0.5">
                {entry.metrics.attendance_score.toFixed(1)}
              </div>
            </div>
            <div className="rounded border border-border bg-surface-card p-2.5">
              <div className="font-body text-body-sm text-outline">
                Skor Laporan{rules ? ` (${rules.daily_report_weight}%)` : ''}
              </div>
              <div className="font-headline text-title-md text-on-surface-card tabular-nums mt-0.5">
                {entry.metrics.daily_report_score.toFixed(1)}
              </div>
            </div>
          </div>

          {/* Metrics grid */}
          <div className="grid grid-cols-2 gap-2 text-body-sm">
            <div className="rounded border border-border bg-surface p-2.5 flex items-center justify-between gap-2">
              <span className="text-outline">Hadir</span>
              <span className="font-label text-on-surface tabular-nums">
                {entry.metrics.present_days} hari
              </span>
            </div>
            <div className="rounded border border-border bg-surface p-2.5 flex items-center justify-between gap-2">
              <span className="text-outline">Tepat Waktu</span>
              <span className="font-label text-on-surface tabular-nums">
                {entry.metrics.on_time_days} hari
              </span>
            </div>
            <div className="rounded border border-border bg-surface p-2.5 flex items-center justify-between gap-2">
              <span className="text-outline">Terlambat</span>
              <span className="font-label text-on-surface tabular-nums">
                {entry.metrics.late_days} hari
              </span>
            </div>
            <div className="rounded border border-border bg-surface p-2.5 flex items-center justify-between gap-2">
              <span className="text-outline">Alfa / Absen</span>
              <span className="font-label text-on-surface tabular-nums">
                {entry.metrics.absent_days} hari
              </span>
            </div>
            <div className="rounded border border-border bg-surface p-2.5 flex items-center justify-between gap-2">
              <span className="text-outline">Cuti / Izin</span>
              <span className="font-label text-on-surface tabular-nums">
                {entry.metrics.approved_leave_days} hari
              </span>
            </div>
            <div className="rounded border border-border bg-surface p-2.5 flex items-center justify-between gap-2">
              <span className="text-outline">Laporan</span>
              <span className="font-label text-on-surface tabular-nums">
                {entry.metrics.submitted_reports} kirim
              </span>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
