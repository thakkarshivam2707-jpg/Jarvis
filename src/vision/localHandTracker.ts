import {
  TrackedHand,
  VisionCalibrationProfile,
} from '../../packages/shared-contracts/src/index';
import { computeHandOrientation, validateAndNormalizeLandmarks } from './handGeometry';

export class LocalHandTracker {
  private landmarker: HandLandmarker | null = null;
  private activeConfigKey = '';

  public async ensureInitialized(calibration: VisionCalibrationProfile): Promise<void> {
    const configKey = `${calibration.maxHands}:${calibration.minDetectionConfidence}:${calibration.minTrackingConfidence}`;
    if (this.landmarker && this.activeConfigKey === configKey) {
      return;
    }

    if (this.landmarker) {
      await this.landmarker.setOptions({
        numHands: calibration.maxHands,
        minHandDetectionConfidence: calibration.minDetectionConfidence,
        minTrackingConfidence: calibration.minTrackingConfidence,
        minHandPresenceConfidence: calibration.minTrackingConfidence,
      });
      this.activeConfigKey = configKey;
      return;
    }

    const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision');
    const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
    try {
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: '/mediapipe/models/hand_landmarker.task',
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: calibration.maxHands,
        minHandDetectionConfidence: calibration.minDetectionConfidence,
        minTrackingConfidence: calibration.minTrackingConfidence,
        minHandPresenceConfidence: calibration.minTrackingConfidence,
      });
    } catch {
      // Fall back cleanly to CPU delegate if WebGL/GPU delegate is unavailable
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: '/mediapipe/models/hand_landmarker.task',
          delegate: 'CPU',
        },
        runningMode: 'VIDEO',
        numHands: calibration.maxHands,
        minHandDetectionConfidence: calibration.minDetectionConfidence,
        minTrackingConfidence: calibration.minTrackingConfidence,
        minHandPresenceConfidence: calibration.minTrackingConfidence,
      });
    }
    this.activeConfigKey = configKey;
  }

  public detectFrame(video: HTMLVideoElement, timestampMs: number): TrackedHand[] {
    if (!this.landmarker || video.readyState < 2) {
      return [];
    }

    const result = this.landmarker.detectForVideo(video, timestampMs);
    const hands: TrackedHand[] = [];

    for (let i = 0; i < result.landmarks.length; i++) {
      const rawPts = result.landmarks[i];
      if (!rawPts || rawPts.length !== 21) continue;

      try {
        const landmarks = validateAndNormalizeLandmarks(
          rawPts.map((pt) => ({
            x: pt.x,
            y: pt.y,
            z: pt.z ?? 0,
          }))
        );
        const category = result.handedness[i]?.[0];
        const rawName = category?.categoryName;
        const handedness: 'Left' | 'Right' | 'Unknown' =
          rawName === 'Left' || rawName === 'Right' ? rawName : 'Unknown';
        const confidence = Number((category?.score ?? 0).toFixed(3));

        hands.push({
          handIndex: i,
          handedness,
          confidence,
          landmarks,
          orientation: computeHandOrientation(landmarks),
        });
      } catch {
        // Ignore single malformed frame without crashing RAF loop
      }
    }

    return hands;
  }

  public dispose(): void {
    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
      this.activeConfigKey = '';
    }
  }
}

type HandLandmarker = import('@mediapipe/tasks-vision').HandLandmarker;
