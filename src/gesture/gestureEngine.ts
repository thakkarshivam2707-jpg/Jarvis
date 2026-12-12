import {
  ActionExecutionStatus,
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
  MIDDLE_PINCH: 'right_click',
  DOUBLE_PINCH: 'double_click',
  TWO_FINGER_MOVE: 'scroll',
  SWIPE_LEFT: 'window_switch',
  SWIPE_RIGHT: 'tab_nav',
  SWIPE_UP: 'maximize_window',
  SWIPE_DOWN: 'minimize_window',
  CLOSED_FIST: 'pause_gesture_control',
  TWO_HAND_ZOOM: 'zoom_resize',
};

const DISCRETE_GESTURES = new Set<string>([
  'PINCH',
  'MIDDLE_PINCH',
  'DOUBLE_PINCH',
  'SWIPE_LEFT',
  'SWIPE_RIGHT',
  'SWIPE_UP',
  'SWIPE_DOWN',
  'OPEN_PALM',
  'CLOSED_FIST',
]);

function dist2d(a: HandLandmark, b: HandLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

class OneEuroFilter2D {
  private prevX: number | null = null;
  private prevY: number | null = null;
  private prevDx = 0;
  private prevDy = 0;
  private lastT: number | null = null;

  constructor(private minCutoff = 1.35, private beta = 0.25) {}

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
    let fx = a * x + (1 - a) * this.prevX;
    let fy = a * y + (1 - a) * this.prevY;

    // Anti-jump clamp prevents single-frame teleport glitches from MediaPipe flicker
    const jumpDist = Math.hypot(fx - this.prevX, fy - this.prevY);
    if (jumpDist > 0.35) {
      const maxStep = Math.max(0.06, Math.min(0.35, speed * dt * 1.45));
      const scale = maxStep / Math.max(1e-6, jumpDist);
      fx = this.prevX + (fx - this.prevX) * scale;
      fy = this.prevY + (fy - this.prevY) * scale;
    }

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
  const middlePinchDist = dist2d(landmarks[4]!, landmarks[12]!);
  const middlePinchRatio = middlePinchDist / Math.max(1e-4, orientation.palmSpan);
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

  if (
    pinchRatio <= pinchThresholdRatio &&
    (pinchRatio <= middlePinchRatio || middlePinchRatio > pinchThresholdRatio * 1.15)
  ) {
    const conf = Math.min(
      0.99,
      Math.max(0.68, 1 - (pinchRatio / Math.max(0.05, pinchThresholdRatio)) * 0.28)
    );
    return { gestureKey: 'PINCH', confidence: Number(conf.toFixed(3)), cursor };
  }

  const middleFromMcp = dist2d(landmarks[12]!, landmarks[9]!) / Math.max(1e-4, orientation.palmSpan);
  const thumbFromWrist = dist2d(landmarks[4]!, landmarks[0]!) / Math.max(1e-4, orientation.palmSpan);
  if (
    middlePinchRatio <= pinchThresholdRatio * 1.05 &&
    middleFromMcp >= 0.42 &&
    thumbFromWrist >= 0.95 &&
    ext.index >= 0.55
  ) {
    const conf = Math.min(
      0.98,
      Math.max(0.68, 1 - (middlePinchRatio / Math.max(0.05, pinchThresholdRatio * 1.05)) * 0.26)
    );
    return { gestureKey: 'MIDDLE_PINCH', confidence: Number(conf.toFixed(3)), cursor };
  }

  const avgFour = (ext.index + ext.middle + ext.ring + ext.pinky) / 4;
  if (avgFour <= 0.25 && ext.thumb <= 0.45) {
    return {
      gestureKey: 'CLOSED_FIST',
      confidence: Number(Math.min(0.98, 1 - avgFour).toFixed(3)),
      cursor: null,
    };
  }

  if (
    ext.thumb >= 0.55 &&
    ext.index >= 0.7 &&
    ext.middle >= 0.7 &&
    ext.ring >= 0.65 &&
    ext.pinky >= 0.6
  ) {
    const avgAll = (ext.thumb + ext.index + ext.middle + ext.ring + ext.pinky) / 5;
    return {
      gestureKey: 'OPEN_PALM',
      confidence: Number(Math.min(0.99, avgAll).toFixed(3)),
      cursor: null,
    };
  }

  if (ext.index >= 0.56 && ext.middle >= 0.56 && ext.ring <= 0.52 && ext.pinky <= 0.54) {
    const conf = (ext.index + ext.middle + (1 - ext.ring) + (1 - ext.pinky)) / 4;
    return {
      gestureKey: 'TWO_FINGER_MOVE',
      confidence: Number(Math.min(0.98, conf).toFixed(3)),
      cursor,
    };
  }

  if (
    ext.index >= 0.56 &&
    ext.middle <= 0.56 &&
    ext.ring <= 0.56 &&
    ext.pinky <= 0.6 &&
    ext.index - Math.max(ext.middle, ext.ring) >= 0.14
  ) {
    const conf = (ext.index + (1 - ext.middle * 0.8) + (1 - ext.ring * 0.8)) / 3;
    return {
      gestureKey: 'INDEX_POINT',
      confidence: Number(Math.min(0.98, Math.max(0.74, conf)).toFixed(3)),
      cursor,
    };
  }

  return { gestureKey: null, confidence: 0, cursor: null };
}

export class LocalGestureEngine {
  private state: GestureState = 'IDLE';
  private pausedByClutch = false;
  private candidateGesture: string | null = null;
  private candidateSinceMs: number | null = null;
  private consecutiveFrames = 0;
  private activeGesture: string | null = null;
  private activeSinceMs: number | null = null;
  private cooldownUntilMs = 0;
  private cooldownGesture: string | null = null;
  private activationSeq = 0;
  private dragActive = false;
  private lastReleasedGesture: string | null = null;
  private lastReleasedMs: number | null = null;
  private postureDropFrames = 0;
  private lastAimCursor: { x: number; y: number } | null = null;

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
    this.consecutiveFrames = 0;
    this.activeGesture = null;
    this.activeSinceMs = null;
    this.cooldownUntilMs = 0;
    this.cooldownGesture = null;
    this.dragActive = false;
    this.lastReleasedGesture = null;
    this.lastReleasedMs = null;
    this.postureDropFrames = 0;
    this.lastAimCursor = null;
    this.wristHistory = [];
    this.prevPinchActive = false;
    this.lastPinchReleaseMs = null;
    this.lastTwoFingerXY = null;
    this.lastTwoHandDist = null;
    this.cursorFilter.reset();
  }

  public clearClutch(): void {
    this.pausedByClutch = false;
    this.dragActive = false;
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
      const wasDragging = this.dragActive;
      this.reset();
      return this.snapshot(
        null,
        0,
        0,
        null,
        null,
        null,
        0,
        timestampMs,
        profiles,
        wasDragging,
        emergencyStopped ? 'Emergency stop active' : 'Gesture engine disabled or paused'
      );
    }

    if (hands.length === 0) {
      const wasDragging = this.dragActive;
      this.dragActive = false;
      if (this.state === 'ACTIVATED' || this.state === 'EXECUTING' || this.state === 'COOLDOWN') {
        this.lastReleasedGesture = wasDragging ? null : this.activeGesture;
        this.lastReleasedMs = timestampMs;
        if (wasDragging) {
          this.cooldownUntilMs = Math.max(this.cooldownUntilMs, timestampMs + config.cooldownMs);
        }
        this.state = 'RELEASED';
        this.activeGesture = null;
        this.activeSinceMs = null;
      } else {
        this.state = 'IDLE';
      }
      this.candidateGesture = null;
      this.candidateSinceMs = null;
      this.consecutiveFrames = 0;
      this.wristHistory = [];
      this.lastTwoFingerXY = null;
      this.lastTwoHandDist = null;
      return this.snapshot(
        null,
        0,
        0,
        null,
        null,
        null,
        0,
        timestampMs,
        profiles,
        wasDragging,
        'No hand detected'
      );
    }

    const primary = hands[0]!;
    const trackingConf = primary.confidence ?? 0;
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
      staticRes.gestureKey === 'MIDDLE_PINCH' ||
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
    const minConf = profile
      ? Math.max(config.confidenceThreshold, profile.confidenceThreshold)
      : config.confidenceThreshold;
    const effectiveDebounce = profile ? profile.debounceMs : config.debounceMs;
    const effectiveCooldown = profile ? profile.cooldownMs : config.cooldownMs;
    const reqFrames = Math.max(1, config.stabilizationWindowFrames ?? 3);
    const lossGraceMs = config.handLossGraceMs ?? 140;
    const dragHoldMs = config.dragHoldMs ?? 280;

    // Preserve continuous pointer/scroll tracking across a single-frame posture flicker while hand stays visible
    if (
      !chosenGesture &&
      !this.pausedByClutch &&
      (this.state === 'ACTIVATED' || this.state === 'EXECUTING') &&
      (this.activeGesture === 'INDEX_POINT' || this.activeGesture === 'TWO_FINGER_MOVE') &&
      this.postureDropFrames < 2 &&
      trackingConf >= 0.45
    ) {
      this.postureDropFrames += 1;
      chosenGesture = this.activeGesture;
      chosenConf = minConf;
    } else if (chosenGesture) {
      this.postureDropFrames = 0;
    }

    if (!chosenGesture || chosenConf < minConf || (profile && !profile.enabled)) {
      const wasDragging = this.dragActive;
      this.dragActive = false;
      this.postureDropFrames = 0;
      if (this.state === 'ACTIVATED' || this.state === 'EXECUTING' || this.state === 'COOLDOWN') {
        this.lastReleasedGesture = wasDragging ? null : this.activeGesture;
        this.lastReleasedMs = timestampMs;
        if (wasDragging) {
          this.cooldownUntilMs = Math.max(this.cooldownUntilMs, timestampMs + effectiveCooldown);
          this.cooldownGesture = 'PINCH';
        }
        this.state = 'RELEASED';
        this.activeGesture = null;
        this.activeSinceMs = null;
      } else {
        this.state = 'IDLE';
      }
      this.candidateGesture = null;
      this.candidateSinceMs = null;
      this.consecutiveFrames = 0;
      const reason = !chosenGesture
        ? 'Unrecognized hand posture'
        : profile && !profile.enabled
        ? `Gesture '${chosenGesture}' disabled`
        : `Confidence ${chosenConf.toFixed(2)} below ${minConf.toFixed(2)}`;
      return this.snapshot(
        chosenGesture,
        chosenConf,
        trackingConf,
        null,
        null,
        null,
        0,
        timestampMs,
        profiles,
        wasDragging,
        reason
      );
    }

    const blockedByCooldown =
      timestampMs < this.cooldownUntilMs &&
      DISCRETE_GESTURES.has(chosenGesture) &&
      chosenGesture === this.cooldownGesture &&
      !(this.pausedByClutch && chosenGesture === 'OPEN_PALM');

    if (
      blockedByCooldown &&
      (this.state === 'IDLE' || this.state === 'RELEASED' || this.state === 'COOLDOWN')
    ) {
      this.state = 'COOLDOWN';
      this.candidateGesture = null;
      this.candidateSinceMs = null;
      this.consecutiveFrames = 0;
      return this.snapshot(
        chosenGesture,
        chosenConf,
        trackingConf,
        null,
        null,
        null,
        0,
        timestampMs,
        profiles,
        false,
        'Cooldown active'
      );
    }

    let debounceProgress = 0;
    let shouldReleaseHeld = false;

    const fastRecover =
      this.state === 'RELEASED' &&
      this.lastReleasedGesture === chosenGesture &&
      this.lastReleasedMs !== null &&
      timestampMs - this.lastReleasedMs <= lossGraceMs;

    if (isDynamic) {
      this.state = 'ACTIVATED';
      this.activeGesture = chosenGesture;
      this.activeSinceMs = timestampMs;
      this.activationSeq += 1;
      this.cooldownUntilMs = timestampMs + effectiveCooldown;
      this.cooldownGesture = chosenGesture;
      debounceProgress = 1;
      this.consecutiveFrames = reqFrames;
    } else if (fastRecover) {
      this.state = 'ACTIVATED';
      this.activeGesture = chosenGesture;
      this.activeSinceMs = timestampMs;
      this.activationSeq += 1;
      debounceProgress = 1;
      this.consecutiveFrames = reqFrames;
      this.lastReleasedGesture = null;
    } else if (
      this.state === 'IDLE' ||
      this.state === 'RELEASED' ||
      this.state === 'COOLDOWN' ||
      this.state === 'DETECTED' ||
      this.state === 'RECOGNIZING'
    ) {
      if (this.candidateGesture !== chosenGesture) {
        this.candidateGesture = chosenGesture;
        this.candidateSinceMs = timestampMs;
        this.consecutiveFrames = 1;
        this.state = 'DETECTED';
        debounceProgress = 0;
      } else {
        this.consecutiveFrames += 1;
        const elapsed = timestampMs - (this.candidateSinceMs ?? timestampMs);
        const timeRatio = Math.min(1, elapsed / Math.max(1, effectiveDebounce));
        const frameRatio = Math.min(1, this.consecutiveFrames / reqFrames);
        debounceProgress = Math.min(timeRatio, frameRatio);
        if (this.consecutiveFrames >= reqFrames && elapsed >= effectiveDebounce) {
          this.state = 'ACTIVATED';
          this.activeGesture = chosenGesture;
          this.activeSinceMs = timestampMs;
          this.activationSeq += 1;
          this.cooldownUntilMs = timestampMs + effectiveCooldown;
          this.cooldownGesture = chosenGesture;
          debounceProgress = 1;
        } else {
          this.state = 'RECOGNIZING';
        }
      }
    } else if (this.state === 'ACTIVATED' || this.state === 'EXECUTING') {
      if (chosenGesture === this.activeGesture) {
        this.state = 'EXECUTING';
        debounceProgress = 1;
        if (
          !this.pausedByClutch &&
          this.activeGesture === 'PINCH' &&
          this.activeSinceMs !== null &&
          timestampMs - this.activeSinceMs >= dragHoldMs
        ) {
          this.dragActive = true;
        } else if (this.pausedByClutch) {
          this.dragActive = false;
        }
      } else {
        shouldReleaseHeld = this.dragActive;
        if (this.dragActive) {
          this.cooldownUntilMs = Math.max(this.cooldownUntilMs, timestampMs + effectiveCooldown);
          this.cooldownGesture = 'PINCH';
        }
        this.dragActive = false;
        this.activeGesture = null;
        this.activeSinceMs = null;
        if (
          timestampMs < this.cooldownUntilMs &&
          DISCRETE_GESTURES.has(chosenGesture) &&
          chosenGesture === this.cooldownGesture &&
          !(this.pausedByClutch && chosenGesture === 'OPEN_PALM')
        ) {
          this.state = 'COOLDOWN';
          this.candidateGesture = null;
          this.candidateSinceMs = null;
          this.consecutiveFrames = 0;
        } else {
          this.state = 'RELEASED';
          this.candidateGesture = chosenGesture;
          this.candidateSinceMs = timestampMs;
          this.consecutiveFrames = 1;
        }
      }
    }

    if (this.state === 'ACTIVATED') {
      if (this.activeGesture === 'CLOSED_FIST') {
        this.pausedByClutch = true;
        if (this.dragActive) {
          shouldReleaseHeld = true;
          this.dragActive = false;
        }
      } else if (this.activeGesture === 'OPEN_PALM') {
        // Open Palm strictly unlocks/resumes clutch (never traps user in pause state)
        this.pausedByClutch = false;
      }
    }

    let smoothedCursor: { x: number; y: number } | null = null;
    if (
      !this.pausedByClutch &&
      staticRes.cursor &&
      (this.state === 'ACTIVATED' || this.state === 'EXECUTING')
    ) {
      if (this.activeGesture === 'PINCH' && !this.dragActive && this.lastAimCursor) {
        // Stabilize click location against finger-dip as thumb closes onto index
        smoothedCursor = this.lastAimCursor;
      } else if (this.activeGesture === 'PINCH' && this.dragActive) {
        const pinchMidX = (primary.landmarks[4]!.x + primary.landmarks[8]!.x) / 2;
        const pinchMidY = (primary.landmarks[4]!.y + primary.landmarks[8]!.y) / 2;
        smoothedCursor = this.cursorFilter.filter(pinchMidX, pinchMidY, timestampMs);
        this.lastAimCursor = smoothedCursor;
      } else {
        smoothedCursor = this.cursorFilter.filter(
          staticRes.cursor.x,
          staticRes.cursor.y,
          timestampMs
        );
        if (this.activeGesture === 'INDEX_POINT') {
          this.lastAimCursor = smoothedCursor;
        }
      }
    }

    return this.snapshot(
      chosenGesture,
      chosenConf,
      trackingConf,
      smoothedCursor,
      this.pausedByClutch ? null : scrollDelta,
      this.pausedByClutch ? null : zoomDelta,
      Number(debounceProgress.toFixed(2)),
      timestampMs,
      profiles,
      shouldReleaseHeld,
      null
    );
  }

  private snapshot(
    detectedGesture: string | null,
    confidence: number,
    trackingConfidence: number,
    cursor: { x: number; y: number } | null,
    scrollDelta: { dx: number; dy: number } | null,
    zoomDelta: number | null,
    debounceProgress: number,
    timestampMs: number,
    profiles: GestureProfile[],
    shouldReleaseHeldInput = false,
    rejectionReason: string | null = null
  ): GestureEvaluationSnapshot {
    const profile = this.activeGesture
      ? profiles.find((p) => p.gestureKey === this.activeGesture)
      : undefined;
    let mappedAction: GestureActionId | null = this.activeGesture
      ? profile?.actionId ?? DEFAULT_ACTION_MAP[this.activeGesture] ?? null
      : null;

    if (
      this.pausedByClutch &&
      this.activeGesture !== 'OPEN_PALM' &&
      this.activeGesture !== 'CLOSED_FIST'
    ) {
      mappedAction = null;
      if (!rejectionReason) {
        rejectionReason = 'Paused by fist safety clutch';
      }
    }

    let actionExecutionStatus: ActionExecutionStatus = 'IDLE';
    if (rejectionReason && !mappedAction) {
      actionExecutionStatus = detectedGesture ? 'REJECTED' : 'IDLE';
    } else if (mappedAction && (this.state === 'ACTIVATED' || this.state === 'EXECUTING')) {
      actionExecutionStatus = 'AUTHORIZED';
    }

    return {
      state: this.state,
      detectedGesture,
      activeGesture: this.activeGesture,
      mappedAction,
      confidence,
      trackingConfidence: Number(trackingConfidence.toFixed(3)),
      gestureConfidence: confidence,
      activationSeq: this.activationSeq,
      dragActive: this.pausedByClutch ? false : this.dragActive,
      shouldReleaseHeldInput,
      actionExecutionStatus,
      rejectionReason,
      consecutiveValidFrames: this.consecutiveFrames,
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
