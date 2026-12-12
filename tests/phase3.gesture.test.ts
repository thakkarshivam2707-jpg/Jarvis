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
import { LocalGestureEngine, classifyStaticLandmarks } from '../src/gesture/gestureEngine';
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
    middlePinch?: boolean;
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
  } else if (opts.middlePinch) {
    pts[8] = { x: wx - 0.06, y: wy - 0.44, z: 0 };
    pts[12] = { x: wx - 0.01, y: wy - 0.32, z: 0 };
    pts[4] = { x: wx - 0.015, y: wy - 0.31, z: 0 };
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

describe('Phase 3 Gesture Recognition Engine (7-State FSM)', () => {
  it('executes full 7-state FSM lifecycle, rejects single noisy frames, supports MIDDLE_PINCH & hold-drag', () => {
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

    const middlePinch = makeTrackedHand({ middlePinch: true });
    expect(
      classifyStaticLandmarks(middlePinch.landmarks, DEFAULT_GESTURE_CONFIG.pinchThresholdRatio, []).gestureKey
    ).toBe('MIDDLE_PINCH');

    // Single noisy frame never activates
    const pinchOnce = makeTrackedHand({ pinch: true });
    const noisy1 = engine.evaluate([pinchOnce], 0, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(noisy1.state).toBe('DETECTED');
    expect(noisy1.activeGesture).toBeNull();

    // Switch gesture before activation -> remains DETECTED, no false trigger
    const indexHand = makeTrackedHand({ indexUp: true });
    const s1 = engine.evaluate([indexHand], 30, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(s1.state).toBe('DETECTED');
    expect(s1.activeGesture).toBeNull();

    // Frame 2 -> RECOGNIZING (stabilizing toward 3 valid frames & 140ms)
    const s2 = engine.evaluate([indexHand], 90, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(s2.state).toBe('RECOGNIZING');
    expect(s2.activeGesture).toBeNull();

    // Frame 3 (>= 140ms debounce & 3 consecutive frames) -> ACTIVATED
    const s3 = engine.evaluate([indexHand], 190, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(s3.state).toBe('ACTIVATED');
    expect(s3.activeGesture).toBe('INDEX_POINT');
    expect(s3.mappedAction).toBe('mouse_move');
    expect(s3.activationSeq).toBe(1);

    // Frame 4 -> EXECUTING
    const s4 = engine.evaluate([indexHand], 220, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(s4.state).toBe('EXECUTING');

    // Switch to custom shaka gesture across stabilization window -> ACTIVATED
    const shaka = makeTrackedHand({ pinkyUp: true, thumbOut: true });
    engine.evaluate([shaka], 260, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    engine.evaluate([shaka], 300, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    engine.evaluate([shaka], 450, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    const sCustom = engine.evaluate([shaka], 620, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(sCustom.activeGesture).toBe('SHAKA_CUSTOM');
    expect(sCustom.mappedAction).toBe('tab_nav');

    // Pinch hold -> dragActive -> release sets shouldReleaseHeldInput
    engine.evaluate([], 660, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    engine.evaluate([pinchOnce], 900, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    engine.evaluate([pinchOnce], 980, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    const pinchAct = engine.evaluate([pinchOnce], 1060, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(pinchAct.state).toBe('ACTIVATED');
    expect(pinchAct.mappedAction).toBe('left_click');

    const pinchHold = engine.evaluate([pinchOnce], 1380, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(pinchHold.state).toBe('EXECUTING');
    expect(pinchHold.dragActive).toBe(true);

    // Release emits RELEASED + shouldReleaseHeldInput=true
    const sRel = engine.evaluate([], 1410, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(sRel.state).toBe('RELEASED');
    expect(sRel.shouldReleaseHeldInput).toBe(true);

    // Rapid re-attempt during cooldown enters COOLDOWN without misfiring
    const sCool = engine.evaluate([pinchOnce], 1430, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(sCool.state).toBe('COOLDOWN');
    expect(sCool.cooldownRemainingMs).toBeGreaterThan(0);

    // Emergency stop resets immediately
    const sStop = engine.evaluate([indexHand], 1500, DEFAULT_GESTURE_CONFIG, [customProfile], true);
    expect(sStop.state).toBe('IDLE');

    // Opening palm when NOT paused must NEVER enter pausedByClutch
    const openPalm = makeTrackedHand({
      indexUp: true,
      middleUp: true,
      ringUp: true,
      pinkyUp: true,
      thumbOut: true,
    });
    engine.reset();
    engine.evaluate([openPalm], 2000, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    engine.evaluate([openPalm], 2080, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    const sOpenUnpaused = engine.evaluate([openPalm], 2180, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(sOpenUnpaused.pausedByClutch).toBe(false);

    // Closed fist pauses clutch -> Pinch while paused MUST NOT set dragActive
    const fist = makeTrackedHand({});
    engine.evaluate([fist], 2220, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    engine.evaluate([fist], 2300, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    const sFist = engine.evaluate([fist], 2400, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(sFist.pausedByClutch).toBe(true);
    engine.evaluate([pinchOnce], 2500, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    engine.evaluate([pinchOnce], 2600, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    engine.evaluate([pinchOnce], 2700, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    const sPausedPinch = engine.evaluate([pinchOnce], 3100, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(sPausedPinch.dragActive).toBe(false);
    expect(sPausedPinch.actionExecutionStatus).toBe('REJECTED');

    // Open palm clears clutch cleanly
    engine.evaluate([openPalm], 3200, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    engine.evaluate([openPalm], 3280, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    const sResumed = engine.evaluate([openPalm], 3400, DEFAULT_GESTURE_CONFIG, [customProfile], false);
    expect(sResumed.pausedByClutch).toBe(false);
  });

  it('syncs gesture profiles and evaluates frames end-to-end through Python sidecar', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();
      const profiles = host.listGestureProfiles();
      expect(profiles.length).toBeGreaterThanOrEqual(10);
      expect(profiles.some((p) => p.gestureKey === 'MIDDLE_PINCH' && p.actionId === 'right_click')).toBe(
        true
      );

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
      await host.evaluateGestureFrame([hand], 100); // Frame 1 -> DETECTED
      await host.evaluateGestureFrame([hand], 180); // Frame 2 -> RECOGNIZING
      const res = (await host.evaluateGestureFrame([hand], 280)) as {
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
