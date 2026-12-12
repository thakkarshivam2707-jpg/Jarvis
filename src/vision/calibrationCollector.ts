import { HandLandmark, TrackedHand } from '../../packages/shared-contracts/src/index';

export const MIN_CALIBRATION_FRAMES = 30;
export const CALIBRATION_CAPTURE_TIMEOUT_MS = 12_000;

export interface LandmarkVisibilityCheck {
  totalLandmarks: number;
  visibleInBounds: number;
  all21Visible: boolean;
  facingCamera: boolean;
  isOpenPalm: boolean;
  avgFingerExtension: number;
  palmSpan: number;
  reason: string | null;
}

export interface CalibrationFrameRejectCounts {
  noHand: number;
  lowConfidence: number;
  incompleteOrClipped: number;
  notOpenPalm: number;
  unstableMotion: number;
}

export interface CalibrationSampleEvaluation {
  accepted: boolean;
  reasonKey: keyof CalibrationFrameRejectCounts | null;
  reasonText: string | null;
  palmSpan: number;
  wrist: { x: number; y: number } | null;
}

export function inspectHandForCalibration(
  hand: TrackedHand | undefined,
  minConfidence: number
): LandmarkVisibilityCheck {
  if (!hand || !Array.isArray(hand.landmarks) || hand.landmarks.length !== 21) {
    return {
      totalLandmarks: hand?.landmarks?.length ?? 0,
      visibleInBounds: 0,
      all21Visible: false,
      facingCamera: false,
      isOpenPalm: false,
      avgFingerExtension: 0,
      palmSpan: 0,
      reason: 'Show your open hand facing the camera.',
    };
  }

  let visibleInBounds = 0;
  for (const pt of hand.landmarks) {
    if (
      Number.isFinite(pt.x) &&
      Number.isFinite(pt.y) &&
      Number.isFinite(pt.z ?? 0) &&
      pt.x >= 0.01 &&
      pt.x <= 0.99 &&
      pt.y >= 0.01 &&
      pt.y <= 0.99
    ) {
      visibleInBounds += 1;
    }
  }

  const all21Visible = visibleInBounds === 21;
  const facingCamera = hand.orientation.facingCamera;
  const ext = hand.orientation.fingerExtension;
  const avgFingerExtension = (ext.index + ext.middle + ext.ring) / 3;
  const isOpenPalm = avgFingerExtension >= 0.48 && ext.pinky >= 0.35;
  const palmSpan = hand.orientation.palmSpan;

  let reason: string | null = null;
  if (!all21Visible) {
    reason = `Only ${visibleInBounds}/21 landmarks inside camera view. Center your open hand.`;
  } else if (hand.confidence < Math.max(0.5, minConfidence)) {
    reason = `Low hand tracking confidence (${(hand.confidence * 100).toFixed(0)}%). Improve front lighting.`;
  } else if (!facingCamera) {
    reason = 'Turn your open palm squarely toward the camera.';
  } else if (palmSpan < 0.04 || palmSpan > 0.72) {
    reason = 'Hold your hand 35–65 cm from the camera.';
  } else if (!isOpenPalm) {
    reason = 'Open all 5 fingers gently in a neutral relaxed posture.';
  }

  return {
    totalLandmarks: hand.landmarks.length,
    visibleInBounds,
    all21Visible,
    facingCamera,
    isOpenPalm,
    avgFingerExtension,
    palmSpan,
    reason,
  };
}

export function evaluateLiveCalibrationFrame(
  hand: TrackedHand | undefined,
  minConfidence: number,
  previousAccepted: { wristX: number; wristY: number; palmSpan: number } | null
): CalibrationSampleEvaluation {
  if (!hand) {
    return {
      accepted: false,
      reasonKey: 'noHand',
      reasonText: 'No hand detected in frame.',
      palmSpan: 0,
      wrist: null,
    };
  }

  const check = inspectHandForCalibration(hand, minConfidence);
  if (!check.all21Visible || !check.facingCamera) {
    return {
      accepted: false,
      reasonKey: 'incompleteOrClipped',
      reasonText: check.reason ?? 'All 21 landmarks must remain visible inside the frame.',
      palmSpan: check.palmSpan,
      wrist: null,
    };
  }

  if (hand.confidence < Math.max(0.5, minConfidence)) {
    return {
      accepted: false,
      reasonKey: 'lowConfidence',
      reasonText: check.reason ?? 'Tracking confidence below threshold.',
      palmSpan: check.palmSpan,
      wrist: null,
    };
  }

  if (!check.isOpenPalm || check.palmSpan < 0.04 || check.palmSpan > 0.72) {
    return {
      accepted: false,
      reasonKey: 'notOpenPalm',
      reasonText: check.reason ?? 'Hold an open, neutral palm 35–65 cm from the lens.',
      palmSpan: check.palmSpan,
      wrist: null,
    };
  }

  const wrist = hand.landmarks[0]!;
  if (previousAccepted) {
    const stepDist = Math.hypot(wrist.x - previousAccepted.wristX, wrist.y - previousAccepted.wristY);
    const spanChangeRatio =
      Math.abs(check.palmSpan - previousAccepted.palmSpan) /
      Math.max(1e-4, previousAccepted.palmSpan);
    if (stepDist > 0.045 || spanChangeRatio > 0.14) {
      return {
        accepted: false,
        reasonKey: 'unstableMotion',
        reasonText: 'Hand moved too quickly. Hold palm steady for 2 seconds.',
        palmSpan: check.palmSpan,
        wrist: { x: wrist.x, y: wrist.y },
      };
    }
  }

  return {
    accepted: true,
    reasonKey: null,
    reasonText: null,
    palmSpan: check.palmSpan,
    wrist: { x: wrist.x, y: wrist.y },
  };
}

export function computeMedianNumber(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function summarizeCalibrationRejection(
  collected: number,
  target: number,
  counts: CalibrationFrameRejectCounts
): string {
  const entries: Array<[keyof CalibrationFrameRejectCounts, number, string]> = [
    [
      'noHand',
      counts.noHand,
      'Hand was not consistently detected. Position your open palm inside the camera preview.',
    ],
    [
      'incompleteOrClipped',
      counts.incompleteOrClipped,
      'Hand landmarks moved near or outside the frame edge. Keep all 21 landmarks centered.',
    ],
    [
      'lowConfidence',
      counts.lowConfidence,
      'Hand tracking confidence was too low. Improve front lighting or lower Detection Confidence.',
    ],
    [
      'notOpenPalm',
      counts.notOpenPalm,
      'Fingers were curled or tilted. Show a flat open palm facing the camera.',
    ],
    [
      'unstableMotion',
      counts.unstableMotion,
      'Hand motion was unstable. Hold your open palm still until 30 frames finish.',
    ],
  ];
  entries.sort((a, b) => b[1] - a[1]);
  const top = entries[0];
  if (top && top[1] > 0) {
    return `Calibration incomplete (${collected}/${target} valid frames): ${top[2]}`;
  }
  return `Only collected ${collected}/${target} valid open-palm frames. Hold steady and retry.`;
}

export function normalizeLandmarkFrame(frame: HandLandmark[]): HandLandmark[] {
  return frame.map((pt) => ({
    x: Number(pt.x.toFixed(6)),
    y: Number(pt.y.toFixed(6)),
    z: Number((pt.z ?? 0).toFixed(6)),
  }));
}
