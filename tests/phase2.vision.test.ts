import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { HandLandmark } from '../packages/shared-contracts/src/index';
import { JarvisHostEngine } from '../server/hostEngine';
import { computeHandOrientation } from '../src/vision/handGeometry';

const tempDirs: string[] = [];

function createTempHost(): JarvisHostEngine {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-p2-'));
  tempDirs.push(dir);
  return new JarvisHostEngine(dir);
}

function makeOpenHand(): HandLandmark[] {
  const pts: HandLandmark[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8, z: 0 }));
  pts[0] = { x: 0.5, y: 0.8, z: 0 };
  pts[4] = { x: 0.3, y: 0.56, z: 0 };
  pts[5] = { x: 0.45, y: 0.62, z: 0 };
  pts[8] = { x: 0.44, y: 0.36, z: 0 };
  pts[9] = { x: 0.5, y: 0.6, z: 0 };
  pts[12] = { x: 0.5, y: 0.32, z: 0 };
  pts[16] = { x: 0.56, y: 0.37, z: 0 };
  pts[17] = { x: 0.6, y: 0.65, z: 0 };
  pts[20] = { x: 0.64, y: 0.45, z: 0 };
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

describe('Phase 2 Local Computer Vision & Lifecycle', () => {
  it('computes 21-landmark orientation, palm span, and finger extension', () => {
    const orientation = computeHandOrientation(makeOpenHand());
    expect(orientation.palmSpan).toBeCloseTo(0.2, 3);
    expect(orientation.headingDeg).toBeCloseTo(-90, 0);
    expect(orientation.fingerExtension.index).toBeGreaterThan(0.8);
    expect(orientation.fingerExtension.middle).toBeGreaterThan(0.8);
  });

  it('enforces explicit start/stop and Emergency Stop camera cutoff with sidecar sync', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();
      expect(host.getStatus().cameraActive).toBe(false);

      const started = await host.startCamera({
        deviceId: 'cam-0',
        deviceLabel: 'USB HD Webcam',
        maxHands: 2,
      });
      expect(started.cameraActive).toBe(true);
      expect(started.cameraDeviceLabel).toBe('USB HD Webcam');

      // Emergency Stop immediately shuts down camera
      const stopped = await host.triggerEmergencyStop('ui', 'Test emergency stop cutoff');
      expect(stopped.cameraActive).toBe(false);

      // Camera cannot start while Emergency Stop is active
      await expect(
        host.startCamera({ deviceId: 'cam-0', deviceLabel: 'USB HD Webcam', maxHands: 2 })
      ).rejects.toThrow(/ERR_EMERGENCY_STOP_ACTIVE/);

      await host.resetEmergencyStop();
      const restarted = await host.startCamera({
        deviceId: 'cam-0',
        deviceLabel: 'USB HD Webcam',
        maxHands: 1,
      });
      expect(restarted.cameraActive).toBe(true);

      const manualStop = await host.stopCamera();
      expect(manualStop.cameraActive).toBe(false);
    } finally {
      host.stopSidecar();
    }
  });

  it('calibrates neutral palm span via Python sidecar and persists profile', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();
      const updated = await host.updateVisionCalibration({
        calibration: {
          mirrored: false,
          maxHands: 1,
          minDetectionConfidence: 0.7,
          minTrackingConfidence: 0.65,
          neutralPalmSpan: 0.15,
          roiPadding: 0.08,
          calibratedAt: null,
        },
        landmarks: makeOpenHand(),
      });
      expect(updated.neutralPalmSpan).toBeCloseTo(0.2, 3);
      expect(updated.maxHands).toBe(1);
      expect(updated.mirrored).toBe(false);
      expect(updated.calibratedAt).toBeTruthy();
    } finally {
      host.stopSidecar();
    }
  });
});
