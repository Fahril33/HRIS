import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  LocateFixed,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sun,
  SwitchCamera,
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
import { Badge, Button, Card, CardContent, Modal, QueryErrorState, Select, Textarea, useToast } from '@/components/ui';
import { useAuth } from '@/core/auth/AuthContext';
import { ApiClientError, apiClient } from '@/core/connection/apiClient';
import { useConnection } from '@/core/connection/ConnectionProvider';
import {
  clearFormDraft,
  loadFormDraft,
  saveFormDraft,
} from '@/core/storage/formDraftCache';
import { getErrorMessage } from '@/features/admin-hr/formatters';
import {
  normalizeAttendanceRecord,
  normalizeAttendanceStatus,
  type BackendAttendanceDTO,
} from '@/features/admin-ops/attendanceAdapter';
import {
  CAPTURE_TTL_MS,
  CLOCK_JUMP_THRESHOLD_MS,
  analyzeGpsIntegrity,
  computeBlobSha256Hex,
  computeVerificationSeal,
  detectVirtualCamera,
  evaluateRoiPixels,
  type FrameQualityMetrics,
  type GpsSample,
  type VirtualCameraCheck,
} from '@/features/mobile/attendanceSecurity';
import {
  CameraStreamController,
  isDocumentActive,
} from '@/features/mobile/cameraLifecycle';
import { AttendanceDetailModal } from '@/features/mobile/AttendanceDetailModal';
import { DailyAttendanceLogSection } from '@/features/mobile/DailyAttendanceLogSection';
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

interface NativeFaceDetector {
  detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<Array<{ boundingBox: DOMRectReadOnly }>>;
}

declare global {
  interface Window {
    FaceDetector?: new (options?: { fastMode?: boolean; maxDetectedFaces?: number }) => NativeFaceDetector;
  }
}

export function AttendanceHomePage() {
  const { user } = useAuth();
  const { isOffline } = useConnection();
  const toast = useToast();
  const queryClient = useQueryClient();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraControllerRef = useRef<CameraStreamController<MediaStream> | null>(null);
  if (!cameraControllerRef.current) {
    cameraControllerRef.current = new CameraStreamController<MediaStream>();
  }
  const cameraWatchdogRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const shouldRunCameraRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [cameraRequested, setCameraRequested] = useState<boolean>(false);
  const [cameraStatus, setCameraStatus] = useState<'initializing' | 'ready' | 'paused' | 'error'>('paused');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [hasMultipleCameras, setHasMultipleCameras] = useState<boolean>(false);
  const [fillLightOn, setFillLightOn] = useState<boolean>(false);
  const [shutterFlash, setShutterFlash] = useState<boolean>(false);
  const [virtualCamCheck, setVirtualCamCheck] = useState<VirtualCameraCheck>({
    isVirtual: false,
    deviceLabel: '',
    matchedPattern: null,
  });
  const [frameQuality, setFrameQuality] = useState<FrameQualityMetrics | null>(null);

  const [gps, setGps] = useState<GpsReading | null>(null);
  const [gpsSamples, setGpsSamples] = useState<GpsSample[]>([]);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState<boolean>(true);
  const [showMapPreview, setShowMapPreview] = useState<boolean>(false);

  const prevLumaRef = useRef<Float32Array | null>(null);
  const liveVerifiedRef = useRef<boolean>(false);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const faceDetectorRef = useRef<NativeFaceDetector | null | undefined>(undefined);
  const monotonicAnchorRef = useRef<{ wallMs: number; perfMs: number }>({
    wallMs: Date.now(),
    perfMs: typeof performance !== 'undefined' ? performance.now() : 0,
  });

  const [notes, setNotes] = useState<string>(
    () => loadFormDraft('modal:attendance-notes', { notes: '' }).notes,
  );
  const [workMode, setWorkMode] = useState<'WFO' | 'WFH' | 'BUSINESS_TRIP'>('WFO');

  useEffect(() => {
    if (!notes) {
      clearFormDraft('modal:attendance-notes');
    } else {
      saveFormDraft('modal:attendance-notes', { notes });
    }
  }, [notes]);
  const [selectedShiftId, setSelectedShiftId] = useState<string>('');
  const [captured, setCaptured] = useState<CapturedSelfie | null>(null);
  const [pendingAction, setPendingAction] = useState<'in' | 'out' | null>(null);
  const [isCapturing, setIsCapturing] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [todayDetailOpen, setTodayDetailOpen] = useState<boolean>(false);
  const [unavailableModalOpen, setUnavailableModalOpen] = useState<boolean>(false);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  // Stable per-capture idempotency key so network-timeout retries send the exact same key.
  const submitIdempotencyKeyRef = useRef<string | null>(null);
  const submittingRef = useRef<boolean>(false);
  const submittedSelfieHashesRef = useRef<Set<string> | null>(null);
  if (submittedSelfieHashesRef.current === null) {
    const initial = new Set<string>();
    try {
      const raw = sessionStorage.getItem('hris:submitted-selfie-hashes');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((h) => {
            if (typeof h === 'string' && h.length > 0) initial.add(h);
          });
        }
      }
    } catch {
      // Ignore storage access errors in restricted webviews.
    }
    submittedSelfieHashesRef.current = initial;
  }

  const { data: profile } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => apiClient.get<AuthMeProfile>('/auth/me'),
    staleTime: 2 * 60 * 1000,
  });

  const {
    data: todayV2,
    dataUpdatedAt: todayFetchedAt,
    isLoading: loadingTodayAttendance,
    isError: isErrorTodayAttendance,
    error: todayAttendanceError,
    refetch: refetchTodayAttendance,
    isFetching: fetchingTodayAttendance,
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
          config?: {
            allow_wfh?: boolean;
            allow_business_trip?: boolean;
            require_selfie?: boolean;
          } | null;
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
    refetchOnWindowFocus: true,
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
    let id: number | null = null;

    const startTick = () => {
      if (id !== null) return;
      id = window.setInterval(() => {
        const now = Date.now();
        setNowTick(now);
        // Detect manual system clock tampering (> 60s jump vs monotonic performance clock)
        if (typeof performance !== 'undefined') {
          const anchor = monotonicAnchorRef.current;
          const expectedWall = anchor.wallMs + (performance.now() - anchor.perfMs);
          if (Math.abs(now - expectedWall) > CLOCK_JUMP_THRESHOLD_MS) {
            monotonicAnchorRef.current = { wallMs: now, perfMs: performance.now() };
            void refetchTodayAttendance();
          }
        }
      }, 1000);
    };

    const stopTick = () => {
      if (id !== null) {
        window.clearInterval(id);
        id = null;
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stopTick();
      } else {
        setNowTick(Date.now());
        startTick();
      }
    };

    if (!document.hidden) {
      startTick();
    }
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      stopTick();
    };
  }, [refetchTodayAttendance]);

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
  const nextMode: 'in' | 'out' | null = todayV2?.can_clock_in
    ? 'in'
    : todayV2?.can_clock_out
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

  const shouldRunCamera =
    cameraRequested && !(hasClockedIn && hasClockedOut && !loadingTodayAttendance);
  shouldRunCameraRef.current = shouldRunCamera;

  const stopCameraWatchdog = useCallback(() => {
    if (cameraWatchdogRef.current !== null) {
      clearInterval(cameraWatchdogRef.current);
      cameraWatchdogRef.current = null;
    }
  }, []);

  const stopCamera = useCallback(
    (nextStatus: 'paused' | 'initializing' = 'paused') => {
      stopCameraWatchdog();
      cameraControllerRef.current?.stopAll(videoRef.current);
      if (mountedRef.current) {
        setCameraStatus(nextStatus);
      }
    },
    [stopCameraWatchdog],
  );

  const ensureCameraWatchdog = useCallback(() => {
    if (cameraWatchdogRef.current !== null) return;
    cameraWatchdogRef.current = setInterval(() => {
      const controller = cameraControllerRef.current;
      if (!controller || !controller.isActiveOrPending) {
        stopCameraWatchdog();
        return;
      }
      if (!mountedRef.current || !shouldRunCameraRef.current || !isDocumentActive()) {
        stopCamera('paused');
      }
    }, 250);
  }, [stopCamera, stopCameraWatchdog]);

  // Start live front camera via WebRTC (NO gallery upload allowed).
  const startCamera = useCallback(async () => {
    if (!mountedRef.current || !shouldRunCameraRef.current || !isDocumentActive()) {
      stopCamera('paused');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      stopCamera('paused');
      if (mountedRef.current) {
        setCameraStatus('error');
        setCameraError('Browser atau perangkat Anda tidak mendukung akses kamera langsung.');
      }
      return;
    }

    const controller = cameraControllerRef.current!;
    const attemptBeforeStart = controller.currentAttemptId + 1;
    if (mountedRef.current) {
      setCameraError(null);
    }
    ensureCameraWatchdog();

    try {
      const result = await controller.start({
        getUserMedia: () =>
          navigator.mediaDevices.getUserMedia({
            video: {
              facingMode,
              width: { ideal: 960 },
              height: { ideal: 720 },
            },
            audio: false,
          }),
        getVideo: () => videoRef.current,
        isAllowed: () =>
          mountedRef.current && shouldRunCameraRef.current && isDocumentActive(),
        onStatus: (status) => {
          if (mountedRef.current) {
            setCameraStatus(status);
          }
        },
      });
      if (result === 'aborted') {
        stopCameraWatchdog();
      } else if (mountedRef.current) {
        prevLumaRef.current = null;
        liveVerifiedRef.current = false;
        setFrameQuality(null);

        const activeStream = controller.stream;
        const videoTrack = activeStream?.getVideoTracks?.()[0];
        const vCheck = detectVirtualCamera(videoTrack?.label);
        setVirtualCamCheck(vCheck);

        // Detect whether device exposes multiple physical video inputs for camera switcher
        if (navigator.mediaDevices?.enumerateDevices) {
          void navigator.mediaDevices
            .enumerateDevices()
            .then((devices) => {
              if (!mountedRef.current) return;
              const videoInputs = devices.filter((d) => d.kind === 'videoinput');
              setHasMultipleCameras(videoInputs.length > 1);
            })
            .catch(() => undefined);
        }
      }
    } catch (err) {
      stopCameraWatchdog();
      if (!mountedRef.current || controller.currentAttemptId !== attemptBeforeStart) {
        return;
      }
      if (!isDocumentActive()) {
        setCameraStatus('paused');
        return;
      }
      setCameraStatus('error');
      setCameraError(
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Izin kamera ditolak. Aktifkan akses kamera di pengaturan browser untuk melakukan absensi selfie.'
          : 'Kamera tidak dapat diakses. Pastikan tidak sedang dipakai aplikasi lain.',
      );
    }
  }, [ensureCameraWatchdog, facingMode, stopCamera, stopCameraWatchdog]);

  // Sync hardware LED torch (rear camera on supported devices) & reset fill-light when camera stops
  useEffect(() => {
    if (cameraStatus !== 'ready') {
      if (fillLightOn) setFillLightOn(false);
      return;
    }
    const videoTrack = cameraControllerRef.current?.stream?.getVideoTracks?.()[0];
    if (!videoTrack) return;
    try {
      const caps =
        typeof videoTrack.getCapabilities === 'function'
          ? (videoTrack.getCapabilities() as MediaTrackCapabilities & { torch?: boolean })
          : null;
      if (caps?.torch) {
        void videoTrack
          .applyConstraints({
            advanced: [{ torch: fillLightOn } as MediaTrackConstraintSet],
          })
          .catch(() => undefined);
      }
    } catch {
      // Ignore unsupported torch constraints on desktop/iOS browsers.
    }
  }, [cameraStatus, fillLightOn]);

  // Real-time enterprise camera frame quality & passive liveness analyzer (lightweight 64x48 ROI)
  useEffect(() => {
    if (cameraStatus !== 'ready' || virtualCamCheck.isVirtual) {
      return;
    }

    let cancelled = false;
    let tickCount = 0;
    let lastFaceDetected: boolean | null = null;

    if (faceDetectorRef.current === undefined) {
      try {
        faceDetectorRef.current =
          typeof window !== 'undefined' && typeof window.FaceDetector === 'function'
            ? new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 })
            : null;
      } catch {
        faceDetectorRef.current = null;
      }
    }

    const sampleFrame = () => {
      if (cancelled || !mountedRef.current) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
        return;
      }

      if (!analysisCanvasRef.current) {
        analysisCanvasRef.current = document.createElement('canvas');
        analysisCanvasRef.current.width = 64;
        analysisCanvasRef.current.height = 48;
      }
      const canvas = analysisCanvasRef.current;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      // Sample central 60% x 68% face-oval region
      const srcW = video.videoWidth;
      const srcH = video.videoHeight;
      const cropW = Math.round(srcW * 0.6);
      const cropH = Math.round(srcH * 0.68);
      const cropX = Math.round((srcW - cropW) / 2);
      const cropY = Math.round((srcH - cropH) / 2);

      try {
        ctx.drawImage(video, cropX, cropY, cropW, cropH, 0, 0, 64, 48);
        const imageData = ctx.getImageData(0, 0, 64, 48);

        tickCount += 1;
        if (faceDetectorRef.current && tickCount % 3 === 1) {
          void faceDetectorRef.current
            .detect(video)
            .then((faces) => {
              if (!cancelled) {
                lastFaceDetected = faces.length > 0;
              }
            })
            .catch(() => {
              faceDetectorRef.current = null;
              lastFaceDetected = null;
            });
        }

        const { luma, metrics } = evaluateRoiPixels(
          imageData.data,
          64,
          48,
          prevLumaRef.current,
          liveVerifiedRef.current,
          lastFaceDetected,
        );
        prevLumaRef.current = luma;
        liveVerifiedRef.current = metrics.liveSignalVerified;
        setFrameQuality(metrics);
      } catch {
        // Ignore transient canvas read failures during stream teardown.
      }
    };

    const timer = window.setInterval(sampleFrame, 350);
    sampleFrame();

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      if (analysisCanvasRef.current) {
        analysisCanvasRef.current.width = 0;
        analysisCanvasRef.current.height = 0;
        analysisCanvasRef.current = null;
      }
    };
  }, [cameraStatus, virtualCamCheck.isVirtual]);

  useEffect(() => {
    if (!shouldRunCamera) {
      stopCamera('paused');
      return;
    }

    if (isDocumentActive()) {
      void startCamera();
    } else {
      stopCamera('paused');
    }

    const handleBlurOrHide = () => {
      stopCamera('paused');
    };

    const handleFocusOrShow = () => {
      if (!mountedRef.current || !shouldRunCameraRef.current || !isDocumentActive()) return;
      if (!cameraControllerRef.current?.isActiveOrPending) {
        void startCamera();
      }
    };

    const handleVisibilityChange = () => {
      if (!isDocumentActive()) {
        handleBlurOrHide();
      } else {
        handleFocusOrShow();
      }
    };

    window.addEventListener('blur', handleBlurOrHide);
    window.addEventListener('pagehide', handleBlurOrHide);
    window.addEventListener('beforeunload', handleBlurOrHide);
    window.addEventListener('focus', handleFocusOrShow);
    window.addEventListener('pageshow', handleFocusOrShow);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('freeze', handleBlurOrHide);

    return () => {
      window.removeEventListener('blur', handleBlurOrHide);
      window.removeEventListener('pagehide', handleBlurOrHide);
      window.removeEventListener('beforeunload', handleBlurOrHide);
      window.removeEventListener('focus', handleFocusOrShow);
      window.removeEventListener('pageshow', handleFocusOrShow);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('freeze', handleBlurOrHide);
      stopCamera('paused');
    };
  }, [shouldRunCamera, startCamera, stopCamera]);

  const recordGpsPosition = useCallback((pos: GeolocationPosition) => {
    const receivedAt = Date.now();
    const reading: GpsReading = {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracyM: pos.coords.accuracy,
      updatedAt: receivedAt,
    };
    const sample: GpsSample = {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracyM: pos.coords.accuracy,
      altitude: pos.coords.altitude,
      speed: pos.coords.speed,
      heading: pos.coords.heading,
      timestamp: pos.timestamp || receivedAt,
      receivedAt,
    };
    setGps(reading);
    setGpsSamples((prev) => [...prev.slice(-5), sample]);
    setGpsError(null);
    setIsLocating(false);
  }, []);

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
        if (!mountedRef.current) return;
        // Explicit user refresh resets teleport comparison baseline after fresh lock
        const receivedAt = Date.now();
        const sample: GpsSample = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyM: pos.coords.accuracy,
          altitude: pos.coords.altitude,
          speed: pos.coords.speed,
          heading: pos.coords.heading,
          timestamp: pos.timestamp || receivedAt,
          receivedAt,
        };
        setGps({
          lat: sample.lat,
          lng: sample.lng,
          accuracyM: sample.accuracyM,
          updatedAt: receivedAt,
        });
        setGpsSamples([sample]);
        setGpsError(null);
        setIsLocating(false);
      },
      (err) => {
        if (!mountedRef.current) return;
        if (err.code === err.POSITION_UNAVAILABLE) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              if (!mountedRef.current) return;
              recordGpsPosition(pos);
            },
            () => {
              if (!mountedRef.current) return;
              setIsLocating(false);
              setGpsError(
                'Lokasi perangkat belum tersedia. Pastikan Wi-Fi dan layanan lokasi (GPS) aktif lalu coba muat ulang.',
              );
            },
            { enableHighAccuracy: false, maximumAge: 60000, timeout: 10000 },
          );
          return;
        }
        setIsLocating(false);
        setGpsError(
          err.code === err.PERMISSION_DENIED
            ? 'Izin lokasi GPS ditolak. Aktifkan lokasi perangkat untuk absen.'
            : 'Gagal mendapatkan koordinat GPS. Pindah ke area terbuka lalu coba lagi.',
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
  }, [recordGpsPosition]);

  useEffect(() => {
    if (!navigator.geolocation) {
      setGpsError('Perangkat tidak mendukung GPS geolocation.');
      setIsLocating(false);
      return;
    }

    let cancelled = false;
    setIsLocating(true);
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (cancelled || !mountedRef.current) return;
        recordGpsPosition(pos);
      },
      (err) => {
        if (cancelled || !mountedRef.current) return;
        if (err.code === err.POSITION_UNAVAILABLE) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              if (cancelled || !mountedRef.current) return;
              recordGpsPosition(pos);
            },
            () => {
              if (cancelled || !mountedRef.current) return;
              setIsLocating(false);
              setGpsError(
                'Lokasi perangkat belum tersedia. Pastikan Wi-Fi dan layanan lokasi (GPS) aktif lalu coba muat ulang.',
              );
            },
            { enableHighAccuracy: false, maximumAge: 60000, timeout: 10000 },
          );
          return;
        }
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
      cancelled = true;
      navigator.geolocation.clearWatch(watchId);
    };
  }, [recordGpsPosition]);

  const workLocation = todayV2?.satker ?? profile?.work_location ?? null;
  const effectiveGps = gps;
  const effectiveGpsError = gpsError;
  const isFlexible = todayV2 ? !todayV2.is_location_locked : Boolean(profile?.is_flexible_location);
  const todayExtra = todayV2 as
    | (typeof todayV2 & {
        can_wfh_today?: boolean;
        wfh_allowed_days?: number[] | null;
        is_lepas_shift?: boolean;
      })
    | undefined;
  const satkerAllowsWfh = Boolean(todayV2?.satker?.config?.allow_wfh);
  const wfhBlockedByDay = satkerAllowsWfh && todayExtra?.can_wfh_today === false;
  const allowWfh = satkerAllowsWfh && !wfhBlockedByDay;
  const allowBusinessTrip = todayV2?.satker?.config?.allow_business_trip ?? true;
  const wfhAllowedDaysLabel = useMemo(() => {
    const days =
      todayExtra?.wfh_allowed_days ??
      (todayV2?.satker?.config as { wfh_allowed_days?: number[] | null } | undefined)
        ?.wfh_allowed_days;
    if (!Array.isArray(days) || days.length === 0) return null;
    const names = ['', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
    return days.map((d) => names[d] ?? String(d)).join(', ');
  }, [todayExtra?.wfh_allowed_days, todayV2?.satker?.config]);

  useEffect(() => {
    if (workMode === 'WFH' && !allowWfh) {
      setWorkMode('WFO');
    } else if (workMode === 'BUSINESS_TRIP' && !allowBusinessTrip) {
      setWorkMode('WFO');
    }
  }, [workMode, allowWfh, allowBusinessTrip]);

  const availableWorkModes = useMemo(
    () =>
      [
        'WFO',
        ...(allowWfh ? (['WFH'] as const) : []),
        ...(allowBusinessTrip ? (['BUSINESS_TRIP'] as const) : []),
      ] as const,
    [allowWfh, allowBusinessTrip],
  );

  const activeWorkMode: 'WFO' | 'WFH' | 'BUSINESS_TRIP' =
    nextMode === 'out' &&
    (todayAttendance?.work_mode === 'WFH' ||
      todayAttendance?.work_mode === 'BUSINESS_TRIP' ||
      todayAttendance?.work_mode === 'WFO')
      ? todayAttendance.work_mode
      : workMode;
  const bypassGeofenceForMode = activeWorkMode === 'WFH' || activeWorkMode === 'BUSINESS_TRIP';

  const distanceMeters = useMemo(() => {
    if (!effectiveGps || !workLocation) return null;
    return Math.round(
      haversineMeters(
        { lat: effectiveGps.lat, lng: effectiveGps.lng },
        { lat: Number(workLocation.latitude), lng: Number(workLocation.longitude) },
      ),
    );
  }, [effectiveGps, workLocation]);

  const isWithinRadius = useMemo(() => {
    if (distanceMeters === null || !workLocation) return false;
    return distanceMeters <= workLocation.radius_meters;
  }, [distanceMeters, workLocation]);

  const isOutsideRadius = Boolean(workLocation && distanceMeters !== null && !isWithinRadius);
  const accuracyTooLow = Boolean(effectiveGps && effectiveGps.accuracyM > APP_CONSTANTS.MAX_GPS_ACCURACY_M);
  const gpsIntegrity = useMemo(
    () => analyzeGpsIntegrity(gpsSamples, nowTick),
    [gpsSamples, nowTick],
  );
  const gpsBlocked = gpsIntegrity.riskLevel === 'blocked' || gpsIntegrity.isStale;
  const cameraQualityBlocked = Boolean(
    virtualCamCheck.isVirtual || (frameQuality && !frameQuality.isCaptureReady),
  );
  const notesRequired = Boolean(
    (isFlexible && isOutsideRadius && !bypassGeofenceForMode) ||
      (nextMode === 'in' && bypassGeofenceForMode),
  );
  const captureRemainingSec = captured
    ? Math.max(0, Math.ceil((captured.capturedAt + CAPTURE_TTL_MS - nowTick) / 1000))
    : 0;
  const captureExpired = Boolean(captured && captureRemainingSec <= 0);

  const canAttemptClock =
    Boolean(nextMode) &&
    !isOffline &&
    cameraStatus === 'ready' &&
    !cameraQualityBlocked &&
    Boolean(effectiveGps) &&
    Boolean(workLocation) &&
    !accuracyTooLow &&
    !gpsBlocked &&
    (!isOutsideRadius || isFlexible || bypassGeofenceForMode);

  const clockUnavailableReason = useMemo<{
    title: string;
    description: string;
    buttonLabel: string;
    showScheduleInfo: boolean;
    canRefetch: boolean;
  } | null>(() => {
    if (canAttemptClock || loadingTodayAttendance) return null;

    if (isErrorTodayAttendance && !todayV2) {
      return {
        title: 'Jadwal Absensi Belum Termuat',
        description:
          'Jadwal absensi hari ini belum berhasil dimuat dari server. Periksa koneksi internet Anda lalu tekan Muat Ulang Jadwal.',
        buttonLabel: 'Absen Belum Tersedia',
        showScheduleInfo: false,
        canRefetch: true,
      };
    }

    if (!nextMode) {
      if (todayExtra?.is_lepas_shift) {
        return {
          title: 'Hari Lepas Shift (Dihitung Masuk)',
          description:
            'Hari ini adalah jadwal Lepas Shift Anda. Anda tidak perlu absen masuk/pulang dan kehadiran hari ini tetap dihitung masuk.',
          buttonLabel: 'Lepas Shift — Dihitung Masuk',
          showScheduleInfo: false,
          canRefetch: true,
        };
      }
      if (todayV2?.is_holiday) {
        return {
          title: 'Hari Libur',
          description: `Hari ini adalah hari libur${todayV2.holiday_name ? ` (${todayV2.holiday_name})` : ''}. Absensi masuk dan pulang tidak tersedia.`,
          buttonLabel: 'Hari Libur — Absen Ditutup',
          showScheduleInfo: false,
          canRefetch: true,
        };
      }
      if (!todayV2?.active_shift && !todayV2?.available_shifts?.length) {
        return {
          title: 'Tidak Ada Jadwal Shift',
          description:
            'Anda tidak memiliki jadwal shift aktif hari ini (Hari Off atau belum ditetapkan oleh Admin/HRD).',
          buttonLabel: 'Tidak Ada Shift Aktif',
          showScheduleInfo: false,
          canRefetch: true,
        };
      }
      if (hasClockedIn && !hasClockedOut) {
        return {
          title: 'Belum Saatnya Absen Pulang',
          description:
            'Anda sudah melakukan absen masuk hari ini, namun jendela waktu absen pulang belum dibuka sesuai jadwal shift Anda.',
          buttonLabel: 'Belum Saatnya Absen Pulang',
          showScheduleInfo: true,
          canRefetch: true,
        };
      }
      return {
        title: 'Di Luar Jam Absen',
        description:
          'Saat ini berada di luar jendela waktu absen yang diizinkan server untuk jadwal shift Anda.',
        buttonLabel: 'Di Luar Jam Absen',
        showScheduleInfo: true,
        canRefetch: true,
      };
    }

    if (isOffline) {
      return {
        title: 'Perangkat Sedang Offline',
        description:
          'Absensi tidak dapat dilakukan tanpa koneksi internet. Hubungkan perangkat ke jaringan terlebih dahulu lalu coba kembali.',
        buttonLabel: nextMode === 'in' ? 'Absen Masuk (Offline)' : 'Absen Pulang (Offline)',
        showScheduleInfo: false,
        canRefetch: false,
      };
    }

    if (!workLocation) {
      return {
        title: 'Lokasi Kerja Belum Ditetapkan',
        description:
          'Lokasi kerja atau Satker Anda belum dikonfigurasi. Silakan hubungi Admin/HRD untuk melengkapi penugasan lokasi.',
        buttonLabel: nextMode === 'in' ? 'Absen Masuk Sekarang' : 'Absen Pulang Sekarang',
        showScheduleInfo: false,
        canRefetch: true,
      };
    }

    if (!effectiveGps) {
      return {
        title: 'GPS Belum Terkunci',
        description:
          'Tunggu koordinat GPS terkunci terlebih dahulu. Pastikan izin lokasi aktif dan Anda berada di area dengan sinyal GPS yang baik.',
        buttonLabel: nextMode === 'in' ? 'Absen Masuk Sekarang' : 'Absen Pulang Sekarang',
        showScheduleInfo: false,
        canRefetch: false,
      };
    }

    if (gpsBlocked) {
      return {
        title: 'Validasi Integritas GPS',
        description:
          gpsIntegrity.blockingReason ??
          'Koordinat GPS terdeteksi tidak stabil atau perlu diperbarui sebelum melakukan absen.',
        buttonLabel: nextMode === 'in' ? 'Absen Masuk Sekarang' : 'Absen Pulang Sekarang',
        showScheduleInfo: false,
        canRefetch: false,
      };
    }

    if (accuracyTooLow) {
      return {
        title: 'Akurasi GPS Belum Memadai',
        description:
          'Sinyal akurasi lokasi saat ini masih di atas batas maksimal yang diizinkan. Pindah ke area terbuka lalu perbarui lokasi.',
        buttonLabel: nextMode === 'in' ? 'Absen Masuk Sekarang' : 'Absen Pulang Sekarang',
        showScheduleInfo: false,
        canRefetch: false,
      };
    }

    if (isOutsideRadius && !isFlexible && !bypassGeofenceForMode) {
      return {
        title: 'Di Luar Radius Lokasi',
        description:
          'Posisi Anda saat ini berada di luar radius lokasi kerja yang ditentukan. Dekati titik lokasi Satker atau pilih mode kerja yang sesuai bila diizinkan.',
        buttonLabel: nextMode === 'in' ? 'Absen Masuk Sekarang' : 'Absen Pulang Sekarang',
        showScheduleInfo: false,
        canRefetch: false,
      };
    }

    if (cameraStatus !== 'ready') {
      return {
        title: 'Kamera Belum Aktif',
        description:
          'Buka dan aktifkan kamera selfie langsung terlebih dahulu sebelum menekan tombol absen.',
        buttonLabel: nextMode === 'in' ? 'Absen Masuk Sekarang' : 'Absen Pulang Sekarang',
        showScheduleInfo: false,
        canRefetch: false,
      };
    }

    if (cameraQualityBlocked) {
      return {
        title: 'Kualitas Kamera Belum Memenuhi Syarat',
        description:
          virtualCamCheck.isVirtual
            ? `Perangkat "${virtualCamCheck.deviceLabel}" terdeteksi sebagai kamera virtual. Gunakan kamera asli perangkat Anda.`
            : (frameQuality?.coachingMessage ??
              'Pastikan wajah terlihat jelas dengan pencahayaan yang cukup sebelum mengambil selfie absensi.'),
        buttonLabel: nextMode === 'in' ? 'Absen Masuk Sekarang' : 'Absen Pulang Sekarang',
        showScheduleInfo: false,
        canRefetch: false,
      };
    }

    return {
      title: 'Absen Belum Tersedia',
      description: 'Syarat absensi belum terpenuhi saat ini. Silakan periksa kembali kamera, GPS, dan jadwal shift Anda.',
      buttonLabel: nextMode === 'in' ? 'Absen Masuk Sekarang' : 'Absen Pulang Sekarang',
      showScheduleInfo: true,
      canRefetch: true,
    };
  }, [
    canAttemptClock,
    loadingTodayAttendance,
    isErrorTodayAttendance,
    todayV2,
    nextMode,
    hasClockedIn,
    hasClockedOut,
    isOffline,
    workLocation,
    effectiveGps,
    gpsBlocked,
    gpsIntegrity.blockingReason,
    accuracyTooLow,
    isOutsideRadius,
    isFlexible,
    bypassGeofenceForMode,
    cameraStatus,
    cameraQualityBlocked,
    virtualCamCheck.isVirtual,
    virtualCamCheck.deviceLabel,
    frameQuality?.coachingMessage,
  ]);

  const handleCaptureForAction = async (mode: 'in' | 'out') => {
    if (isCapturing || isSubmitting) return;
    if (isOffline) {
      toast.error('Perangkat Offline', 'Absensi tidak dapat dilakukan saat offline.');
      return;
    }
    if (virtualCamCheck.isVirtual) {
      toast.error(
        'Kamera Virtual Diblokir',
        `Perangkat "${virtualCamCheck.deviceLabel}" terdeteksi sebagai kamera virtual. Gunakan kamera asli perangkat Anda.`,
      );
      return;
    }
    if (frameQuality && !frameQuality.isCaptureReady) {
      toast.warning('Kualitas kamera belum memenuhi standar', frameQuality.coachingMessage);
      return;
    }
    if (!effectiveGps) {
      toast.warning('GPS belum siap', 'Tunggu koordinat GPS terkunci terlebih dahulu.');
      return;
    }
    if (gpsBlocked) {
      toast.error(
        'Validasi Integritas GPS',
        gpsIntegrity.blockingReason ?? 'Koordinat GPS perlu diperbarui sebelum absen.',
      );
      return;
    }
    if (!workLocation) {
      toast.error('Lokasi kerja belum diatur', 'Hubungi Admin Wilayah untuk menetapkan titik penempatan Anda.');
      return;
    }
    if (accuracyTooLow) {
      toast.warning(
        'Akurasi GPS terlalu rendah',
        `Akurasi saat ini ±${Math.round(effectiveGps.accuracyM)}m (maksimal ${APP_CONSTANTS.MAX_GPS_ACCURACY_M}m). Pindah ke area terbuka.`,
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
    if (notesRequired && notes.trim().length < 5) {
      toast.warning(
        'Catatan wajib diisi',
        bypassGeofenceForMode
          ? 'Isi keterangan tugas/lokasi WFH atau Dinas Luar minimal 5 karakter.'
          : 'Anda absen di luar radius lokasi fleksibel. Isi alasan/lokasi kerja minimal 5 karakter.',
      );
      return;
    }
    if (!videoRef.current || cameraStatus !== 'ready') {
      toast.error('Kamera belum siap', 'Pastikan kamera depan aktif sebelum mengambil foto.');
      return;
    }

    try {
      setIsCapturing(true);
      setShutterFlash(true);
      window.setTimeout(() => {
        if (mountedRef.current) setShutterFlash(false);
      }, 160);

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

      const employeeCode = profile?.employee_code ?? user?.employee_code ?? '-';
      const workModeLabel =
        mode === 'in'
          ? workMode === 'WFO'
            ? 'WFO'
            : workMode === 'WFH'
              ? 'WFH'
              : 'DINAS LUAR'
          : 'PULANG';

      const verificationSeal = await computeVerificationSeal(
        `${employeeCode}|${dateStr}|${effectiveGps.lat.toFixed(6)},${effectiveGps.lng.toFixed(6)}|${workModeLabel}`,
      );

      const selfie = await captureAndStampSelfie(videoRef.current, {
        dateTimeLabel: `${dateStr} ${tzAbbr}`,
        employeeName: profile?.full_name ?? user?.full_name ?? 'Karyawan',
        employeeCode,
        siteName: workLocation.name,
        lat: effectiveGps.lat,
        lng: effectiveGps.lng,
        accuracyM: effectiveGps.accuracyM,
        distanceM: distanceMeters,
        workModeLabel,
        verificationSeal,
        mirror: facingMode === 'user',
      });

      setFillLightOn(false);
      setCaptured(selfie);
      setPendingAction(mode);
    } catch (err) {
      toast.error('Gagal mengambil foto', err instanceof Error ? err.message : 'Coba ulangi.');
    } finally {
      setIsCapturing(false);
    }
  };

  const handleConfirmSubmit = async () => {
    if (!captured || !pendingAction || !effectiveGps || !user || submittingRef.current || isSubmitting) {
      return;
    }
    if (isOffline) {
      toast.error('Perangkat Offline', 'Absensi tidak dapat dikirim saat offline.');
      return;
    }
    if (Date.now() - captured.capturedAt > CAPTURE_TTL_MS) {
      toast.warning(
        'Foto selfie kedaluwarsa',
        'Batas waktu konfirmasi 60 detik telah habis. Silakan ambil foto ulang secara langsung.',
      );
      return;
    }
    if (notesRequired && notes.trim().length < 5) {
      toast.warning(
        'Catatan wajib diisi',
        'Isi catatan lokasi atau penugasan minimal 5 karakter sebelum mengirim absensi.',
      );
      return;
    }

    const selfieSha256 = captured.blob ? await computeBlobSha256Hex(captured.blob) : null;
    if (selfieSha256 && submittedSelfieHashesRef.current?.has(selfieSha256)) {
      toast.error(
        'Foto selfie sudah pernah digunakan',
        'Ambil foto selfie baru secara langsung untuk mencegah pengiriman ulang (anti-replay).',
      );
      submitIdempotencyKeyRef.current = null;
      setCaptured(null);
      setPendingAction(null);
      return;
    }

    const validation = ClockPayloadSchema.safeParse({
      lat: effectiveGps.lat,
      lng: effectiveGps.lng,
      accuracy_m: Math.round(effectiveGps.accuracyM * 100) / 100,
      photo_path: 'pending-upload',
      notes: notes.trim() || undefined,
      is_outside_radius: isOutsideRadius && !bypassGeofenceForMode,
      is_flexible_location: isFlexible,
    });

    if (!validation.success) {
      const firstIssue = validation.error.issues[0];
      toast.error('Validasi absensi gagal', firstIssue?.message ?? 'Periksa lokasi dan catatan.');
      return;
    }

    submittingRef.current = true;
    try {
      setIsSubmitting(true);
      const endpoint = pendingAction === 'in' ? '/attendances/clock-in' : '/attendances/clock-out';
      if (!submitIdempotencyKeyRef.current) {
        const suffix =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        submitIdempotencyKeyRef.current = `${pendingAction}-${user.id}-${localDate}-${suffix}`;
      }
      const idempotencyKey = submitIdempotencyKeyRef.current;

      const formData = new FormData();
      formData.append('latitude', String(effectiveGps.lat));
      formData.append('longitude', String(effectiveGps.lng));
      formData.append('accuracy_meters', String(Math.round(effectiveGps.accuracyM * 100) / 100));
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
        formData.append('selfie', captured.blob, `selfie-${pendingAction}.${captured.ext}`);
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

      if (selfieSha256 && submittedSelfieHashesRef.current) {
        submittedSelfieHashesRef.current.add(selfieSha256);
        try {
          const recent = Array.from(submittedSelfieHashesRef.current).slice(-20);
          sessionStorage.setItem('hris:submitted-selfie-hashes', JSON.stringify(recent));
        } catch {
          // Ignore storage quota errors.
        }
      }
      clearFormDraft('modal:attendance-notes');
      submitIdempotencyKeyRef.current = null;
      setCaptured(null);
      setPendingAction(null);
      setNotes('');
      void queryClient.invalidateQueries({ queryKey: ['attendances'] });
      void queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
    } catch (err) {
      const msg = getErrorMessage(err, 'Gagal mengirim data absensi.');
      if (
        err instanceof ApiClientError &&
        err.details &&
        typeof err.details === 'object' &&
        'selfie' in (err.details as Record<string, unknown>)
      ) {
        submitIdempotencyKeyRef.current = null;
        setCaptured(null);
        setPendingAction(null);
      }
      toast.error('Absensi gagal', msg);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-3.5">
      {isErrorTodayAttendance && !todayV2 && (
        <Card>
          <QueryErrorState
            title="Gagal memuat jadwal absensi hari ini"
            message={
              todayAttendanceError instanceof ApiClientError
                ? todayAttendanceError.message
                : 'Tidak dapat terhubung ke layanan absensi. Periksa koneksi internet Anda lalu coba muat ulang.'
            }
            onRetry={() => void refetchTodayAttendance()}
            isRetrying={fetchingTodayAttendance}
          />
        </Card>
      )}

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
              <button
                type="button"
                data-testid="mobile-absen-today-detail-btn"
                onClick={() => setTodayDetailOpen(true)}
                className="font-label text-label-sm text-accent shrink-0 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded px-1"
              >
                Detail
              </button>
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
                  {effectiveGpsError ? (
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
                      : effectiveGpsError
                        ? 'Menunggu Sinyal GPS'
                        : isLocating && !effectiveGps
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

              {effectiveGpsError ? (
                <p className="font-body text-body-sm text-error">{effectiveGpsError}</p>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  {distanceMeters !== null && workLocation && (
                    <Badge variant={isWithinRadius ? 'success' : isFlexible ? 'warning' : 'error'}>
                      {distanceMeters}m / {workLocation.radius_meters}m dari {workLocation.name}
                    </Badge>
                  )}
                  {effectiveGps && (
                    <span
                      className={`font-label text-label-sm tabular-nums ${
                        accuracyTooLow ? 'text-error' : 'text-on-success-bg'
                      }`}
                    >
                      Akurasi ±{Math.round(effectiveGps.accuracyM)}m
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {accuracyTooLow && effectiveGps && (
            <div className="rounded bg-error-bg border border-error/25 px-3 py-2 text-body-sm text-on-error-bg">
              Akurasi GPS saat ini ±{Math.round(effectiveGps.accuracyM)}m (melebihi batas {APP_CONSTANTS.MAX_GPS_ACCURACY_M}m). Pindah ke area terbuka lalu tekan ikon target GPS.
            </div>
          )}

          {gpsBlocked && gpsIntegrity.blockingReason && (
            <div className="rounded bg-error-bg border border-error/25 px-3 py-2 flex items-start justify-between gap-2 text-body-sm text-on-error-bg">
              <div className="flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{gpsIntegrity.blockingReason}</span>
              </div>
              <Button variant="secondary" size="sm" onClick={refreshGpsOnce}>
                Muat Ulang
              </Button>
            </div>
          )}

          {!gpsBlocked && gpsIntegrity.suspiciousMockSignals.length > 0 && (
            <div className="rounded bg-warning-bg border border-warning/30 px-3 py-2 flex items-start gap-2 text-body-sm text-on-warning-bg">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Peringatan integritas lokasi: {gpsIntegrity.suspiciousMockSignals[0]} Pastikan tidak menggunakan aplikasi mock GPS.
              </span>
            </div>
          )}

          {showMapPreview && workLocation && (
            <GeofenceMiniMap
              siteLat={Number(workLocation.latitude)}
              siteLng={Number(workLocation.longitude)}
              siteName={workLocation.name}
              radiusMeters={workLocation.radius_meters}
              userLat={effectiveGps?.lat ?? null}
              userLng={effectiveGps?.lng ?? null}
              isWithinRadius={isWithinRadius}
              heightClassName="h-56 sm:h-64 md:h-72 lg:h-80"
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
            <Button
              variant="secondary"
              fullWidth
              data-testid="mobile-absen-scroll-history-btn"
              onClick={() => {
                document
                  .getElementById('riwayat-kehadiran-harian')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            >
              Lihat Riwayat Kehadiran
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Full-screen luminous fill-light backdrop (casts real screen light onto face in dim rooms) */}
          {fillLightOn && cameraStatus === 'ready' && (
            <div
              aria-hidden="true"
              className="fixed inset-0 z-[45] bg-[#FFFDF7] pointer-events-none transition-opacity duration-200"
            />
          )}

          {/* Live Selfie Camera Frame (4:3, WebRTC only, enterprise quality + anti-spoofing HUD) */}
          <Card
            className={
              fillLightOn && cameraStatus === 'ready'
                ? 'relative z-[46] border-white bg-white shadow-[0_0_52px_16px_rgba(255,255,255,0.95)]'
                : undefined
            }
          >
            <CardContent className="p-2.5 flex flex-col gap-2">
              <div className="relative w-full aspect-[4/3] rounded overflow-hidden bg-primary">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''}`}
                />

                {/* Foreground luminous ring overlay — sits ABOVE <video> so it is never hidden behind video frames */}
                {fillLightOn && cameraStatus === 'ready' && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 z-[5] pointer-events-none rounded ring-[12px] ring-inset ring-white shadow-[inset_0_0_32px_rgba(255,255,255,0.75)]"
                  />
                )}

                {shutterFlash && (
                  <div className="absolute inset-0 bg-white/85 pointer-events-none z-20 transition-opacity" />
                )}

                {cameraStatus === 'ready' && (
                  <>
                    {/* Dynamic status-reactive face-guide oval overlay (true 3:4 ellipse) */}
                    <div className="absolute inset-0 pt-4 pb-11 flex items-center justify-center pointer-events-none">
                      <div
                        className={`h-[66%] aspect-[3/4] max-w-[58%] rounded-[50%] border-2 transition-colors duration-200 shadow-[0_0_0_9999px_rgba(15,23,42,0.34)] ${
                          virtualCamCheck.isVirtual || (frameQuality && !frameQuality.isCaptureReady)
                            ? 'border-error border-solid'
                            : frameQuality?.isCaptureReady &&
                                frameQuality.liveSignalVerified &&
                                frameQuality.faceDetected !== false
                              ? 'border-success border-solid'
                              : 'border-dashed border-on-primary/85'
                        }`}
                      />
                    </div>

                    {/* Top-left Enterprise Live & Telemetry HUD */}
                    <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5 max-w-[70%]">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/80 text-on-primary font-label text-label-sm backdrop-blur-[2px]">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            virtualCamCheck.isVirtual
                              ? 'bg-error'
                              : frameQuality?.liveSignalVerified
                                ? 'bg-success animate-pulse'
                                : 'bg-warning animate-pulse'
                          }`}
                          aria-hidden="true"
                        />
                        <span>{virtualCamCheck.isVirtual ? 'Kamera Virtual' : 'Kamera Langsung'}</span>
                      </div>

                      {!virtualCamCheck.isVirtual && frameQuality && (
                        <>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-label backdrop-blur-[2px] ${
                              frameQuality.lightingStatus === 'ok'
                                ? 'bg-success/85 text-white'
                                : frameQuality.lightingStatus === 'dark'
                                  ? 'bg-error/90 text-white'
                                  : 'bg-warning/90 text-white'
                            }`}
                          >
                            {frameQuality.lightingStatus === 'ok'
                              ? 'Cahaya Baik'
                              : frameQuality.lightingStatus === 'dark'
                                ? 'Terlalu Gelap'
                                : 'Silau'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-label backdrop-blur-[2px] ${
                              frameQuality.sharpnessStatus === 'ok'
                                ? 'bg-primary/75 text-on-primary'
                                : 'bg-error/90 text-white'
                            }`}
                          >
                            {frameQuality.sharpnessStatus === 'ok' ? 'Tajam' : 'Buram'}
                          </span>
                        </>
                      )}
                    </div>

                    {/* Top-right Enterprise Camera Controls (Screen Fill-Light & Switch Camera) */}
                    <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 z-10">
                      <button
                        type="button"
                        onClick={() => setFillLightOn((prev) => !prev)}
                        aria-label={fillLightOn ? 'Matikan lampu layar' : 'Aktifkan lampu layar'}
                        aria-pressed={fillLightOn}
                        title={fillLightOn ? 'Matikan Lampu Layar' : 'Lampu Layar (bantu pencahayaan)'}
                        className={`p-2 rounded-full border transition-colors backdrop-blur-[2px] ${
                          fillLightOn
                            ? 'bg-white text-primary border-white shadow'
                            : 'bg-primary/75 text-on-primary border-white/20 hover:bg-primary/90'
                        }`}
                      >
                        <Sun className="w-4 h-4" aria-hidden="true" />
                      </button>

                      {hasMultipleCameras && (
                        <button
                          type="button"
                          onClick={() =>
                            setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'))
                          }
                          aria-label="Ganti kamera depan atau belakang"
                          title="Ganti Kamera"
                          className="p-2 rounded-full bg-primary/75 text-on-primary border border-white/20 hover:bg-primary/90 transition-colors backdrop-blur-[2px]"
                        >
                          <SwitchCamera className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {/* Live coaching prompt above watermark strip */}
                    {(virtualCamCheck.isVirtual || frameQuality) && (
                      <div className="absolute inset-x-3 bottom-9 flex justify-center pointer-events-none">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-label text-center shadow-sm backdrop-blur-[2px] ${
                            virtualCamCheck.isVirtual || (frameQuality && !frameQuality.isCaptureReady)
                              ? 'bg-error/90 text-white'
                              : 'bg-primary/80 text-on-primary'
                          }`}
                        >
                          {virtualCamCheck.isVirtual
                            ? `Kamera virtual (${virtualCamCheck.deviceLabel}) tidak diizinkan`
                            : frameQuality?.coachingMessage}
                        </span>
                      </div>
                    )}

                    {/* Bottom watermark preview strip */}
                    <div className="absolute inset-x-0 bottom-0 bg-primary/85 text-on-primary px-3 py-1.5 flex items-center justify-between gap-2">
                      <span className="font-mono text-mono-sm tabular-nums truncate">
                        {formatClockFull(currentServerDateObj, timeZone).slice(0, 5)} {tzAbbr} •{' '}
                        {effectiveGps ? `${effectiveGps.lat.toFixed(5)}, ${effectiveGps.lng.toFixed(5)}` : 'Menunggu GPS...'}
                      </span>
                      {virtualCamCheck.isVirtual ? (
                        <ShieldAlert className="w-3.5 h-3.5 text-error shrink-0" aria-hidden="true" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5 text-success shrink-0" aria-hidden="true" />
                      )}
                    </div>
                  </>
                )}

                {cameraStatus === 'initializing' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-on-primary/85 p-4 text-center">
                    <div className="w-7 h-7 rounded-full border-2 border-on-primary border-t-transparent animate-spin" />
                    <span className="font-label text-label-md">Menghubungkan kamera depan...</span>
                  </div>
                )}

                {cameraStatus === 'paused' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-on-primary p-5 text-center bg-primary/95">
                    <Camera className="w-8 h-8 text-on-primary/80" aria-hidden="true" />
                    <p className="font-body text-body-sm text-on-primary/90 max-w-xs">
                      {cameraRequested
                        ? 'Kamera dimatikan sementara karena halaman tidak sedang fokus.'
                        : 'Kamera belum aktif. Tekan tombol di bawah saat Anda siap mengambil selfie absensi.'}
                    </p>
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={
                        cameraRequested ? (
                          <RefreshCw className="w-3.5 h-3.5" />
                        ) : (
                          <Camera className="w-3.5 h-3.5" />
                        )
                      }
                      onClick={() => {
                        if (!cameraRequested) {
                          setCameraRequested(true);
                        } else {
                          void startCamera();
                        }
                      }}
                    >
                      {cameraRequested ? 'Aktifkan Kamera' : 'Buka Kamera'}
                    </Button>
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
              {fillLightOn && cameraStatus === 'ready' && (
                <p className="font-body text-body-sm text-on-surface-muted text-center">
                  Lampu layar aktif — naikkan kecerahan layar perangkat untuk pencahayaan wajah maksimal.
                </p>
              )}
            </CardContent>
          </Card>

          {nextMode === 'in' && (
            <Card>
              <CardContent className="p-3.5 flex flex-col gap-3">
                <div className="flex flex-col gap-2">
                  <span className="font-label text-label-md text-on-surface">Mode Kerja</span>
                  {availableWorkModes.length > 1 ? (
                    <div
                      className={`grid gap-2 ${
                        availableWorkModes.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
                      }`}
                    >
                      {availableWorkModes.map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          data-testid={`mobile-absen-workmode-${mode.toLowerCase()}`}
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
                  ) : (
                    <div className="px-3 py-2 rounded border border-border bg-surface-muted text-label-sm font-label text-on-surface">
                      WFO (Kantor / Site) — WFH &amp; Dinas Luar tidak diaktifkan untuk Satker ini
                    </div>
                  )}
                  <p className="font-body text-body-sm text-outline">
                    {workMode === 'WFO'
                      ? 'WFO mewajibkan posisi berada di dalam radius geofence site.'
                      : workMode === 'BUSINESS_TRIP'
                        ? 'Mode Dinas Luar mengizinkan absen di luar radius geofence (wajib catatan min. 5 karakter & otomatis ditandai untuk tinjauan HRD).'
                        : 'Mode WFH mengizinkan absen di luar radius geofence (wajib catatan min. 5 karakter saat absen masuk).'}
                  </p>
                  {wfhBlockedByDay && (
                    <p className="rounded border border-info/30 bg-info-bg px-2.5 py-1.5 font-body text-[12px] text-on-info-bg">
                      WFH tidak tersedia hari ini
                      {wfhAllowedDaysLabel ? ` (khusus hari: ${wfhAllowedDaysLabel})` : ''}.
                    </p>
                  )}
                </div>

                {todayV2 && !todayV2.is_shift_locked && todayV2.available_shifts.length > 0 && (
                  <Select
                    label="Pilih Shift"
                    data-testid="mobile-absen-shift-select"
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
          {(notesRequired || isFlexible || bypassGeofenceForMode) && (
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
                  maxLength={255}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  error={
                    notesRequired && notes.trim().length < 5
                      ? 'Catatan lokasi/penugasan wajib diisi minimal 5 karakter sebelum absen.'
                      : undefined
                  }
                  placeholder={
                    notesRequired
                      ? bypassGeofenceForMode
                        ? 'Jelaskan lokasi kerja WFH / tujuan Dinas Luar Anda...'
                        : 'Jelaskan lokasi tugas Anda karena absen di luar radius site...'
                      : 'Contoh: Tugas pengawalan area parkir / lokasi WFH...'
                  }
                  hint={
                    notesRequired
                      ? 'Maksimal 255 karakter. Wajib untuk audit absensi di luar radius geofence.'
                      : 'Maksimal 255 karakter.'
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

          {/* Primary CTA (<= 2 taps: Capture -> Confirm). When unavailable, looks disabled but stays clickable to explain via modal. */}
          <div className={fillLightOn && cameraStatus === 'ready' ? 'relative z-[46]' : undefined}>
            {loadingTodayAttendance ? (
              <Button variant="secondary" size="lg" fullWidth loading disabled>
                Memeriksa jadwal absensi...
              </Button>
            ) : nextMode && canAttemptClock ? (
              <Button
                variant={nextMode === 'in' ? 'primary' : 'dark'}
                size="lg"
                fullWidth
                data-testid="mobile-absen-capture-btn"
                loading={isCapturing}
                leftIcon={<Camera className="w-5 h-5" />}
                onClick={() => void handleCaptureForAction(nextMode)}
              >
                {nextMode === 'in' ? 'Absen Masuk Sekarang' : 'Absen Pulang Sekarang'}
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                data-testid="mobile-absen-capture-btn"
                aria-disabled="true"
                leftIcon={
                  nextMode ? (
                    <Camera className="w-5 h-5 opacity-70" />
                  ) : (
                    <Clock className="w-5 h-5 opacity-70" />
                  )
                }
                className="opacity-65 cursor-not-allowed bg-surface-muted text-on-surface-muted border-border hover:bg-surface-muted active:bg-surface-muted"
                onClick={() => setUnavailableModalOpen(true)}
              >
                {clockUnavailableReason?.buttonLabel ?? 'Absen Belum Tersedia'}
              </Button>
            )}
          </div>
        </>
      )}

      {/* Riwayat Kehadiran Harian di bagian bawah halaman Absen */}
      <DailyAttendanceLogSection timeZone={timeZone} tzAbbr={tzAbbr} />

      {/* Detail modal for today's attendance summary button */}
      <AttendanceDetailModal
        record={todayDetailOpen ? todayAttendance : null}
        timeZone={timeZone}
        tzAbbr={tzAbbr}
        onClose={() => setTodayDetailOpen(false)}
      />

      {/* Unavailable Clock-In/Out Info Modal */}
      <Modal
        open={unavailableModalOpen && Boolean(clockUnavailableReason)}
        onClose={() => setUnavailableModalOpen(false)}
        title={clockUnavailableReason?.title ?? 'Absen Belum Tersedia'}
        size="sm"
        footer={
          <>
            {clockUnavailableReason?.canRefetch && (
              <Button
                variant="secondary"
                loading={fetchingTodayAttendance}
                leftIcon={<RefreshCw className="w-4 h-4" />}
                onClick={() => {
                  void refetchTodayAttendance();
                }}
              >
                Muat Ulang Jadwal
              </Button>
            )}
            <Button variant="primary" onClick={() => setUnavailableModalOpen(false)}>
              Mengerti
            </Button>
          </>
        }
      >
        {clockUnavailableReason && (
          <div className="flex flex-col gap-3" data-testid="mobile-absen-unavailable-modal">
            <div className="rounded-md border border-warning/35 bg-warning-bg px-3.5 py-3 flex items-start gap-2.5 text-on-warning-bg">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="font-body text-body-sm leading-relaxed">
                {clockUnavailableReason.description}
              </p>
            </div>

            {clockUnavailableReason.showScheduleInfo && (
              <div className="rounded-md border border-border bg-surface px-3.5 py-2.5 flex flex-col gap-1.5 text-body-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-outline">Jam Server Saat Ini</span>
                  <span className="font-mono text-on-surface-card tabular-nums">
                    {formatClockFull(currentServerDateObj, timeZone)} {tzAbbr}
                  </span>
                </div>
                {todayShift && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-outline">Shift Aktif</span>
                    <span className="font-label text-on-surface-card text-right">
                      {todayShift.name} ({todayShift.timeRange})
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Confirmation Preview Modal (Step 2 of <= 3-tap flow) */}
      <Modal
        open={Boolean(captured && pendingAction)}
        onClose={() => {
          if (!isSubmitting) {
            submitIdempotencyKeyRef.current = null;
            setCaptured(null);
            setPendingAction(null);
          }
        }}
        title={pendingAction === 'in' ? 'Konfirmasi Absen Masuk' : 'Konfirmasi Absen Pulang'}
        description="Periksa hasil foto selfie dan watermark sebelum dikirim."
        size="sm"
        closeOnBackdrop={!isSubmitting}
        closeOnEscape={!isSubmitting}
        preventClose={isSubmitting}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={isSubmitting}
              onClick={() => {
                submitIdempotencyKeyRef.current = null;
                setCaptured(null);
                setPendingAction(null);
              }}
            >
              Foto Ulang
            </Button>
            <Button
              variant="primary"
              data-testid="mobile-absen-confirm-btn"
              loading={isSubmitting}
              disabled={captureExpired || isOffline}
              onClick={() => void handleConfirmSubmit()}
            >
              {captureExpired ? 'Foto Kedaluwarsa' : 'Kirim Absensi'}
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
            {captureExpired && (
              <div className="rounded bg-error-bg border border-error/25 px-3 py-2 text-body-sm text-on-error-bg">
                Masa berlaku foto (60 detik) telah habis demi mencegah replay absensi. Klik <strong>Foto Ulang</strong> untuk mengambil selfie baru.
              </div>
            )}
            <div className="rounded bg-surface-muted px-3 py-2 flex flex-col gap-1 text-body-sm text-on-surface-muted">
              <div className="flex items-center justify-between tabular-nums">
                <span>Masa berlaku tangkapan</span>
                <span
                  className={`font-mono text-mono-sm ${
                    captureRemainingSec <= 15 ? 'text-error font-semibold' : 'text-on-surface'
                  }`}
                >
                  {captureExpired ? 'Kedaluwarsa' : `${captureRemainingSec} detik`}
                </span>
              </div>
              {captured.verificationSeal && (
                <div className="flex items-center justify-between tabular-nums">
                  <span>Kode segel foto</span>
                  <span className="font-mono text-mono-sm text-on-surface">
                    #{captured.verificationSeal}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between tabular-nums">
                <span>Ukuran kompresi ({captured.ext.toUpperCase()})</span>
                <span className="font-mono text-mono-sm text-on-surface">
                  {Math.round(captured.sizeBytes / 1024)} KB / 120 KB
                </span>
              </div>
              {pendingAction === 'in' && (
                <div className="flex items-center justify-between">
                  <span>Mode Kerja</span>
                  <span className="font-label text-on-surface">
                    {workMode === 'WFO' ? 'WFO' : workMode === 'WFH' ? 'WFH' : 'Dinas Luar'}
                  </span>
                </div>
              )}
              {pendingAction === 'in' && selectedShiftId && todayV2?.available_shifts?.length ? (
                <div className="flex items-center justify-between">
                  <span>Shift</span>
                  <span className="font-label text-on-surface">
                    {todayV2.available_shifts.find((s) => s.id === selectedShiftId)?.name ?? 'Aktif'}
                  </span>
                </div>
              ) : null}
            </div>
            <p className="font-body text-body-sm text-outline">
              Data absensi tidak dapat diubah sendiri setelah dikirim. Untuk koreksi, hubungi Admin HRD.
            </p>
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
