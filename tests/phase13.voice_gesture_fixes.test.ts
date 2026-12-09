import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_GESTURE_CONFIG,
  DEFAULT_VOICE_CONFIG,
  HandLandmark,
  TrackedHand,
  VoiceSpeakerProfile,
} from '../packages/shared-contracts/src/index';
import { JarvisHostEngine } from '../server/hostEngine';
import { LocalGestureEngine } from '../src/gesture/gestureEngine';
import { computeHandOrientation } from '../src/vision/handGeometry';
import { compareVoiceSignatures } from '../src/voice/voiceController';

const tempDirs: string[] = [];

function createTempHost(): JarvisHostEngine {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-p13-'));
  tempDirs.push(dir);
  return new JarvisHostEngine(dir);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

function buildTwoFingerHand(shiftY: number, tipSpread = 0.08): TrackedHand {
  const lm: HandLandmark[] = Array.from({ length: 21 }, () => ({
    x: 0.5,
    y: 0.72 + shiftY,
    z: 0,
  }));
  lm[0] = { x: 0.5, y: 0.78 + shiftY, z: 0 };
  lm[1] = { x: 0.44, y: 0.72 + shiftY, z: 0 };
  lm[2] = { x: 0.4, y: 0.67 + shiftY, z: 0 };
  lm[3] = { x: 0.42, y: 0.65 + shiftY, z: 0 };
  lm[4] = { x: 0.45, y: 0.64 + shiftY, z: 0 };
  lm[5] = { x: 0.46, y: 0.6 + shiftY, z: 0 };
  lm[6] = { x: 0.46, y: 0.5 + shiftY, z: 0 };
  lm[7] = { x: 0.46, y: 0.42 + shiftY, z: 0 };
  lm[8] = { x: 0.46, y: 0.34 + shiftY, z: 0 };
  lm[9] = { x: 0.52, y: 0.6 + shiftY, z: 0 };
  lm[10] = { x: 0.52 + tipSpread * 0.2, y: 0.5 + shiftY, z: 0 };
  lm[11] = { x: 0.52 + tipSpread * 0.2, y: 0.42 + shiftY, z: 0 };
  lm[12] = { x: 0.52 + tipSpread * 0.2, y: 0.34 + shiftY, z: 0 };
  lm[13] = { x: 0.57, y: 0.61 + shiftY, z: 0 };
  lm[14] = { x: 0.57, y: 0.63 + shiftY, z: 0 };
  lm[15] = { x: 0.57, y: 0.68 + shiftY, z: 0 };
  lm[16] = { x: 0.57, y: 0.72 + shiftY, z: 0 };
  lm[17] = { x: 0.61, y: 0.63 + shiftY, z: 0 };
  lm[18] = { x: 0.61, y: 0.65 + shiftY, z: 0 };
  lm[19] = { x: 0.61, y: 0.7 + shiftY, z: 0 };
  lm[20] = { x: 0.61, y: 0.74 + shiftY, z: 0 };

  return {
    handIndex: 0,
    handedness: 'Right',
    confidence: 0.96,
    landmarks: lm,
    orientation: computeHandOrientation(lm),
  };
}

describe('Gesture scroll/zoom precision, Voiceprint Wake, App Launch & Browser Search Confirmation', () => {
  it('scrolls with TWO_FINGER_MOVE without being hijacked by vertical swipe and triggers TWO_HAND_ZOOM on >=0.008 delta', () => {
    const engine = new LocalGestureEngine();
    const cfg = { ...DEFAULT_GESTURE_CONFIG, enabled: true };

    engine.evaluate([buildTwoFingerHand(0)], 100, cfg, [], false);
    const f2 = engine.evaluate([buildTwoFingerHand(0.05)], 180, cfg, [], false);
    const f3 = engine.evaluate([buildTwoFingerHand(0.11)], 260, cfg, [], false);

    expect(f3.activeGesture).toBe('TWO_FINGER_MOVE');
    expect(f3.mappedAction).toBe('scroll');
    expect(f3.scrollDelta?.dy).toBeGreaterThan(0);
    expect(f2.detectedGesture).not.toBe('SWIPE_DOWN');

    engine.reset();
    const left1 = buildTwoFingerHand(0);
    const right1Base = buildTwoFingerHand(0);
    const right1Landmarks = right1Base.landmarks.map((pt) => ({ ...pt, x: Math.min(0.95, pt.x + 0.2) }));
    const right1: TrackedHand = {
      ...right1Base,
      handIndex: 1,
      handedness: 'Left',
      landmarks: right1Landmarks,
      orientation: computeHandOrientation(right1Landmarks),
    };

    engine.evaluate([left1, right1], 400, cfg, [], false);

    const right2Landmarks = right1.landmarks.map((pt) => ({ ...pt, x: Math.min(0.98, pt.x + 0.025) }));
    const right2: TrackedHand = {
      ...right1,
      landmarks: right2Landmarks,
      orientation: computeHandOrientation(right2Landmarks),
    };
    const zoomSnap = engine.evaluate([left1, right2], 460, cfg, [], false);
    expect(zoomSnap.activeGesture).toBe('TWO_HAND_ZOOM');
    expect(zoomSnap.mappedAction).toBe('zoom_resize');
    expect(zoomSnap.zoomDelta).toBeGreaterThan(0.008);
  });

  it('compares speaker voiceprints accurately and exposes hands-free wake config defaults', () => {
    expect(DEFAULT_VOICE_CONFIG.autoStartWakeListening).toBe(true);
    expect(DEFAULT_VOICE_CONFIG.wakePopoutOnDetect).toBe(true);
    expect(DEFAULT_VOICE_CONFIG.floatingHudVoiceOnly).toBe(false);

    const profile: VoiceSpeakerProfile = {
      ownerLabel: 'Operator',
      enrolledAt: new Date().toISOString(),
      samplePhrase: 'Hey Jarvis, open my workspace',
      pitchHz: 145,
      spectralCentroidHz: 950,
      bandProfile: [0.35, 0.28, 0.18, 0.1, 0.05, 0.04, 0, 0],
      similarityThreshold: 0.72,
    };

    const sameScore = compareVoiceSignatures(
      {
        pitchHz: 148,
        spectralCentroidHz: 960,
        bandProfile: [0.34, 0.29, 0.18, 0.1, 0.05, 0.04, 0, 0],
      },
      profile
    );
    expect(sameScore).toBeGreaterThanOrEqual(profile.similarityThreshold);
    expect(sameScore).toBeGreaterThan(0.9);

    const diffScore = compareVoiceSignatures(
      {
        pitchHz: 295,
        spectralCentroidHz: 2600,
        bandProfile: [0.02, 0.05, 0.1, 0.25, 0.35, 0.23, 0, 0],
      },
      profile
    );
    expect(diffScore).toBeLessThan(profile.similarityThreshold);
  });

  it('handles wake-only ack, notepad STT alias launch, missing-browser check, and spoken fallback confirmation', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();

      const wakeOnly = await host.processVoiceCommand({
        text: 'Jarvis',
        mode: 'WAKE_WORD',
        speakAudio: false,
      });
      expect(wakeOnly.actionTaken).toBe('WAKE_ACK');
      expect(wakeOnly.wakeTriggered).toBe(true);

      const launchNotped = await host.processVoiceCommand({
        text: 'hey jarvis open notped',
        mode: 'WAKE_WORD',
        speakAudio: false,
      });
      expect(['PLAN_EXECUTED', 'APPROVAL_QUEUED']).toContain(launchNotped.actionTaken);
      expect(JSON.stringify(launchNotped.plan)).toContain('notepad.exe');

      const searchMissingBrowser = await host.processVoiceCommand({
        text: 'hey jarvis search quantum computing on vivaldi',
        mode: 'WAKE_WORD',
        speakAudio: false,
      });
      expect(searchMissingBrowser.actionTaken).toBe('CONFIRM_REQUIRED');
      expect(searchMissingBrowser.confirmationPrompt?.query).toBe('quantum computing');

      const confirmYes = await host.processVoiceCommand({
        text: 'yes',
        mode: 'WAKE_WORD',
        speakAudio: false,
      });
      expect(confirmYes.actionTaken).toBe('WEB_SEARCH_READY');
      expect(confirmYes.clientOpenUrl).toBe('https://www.google.com/search?q=quantum%20computing');

      const secondMissing = await host.processVoiceCommand({
        text: 'hey jarvis search python docs in vivaldi',
        mode: 'WAKE_WORD',
        speakAudio: false,
      });
      expect(secondMissing.actionTaken).toBe('CONFIRM_REQUIRED');
      const cancelResult = await host.confirmPendingBrowserSearch('CANCEL');
      expect(cancelResult.confirmationPrompt ?? null).toBeNull();
      expect(cancelResult.intent).toBe('BROWSER_FALLBACK_CANCELLED');
    } finally {
      host.stopSidecar();
    }
  }, 25000);
});
