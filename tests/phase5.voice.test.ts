import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { JarvisHostEngine } from '../server/hostEngine';

const tempDirs: string[] = [];

function createTempHost(): JarvisHostEngine {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-p5-'));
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

describe('Phase 5 Voice & Multilingual Engine', () => {
  it('detects multilingual transcripts + wake words and honors honest capability probes', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();

      const matrix = await host.getVoiceCapabilities({
        browserSttAvailable: true,
        browserVoices: [
          { name: 'Microsoft David', lang: 'en-US', localService: true },
          { name: 'Google हिन्दी', lang: 'hi-IN', localService: false },
        ],
      });
      expect(matrix.languages).toHaveLength(14);
      const en = matrix.languages.find((l) => l.code === 'en-US');
      const ja = matrix.languages.find((l) => l.code === 'ja-JP');
      expect(en?.ttsSupported).toBe(true);
      expect(en?.sttSupported).toBe(true);
      expect(ja?.ttsSupported).toBe(false);

      const hinglish = await host.detectVoiceCommand('Hey Jarvis bhai browser kholo');
      expect(hinglish.language).toBe('hi-Latn');
      expect(hinglish.wakeWordDetected).toBe(true);
      expect(hinglish.commandText).toBe('bhai browser kholo');

      const japanese = await host.detectVoiceCommand('ウィンドウを開いてください');
      expect(japanese.language).toBe('ja-JP');
      expect(japanese.wakeWordDetected).toBe(false);
    } finally {
      host.stopSidecar();
    }
  });

  it('persists voice settings and enforces Emergency Stop & policy gating on mic capture', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();

      const updated = host.updateVoiceConfig({
        ...host.getVoiceConfig(),
        selectedLanguage: 'hi-IN',
        speakingSpeed: 1.3,
        noiseSuppression: true,
        bargeInEnabled: true,
      });
      expect(updated.selectedLanguage).toBe('hi-IN');
      expect(host.getSettings().preferredLanguage).toBe('hi-IN');

      const started = await host.startMic({ mode: 'PUSH_TO_TALK', deviceLabel: 'USB Headset Mic' });
      expect(started.micActive).toBe(true);
      expect(started.phase).toBeGreaterThanOrEqual(5);

      await host.triggerEmergencyStop('ui', 'Phase 5 mic stop test');
      expect(host.getStatus().micActive).toBe(false);

      await expect(
        host.startMic({ mode: 'WAKE_WORD', deviceLabel: 'USB Headset Mic' })
      ).rejects.toThrow(/ERR_EMERGENCY_STOP_ACTIVE/);
    } finally {
      host.stopSidecar();
    }
  });
});
