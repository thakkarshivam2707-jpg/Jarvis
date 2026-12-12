import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_GESTURE_CONFIG,
  DEFAULT_VISION_CALIBRATION,
  HandLandmark,
  TrackedHand,
  canonicalIpcJson,
} from '../packages/shared-contracts/src/index';
import { JarvisHostEngine } from '../server/hostEngine';
import { LocalGestureEngine } from '../src/gesture/gestureEngine';
import {
  computeMedianNumber,
  evaluateLiveCalibrationFrame,
  inspectHandForCalibration,
} from '../src/vision/calibrationCollector';
import { computeHandOrientation, mapCameraToDesktopNormalized } from '../src/vision/handGeometry';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-p14-'));
  tempDirs.push(dir);
  return dir;
}

function makeOpenHand(span = 0.2, jitter = 0, wristShift = 0): HandLandmark[] {
  const wx = 0.5 + wristShift;
  const wy = 0.8;
  const pts: HandLandmark[] = Array.from({ length: 21 }, () => ({
    x: wx,
    y: wy,
    z: -2.38e-7,
  }));
  pts[0] = { x: wx, y: wy, z: -2.38e-7 };
  pts[4] = { x: wx - 0.19, y: wy - 0.24, z: 1e-5 };
  pts[5] = { x: wx - 0.05, y: wy - span * 0.9, z: -0.0 };
  pts[8] = { x: wx - 0.06, y: wy - 0.44, z: 0.00001 };
  pts[9] = { x: wx, y: wy - span + jitter, z: 0 };
  pts[12] = { x: wx, y: wy - 0.46, z: 0 };
  pts[13] = { x: wx + 0.05, y: wy - span * 0.9, z: 0 };
  pts[16] = { x: wx + 0.06, y: wy - 0.43, z: 0 };
  pts[17] = { x: wx + 0.1, y: wy - span * 0.75, z: 0 };
  pts[20] = { x: wx + 0.12, y: wy - 0.36, z: 0 };
  return pts;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Phase 14 — HMAC Canonicalization, 30-Frame Guided Calibration & Global Control', () => {
  it('canonicalizes scientific-notation and tiny MediaPipe floats deterministically across TS and Python', async () => {
    const canonical = canonicalIpcJson({
      b: 1e-5,
      a: -2.38e-7,
      z: -0,
      ts: 1765350000123,
    });
    expect(canonical).toBe('{"a":0,"b":0.00001,"ts":1765350000123,"z":0}');

    const dir = createTempDir();
    const host = new JarvisHostEngine(dir);
    try {
      await host.startSidecar();
      // Pass frames containing raw scientific-notation z floats and nested values
      const res = await host.evaluateGestureFrame([makeOpenHand(0.2)], 120);
      expect(res.detectedGesture).toBe('OPEN_PALM');
      expect(host.getStatus().sidecar.hmacVerificationOk).toBe(true);
      expect(host.getStatus().sidecar.lastHmacError).toBeNull();
      expect(host.getStatus().sidecar.hmacFailureStage).toBeNull();
    } finally {
      host.stopSidecar();
    }
  });

  it('persists HMAC keyring on disk, rotates keys deliberately, and never leaks secrets in audit logs', async () => {
    const dir = createTempDir();
    const host = new JarvisHostEngine(dir);
    try {
      await host.startSidecar();
      const initialKeyId = host.getStatus().sidecar.hmacKeyId;
      expect(initialKeyId).toBeTruthy();

      const keyringPath = path.join(dir, 'ipc-keyring.json');
      expect(fs.existsSync(keyringPath)).toBe(true);
      const keyringRaw = JSON.parse(fs.readFileSync(keyringPath, 'utf8')) as {
        keyId: string;
        secretHex: string;
      };
      expect(keyringRaw.keyId).toBe(initialKeyId);

      const rotated = await host.rotateIpcKey();
      expect(rotated.authenticated).toBe(true);
      expect(rotated.keyId).not.toBe(initialKeyId);
      const rotatedRaw = JSON.parse(fs.readFileSync(keyringPath, 'utf8')) as {
        keyId: string;
        secretHex: string;
        previousKeyId: string | null;
      };
      expect(rotatedRaw.previousKeyId).toBe(initialKeyId);

      // Verify neither initial nor rotated secret appears anywhere in persisted audit logs
      const logs = host.queryAudit();
      const serializedLogs = JSON.stringify(logs);
      expect(serializedLogs).not.toContain(keyringRaw.secretHex);
      expect(serializedLogs).not.toContain(rotatedRaw.secretHex);
    } finally {
      host.stopSidecar();
    }
  });

  it('requires >=30 valid frames, computes median neutral palm span, and auto-loads on restart', async () => {
    const dir = createTempDir();
    const host = new JarvisHostEngine(dir);
    let savedTimestamp = '';
    try {
      await host.startSidecar();

      // Reject < 30 frames
      await expect(
        host.updateVisionCalibration({
          calibration: DEFAULT_VISION_CALIBRATION,
          frames: Array.from({ length: 12 }, () => makeOpenHand(0.21)),
        })
      ).rejects.toThrow(/Insufficient calibration frames/);

      // Reject closed fist (not neutral open palm)
      const closedFist = makeOpenHand(0.2).map((p, idx) =>
        [8, 12, 16, 20].includes(idx) ? { x: 0.5, y: 0.65, z: 0 } : p
      );
      await expect(
        host.updateVisionCalibration({
          calibration: DEFAULT_VISION_CALIBRATION,
          frames: Array.from({ length: 30 }, () => closedFist),
          confidences: Array.from({ length: 30 }, () => 0.92),
        })
      ).rejects.toThrow(/neutral\/open/i);

      // Accept steady 32-frame open palm capture with 2 low-confidence frames filtered cleanly
      const frames = [
        ...Array.from({ length: 30 }, (_, idx) => makeOpenHand(0.215, (idx % 2) * 0.001)),
        makeOpenHand(0.25),
        makeOpenHand(0.26),
      ];
      const confidences = [...Array.from({ length: 30 }, () => 0.94), 0.3, 0.25];
      const saved = await host.updateVisionCalibration({
        calibration: {
          ...DEFAULT_VISION_CALIBRATION,
          deviceId: 'usb-cam-1',
          deviceLabel: 'Logitech C920',
          pointerSensitivity: 1.5,
          targetMonitorId: 'mon_1',
        },
        frames,
        confidences,
      });
      expect(saved.neutralPalmSpan).toBeCloseTo(0.215, 2);
      expect(saved.calibrationSampleCount).toBe(30);
      expect(saved.calibrationRejectedCount).toBe(2);
      expect(saved.calibratedAt).toBeTruthy();
      savedTimestamp = saved.calibratedAt ?? '';
    } finally {
      host.stopSidecar();
    }

    // Re-instantiate host & start sidecar -> calibration auto-loads and preserves calibratedAt & neutralPalmSpan
    const rebooted = new JarvisHostEngine(dir);
    try {
      await rebooted.startSidecar();
      const loaded = rebooted.getVisionCalibration();
      expect(loaded.neutralPalmSpan).toBeCloseTo(0.215, 2);
      expect(loaded.deviceLabel).toBe('Logitech C920');
      expect(loaded.pointerSensitivity).toBe(1.5);
      expect(loaded.calibratedAt).toBe(savedTimestamp);
    } finally {
      rebooted.stopSidecar();
    }
  });

  it('rejects clipped/low-conf/unstable live frames in client collector and allows cursor & pinch without calibration', () => {
    const openPts = makeOpenHand(0.2);
    const validHand: TrackedHand = {
      handIndex: 0,
      handedness: 'Right',
      confidence: 0.95,
      landmarks: openPts,
      orientation: computeHandOrientation(openPts),
    };

    const vis = inspectHandForCalibration(validHand, 0.6);
    expect(vis.all21Visible).toBe(true);
    expect(vis.isOpenPalm).toBe(true);

    // Low confidence rejected
    const lowEval = evaluateLiveCalibrationFrame({ ...validHand, confidence: 0.35 }, 0.6, null);
    expect(lowEval.accepted).toBe(false);
    expect(lowEval.reasonKey).toBe('lowConfidence');

    // Sudden jump rejected as unstable
    const jumpPts = makeOpenHand(0.2, 0, 0.18);
    const jumpHand: TrackedHand = {
      ...validHand,
      landmarks: jumpPts,
      orientation: computeHandOrientation(jumpPts),
    };
    const jumpEval = evaluateLiveCalibrationFrame(jumpHand, 0.6, {
      wristX: 0.5,
      wristY: 0.8,
      palmSpan: 0.2,
    });
    expect(jumpEval.accepted).toBe(false);
    expect(jumpEval.reasonKey).toBe('unstableMotion');

    // Median computation resists outlier
    expect(computeMedianNumber([0.2, 0.2, 0.21, 0.2, 0.45])).toBe(0.2);

    // Cursor movement and pinch work immediately without prior manual calibration
    const engine = new LocalGestureEngine();
    const pinchPts = openPts.map((p, idx) =>
      idx === 4 ? { x: openPts[8]!.x, y: openPts[8]!.y + 0.01, z: 0 } : p
    );
    const pinchHand: TrackedHand = {
      handIndex: 0,
      handedness: 'Right',
      confidence: 0.95,
      landmarks: pinchPts,
      orientation: computeHandOrientation(pinchPts),
    };
    let snap = engine.evaluate([pinchHand], 100, DEFAULT_GESTURE_CONFIG, [], false);
    for (let i = 1; i <= 4; i++) {
      snap = engine.evaluate([pinchHand], 100 + i * 70, DEFAULT_GESTURE_CONFIG, [], false);
    }
    expect(snap.mappedAction).toBe('left_click');
  });

  it('maps camera coordinates through mirror, ROI padding, and sensitivity into [0..1] desktop bounds', () => {
    const mappedCenter = mapCameraToDesktopNormalized(0.5, 0.5, {
      mirrored: true,
      roiPadding: 0.1,
      pointerSensitivity: 1.5,
    });
    expect(mappedCenter).toEqual({ x: 0.5, y: 0.5 });

    // Top-right corner of camera when mirrored becomes left-top desktop edge
    const mappedEdge = mapCameraToDesktopNormalized(0.9, 0.1, {
      mirrored: true,
      roiPadding: 0.1,
      pointerSensitivity: 1.0,
    });
    expect(mappedEdge).toEqual({ x: 0, y: 0 });
  });
});
