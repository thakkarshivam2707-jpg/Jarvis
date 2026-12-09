import {
  GestureActionId,
  GestureEngineConfig,
  GestureEvaluationSnapshot,
  GestureProfile,
  GestureState,
  HandLandmark,
  TrackedHand,
} from '../../packages/shared-contracts/src/index';
import { computeHandOrientation } from '../vision/handGeometry';

const DEFAULT_ACTION_MAP: Record<string, GestureActionId> = {
  OPEN_PALM: 'toggle_gesture_control',
  INDEX_POINT: 'mouse_move',
  PINCH: 'left_click',
  DOUBLE_PINCH: 'double_click',
  TWO_FINGER_MOVE: 'scroll',
  SWIPE_LEFT: 'window_switch',
  SWIPE_RIGHT: 'tab_nav',
  SWIPE_UP: 'maximize_window',
  SWIPE_DOWN: 'minimize_window',
  CLOSED_FIST: 'pause_gesture_control',
  TWO_HAND_ZOOM: 'zoom_resize',
};

function dist2d(a: HandLandmark, b: HandLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

class OneEuroFilter2D {
  private prevX: number | null = null;
  private prevY: number | null = null;
  private prevDx = 0;
  private prevDy = 0;
  private lastT: number | null = null;

  constructor(private minCutoff = 1.2, private beta = 0.25) {}

  public setBeta(beta: number): void {
    this.beta = beta;
  }

  public reset(): void {
    this.prevX = null;
    this.prevY = null;
    this.prevDx = 0;
    this.prevDy = 0;
    this.lastT = null;
  }

  private alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * Math.max(0.01, cutoff));
    return 1 / (1 + tau / Math.max(1e-4, dt));
  }

  public filter(x: number, y: number, timestampMs: number): { x: number; y: number } {
    if (this.prevX === null || this.prevY === null || this.lastT === null) {
      this.prevX = x;
      this.prevY = y;
      this.lastT = timestampMs;
      return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) };
    }

    const dt = Math.max(1e-3, (timestampMs - this.lastT) / 1000);
    const dx = (x - this.prevX) / dt;
    const dy = (y - this.prevY) / dt;

    const aD = this.alpha(1.0, dt);
    const edx = aD * dx + (1 - aD) * this.prevDx;
    const edy = aD * dy + (1 - aD) * this.prevDy;
    const speed = Math.hypot(edx, edy);

    const cutoff = this.minCutoff + this.beta * speed;
    const a = this.alpha(cutoff, dt);
    const fx = a * x + (1 - a) * this.prevX;
    const fy = a * y + (1 - a) * this.prevY;

    this.prevX = fx;
    this.prevY = fy;
    this.prevDx = edx;
    this.prevDy = edy;
    this.lastT = timestampMs;

    return { x: Number(fx.toFixed(4)), y: Number(fy.toFixed(4)) };
  }
}

export function classifyStaticLandmarks(
  landmarks: HandLandmark[],
  pinchThresholdRatio: number,
  profiles: GestureProfile[]
): { gestureKey: string | null; confidence: number; cursor: { x: number; y: number } | null } {
  const orientation = computeHandOrientation(landmarks);
  const ext = orientation.fingerExtension;
  const pinchDist = dist2d(landmarks[4]!, landmarks[8]!);
  const pinchRatio = pinchDist / Math.max(1e-4, orientation.palmSpan);
  const cursor = {
    x: Number(landmarks[8]!.x.toFixed(4)),
    y: Number(landmarks[8]!.y.toFixed(4)),
  };

  // Custom templates first
  let bestCustomKey: string | null = null;
  let bestCustomConf = 0;
  for (const prof of profiles) {
    if (prof.gestureType !== 'CUSTOM' || !prof.enabled || !prof.customVector) continue;
    const v = prof.customVector;
    const err =
      (Math.abs(ext.thumb - v.thumb) +
        Math.abs(ext.index - v.index) +
        Math.abs(ext.middle - v.middle) +
        Math.abs(ext.ring - v.ring) +
        Math.abs(ext.pinky - v.pinky)) /
      5;
    const conf = Math.max(0, 1 - err * 1.45);
    if (conf >= prof.confidenceThreshold && conf > bestCustomConf) {
      bestCustomConf = conf;
      bestCustomKey = prof.gestureKey;
    }
  }
  if (bestCustomKey) {
    return { gestureKey: bestCustomKey, confidence: Number(bestCustomConf.toFixed(3)), cursor };
  }

  if (pinchRatio <= pinchThresholdRatio) {
    const conf = Math.min(0.99, Math.max(0.65, 1 - (pinchRatio / Math.max(0.05, pinchThresholdRatio)) * 0.28));
    return { gestureKey: 'PINCH', confidence: Number(conf.toFixed(3)), cursor };
  }

  const avgFour = (ext.index + ext.middle + ext.ring + ext.pinky) / 4;
  if (avgFour <= 0.25 && ext.thumb <= 0.45) {
    return { gestureKey: 'CLOSED_FIST', confidence: Number(Math.min(0.98, 1 - avgFour).toFixed(3)), cursor: null };
  }

  if (ext.thumb >= 0.55 && ext.index >= 0.7 && ext.middle >= 0.7 && ext.ring >= 0.65 && ext.pinky >= 0.6) {
    const avgAll = (ext.thumb + ext.index + ext.middle + ext.ring + ext.pinky) / 5;
    return { gestureKey: 'OPEN_PALM', confidence: Number(Math.min(0.99, avgAll).toFixed(3)), cursor: null };
  }

  if (ext.index >= 0.58 && ext.middle >= 0.58 && ext.ring <= 0.48 && ext.pinky <= 0.48) {
    const conf = (ext.index + ext.middle + (1 - ext.ring) + (1 - ext.pinky)) / 4;
    return { gestureKey: 'TWO_FINGER_MOVE', confidence: Number(Math.min(0.98, conf).toFixed(3)), cursor };
  }

  if (ext.index >= 0.65 && ext.middle <= 0.42 && ext.ring <= 0.42 && ext.pinky <= 0.42) {
    const conf = (ext.index + (1 - ext.middle) + (1 - ext.ring)) / 3;
    return { gestureKey: 'INDEX_POINT', confidence: Number(Math.min(0.98, conf).toFixed(3)), cursor };
  }

  return { gestureKey: null, confidence: 0, cursor: null };
}

export class LocalGestureEngine {
  private state: GestureState = 'IDLE';
  private pausedByClutch = false;
  private candidateGesture: string | null = null;
  private candidateSinceMs: number | null = null;
  private activeGesture: string | null = null;
  private cooldownUntilMs = 0;

  private wristHistory: Array<{ t: number; x: number; y: number }> = [];
  private prevPinchActive = false;
  private lastPinchReleaseMs: number | null = null;
  private lastTwoFingerXY: { x: number; y: number } | null = null;
  private lastTwoHandDist: number | null = null;
  private lastSwipeMs = -10000;

  private cursorFilter = new OneEuroFilter2D();

  public reset(): void {
    this.state = 'IDLE';
    this.candidateGesture = null;
    this.candidateSinceMs = null;
    this.activeGesture = null;
    this.cooldownUntilMs = 0;
    this.wristHistory = [];
    this.prevPinchActive = false;
    this.lastPinchReleaseMs = null;
    this.lastTwoFingerXY = null;
    this.lastTwoHandDist = null;
    this.cursorFilter.reset();
  }

  public evaluate(
    hands: TrackedHand[],
    timestampMs: number,
    config: GestureEngineConfig,
    profiles: GestureProfile[],
    emergencyStopped: boolean
  ): GestureEvaluationSnapshot {
    this.cursorFilter.setBeta(config.cursorSmoothingBeta);

    if (emergencyStopped || !config.enabled || config.emergencyPaused) {
      this.reset();
      return this.snapshot(null, 0, null, null, null, 0, timestampMs, profiles);
    }

    if (hands.length === 0) {
      if (this.state === 'ACTIVATED' || this.state === 'EXECUTING') {
        this.state = 'RELEASED';
        this.activeGesture = null;
      } else {
        this.state = 'IDLE';
        this.candidateGesture = null;
        this.candidateSinceMs = null;
      }
      this.wristHistory = [];
      this.lastTwoFingerXY = null;
      this.lastTwoHandDist = null;
      return this.snapshot(null, 0, null, null, null, 0, timestampMs, profiles);
    }

    const primary = hands[0]!;
    const staticRes = classifyStaticLandmarks(
      primary.landmarks,
      config.pinchThresholdRatio,
      profiles
    );

    // Dynamic detections
    let dynamicGesture: string | null = null;
    let dynamicConf = 0;
    let scrollDelta: { dx: number; dy: number } | null = null;
    let zoomDelta: number | null = null;

    const isPinch = staticRes.gestureKey === 'PINCH';
    if (!isPinch && this.prevPinchActive) {
      this.lastPinchReleaseMs = timestampMs;
    } else if (
      isPinch &&
      !this.prevPinchActive &&
      this.lastPinchReleaseMs !== null &&
      timestampMs - this.lastPinchReleaseMs >= 40 &&
      timestampMs - this.lastPinchReleaseMs <= 550
    ) {
      dynamicGesture = 'DOUBLE_PINCH';
      dynamicConf = Math.max(0.85, staticRes.confidence);
      this.lastPinchReleaseMs = null;
    }
    this.prevPinchActive = isPinch;

    if (staticRes.gestureKey === 'TWO_FINGER_MOVE' && staticRes.cursor) {
      if (this.lastTwoFingerXY) {
        scrollDelta = {
          dx: Number((staticRes.cursor.x - this.lastTwoFingerXY.x).toFixed(4)),
          dy: Number((staticRes.cursor.y - this.lastTwoFingerXY.y).toFixed(4)),
        };
      }
      this.lastTwoFingerXY = staticRes.cursor;
    } else {
      this.lastTwoFingerXY = null;
    }

    if (hands.length === 2) {
      const dist = dist2d(hands[0]!.landmarks[0]!, hands[1]!.landmarks[0]!);
      if (this.lastTwoHandDist !== null) {
        const delta = dist - this.lastTwoHandDist;
        if (Math.abs(delta) >= 0.008) {
          zoomDelta = Number(delta.toFixed(4));
          dynamicGesture = 'TWO_HAND_ZOOM';
          dynamicConf = Math.min(0.95, 0.74 + Math.abs(delta) * 4.5);
        }
      }
      this.lastTwoHandDist = dist;
    } else {
      this.lastTwoHandDist = null;
    }

    const suppressSwipe =
      staticRes.gestureKey === 'TWO_FINGER_MOVE' ||
      staticRes.gestureKey === 'PINCH' ||
      hands.length === 2;

    const wrist = primary.landmarks[0]!;
    if (suppressSwipe) {
      this.wristHistory = [];
    } else {
      this.wristHistory.push({ t: timestampMs, x: wrist.x, y: wrist.y });
      if (this.wristHistory.length > 12) this.wristHistory.shift();
      if (this.wristHistory.length >= 3 && timestampMs - this.lastSwipeMs > 450) {
        const first = this.wristHistory[0]!;
        const dtSec = (timestampMs - first.t) / 1000;
        if (dtSec >= 0.08 && dtSec <= 0.45) {
          const vx = (wrist.x - first.x) / dtSec;
          const vy = (wrist.y - first.y) / dtSec;
          const speed = Math.hypot(vx, vy);
          if (speed >= 0.95) {
            this.lastSwipeMs = timestampMs;
            dynamicGesture =
              Math.abs(vx) >= Math.abs(vy)
                ? vx > 0
                  ? 'SWIPE_RIGHT'
                  : 'SWIPE_LEFT'
                : vy > 0
                ? 'SWIPE_DOWN'
                : 'SWIPE_UP';
            dynamicConf = Number(Math.min(0.96, 0.68 + (speed - 0.85) * 0.25).toFixed(3));
          }
        }
      }
    }

    let chosenGesture = staticRes.gestureKey;
    let chosenConf = staticRes.confidence;
    let isDynamic = false;
    if (dynamicGesture) {
      chosenGesture = dynamicGesture;
      chosenConf = dynamicConf;
      isDynamic = true;
    }

    const profile = profiles.find((p) => p.gestureKey === chosenGesture);
    const minConf = profile ? Math.max(config.confidenceThreshold, profile.confidenceThreshold) : config.confidenceThreshold;
    const effectiveDebounce = profile ? profile.debounceMs : config.debounceMs;
    const effectiveCooldown = profile ? profile.cooldownMs : config.cooldownMs;

    if (!chosenGesture || chosenConf < minConf || (profile && !profile.enabled)) {
      if (this.state === 'ACTIVATED' || this.state === 'EXECUTING') {
        this.state = 'RELEASED';
        this.activeGesture = null;
      } else {
        this.state = 'IDLE';
      }
      this.candidateGesture = null;
      this.candidateSinceMs = null;
      return this.snapshot(null, chosenConf, null, null, null, 0, timestampMs, profiles);
    }

    if (timestampMs < this.cooldownUntilMs && (this.state === 'IDLE' || this.state === 'RELEASED')) {
      return this.snapshot(chosenGesture, chosenConf, null, null, null, 0, timestampMs, profiles);
    }

    let debounceProgress = 0;
    if (isDynamic) {
      this.state = 'ACTIVATED';
      this.activeGesture = chosenGesture;
      this.cooldownUntilMs = timestampMs + effectiveCooldown;
      debounceProgress = 1;
    } else if (this.state === 'IDLE' || this.state === 'RELEASED' || this.state === 'DETECTED') {
      if (this.candidateGesture !== chosenGesture) {
        this.candidateGesture = chosenGesture;
        this.candidateSinceMs = timestampMs;
        this.state = 'DETECTED';
        debounceProgress = 0;
      } else {
        const elapsed = timestampMs - (this.candidateSinceMs ?? timestampMs);
        debounceProgress = Math.min(1, elapsed / Math.max(1, effectiveDebounce));
        if (elapsed >= effectiveDebounce) {
          this.state = 'ACTIVATED';
          this.activeGesture = chosenGesture;
          this.cooldownUntilMs = timestampMs + effectiveCooldown;
        } else {
          this.state = 'DETECTED';
        }
      }
    } else if (this.state === 'ACTIVATED' || this.state === 'EXECUTING') {
      if (chosenGesture === this.activeGesture) {
        this.state = 'EXECUTING';
        debounceProgress = 1;
      } else {
        this.state = 'RELEASED';
        this.activeGesture = null;
        this.candidateGesture = chosenGesture;
        this.candidateSinceMs = timestampMs;
      }
    }

    if (this.state === 'ACTIVATED') {
      if (this.activeGesture === 'CLOSED_FIST') {
        this.pausedByClutch = true;
      } else if (this.activeGesture === 'OPEN_PALM') {
        this.pausedByClutch = !this.pausedByClutch;
      }
    }

    let smoothedCursor: { x: number; y: number } | null = null;
    if (!this.pausedByClutch && staticRes.cursor && (this.state === 'ACTIVATED' || this.state === 'EXECUTING')) {
      smoothedCursor = this.cursorFilter.filter(staticRes.cursor.x, staticRes.cursor.y, timestampMs);
    }

    return this.snapshot(
      chosenGesture,
      chosenConf,
      smoothedCursor,
      this.pausedByClutch ? null : scrollDelta,
      this.pausedByClutch ? null : zoomDelta,
      Number(debounceProgress.toFixed(2)),
      timestampMs,
      profiles
    );
  }

  private snapshot(
    detectedGesture: string | null,
    confidence: number,
    cursor: { x: number; y: number } | null,
    scrollDelta: { dx: number; dy: number } | null,
    zoomDelta: number | null,
    debounceProgress: number,
    timestampMs: number,
    profiles: GestureProfile[]
  ): GestureEvaluationSnapshot {
    const profile = this.activeGesture
      ? profiles.find((p) => p.gestureKey === this.activeGesture)
      : undefined;
    let mappedAction: GestureActionId | null = this.activeGesture
      ? profile?.actionId ?? DEFAULT_ACTION_MAP[this.activeGesture] ?? null
      : null;

    if (this.pausedByClutch && this.activeGesture !== 'OPEN_PALM' && this.activeGesture !== 'CLOSED_FIST') {
      mappedAction = null;
    }

    return {
      state: this.state,
      detectedGesture,
      activeGesture: this.activeGesture,
      mappedAction,
      confidence,
      pausedByClutch: this.pausedByClutch,
      cursor,
      scrollDelta,
      zoomDelta,
      debounceProgress,
      cooldownRemainingMs: Math.max(0, Math.round(this.cooldownUntilMs - timestampMs)),
      timestampMs,
    };
  }
}
