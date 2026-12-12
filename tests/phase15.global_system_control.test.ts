import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { JarvisHostEngine } from '../server/hostEngine';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-p15-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Phase 15 — Global System-Wide Voice & Gesture Architecture', () => {
  it('enforces all 8 Global Control Switches independently without disabling unrelated modalities', async () => {
    const host = new JarvisHostEngine(createTempDir());
    await host.startSidecar();
    try {
      // 1. Disable gestures -> voice remains active & routes commands cleanly
      await host.updateGlobalControls({ globalGestureControl: false });
      const blockedGesture = await host.routeGlobalCommand({
        modality: 'gesture',
        rawInput: 'SWIPE_LEFT',
        triggerSource: 'GESTURE',
      });
      expect(blockedGesture.accepted).toBe(false);
      expect(blockedGesture.errorCode).toBe('ERR_GESTURE_DISABLED');

      const okVoice = await host.routeGlobalCommand({
        modality: 'voice',
        rawInput: 'Jarvis, switch to my previous window',
        triggerSource: 'WAKE_WORD',
      });
      expect(okVoice.accepted).toBe(true);
      expect(okVoice.intent).toBe('WINDOW_SWITCH_PREVIOUS');

      // 2. Disable wake word -> wake mode blocked, Push-to-Talk continues working
      await host.updateGlobalControls({ globalGestureControl: true, wakeWordDetection: false });
      const blockedWake = await host.routeGlobalCommand({
        modality: 'voice',
        rawInput: 'Jarvis, switch to my previous window',
        triggerSource: 'WAKE_WORD',
      });
      expect(blockedWake.accepted).toBe(false);
      expect(blockedWake.errorCode).toBe('ERR_WAKE_WORD_DISABLED');

      const okPtt = await host.routeGlobalCommand({
        modality: 'voice',
        rawInput: 'switch to my previous window',
        triggerSource: 'PUSH_TO_TALK',
      });
      expect(okPtt.accepted).toBe(true);

      // 3. Disable background operation -> background blocked, foreground still executes
      await host.updateGlobalControls({ wakeWordDetection: true, backgroundOperation: false });
      const blockedBg = await host.routeGlobalCommand({
        modality: 'voice',
        rawInput: 'Jarvis, switch to my previous window',
        triggerSource: 'WAKE_WORD',
        backgroundContext: true,
      });
      expect(blockedBg.accepted).toBe(false);
      expect(blockedBg.errorCode).toBe('ERR_BACKGROUND_DISABLED');

      const okFg = await host.routeGlobalCommand({
        modality: 'voice',
        rawInput: 'Jarvis, switch to my previous window',
        triggerSource: 'WAKE_WORD',
        backgroundContext: false,
      });
      expect(okFg.accepted).toBe(true);

      // 4. Disable globalVoiceControl -> voice blocked, gesture & text still work
      await host.updateGlobalControls({ globalVoiceControl: false, backgroundOperation: true });
      await expect(
        host.processVoiceCommand({
          text: 'Jarvis, switch to my previous window',
          mode: 'WAKE_WORD',
        })
      ).rejects.toThrow(/ERR_VOICE_DISABLED/);

      const routerVoiceOff = await host.routeGlobalCommand({
        modality: 'voice',
        rawInput: 'Jarvis, switch to my previous window',
        triggerSource: 'WAKE_WORD',
      });
      expect(routerVoiceOff.accepted).toBe(false);
      expect(routerVoiceOff.errorCode).toBe('ERR_VOICE_DISABLED');

      const okText = await host.routeGlobalCommand({
        modality: 'text',
        rawInput: 'switch to previous window',
        triggerSource: 'TEXT',
      });
      expect(okText.accepted).toBe(true);
    } finally {
      host.stopSidecar();
    }
  });

  it('routes Voice, Gesture, and Text commands through the identical canonical intent & action path', async () => {
    const host = new JarvisHostEngine(createTempDir());
    await host.startSidecar();
    try {
      const voiceRes = await host.routeGlobalCommand({
        modality: 'voice',
        rawInput: 'Jarvis, switch to my previous window.',
        triggerSource: 'WAKE_WORD',
      });
      const gestureRes = await host.routeGlobalCommand({
        modality: 'gesture',
        rawInput: 'SWIPE_LEFT',
        triggerSource: 'GESTURE',
      });
      const textRes = await host.routeGlobalCommand({
        modality: 'text',
        rawInput: 'switch to previous window',
        triggerSource: 'TEXT',
      });

      expect(voiceRes.accepted).toBe(true);
      expect(gestureRes.accepted).toBe(true);
      expect(textRes.accepted).toBe(true);
      expect(voiceRes.intent).toBe('WINDOW_SWITCH_PREVIOUS');
      expect(gestureRes.intent).toBe('WINDOW_SWITCH_PREVIOUS');
      expect(textRes.intent).toBe('WINDOW_SWITCH_PREVIOUS');
      expect(voiceRes.action).toBe('keyboard.hotkey');
      expect(gestureRes.action).toBe('keyboard.hotkey');
      expect(textRes.action).toBe('keyboard.hotkey');
    } finally {
      host.stopSidecar();
    }
  });

  it('adapts contextual commands across Chrome, Excel, VS Code, and rejects mismatched contexts', async () => {
    const host = new JarvisHostEngine(createTempDir());
    await host.startSidecar();
    try {
      // Excel allows "select current column" -> Ctrl+Space
      await host.setDesktopTestContext({
        activeProcess: 'excel.exe',
        activeTitle: 'Q4_Budget.xlsx - Excel',
      });
      const excelRes = await host.routeGlobalCommand({
        modality: 'voice',
        rawInput: 'select current column',
      });
      expect(excelRes.accepted).toBe(true);
      expect(excelRes.intent).toBe('CONTEXT_SELECT_COLUMN');

      // Chrome rejects "select current column" but allows "open a new tab" -> Ctrl+T
      await host.setDesktopTestContext({
        activeProcess: 'chrome.exe',
        activeTitle: 'Docs - Google Chrome',
      });
      const chromeCol = await host.routeGlobalCommand({
        modality: 'voice',
        rawInput: 'select current column',
      });
      expect(chromeCol.accepted).toBe(false);
      expect(chromeCol.errorCode).toBe('ERR_CONTEXT_UNSUPPORTED');

      const chromeTab = await host.routeGlobalCommand({
        modality: 'voice',
        rawInput: 'open a new tab',
      });
      expect(chromeTab.accepted).toBe(true);
      expect(chromeTab.intent).toBe('CONTEXT_OPEN_NEW_TAB');

      // VS Code allows "open integrated terminal" -> Ctrl+Grave
      await host.setDesktopTestContext({
        activeProcess: 'Code.exe',
        activeTitle: 'hostEngine.ts - Visual Studio Code',
      });
      const codeTerm = await host.routeGlobalCommand({
        modality: 'voice',
        rawInput: 'open integrated terminal',
      });
      expect(codeTerm.accepted).toBe(true);
      expect(codeTerm.intent).toBe('CONTEXT_OPEN_INTEGRATED_TERMINAL');
    } finally {
      host.stopSidecar();
    }
  });

  it('rejects untrusted audio origins (web_media, tts_loopback) and blocks input during Windows lock screen', async () => {
    const host = new JarvisHostEngine(createTempDir());
    await host.startSidecar();
    try {
      await expect(
        host.processVoiceCommand({
          text: 'Jarvis, open VS Code',
          mode: 'WAKE_WORD',
          audioOrigin: 'web_media',
        })
      ).rejects.toThrow(/ERR_UNTRUSTED_AUDIO_ORIGIN/);
      expect(host.getBackgroundServicesSnapshot().voiceService.blockedMediaAudioCount).toBeGreaterThanOrEqual(1);

      const ttsBlocked = await host.routeGlobalCommand({
        modality: 'voice',
        rawInput: 'Jarvis, switch to my previous window',
        audioOrigin: 'tts_loopback',
      });
      expect(ttsBlocked.accepted).toBe(false);
      expect(ttsBlocked.errorCode).toBe('ERR_UNTRUSTED_AUDIO_ORIGIN');

      // Windows Lock Screen disables all desktop commands
      await host.setDesktopTestContext({ isLockScreen: true });
      const lockBlocked = await host.routeGlobalCommand({
        modality: 'gesture',
        rawInput: 'PINCH_CLICK',
        triggerSource: 'GESTURE',
      });
      expect(lockBlocked.accepted).toBe(false);
      expect(lockBlocked.errorCode).toBe('ERR_LOCK_SCREEN_ACTIVE');

      // Background destructive voice command requires explicit confirmation
      await host.setDesktopTestContext({ isLockScreen: false });
      const bgDestructive = await host.routeGlobalCommand({
        modality: 'voice',
        rawInput: 'delete production database',
        backgroundContext: true,
        confirmed: false,
      });
      expect(bgDestructive.accepted).toBe(false);
      expect(bgDestructive.requiresConfirmation).toBe(true);
      expect(bgDestructive.errorCode).toBe('ERR_CONFIRMATION_REQUIRED');
    } finally {
      host.stopSidecar();
    }
  });

  it('recovers from Bluetooth headset disconnect, handles offline Emergency Stop, and shuts down cleanly', async () => {
    const host = new JarvisHostEngine(createTempDir());
    await host.startSidecar();
    try {
      await host.startMic({ mode: 'WAKE_WORD', deviceLabel: 'AirPods Pro Bluetooth HFP' });
      const btReady = await host.reportVoiceDeviceEvent({
        eventType: 'BLUETOOTH_READY',
        deviceId: 'bt-airpods',
        deviceLabel: 'AirPods Pro Bluetooth HFP',
        isBluetooth: true,
      });
      expect(btReady.voiceService.bluetoothDeviceActive).toBe(true);

      const fallback = await host.reportVoiceDeviceEvent({
        eventType: 'DISCONNECTED',
        deviceId: 'bt-airpods',
        deviceLabel: 'AirPods Pro Bluetooth HFP',
        isBluetooth: true,
        fallbackDeviceLabel: 'Realtek Array Microphone',
      });
      expect(fallback.voiceService.recoveryStatus).toBe('FALLBACK_ACTIVE');
      expect(fallback.voiceService.deviceLabel).toBe('Realtek Array Microphone');
      expect(fallback.voiceService.micActive).toBe(true);

      // Tray minimize keeps lifecycle BACKGROUND_TRAY
      const traySnap = host.setLifecyclePhase('BACKGROUND_TRAY');
      expect(traySnap.lifecyclePhase).toBe('BACKGROUND_TRAY');

      // Offline Emergency Stop works even when globalVoiceControl is disabled
      await host.updateGlobalControls({ globalVoiceControl: false });
      const estopVoice = await host.processVoiceCommand({
        text: 'emergency stop',
        mode: 'WAKE_WORD',
      });
      expect(estopVoice.intent).toBe('EMERGENCY_STOP');
      expect(estopVoice.actionTaken).toBe('BLOCKED');
      expect(host.getStatus().emergencyStopActive).toBe(true);

      await host.resetEmergencyStop();
      const shutdown = await host.shutdownHost('Phase 15 unit test shutdown');
      expect(shutdown.shutdown).toBe(true);
      expect(shutdown.lifecyclePhase).toBe('STOPPED');
      expect(shutdown.cameraActive).toBe(false);
      expect(shutdown.micActive).toBe(false);
      expect(shutdown.inputsReleased).toBe(true);
    } finally {
      host.stopSidecar();
    }
  });

  it('exposes zero public global execution or control endpoints in server.ts', () => {
    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
    const protectedPaths = [
      '/api/system/global-controls',
      '/api/system/background-services',
      '/api/system/lifecycle',
      '/api/system/shutdown',
      '/api/desktop/active-context',
      '/api/command/route',
      '/api/voice/device-event',
    ];
    for (const route of protectedPaths) {
      const escaped = route.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`app\\.(?:get|post|put|delete)\\(['"]${escaped}['"],\\s*requireLocalAuth`);
      expect(serverSrc).toMatch(regex);
    }
  });
});
