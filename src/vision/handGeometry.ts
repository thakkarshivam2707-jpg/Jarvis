import { HandLandmark, HandOrientation } from '../../packages/shared-contracts/src/index';

export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [5, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [9, 13], [13, 14], [14, 15], [15, 16],// Ring
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20], // Pinky & Palm
];

function dist2d(a: HandLandmark, b: HandLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

export function computeHandOrientation(landmarks: HandLandmark[]): HandOrientation {
  if (landmarks.length !== 21) {
    throw new Error(`Expected 21 hand landmarks, received ${landmarks.length}`);
  }

  const wrist = landmarks[0]!;
  const indexMcp = landmarks[5]!;
  const middleMcp = landmarks[9]!;
  const pinkyMcp = landmarks[17]!;

  const palmSpan = Math.max(1e-4, dist2d(wrist, middleMcp));
  const headingDeg = Number(
    ((Math.atan2(middleMcp.y - wrist.y, middleMcp.x - wrist.x) * 180) / Math.PI).toFixed(1)
  );

  const crossZ =
    (indexMcp.x - wrist.x) * (pinkyMcp.y - wrist.y) -
    (indexMcp.y - wrist.y) * (pinkyMcp.x - wrist.x);

  const thumb = clamp01((dist2d(landmarks[4]!, pinkyMcp) / palmSpan - 0.55) / 0.85);
  const index = clamp01((dist2d(landmarks[8]!, wrist) / palmSpan - 0.85) / 1.05);
  const middle = clamp01((dist2d(landmarks[12]!, wrist) / palmSpan - 0.85) / 1.15);
  const ring = clamp01((dist2d(landmarks[16]!, wrist) / palmSpan - 0.8) / 1.05);
  const pinky = clamp01((dist2d(landmarks[20]!, wrist) / palmSpan - 0.7) / 0.95);

  return {
    headingDeg,
    palmSpan: Number(palmSpan.toFixed(4)),
    facingCamera: crossZ !== 0,
    fingerExtension: {
      thumb: Number(thumb.toFixed(2)),
      index: Number(index.toFixed(2)),
      middle: Number(middle.toFixed(2)),
      ring: Number(ring.toFixed(2)),
      pinky: Number(pinky.toFixed(2)),
    },
  };
}
