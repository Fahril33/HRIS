import { describe, expect, it } from 'vitest';
import {
  GPS_STALE_MS,
  analyzeGpsIntegrity,
  computeVerificationSeal,
  detectVirtualCamera,
  evaluateRoiPixels,
  type GpsSample,
} from '@/features/mobile/attendanceSecurity';

function makeRgbaFrame(
  width: number,
  height: number,
  pixelFn: (x: number, y: number) => [number, number, number],
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixelFn(x, y);
      const idx = (y * width + x) * 4;
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

describe('attendanceSecurity', () => {
  describe('detectVirtualCamera', () => {
    it('flags common virtual camera drivers', () => {
      for (const label of [
        'OBS Virtual Camera',
        'ManyCam Virtual Webcam',
        'DroidCam Source 3',
        'Iriun Webcam',
        'Snap Camera',
        'Camo Studio Camera',
        'v4l2loopback',
      ]) {
        const res = detectVirtualCamera(label);
        expect(res.isVirtual, `expected virtual for ${label}`).toBe(true);
      }
    });

    it('allows genuine physical cameras and automated browser test devices', () => {
      for (const label of [
        'FaceTime HD Camera (Built-in)',
        'Front Camera',
        'camera2 1, facing front',
        'fake_device_0',
        '',
      ]) {
        const res = detectVirtualCamera(label);
        expect(res.isVirtual, `expected physical/allowed for ${label}`).toBe(false);
      }
    });
  });

  describe('analyzeGpsIntegrity', () => {
    it('blocks Null Island (0, 0) coordinates', () => {
      const now = 1_700_000_000_000;
      const res = analyzeGpsIntegrity(
        [{ lat: 0, lng: 0, accuracyM: 12, timestamp: now, receivedAt: now }],
        now,
      );
      expect(res.isNullIsland).toBe(true);
      expect(res.riskLevel).toBe('blocked');
    });

    it('flags stale GPS readings older than GPS_STALE_MS', () => {
      const base = 1_700_000_000_000;
      const res = analyzeGpsIntegrity(
        [{ lat: -0.8917, lng: 119.8707, accuracyM: 15, timestamp: base, receivedAt: base }],
        base + GPS_STALE_MS + 5_000,
      );
      expect(res.isStale).toBe(true);
      expect(res.riskLevel).toBe('warning');
      expect(res.blockingReason).toContain('45 detik');
    });

    it('blocks impossible travel / teleport jumps indicative of fake GPS', () => {
      const base = 1_700_000_000_000;
      const samples: GpsSample[] = [
        { lat: -0.8917, lng: 119.8707, accuracyM: 12, timestamp: base, receivedAt: base },
        // ~2.2 km jump in 2 seconds (~1100 m/s)
        { lat: -0.9117, lng: 119.8707, accuracyM: 10, timestamp: base + 2000, receivedAt: base + 2000 },
      ];
      const res = analyzeGpsIntegrity(samples, base + 2500);
      expect(res.teleportDetected).toBe(true);
      expect(res.riskLevel).toBe('blocked');
      expect(res.teleportSpeedKmh).toBeGreaterThan(1000);
    });

    it('marks normal slight walking GPS jitter as safe', () => {
      const base = 1_700_000_000_000;
      const samples: GpsSample[] = [
        { lat: -0.89170, lng: 119.87070, accuracyM: 14, altitude: 32, timestamp: base, receivedAt: base },
        { lat: -0.89173, lng: 119.87072, accuracyM: 12, altitude: 32, timestamp: base + 3000, receivedAt: base + 3000 },
      ];
      const res = analyzeGpsIntegrity(samples, base + 4000);
      expect(res.riskLevel).toBe('safe');
      expect(res.teleportDetected).toBe(false);
      expect(res.suspiciousMockSignals).toHaveLength(0);
    });

    it('warns on suspicious static mock precision (3 identical high-precision samples without sensor telemetry)', () => {
      const base = 1_700_000_000_000;
      const samples: GpsSample[] = [0, 1, 2].map((i) => ({
        lat: -0.891700,
        lng: 119.870700,
        accuracyM: 1,
        altitude: null,
        speed: null,
        heading: null,
        timestamp: base + i * 2000,
        receivedAt: base + i * 2000,
      }));
      const res = analyzeGpsIntegrity(samples, base + 5000);
      expect(res.riskLevel).toBe('warning');
      expect(res.suspiciousMockSignals.length).toBeGreaterThan(0);
    });
  });

  describe('evaluateRoiPixels', () => {
    it('blocks pitch-dark / covered camera frames', () => {
      const dark = makeRgbaFrame(32, 24, () => [8, 8, 8]);
      const { metrics } = evaluateRoiPixels(dark, 32, 24, null, false);
      expect(metrics.lightingStatus).toBe('dark');
      expect(metrics.isCaptureReady).toBe(false);
    });

    it('blocks uniform blurry / flat frames', () => {
      const flat = makeRgbaFrame(32, 24, () => [128, 128, 128]);
      const { metrics } = evaluateRoiPixels(flat, 32, 24, null, false);
      expect(metrics.lightingStatus).toBe('ok');
      expect(metrics.sharpnessStatus).toBe('blurry');
      expect(metrics.isCaptureReady).toBe(false);
    });

    it('approves well-lit sharp frames and verifies live motion across transitions', () => {
      const frame1 = makeRgbaFrame(32, 24, (x, y) =>
        (x + y) % 2 === 0 ? [160, 145, 135] : [100, 95, 90],
      );
      const frame2 = makeRgbaFrame(32, 24, (x, y) =>
        (x + y) % 2 === 0 ? [168, 152, 142] : [106, 99, 94],
      );

      const first = evaluateRoiPixels(frame1, 32, 24, null, false);
      expect(first.metrics.isCaptureReady).toBe(true);
      expect(first.metrics.liveSignalVerified).toBe(false);

      const second = evaluateRoiPixels(frame2, 32, 24, first.luma, first.metrics.liveSignalVerified);
      expect(second.metrics.isCaptureReady).toBe(true);
      expect(second.metrics.lightingStatus).toBe('ok');
      expect(second.metrics.sharpnessStatus).toBe('ok');
      expect(second.metrics.liveSignalVerified).toBe(true);
    });
  });

  describe('computeVerificationSeal', () => {
    it('returns deterministic 8-char uppercase hex seal', async () => {
      const sealA = await computeVerificationSeal('EMP-001|27/12/2026 08:00|-0.891700,119.870700|WFO');
      const sealB = await computeVerificationSeal('EMP-001|27/12/2026 08:00|-0.891700,119.870700|WFO');
      const sealC = await computeVerificationSeal('EMP-001|27/12/2026 08:01|-0.891700,119.870700|WFO');
      expect(sealA).toMatch(/^[0-9A-F]{8}$/);
      expect(sealA).toBe(sealB);
      expect(sealA).not.toBe(sealC);
    });
  });
});
