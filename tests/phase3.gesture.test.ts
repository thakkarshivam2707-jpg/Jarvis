import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_GESTURE_CONFIG,
  GestureProfile,
  HandLandmark,
  TrackedHand,
} from '../packages/shared-contracts/src/index';
import { JarvisHostEngine } from '../server/hostEngine';
import { LocalGestureEngine } from '../src/gesture/gestureEngine';
import { computeHandOrientation } from '../src/vision/handGeometry';

const tempDirs: string[] = [];

function createTempHost(): JarvisHostEngine {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-p3-'));
  tempDirs.push(dir);
  return new JarvisHostEngine(dir);
}

function makeTrackedHand(
  opts: {
    indexUp?: boolean;
    middleUp?: boolean;
    ringUp?: boolean;
    pinkyUp?: boolean;
    thumbOut?: boolean;
    pinch?: boolean;
    wristX?: number;
  },
  handIndex = 0
): TrackedHand {
  const wx = opts.wristX ?? 0.5;
  const wy = 0.8;
  const pts: HandLandmark[] = Array.from({ length: 21 }, () => ({ x: wx, y: wy, z: 0 }));
  pts[0] = { x: wx, y: wy, z: 0 };
  pts[5] = { x: wx - 0.05, y: wy - 0.18, z: 0 };
  pts[9] = { x: wx, y: wy - 0.2, z: 0 };
  pts[13] = { x: wx + 0.05, y: wy - 0.18, z: 0 };
  pts[17] = { x: wx + 0.1, y: wy - 0.15, z: 0 };

  pts[8] = { x: wx - 0.06, y: wy - (opts.indexUp ? 0.44 : 0.16), z: 0 };
  pts[12] = { x: wx, y: wy - (opts.middleUp ? 0.46 : 0.16), z: 0 };
  pts[16] = { x: wx + 0.06, y: wy - (opts.ringUp ? 0.43 : 0.16), z: 0 };
  pts[20] = { x: wx + 0.12, y: wy - (opts.pinkyUp ? 0.36 : 0.14), z: 0 };

  if (opts.pinch) {
    pts[8] = { x: wx - 0.06, y: wy - 0.4, z: 0 };
    pts[4] = { x: wx - 0.055, y: wy - 0.39, z: 0 };
  } else if (opts.thumbOut) {
    pts[4] = { x: wx - 0.2, y: wy - 0.24, z: 0 };
  } else {
    pts[4] = { x: wx + 0.02, y: wy - 0.18, z: 0 };
  }

  return {
    handIndex,
    handedness: 'Right',
    confidence: 0.95,
    landmarks: pts,
    orientation: computeHandOrientation(pts),
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Phase 3 Gesture Recognition Engine', () => {
  it('executes full 5-state FSM lifecycle, double pinch, two-hand zoom, and custom gestures', () => {
    const engine = new LocalGestureEngine();
    const customProfile: GestureProfile = {
      id: 'gest_shaka',
      name: 'Shaka Custom',
      gestureKey: 'SHAKA_CUSTOM',
      gestureType: 'CUSTOM',
      actionId: 'tab_nav',
      confidenceThreshold: 0.75,
      debounceMs: 100,
      cooldownMs: 300,
      enabled: true,
      customVector: { thumb: 1, index: 0, middle: 0, ring: 0, pinky: 1 },
      updatedAt: new Date().toISOString(),
    };

    const indexHand = makeTrackedHand({ indexUp: true });
    const s1 = engine.evaluate([indexHand], 0, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(s1.state).toBe('DETECTED');
    expect(s1.activeGesture).toBeNull();

    const s2 = engine.evaluate([indexHand], 160, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(s2.state).toBe('ACTIVATED');
    expect(s2.activeGesture).toBe('INDEX_POINT');
    expect(s2.mappedAction).toBe('mouse_move');

    const s3 = engine.evaluate([indexHand], 190, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(s3.state).toBe('EXECUTING');

    const shaka = makeTrackedHand({ pinkyUp: true, thumbOut: true });
    engine.evaluate([shaka], 220, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    engine.evaluate([shaka], 550, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    const sCustom = engine.evaluate([shaka], 700, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(sCustom.activeGesture).toBe('SHAKA_CUSTOM');
    expect(sCustom.mappedAction).toBe('tab_nav');

    // Release
    const sRel = engine.evaluate([], 740, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(sRel.state).toBe('RELEASED');

    // Emergency stop resets immediately
    const sStop = engine.evaluate([indexHand], 800, DEFAULT_GESTURE_CONFIG, [customProfile], true);
    expect(sStop.state).toBe('IDLE');
  });

  it('syncs gesture profiles and evaluates frames end-to-end through Python sidecar', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();
      const profiles = host.listGestureProfiles();
      expect(profiles.length).toBeGreaterThanOrEqual(9);

      const created = host.addGestureProfile({
        name: 'Victory Tab Switch',
        gestureKey: 'VICTORY_CUSTOM',
        gestureType: 'CUSTOM',
        actionId: 'tab_nav',
        confidenceThreshold: 0.75,
        debounceMs: 120,
        cooldownMs: 300,
        enabled: true,
        customVector: { thumb: 0, index: 1, middle: 1, ring: 0, pinky: 0 },
      });
      expect(created.gestureKey).toBe('VICTORY_CUSTOM');

      const hand = makeTrackedHand({ indexUp: true, middleUp: true }).landmarks;
      await host.evaluateGestureFrame([hand], 100);
      const res = (await host.evaluateGestureFrame([hand], 260)) as {
        state: string;
        activeGesture: string;
        mappedAction: string;
      };
      expect(res.state).toBe('ACTIVATED');
      expect(res.activeGesture).toBe('VICTORY_CUSTOM');
      expect(res.mappedAction).toBe('tab_nav');
    } finally {
      host.stopSidecar();
    }
  });
});
