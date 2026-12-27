import { haversineMeters } from '@hris/shared';

export const GPS_STALE_MS = 45_000;
export const CAPTURE_TTL_MS = 60_000;
export const MAX_TELEPORT_SPEED_MPS = 120; // ~432 km/h (impossible ground movement between fixes)
export const MIN_TELEPORT_JUMP_M = 300;
export const CLOCK_JUMP_THRESHOLD_MS = 60_000;

export interface GpsSample {
  lat: number;
  lng: number;
  accuracyM: number;
  altitude?: number | null;
  speed?: number | null;
  heading?: number | null;
  /** Device geolocation reading timestamp (epoch ms) */
  timestamp: number;
  /** Monotonic/arrival timestamp when callback fired */
  receivedAt: number;
}

export interface GpsIntegrityResult {
  isStale: boolean;
  isNullIsland: boolean;
  teleportDetected: boolean;
  teleportSpeedKmh: number | null;
  suspiciousMockSignals: string[];
  riskLevel: 'safe' | 'warning' | 'blocked';
  blockingReason: string | null;
}

/**
 * Known desktop/mobile virtual camera drivers commonly abused to inject
 * pre-recorded videos or static photos into WebRTC attendance streams.
 * Note: intentionally excludes browser automated test devices (`fake_device`).
 */
const VIRTUAL_CAMERA_PATTERNS: ReadonlyArray<RegExp> = [
  /\bobs\b/i,
  /obs[-_\s]?virtual/i,
  /virtual\s*cam/i,
  /virtual\s*camera/i,
  /manycam/i,
  /snap\s*camera/i,
  /droidcam/i,
  /iriun/i,
  /epoccam/i,
  /splitcam/i,
  /xsplit/i,
  /youcam/i,
  /e2esoft/i,
  /\bvcam\b/i,
  /camo\s*(studio|camera)/i,
  /ndi\s*video/i,
  /prism\s*live/i,
  /camtwist/i,
  /altercam/i,
  /fakecam/i,
  /webcamoid/i,
  /v4l2loopback/i,
];

export interface VirtualCameraCheck {
  isVirtual: boolean;
  deviceLabel: string;
  matchedPattern: string | null;
}

export function detectVirtualCamera(trackLabel: string | null | undefined): VirtualCameraCheck {
  const label = (trackLabel ?? '').trim();
  if (!label) {
    return { isVirtual: false, deviceLabel: '', matchedPattern: null };
  }
  for (const pattern of VIRTUAL_CAMERA_PATTERNS) {
    if (pattern.test(label)) {
      return {
        isVirtual: true,
        deviceLabel: label,
        matchedPattern: pattern.source,
      };
    }
  }
  return { isVirtual: false, deviceLabel: label, matchedPattern: null };
}

export function isNullIslandCoord(lat: number, lng: number): boolean {
  return Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001;
}

/**
 * Evaluates a rolling GPS sample history for common spoofing/integrity anomalies:
 * - Null Island (0, 0) coordinates
 * - Stale readings (> 45s old)
 * - Impossible travel / teleport jumps (> 300m at > 120 m/s)
 * - Suspicious static/mock precision patterns (advisory warning)
 */
export function analyzeGpsIntegrity(
  samples: readonly GpsSample[],
  nowMs: number = Date.now(),
): GpsIntegrityResult {
  if (samples.length === 0) {
    return {
      isStale: false,
      isNullIsland: false,
      teleportDetected: false,
      teleportSpeedKmh: null,
      suspiciousMockSignals: [],
      riskLevel: 'safe',
      blockingReason: null,
    };
  }

  const latest = samples[samples.length - 1]!;
  const isNullIsland = isNullIslandCoord(latest.lat, latest.lng);
  const ageMs = Math.max(0, nowMs - latest.receivedAt);
  const isStale = ageMs > GPS_STALE_MS;

  let teleportDetected = false;
  let teleportSpeedKmh: number | null = null;
  const suspiciousMockSignals: string[] = [];

  if (samples.length >= 2) {
    const prev = samples[samples.length - 2]!;
    const distM = haversineMeters(
      { lat: prev.lat, lng: prev.lng },
      { lat: latest.lat, lng: latest.lng },
    );
    const deltaSec = Math.max(0.25, (latest.receivedAt - prev.receivedAt) / 1000);
    const speedMps = distM / deltaSec;

    if (distM >= MIN_TELEPORT_JUMP_M && speedMps > MAX_TELEPORT_SPEED_MPS && deltaSec <= 20) {
      teleportDetected = true;
      teleportSpeedKmh = Math.round(speedMps * 3.6);
      suspiciousMockSignals.push(
        `Perpindahan lokasi terlalu cepat (${Math.round(distM)}m dalam ${deltaSec.toFixed(1)} dtk).`,
      );
    }
  }

  // Advisory mock-location heuristic: exact zero accuracy or identical 6-decimal
  // high-precision readings with missing motion/altitude sensors across >= 3 fixes.
  if (latest.accuracyM === 0) {
    suspiciousMockSignals.push('Akurasi GPS tepat 0m (pola koordinat simulasi).');
  } else if (samples.length >= 3) {
    const tail = samples.slice(-3);
    const allIdentical = tail.every(
      (s) =>
        s.lat === latest.lat &&
        s.lng === latest.lng &&
        s.accuracyM <= 1.5 &&
        s.altitude == null &&
        s.speed == null &&
        s.heading == null,
    );
    if (allIdentical) {
      suspiciousMockSignals.push('Koordinat GPS statis identik tanpa variasi sensor alami.');
    }
  }

  if (isNullIsland) {
    return {
      isStale,
      isNullIsland: true,
      teleportDetected,
      teleportSpeedKmh,
      suspiciousMockSignals,
      riskLevel: 'blocked',
      blockingReason: 'Koordinat GPS tidak valid (0, 0). Muat ulang lokasi perangkat Anda.',
    };
  }

  if (teleportDetected) {
    return {
      isStale,
      isNullIsland: false,
      teleportDetected: true,
      teleportSpeedKmh,
      suspiciousMockSignals,
      riskLevel: 'blocked',
      blockingReason:
        'Terdeteksi lompatan lokasi tidak wajar (indikasi mock/fake GPS). Matikan aplikasi lokasi palsu lalu muat ulang GPS.',
    };
  }

  if (isStale) {
    return {
      isStale: true,
      isNullIsland: false,
      teleportDetected: false,
      teleportSpeedKmh: null,
      suspiciousMockSignals,
      riskLevel: 'warning',
      blockingReason: 'Koordinat GPS sudah lebih dari 45 detik. Tekan muat ulang GPS sebelum absen.',
    };
  }

  return {
    isStale: false,
    isNullIsland: false,
    teleportDetected: false,
    teleportSpeedKmh: null,
    suspiciousMockSignals,
    riskLevel: suspiciousMockSignals.length > 0 ? 'warning' : 'safe',
    blockingReason: null,
  };
}

export type LightingStatus = 'dark' | 'ok' | 'bright';
export type SharpnessStatus = 'blurry' | 'ok';

export interface FrameQualityMetrics {
  /** Mean luminance of central face oval ROI (0..255) */
  brightness: number;
  lightingStatus: LightingStatus;
  /** Mean edge gradient / sharpness score in ROI */
  sharpness: number;
  sharpnessStatus: SharpnessStatus;
  /** Mean frame-to-frame luminance delta (0..255); null on first frame */
  motionDelta: number | null;
  /** True once at least one frame transition shows natural live sensor variation */
  liveSignalVerified: boolean;
  /** Optional native FaceDetector result (null if API unsupported) */
  faceDetected: boolean | null;
  /** Whether frame quality is acceptable for attendance capture */
  isCaptureReady: boolean;
  coachingMessage: string;
}

export const DARK_BRIGHTNESS_THRESHOLD = 30;
export const BRIGHT_BRIGHTNESS_THRESHOLD = 238;
/** Hard block threshold for completely occluded / uniform flat frames (no edges at all). */
export const BLUR_SHARPNESS_THRESHOLD = 1.2;
/** Advisory soft-focus threshold (warns user without false-blocking budget fixed-focus front cameras). */
export const SOFT_SHARPNESS_THRESHOLD = 3.2;
export const LIVE_MOTION_EPSILON = 0.25;

/**
 * Computes brightness, sharpness (Sobel/gradient energy), and frame-to-frame
 * luma motion delta from an RGBA pixel buffer of the central face ROI.
 * Pure function so it can run on OffscreenCanvas / HTMLCanvasElement and be unit-tested.
 */
export function evaluateRoiPixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  prevLuma: Float32Array | null,
  previouslyVerifiedLive: boolean,
  faceDetected: boolean | null = null,
): { metrics: FrameQualityMetrics; luma: Float32Array } {
  const pixelCount = width * height;
  const luma = new Float32Array(pixelCount);

  let sumLuma = 0;
  for (let i = 0; i < pixelCount; i++) {
    const offset = i * 4;
    const y = 0.299 * rgba[offset]! + 0.587 * rgba[offset + 1]! + 0.114 * rgba[offset + 2]!;
    luma[i] = y;
    sumLuma += y;
  }

  const brightness = pixelCount > 0 ? sumLuma / pixelCount : 0;

  // Mean adjacent gradient magnitude (lightweight sharpness / covered-lens detector)
  let gradSum = 0;
  let gradCount = 0;
  for (let y = 0; y < height - 1; y++) {
    const row = y * width;
    for (let x = 0; x < width - 1; x++) {
      const idx = row + x;
      const center = luma[idx]!;
      const gx = Math.abs(luma[idx + 1]! - center);
      const gy = Math.abs(luma[idx + width]! - center);
      gradSum += (gx + gy) * 0.5;
      gradCount += 1;
    }
  }
  const sharpness = gradCount > 0 ? gradSum / gradCount : 0;

  let motionDelta: number | null = null;
  if (prevLuma && prevLuma.length === pixelCount) {
    let diffSum = 0;
    for (let i = 0; i < pixelCount; i++) {
      diffSum += Math.abs(luma[i]! - prevLuma[i]!);
    }
    motionDelta = pixelCount > 0 ? diffSum / pixelCount : 0;
  }

  const lightingStatus: LightingStatus =
    brightness < DARK_BRIGHTNESS_THRESHOLD
      ? 'dark'
      : brightness > BRIGHT_BRIGHTNESS_THRESHOLD
        ? 'bright'
        : 'ok';

  const sharpnessStatus: SharpnessStatus =
    sharpness < BLUR_SHARPNESS_THRESHOLD ? 'blurry' : 'ok';

  const liveSignalVerified =
    previouslyVerifiedLive || (motionDelta !== null && motionDelta >= LIVE_MOTION_EPSILON);

  let coachingMessage = 'Wajah & kualitas kamera siap. Tekan tombol absen.';
  let isCaptureReady = true;

  if (lightingStatus === 'dark') {
    isCaptureReady = false;
    coachingMessage = 'Terlalu gelap / lensa tertutup — aktifkan Lampu Layar atau cari cahaya.';
  } else if (sharpnessStatus === 'blurry') {
    isCaptureReady = false;
    coachingMessage = 'Lensa tampak tertutup atau gambar polos. Bersihkan lensa & posisikan wajah.';
  } else if (sharpness < SOFT_SHARPNESS_THRESHOLD) {
    coachingMessage = 'Fokus agak lembut — tahan perangkat stabil agar wajah terlihat jelas.';
  } else if (lightingStatus === 'bright') {
    coachingMessage = 'Cahaya terlalu silau. Hindari latar lampu/matahari langsung.';
  } else if (faceDetected === false) {
    coachingMessage = 'Posisikan wajah penuh di dalam bingkai oval.';
  } else if (!liveSignalVerified) {
    coachingMessage = 'Memverifikasi kamera langsung — gerakkan kepala sedikit.';
  }

  return {
    luma,
    metrics: {
      brightness: Math.round(brightness),
      lightingStatus,
      sharpness: Number(sharpness.toFixed(1)),
      sharpnessStatus,
      motionDelta: motionDelta !== null ? Number(motionDelta.toFixed(2)) : null,
      liveSignalVerified,
      faceDetected,
      isCaptureReady,
      coachingMessage,
    },
  };
}

/**
 * Generates a short deterministic SHA-256 verification seal (8 hex chars)
 * stamped on the attendance selfie for visual integrity auditing.
 */
export async function computeVerificationSeal(payload: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const data = new TextEncoder().encode(payload);
      const digest = await crypto.subtle.digest('SHA-256', data);
      const bytes = new Uint8Array(digest);
      return Array.from(bytes.slice(0, 4))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
    } catch {
      // Fall back to lightweight FNV-1a hash in non-secure test contexts.
    }
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').toUpperCase();
}

/**
 * Computes full 64-char SHA-256 hex digest of a captured selfie Blob so the
 * client can prevent accidental duplicate/replayed photo uploads in-session
 * (mirroring backend Wave 6A SHA-256 anti-replay check).
 */
export async function computeBlobSha256Hex(blob: Blob): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }
  try {
    const buffer = await blob.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}
