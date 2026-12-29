import { MapPin, ShieldAlert } from 'lucide-react';
import { ATTENDANCE_STATUS_LABELS } from '@hris/shared';
import { Badge, Modal } from '@/components/ui';
import {
  formatRiskFlagLabel,
  type NormalizedAttendance,
} from '@/features/admin-ops/attendanceAdapter';
import { formatWorkDurationCompact } from '@/features/mobile/employeeDashboardMetrics';
import {
  formatRupiah,
  formatShortDateId,
  formatTimeShort,
  getAttendanceBadgeVariant,
} from '@/features/mobile/formatters';
import { useSignedStorageUrl } from '@/features/mobile/SignedStorageImage';

export interface AttendanceDetailModalProps {
  record: NormalizedAttendance | null;
  timeZone: string;
  tzAbbr: string;
  onClose: () => void;
}

export function AttendanceDetailModal({
  record,
  timeZone,
  tzAbbr,
  onClose,
}: AttendanceDetailModalProps) {
  const { data: clockInPhoto } = useSignedStorageUrl(
    'attendance-photos',
    record?.clock_in_photo_path,
    Boolean(record?.clock_in_photo_path),
  );

  const { data: clockOutPhoto } = useSignedStorageUrl(
    'attendance-photos',
    record?.clock_out_photo_path,
    Boolean(record?.clock_out_photo_path),
  );

  return (
    <Modal
      open={Boolean(record)}
      onClose={onClose}
      title={
        record
          ? `Detail Kehadiran — ${formatShortDateId(record.attendance_date)}`
          : 'Detail Kehadiran'
      }
      size="md"
    >
      {record && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={getAttendanceBadgeVariant(record.status)} size="md">
                {record.status === 'late' && record.late_minutes > 0
                  ? `Terlambat ${record.late_minutes}m`
                  : ATTENDANCE_STATUS_LABELS[record.status]}
              </Badge>
              {record.work_mode && record.work_mode !== 'WFO' && (
                <Badge variant="muted" size="sm">
                  {record.work_mode === 'BUSINESS_TRIP' ? 'Dinas Luar' : record.work_mode}
                </Badge>
              )}
              {record.corrected_at && (
                <Badge variant="accent" size="sm">
                  Hasil Koreksi Admin
                </Badge>
              )}
            </div>
            {record.is_outside_radius && (
              <Badge variant="warning" size="md">
                Di Luar Radius
              </Badge>
            )}
          </div>

          {record.needs_review && (
            <div className="rounded border border-warning/40 bg-warning-bg/80 px-3 py-2 text-body-sm text-on-warning-bg flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Catatan kehadiran ini ditandai untuk tinjauan HRD
                {(record.risk_flags?.length ?? 0) > 0
                  ? ` (${(record.risk_flags ?? []).map(formatRiskFlagLabel).join(', ')})`
                  : ''}.
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 rounded border border-border bg-surface p-3 text-body-sm">
            <div>
              <span className="text-outline block">Jam Masuk</span>
              <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                {formatTimeShort(record.clock_in_at, timeZone)} {tzAbbr}
              </span>
            </div>
            <div>
              <span className="text-outline block">Jam Pulang</span>
              <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                {formatTimeShort(record.clock_out_at, timeZone)} {tzAbbr}
              </span>
            </div>
            {record.shift?.name && (
              <div>
                <span className="text-outline block">Shift</span>
                <span className="font-label text-label-sm text-on-surface">
                  {record.shift.name}
                </span>
              </div>
            )}
            {record.work_duration_minutes && record.work_duration_minutes > 0 ? (
              <div>
                <span className="text-outline block">Durasi Kerja</span>
                <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                  {formatWorkDurationCompact(record.work_duration_minutes)}
                </span>
              </div>
            ) : null}
            {(record.fine_amount_idr ?? 0) > 0 && (
              <div>
                <span className="text-outline block">Denda Keterlambatan</span>
                <span className="font-mono text-mono-sm text-on-error-bg tabular-nums">
                  {formatRupiah(record.fine_amount_idr ?? 0)}
                </span>
              </div>
            )}
            {record.work_location?.name && (
              <div className="col-span-2 flex items-center gap-1.5 text-on-surface-muted pt-1 border-t border-border">
                <MapPin className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                <span>{record.work_location.name}</span>
                {record.clock_in_distance_m !== null && (
                  <span className="font-mono text-mono-sm text-outline">
                    ({Math.round(record.clock_in_distance_m)}m)
                  </span>
                )}
              </div>
            )}
          </div>

          {(record.clock_in_photo_path || record.clock_out_photo_path) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {record.clock_in_photo_path && (
                <div className="flex flex-col gap-1.5">
                  <span className="font-label text-label-sm text-outline">Selfie Masuk</span>
                  {clockInPhoto?.signed_url ? (
                    <img
                      src={clockInPhoto.signed_url}
                      alt="Selfie absen masuk"
                      className="w-full rounded border border-border object-cover aspect-[4/3]"
                    />
                  ) : (
                    <div className="w-full aspect-[4/3] rounded border border-border bg-surface-muted animate-pulse" />
                  )}
                </div>
              )}

              {record.clock_out_photo_path && (
                <div className="flex flex-col gap-1.5">
                  <span className="font-label text-label-sm text-outline">Selfie Pulang</span>
                  {clockOutPhoto?.signed_url ? (
                    <img
                      src={clockOutPhoto.signed_url}
                      alt="Selfie absen pulang"
                      className="w-full rounded border border-border object-cover aspect-[4/3]"
                    />
                  ) : (
                    <div className="w-full aspect-[4/3] rounded border border-border bg-surface-muted animate-pulse" />
                  )}
                </div>
              )}
            </div>
          )}

          {record.clock_in_notes || record.clock_out_notes || record.correction_reason ? (
            <div className="flex flex-col gap-2">
              {record.clock_in_notes && (
                <div className="rounded border border-border bg-surface px-3 py-2 text-body-sm">
                  <span className="font-label text-label-sm text-outline block">Catatan Absen Masuk</span>
                  <p className="text-on-surface mt-0.5">{record.clock_in_notes}</p>
                </div>
              )}
              {record.clock_out_notes && (
                <div className="rounded border border-border bg-surface px-3 py-2 text-body-sm">
                  <span className="font-label text-label-sm text-outline block">Catatan Absen Pulang</span>
                  <p className="text-on-surface mt-0.5">{record.clock_out_notes}</p>
                </div>
              )}
              {record.correction_reason && (
                <div className="rounded border border-accent/30 bg-accent-bg/40 px-3 py-2 text-body-sm">
                  <span className="font-label text-label-sm text-on-accent-bg block">Alasan Koreksi Admin</span>
                  <p className="text-on-surface mt-0.5">{record.correction_reason}</p>
                </div>
              )}
            </div>
          ) : record.notes ? (
            <div className="rounded border border-border px-3 py-2 text-body-sm">
              <span className="font-label text-label-sm text-outline block">Catatan</span>
              <p className="text-on-surface mt-0.5">{record.notes}</p>
            </div>
          ) : null}

          <p className="font-body text-body-sm text-outline border-t border-border pt-2">
            Data riwayat kehadiran bersifat hanya-baca. Jika ada ketidaksesuaian jam atau status, ajukan koreksi ke Admin HRD.
          </p>
        </div>
      )}
    </Modal>
  );
}
