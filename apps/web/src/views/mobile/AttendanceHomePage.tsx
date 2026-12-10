import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  LocateFixed,
  MapPin,
  RefreshCw,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import {
  APP_CONSTANTS,
  ATTENDANCE_STATUS_LABELS,
  ClockPayloadSchema,
  DEFAULT_TIMEZONE,
  REGION_TIMEZONE_ABBR,
  haversineMeters,
} from '@hris/shared';
import { Badge, Button, Card, CardContent, Modal, Select, Textarea, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useConnection } from '@/core/connection/ConnectionProvider';
import {
  normalizeAttendanceRecord,
  normalizeAttendanceStatus,
  type BackendAttendanceDTO,
} from '@/features/admin-ops/attendanceAdapter';
import { GeofenceMiniMap } from '@/features/mobile/GeofenceMiniMap';
import {
  formatClockFull,
  formatFullDateId,
  formatTimeShort,
  getAttendanceBadgeVariant,
} from '@/features/mobile/formatters';
import {
  captureAndStampSelfie,
  type CapturedSelfie,
} from '@/features/mobile/selfieCapture';
import type { AuthMeProfile } from '@/features/mobile/types';

interface GpsReading {
  lat: number;
  lng: number;
  accuracyM: number;
  updatedAt: number;
}

export function AttendanceHomePage() {
  const { user } = useAuth();
  const { isOffline } = useConnection();
  const toast = useToast();
  const queryClient = useQueryClient();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraStatus, setCameraStatus] = useState<'initializing' | 'ready' | 'error'>('initializing');
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [gps, setGps] = useState<GpsReading | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState<boolean>(true);
  const [showMapPreview, setShowMapPreview] = useState<boolean>(false);

  const [notes, setNotes] = useState<string>('');
  const [workMode, setWorkMode] = useState<'WFO' | 'WFH' | 'BUSINESS_TRIP'>('WFO');
  const [selectedShiftId, setSelectedShiftId] = useState<string>('');
  const [captured, setCaptured] = useState<CapturedSelfie | null>(null);
  const [pendingAction, setPendingAction] = useState<'in' | 'out' | null>(null);
  const [isCapturing, setIsCapturing] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const { data: profile } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => apiClient.get<AuthMeProfile>('/auth/me'),
    staleTime: 2 * 60 * 1000,
  });

  const {
    data: todayV2,
    dataUpdatedAt: todayFetchedAt,
    isLoading: loadingTodayAttendance,
  } = useQuery({
    queryKey: ['attendances', 'today-v2'],
    queryFn: () =>
      apiClient.get<{
        server_time: string;
        satker: {
          id: string;
          code: string;
          name: string;
          timezone: string;
          latitude: number;
          longitude: number;
          radius_meters: number;
          config?: { allow_wfh?: boolean; require_selfie?: boolean } | null;
        } | null;
        active_shift: {
          id: string;
          code: string;
          name: string;
          start_time: string;
          end_time: string;
        } | null;
        available_shifts: Array<{
          id: string;
          code: string;
          name: string;
          start_time: string;
          end_time: string;
        }>;
        is_location_locked: boolean;
        is_shift_locked: boolean;
        is_holiday: boolean;
        holiday_name: string | null;
        attendance: BackendAttendanceDTO | null;
        can_clock_in: boolean;
        can_clock_out: boolean;
      }>('/attendances/today'),
    refetchInterval: 60_000,
    retry: false,
  });

  const rawTimeZone =
    todayV2?.satker?.timezone ??
    (profile as (AuthMeProfile & { satker?: { timezone?: string } | null }) | undefined)?.satker?.timezone ??
    profile?.region?.timezone ??
    DEFAULT_TIMEZONE;
  const timeZone = rawTimeZone;
  const tzAbbr =
    REGION_TIMEZONE_ABBR[rawTimeZone as keyof typeof REGION_TIMEZONE_ABBR] ?? 'WIB';

  const serverOffsetMs = useMemo(() => {
    if (!todayV2?.server_time || !todayFetchedAt) return 0;
    const parsed = Date.parse(todayV2.server_time);
    return Number.isNaN(parsed) ? 0 : parsed - todayFetchedAt;
  }, [todayV2?.server_time, todayFetchedAt]);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const currentServerDateObj = useMemo(
    () => new Date(nowTick + serverOffsetMs),
    [nowTick, serverOffsetMs],
  );

  const localDate = useMemo(() => {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(currentServerDateObj);
  }, [timeZone, currentServerDateObj]);

  const todayAttendance = useMemo(
    () => (todayV2?.attendance ? normalizeAttendanceRecord(todayV2.attendance) : null),
    [todayV2?.attendance],
  );
  const hasClockedIn = Boolean(todayAttendance?.clock_in_at);
  const hasClockedOut = Boolean(todayAttendance?.clock_out_at);
  const nextMode: 'in' | 'out' | null = todayV2
    ? todayV2.can_clock_in
      ? 'in'
      : todayV2.can_clock_out
        ? 'out'
        : null
    : !hasClockedIn
      ? 'in'
      : !hasClockedOut
        ? 'out'
        : null;

  const todayShift = useMemo(() => {
    if (!todayV2?.active_shift) return null;
    const s = todayV2.active_shift;
    return {
      name: s.name,
      timeRange: `${s.start_time.slice(0, 5)} – ${s.end_time.slice(0, 5)}`,
    };
  }, [todayV2?.active_shift]);

  useEffect(() => {
    if (!selectedShiftId && todayV2 && !todayV2.is_shift_locked) {
      const preferred = todayV2.active_shift?.id ?? todayV2.available_shifts?.[0]?.id ?? '';
      if (preferred) setSelectedShiftId(preferred);
    }
  }, [selectedShiftId, todayV2]);

  // Start live front camera via WebRTC (NO gallery upload allowed).
  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('error');
      setCameraError('Browser atau perangkat Anda tidak mendukung akses kamera langsung.');
      return;
    }

    setCameraStatus('initializing');
    setCameraError(null);

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 960 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setCameraStatus('ready');
    } catch (err) {
      setCameraStatus('error');
      setCameraError(
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Izin kamera ditolak. Aktifkan akses kamera di pengaturan browser untuk melakukan absensi selfie.'
          : 'Kamera depan tidak dapat diakses. Pastikan tidak sedang dipakai aplikasi lain.',
      );
    }
  }, []);

  useEffect(() => {
    void startCamera();
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [startCamera]);

  // Live GPS geolocation watcher (enableHighAccuracy: true)
  const refreshGpsOnce = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsError('Perangkat tidak mendukung GPS geolocation.');
      setIsLocating(false);
      return;
    }

    setIsLocating(true);
    setGpsError(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyM: pos.coords.accuracy,
          updatedAt: Date.now(),
        });
        setGpsError(null);
        setIsLocating(false);
      },
      (err) => {
        setIsLocating(false);
        setGpsError(
          err.code === err.PERMISSION_DENIED
            ? 'Izin lokasi GPS ditolak. Aktifkan lokasi perangkat untuk absen.'
            : 'Gagal mendapatkan koordinat GPS. Pindah ke area terbuka lalu coba lagi.',
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
  }, []);

  useEffect(() => {
    if (!navigator.geolocation) {
      setGpsError('Perangkat tidak mendukung GPS geolocation.');
      setIsLocating(false);
      return;
    }

    setIsLocating(true);
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyM: pos.coords.accuracy,
          updatedAt: Date.now(),
        });
        setGpsError(null);
        setIsLocating(false);
      },
      (err) => {
        setIsLocating(false);
        setGpsError(
          err.code === err.PERMISSION_DENIED
            ? 'Izin lokasi GPS ditolak. Aktifkan lokasi perangkat untuk absen.'
            : 'Sinyal GPS lemah. Pastikan GPS aktif dan coba muat ulang lokasi.',
        );
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, []);

  const workLocation = todayV2?.satker ?? profile?.work_location ?? null;
  const isFlexible = todayV2 ? !todayV2.is_location_locked : Boolean(profile?.is_flexible_location);
  const allowWfh = Boolean(todayV2?.satker?.config?.allow_wfh);
  const bypassGeofenceForMode = workMode === 'WFH' || workMode === 'BUSINESS_TRIP';

  const distanceMeters = useMemo(() => {
    if (!gps || !workLocation) return null;
    return Math.round(
      haversineMeters(
        { lat: gps.lat, lng: gps.lng },
        { lat: Number(workLocation.latitude), lng: Number(workLocation.longitude) },
      ),
    );
  }, [gps, workLocation]);

  const isWithinRadius = useMemo(() => {
    if (distanceMeters === null || !workLocation) return false;
    return distanceMeters <= workLocation.radius_meters;
  }, [distanceMeters, workLocation]);

  const isOutsideRadius = Boolean(workLocation && distanceMeters !== null && !isWithinRadius);
  const accuracyTooLow = Boolean(gps && gps.accuracyM > APP_CONSTANTS.MAX_GPS_ACCURACY_M);
  const notesRequired = Boolean(isFlexible && isOutsideRadius && !bypassGeofenceForMode);

  const canAttemptClock =
    Boolean(nextMode) &&
    !isOffline &&
    cameraStatus === 'ready' &&
    Boolean(gps) &&
    Boolean(workLocation) &&
    !accuracyTooLow &&
    (!isOutsideRadius || isFlexible || bypassGeofenceForMode);

  const handleCaptureForAction = async (mode: 'in' | 'out') => {
    if (isOffline) {
      toast.error('Perangkat Offline', 'Absensi tidak dapat dilakukan saat offline.');
      return;
    }
    if (!gps) {
      toast.warning('GPS belum siap', 'Tunggu koordinat GPS terkunci terlebih dahulu.');
      return;
    }
    if (!workLocation) {
      toast.error('Lokasi kerja belum diatur', 'Hubungi Admin Wilayah untuk menetapkan titik penempatan Anda.');
      return;
    }
    if (accuracyTooLow) {
      toast.warning(
        'Akurasi GPS terlalu rendah',
        `Akurasi saat ini ±${Math.round(gps.accuracyM)}m (maksimal ${APP_CONSTANTS.MAX_GPS_ACCURACY_M}m). Pindah ke area terbuka.`,
      );
      return;
    }
    if (isOutsideRadius && !isFlexible && !bypassGeofenceForMode) {
      toast.error(
        'Di luar radius lokasi',
        `Jarak Anda ${distanceMeters}m dari ${workLocation.name} (maksimal ${workLocation.radius_meters}m).`,
      );
      return;
    }
    if (notesRequired && notes.trim().length === 0) {
      toast.warning('Catatan wajib diisi', 'Anda absen di luar radius lokasi fleksibel. Isi alasan/lokasi kerja terlebih dahulu.');
      return;
    }
    if (!videoRef.current || cameraStatus !== 'ready') {
      toast.error('Kamera belum siap', 'Pastikan kamera depan aktif sebelum mengambil foto.');
      return;
    }

    try {
      setIsCapturing(true);
      const dateStr = new Intl.DateTimeFormat('id-ID', {
        timeZone,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
        .format(currentServerDateObj)
        .replaceAll('.', ':');

      const selfie = await captureAndStampSelfie(videoRef.current, {
        dateTimeLabel: `${dateStr} ${tzAbbr}`,
        employeeName: profile?.full_name ?? user?.full_name ?? 'Karyawan',
        employeeCode: profile?.employee_code ?? user?.employee_code ?? '-',
        siteName: workLocation.name,
        lat: gps.lat,
        lng: gps.lng,
        accuracyM: gps.accuracyM,
      });

      setCaptured(selfie);
      setPendingAction(mode);
    } catch (err) {
      toast.error('Gagal mengambil foto', err instanceof Error ? err.message : 'Coba ulangi.');
    } finally {
      setIsCapturing(false);
    }
  };

  const handleConfirmSubmit = async () => {
    if (!captured || !pendingAction || !gps || !user) return;

    const validation = ClockPayloadSchema.safeParse({
      lat: gps.lat,
      lng: gps.lng,
      accuracy_m: Math.round(gps.accuracyM * 100) / 100,
      photo_path: 'pending-upload',
      notes: notes.trim() || undefined,
      is_outside_radius: isOutsideRadius,
      is_flexible_location: isFlexible,
    });

    if (!validation.success) {
      const firstIssue = validation.error.issues[0];
      toast.error('Validasi absensi gagal', firstIssue?.message ?? 'Periksa lokasi dan catatan.');
      return;
    }

    try {
      setIsSubmitting(true);
      const endpoint = pendingAction === 'in' ? '/attendances/clock-in' : '/attendances/clock-out';
      const idempotencyKey = `${pendingAction}-${user.id}-${localDate}-${Date.now()}`;

      const formData = new FormData();
      formData.append('latitude', String(gps.lat));
      formData.append('longitude', String(gps.lng));
      formData.append('accuracy_meters', String(Math.round(gps.accuracyM * 100) / 100));
      if (notes.trim()) {
        formData.append('notes', notes.trim());
      }
      if (pendingAction === 'in') {
        formData.append('work_mode', workMode);
        if (!todayV2?.is_shift_locked && selectedShiftId) {
          formData.append('shift_id', selectedShiftId);
        }
      }
      if (captured.blob) {
        formData.append('selfie', captured.blob, `selfie-${pendingAction}.webp`);
      }

      const result = await apiClient.post<{
        status: string;
        clock_in_at?: string;
        clock_out_at?: string;
      }>(endpoint, formData, {
        lockKey: `attendance:${pendingAction}`,
        idempotencyKey,
        criticalOperation: pendingAction === 'in' ? 'clock_in' : 'clock_out',
      });

      const ts = result.clock_in_at ?? result.clock_out_at ?? new Date().toISOString();
      const statusLabel = ATTENDANCE_STATUS_LABELS[normalizeAttendanceStatus(result.status)] ?? result.status;
      toast.success(
        pendingAction === 'in' ? 'Absen Masuk Berhasil' : 'Absen Pulang Berhasil',
        `Tercatat pukul ${formatTimeShort(ts, timeZone)} ${tzAbbr} • Status: ${statusLabel}`,
      );

      setCaptured(null);
      setPendingAction(null);
      setNotes('');
      await queryClient.invalidateQueries({ queryKey: ['attendances'] });
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Gagal mengirim data absensi.';
      toast.error('Absensi gagal', msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-3.5">
      {/* Hero Card: Live Server Clock & Shift */}
      <Card>
        <CardContent className="p-4 flex flex-col items-center text-center gap-2">
          <p className="font-body text-body-sm text-outline">
            {formatFullDateId(currentServerDateObj, timeZone)}
          </p>
          <p className="font-display text-display-lg-mobile text-on-surface-card tabular-nums tracking-tight">
            {formatClockFull(currentServerDateObj, timeZone)}{' '}
            <span className="text-title-md font-title text-outline">{tzAbbr}</span>
          </p>
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-muted text-on-surface-muted font-label text-label-md tabular-nums">
              <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {todayShift
                  ? `${todayShift.name}: ${todayShift.timeRange}`
                  : 'Jadwal Shift Reguler'}
              </span>
            </div>
            {todayV2?.is_holiday && (
              <Badge variant="warning">
                Libur{todayV2.holiday_name ? `: ${todayV2.holiday_name}` : ''}
              </Badge>
            )}
          </div>

          {todayAttendance && (
            <div className="w-full pt-2 mt-1 border-t border-border flex items-center justify-between gap-2 text-left">
              <div className="flex items-center gap-2 min-w-0">
                <Badge variant={getAttendanceBadgeVariant(todayAttendance.status)}>
                  {ATTENDANCE_STATUS_LABELS[todayAttendance.status]}
                </Badge>
                <span className="font-body text-body-sm text-on-surface-muted tabular-nums truncate">
                  Masuk {formatTimeShort(todayAttendance.clock_in_at, timeZone)}
                  {todayAttendance.clock_out_at
                    ? ` • Pulang ${formatTimeShort(todayAttendance.clock_out_at, timeZone)}`
                    : ''}
                </span>
              </div>
              <Link to="/m/riwayat" className="font-label text-label-sm text-accent shrink-0 hover:underline">
                Detail
              </Link>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Geofencing Status Card */}
      <Card>
        <CardContent className="p-3.5 flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowMapPreview((prev) => !prev)}
              aria-label={showMapPreview ? 'Sembunyikan peta lokasi' : 'Tampilkan peta lokasi'}
              className="relative w-14 h-14 rounded overflow-hidden border border-border bg-accent-bg shrink-0 flex items-center justify-center group"
            >
              <MapPin
                className={`w-6 h-6 transition-transform duration-state-change group-hover:scale-110 ${
                  isOutsideRadius
                    ? isFlexible
                      ? 'text-warning'
                      : 'text-error'
                    : 'text-accent'
                }`}
                aria-hidden="true"
              />
              <span className="absolute bottom-0 inset-x-0 bg-primary/75 text-on-primary text-[9px] font-label py-0.5 text-center">
                {showMapPreview ? 'Tutup' : 'Peta'}
              </span>
            </button>

            <div className="flex-1 min-w-0 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {gpsError ? (
                    <AlertTriangle className="w-4 h-4 text-error shrink-0" aria-hidden="true" />
                  ) : isOutsideRadius ? (
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 ${isFlexible ? 'text-warning' : 'text-error'}`}
                      aria-hidden="true"
                    />
                  ) : (
                    <MapPin className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                  )}
                  <span className="font-label text-label-lg text-on-surface-card truncate">
                    {!workLocation
                      ? 'Lokasi Site Belum Diatur'
                      : gpsError
                        ? 'Menunggu Sinyal GPS'
                        : isLocating && !gps
                          ? 'Mencari Lokasi GPS...'
                          : isWithinRadius
                            ? 'Dalam Radius Lokasi Kerja'
                            : isFlexible
                              ? 'Di Luar Radius (Mode Fleksibel)'
                              : 'Di Luar Radius Lokasi Kerja'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={refreshGpsOnce}
                  aria-label="Muat ulang koordinat GPS"
                  className="p-1.5 rounded text-outline hover:text-accent hover:bg-surface-muted shrink-0"
                >
                  <LocateFixed className={`w-4 h-4 ${isLocating ? 'animate-pulse text-accent' : ''}`} />
                </button>
              </div>

              {gpsError ? (
                <p className="font-body text-body-sm text-error">{gpsError}</p>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  {distanceMeters !== null && workLocation && (
                    <Badge variant={isWithinRadius ? 'success' : isFlexible ? 'warning' : 'error'}>
                      {distanceMeters}m / {workLocation.radius_meters}m dari {workLocation.name}
                    </Badge>
                  )}
                  {gps && (
                    <span
                      className={`font-label text-label-sm tabular-nums ${
                        accuracyTooLow ? 'text-error' : 'text-on-success-bg'
                      }`}
                    >
                      Akurasi ±{Math.round(gps.accuracyM)}m
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {accuracyTooLow && gps && (
            <div className="rounded bg-error-bg border border-error/25 px-3 py-2 text-body-sm text-on-error-bg">
              Akurasi GPS saat ini ±{Math.round(gps.accuracyM)}m (melebihi batas {APP_CONSTANTS.MAX_GPS_ACCURACY_M}m). Pindah ke area terbuka lalu tekan ikon target GPS.
            </div>
          )}

          {showMapPreview && workLocation && (
            <GeofenceMiniMap
              siteLat={Number(workLocation.latitude)}
              siteLng={Number(workLocation.longitude)}
              siteName={workLocation.name}
              radiusMeters={workLocation.radius_meters}
              userLat={gps?.lat ?? null}
              userLng={gps?.lng ?? null}
              isWithinRadius={isWithinRadius}
            />
          )}
        </CardContent>
      </Card>

      {/* If already clocked out today, show completion summary */}
      {hasClockedIn && hasClockedOut && !loadingTodayAttendance ? (
        <Card className="border-success/30 bg-success-bg/40">
          <CardContent className="p-5 flex flex-col items-center text-center gap-3">
            <div className="w-12 h-12 rounded-full bg-success-bg text-on-success-bg flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="flex flex-col gap-1">
              <h2 className="font-title text-title-md text-on-surface-card">
                Absensi Hari Ini Selesai
              </h2>
              <p className="font-body text-body-sm text-on-surface-muted tabular-nums">
                Masuk: {formatTimeShort(todayAttendance?.clock_in_at, timeZone)} {tzAbbr} • Pulang:{' '}
                {formatTimeShort(todayAttendance?.clock_out_at, timeZone)} {tzAbbr}
              </p>
            </div>
            <Link to="/m/riwayat" className="w-full">
              <Button variant="secondary" fullWidth>
                Lihat Riwayat Kehadiran
              </Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Live Selfie Camera Frame (4:3, WebRTC only, no gallery upload) */}
          <Card>
            <CardContent className="p-2.5 flex flex-col gap-2">
              <div className="relative w-full aspect-[4/3] rounded overflow-hidden bg-primary">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover -scale-x-100"
                />

                {cameraStatus === 'ready' && (
                  <>
                    {/* Face-guide oval overlay */}
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div className="w-36 h-48 sm:w-40 sm:h-52 rounded-full border-2 border-dashed border-on-primary/80" />
                    </div>

                    {/* Live badge */}
                    <div className="absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/80 text-on-primary font-label text-label-sm">
                      <span className="w-2 h-2 rounded-full bg-success animate-pulse" aria-hidden="true" />
                      <span>Kamera Langsung</span>
                    </div>

                    {/* Bottom watermark preview strip */}
                    <div className="absolute inset-x-0 bottom-0 bg-primary/85 text-on-primary px-3 py-1.5 flex items-center justify-between gap-2">
                      <span className="font-mono text-mono-sm tabular-nums truncate">
                        {formatClockFull(currentServerDateObj, timeZone).slice(0, 5)} {tzAbbr} •{' '}
                        {gps ? `${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}` : 'Menunggu GPS...'}
                      </span>
                      <ShieldCheck className="w-3.5 h-3.5 text-success shrink-0" aria-hidden="true" />
                    </div>
                  </>
                )}

                {cameraStatus === 'initializing' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-on-primary/85 p-4 text-center">
                    <div className="w-7 h-7 rounded-full border-2 border-on-primary border-t-transparent animate-spin" />
                    <span className="font-label text-label-md">Menghubungkan kamera depan...</span>
                  </div>
                )}

                {cameraStatus === 'error' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-on-primary p-5 text-center bg-primary/95">
                    <Camera className="w-8 h-8 text-warning" aria-hidden="true" />
                    <p className="font-body text-body-sm text-on-primary/90 max-w-xs">
                      {cameraError}
                    </p>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                      onClick={() => void startCamera()}
                    >
                      Aktifkan Ulang Kamera
                    </Button>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {nextMode === 'in' && (
            <Card>
              <CardContent className="p-3.5 flex flex-col gap-3">
                <div className="flex flex-col gap-2">
                  <span className="font-label text-label-md text-on-surface">Mode Kerja</span>
                  <div className={`grid gap-2 ${allowWfh ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    {(['WFO', ...(allowWfh ? (['WFH'] as const) : []), 'BUSINESS_TRIP'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setWorkMode(mode)}
                        className={`px-2.5 py-2 rounded border text-label-sm font-label transition-colors ${
                          workMode === mode
                            ? 'bg-primary text-on-primary border-primary'
                            : 'bg-surface-card text-on-surface border-border hover:bg-surface-muted'
                        }`}
                      >
                        {mode === 'WFO' ? 'WFO' : mode === 'WFH' ? 'WFH' : 'Dinas Luar'}
                      </button>
                    ))}
                  </div>
                </div>

                {todayV2 && !todayV2.is_shift_locked && todayV2.available_shifts.length > 0 && (
                  <Select
                    label="Pilih Shift"
                    value={selectedShiftId}
                    onChange={(e) => setSelectedShiftId(e.target.value)}
                    options={todayV2.available_shifts.map((s) => ({
                      value: s.id,
                      label: `${s.name} (${s.start_time.slice(0, 5)}–${s.end_time.slice(0, 5)})`,
                    }))}
                  />
                )}
              </CardContent>
            </Card>
          )}

          {/* Mandatory or Optional Notes */}
          {(notesRequired || isFlexible) && (
            <Card>
              <CardContent className="p-3.5">
                <Textarea
                  label={
                    notesRequired
                      ? 'Catatan Lokasi / Penugasan (Wajib)'
                      : 'Catatan Tambahan (Opsional)'
                  }
                  required={notesRequired}
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={
                    notesRequired
                      ? 'Jelaskan lokasi tugas Anda karena absen di luar radius site...'
                      : 'Contoh: Tugas pengawalan area parkir...'
                  }
                  hint={
                    notesRequired
                      ? 'Karyawan fleksibel wajib menyertakan alasan saat berada di luar radius.'
                      : undefined
                  }
                />
              </CardContent>
            </Card>
          )}

          {/* Offline Lock Banner before CTA */}
          {isOffline && (
            <div className="rounded-md border border-error/30 bg-error-bg px-3.5 py-2.5 flex items-center gap-2.5 text-on-error-bg">
              <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
              <p className="font-body text-body-sm">
                Absensi dikunci saat perangkat offline. Hubungkan internet untuk absen.
              </p>
            </div>
          )}

          {/* Primary CTA (<= 2 taps: Capture -> Confirm) */}
          {nextMode && (
            <Button
              variant={nextMode === 'in' ? 'primary' : 'dark'}
              size="lg"
              fullWidth
              loading={isCapturing}
              disabled={!canAttemptClock || loadingTodayAttendance}
              leftIcon={<Camera className="w-5 h-5" />}
              onClick={() => void handleCaptureForAction(nextMode)}
            >
              {nextMode === 'in' ? 'Absen Masuk Sekarang' : 'Absen Pulang Sekarang'}
            </Button>
          )}
        </>
      )}

      {/* Confirmation Preview Modal (Step 2 of <= 3-tap flow) */}
      <Modal
        open={Boolean(captured && pendingAction)}
        onClose={() => {
          if (!isSubmitting) {
            setCaptured(null);
            setPendingAction(null);
          }
        }}
        title={pendingAction === 'in' ? 'Konfirmasi Absen Masuk' : 'Konfirmasi Absen Pulang'}
        description="Periksa hasil foto selfie dan watermark sebelum dikirim."
        size="sm"
        closeOnBackdrop={!isSubmitting}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={isSubmitting}
              onClick={() => {
                setCaptured(null);
                setPendingAction(null);
              }}
            >
              Foto Ulang
            </Button>
            <Button
              variant="primary"
              loading={isSubmitting}
              onClick={() => void handleConfirmSubmit()}
            >
              Kirim Absensi
            </Button>
          </>
        }
      >
        {captured && (
          <div className="flex flex-col gap-3">
            <img
              src={captured.dataUrl}
              alt="Pratinjau selfie dengan watermark absensi"
              className="w-full rounded border border-border object-cover aspect-[4/3]"
            />
            <div className="rounded bg-surface-muted px-3 py-2 flex items-center justify-between text-body-sm text-on-surface-muted tabular-nums">
              <span>Ukuran kompresi ({captured.ext.toUpperCase()})</span>
              <span className="font-mono text-mono-sm text-on-surface">
                {Math.round(captured.sizeBytes / 1024)} KB / 120 KB
              </span>
            </div>
            {notes.trim() && (
              <div className="rounded border border-border px-3 py-2 text-body-sm">
                <span className="font-label text-label-sm text-outline block">Catatan:</span>
                <span className="text-on-surface">{notes.trim()}</span>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

export default AttendanceHomePage;
