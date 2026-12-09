import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CompanionSseEvent } from '../packages/shared-contracts/src/index';
import { JarvisHostEngine } from '../server/hostEngine';

const tempDirs: string[] = [];

function createTempHost(): JarvisHostEngine {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-p11-'));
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

describe('Phase 11 Android Companion Push Alerts, Audio Routing & Mobile Parity', () => {
  it('issues jarvis://pair companion URIs, pairs Android Ed25519 keys, and streams live approval push alerts', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();
      expect(host.getStatus().phase).toBeGreaterThanOrEqual(11);

      const events: CompanionSseEvent[] = [];
      const unsubscribe = host.subscribeCompanionEvents((evt) => {
        events.push(evt);
      });

      const ticket = host.createPairingTicket([
        'status.read',
        'screen.preview',
        'voice.command',
        'approvals.decide',
        'terminal.propose',
        'emergency.stop',
      ]);
      expect(ticket.companionUri.startsWith('jarvis://pair?')).toBe(true);
      expect(ticket.companionUri).toContain(ticket.id);
      expect(ticket.companionUri).toContain(ticket.pairCode);
      expect(ticket.companionUri).toContain(ticket.hostFingerprint);

      // Pair genuine Android Ed25519 identity
      const androidKeys = crypto.generateKeyPairSync('ed25519');
      const pubPem = androidKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
      const ts = new Date().toISOString();
      const pairMat = `${ticket.id}|${ticket.pairCode}|Pixel 9 Pro|android|${ts}`;
      const pairSig = crypto
        .sign(null, Buffer.from(pairMat, 'utf8'), androidKeys.privateKey)
        .toString('base64');

      const device = host.completeDevicePairing({
        pairingId: ticket.id,
        pairCode: ticket.pairCode,
        deviceName: 'Pixel 9 Pro',
        platform: 'android',
        publicKeyPem: pubPem,
        signatureBase64: pairSig,
        timestamp: ts,
      });
      expect(device.platform).toBe('android');

      await host.connectRemoteGateway();
      const challenge = host.createSessionChallenge({ deviceId: device.id });
      const chalSig = crypto
        .sign(null, Buffer.from(`${challenge.challengeId}|${challenge.nonce}|${device.id}`, 'utf8'), androidKeys.privateKey)
        .toString('base64');
      const { sessionToken } = host.openRemoteSession({
        deviceId: device.id,
        challengeId: challenge.challengeId,
        nonce: challenge.nonce,
        signatureBase64: chalSig,
      });

      const authRes = host.authenticateCompanionBearer(sessionToken, 'status.read');
      expect(authRes.device.id).toBe(device.id);

      // Remote terminal proposal must enqueue approval + push alert with DLP redaction + SSE emit
      const proposed = (await host.executeRemoteCommand(sessionToken, {
        type: 'terminal.propose',
        shell: 'node',
        command: 'node -e "console.log(123)"',
        purpose: 'Android push test Bearer secretToken1234567890',
      })) as { approval: { id: string } };

      const alerts = host.listCompanionAlerts();
      expect(alerts.length).toBeGreaterThanOrEqual(1);
      const alert = alerts.find((a) => a.approvalId === proposed.approval.id);
      expect(alert).toBeDefined();
      expect(alert?.status).toBe('PENDING');
      expect(alert?.rationale).not.toContain('secretToken1234567890');
      expect(events.some((e) => e.type === 'approval.created')).toBe(true);

      // Acknowledge alert from Android device
      const acked = host.acknowledgeCompanionAlert(alert!.id, device.id);
      expect(acked.acknowledgedByDeviceIds).toContain(device.id);

      // Remote approval updates companion alert status + emits SSE approval.updated
      await host.executeRemoteCommand(sessionToken, {
        type: 'approvals.decide',
        approvalId: proposed.approval.id,
        decision: 'APPROVE',
      });
      const updatedAlert = host.listCompanionAlerts().find((a) => a.id === alert!.id);
      expect(updatedAlert?.status).toBe('EXECUTED');
      expect(events.some((e) => e.type === 'approval.updated')).toBe(true);

      unsubscribe();
    } finally {
      host.stopSidecar();
    }
  });

  it('validates Bluetooth headset & phone audio routes, routes remote voice.command, and locks on Emergency Stop', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();

      const ticket = host.createPairingTicket();
      const keys = crypto.generateKeyPairSync('ed25519');
      const pubPem = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
      const ts = new Date().toISOString();
      const pairSig = crypto
        .sign(null, Buffer.from(`${ticket.id}|${ticket.pairCode}|Pixel Buds Companion|android|${ts}`, 'utf8'), keys.privateKey)
        .toString('base64');
      const device = host.completeDevicePairing({
        pairingId: ticket.id,
        pairCode: ticket.pairCode,
        deviceName: 'Pixel Buds Companion',
        platform: 'android',
        publicKeyPem: pubPem,
        signatureBase64: pairSig,
        timestamp: ts,
      });

      // Rejects secret tokens inside audio endpoint labels
      await expect(
        host.updateCompanionAudioRoute({
          mode: 'BLUETOOTH_HEADSET',
          headsetLabel: 'Buds sk-proj_supersecret1234567890',
          deviceId: device.id,
          micRelayEnabled: true,
          ttsPlaybackOnPhone: true,
        })
      ).rejects.toThrow(/ERR_SECRET_DETECTED/);

      const btRoute = await host.updateCompanionAudioRoute(
        {
          mode: 'BLUETOOTH_HEADSET',
          headsetLabel: 'Pixel Buds Pro HFP',
          deviceId: device.id,
          micRelayEnabled: true,
          ttsPlaybackOnPhone: true,
        },
        'remote:Pixel Buds Companion'
      );
      expect(btRoute.mode).toBe('BLUETOOTH_HEADSET');
      expect(btRoute.headsetLabel).toBe('Pixel Buds Pro HFP');
      expect(host.getCompanionAudioRoute().mode).toBe('BLUETOOTH_HEADSET');

      await host.connectRemoteGateway();
      const ch = host.createSessionChallenge({ deviceId: device.id });
      const chSig = crypto
        .sign(null, Buffer.from(`${ch.challengeId}|${ch.nonce}|${device.id}`, 'utf8'), keys.privateKey)
        .toString('base64');
      const { sessionToken } = host.openRemoteSession({
        deviceId: device.id,
        challengeId: ch.challengeId,
        nonce: ch.nonce,
        signatureBase64: chSig,
      });

      const voiceRes = (await host.executeRemoteCommand(sessionToken, {
        type: 'voice.command',
        transcript: 'Check host status',
        speakAudio: true,
        mode: 'PUSH_TO_TALK',
      })) as {
        commandType: string;
        replyText: string;
        audioRoute: { mode: string; headsetLabel: string };
      };
      expect(voiceRes.commandType).toBe('voice.command');
      expect(typeof voiceRes.replyText).toBe('string');
      expect(voiceRes.replyText.length).toBeGreaterThan(0);
      expect(voiceRes.audioRoute.mode).toBe('BLUETOOTH_HEADSET');

      // Emergency Stop locks audio routing mutations and invalidates remote companion bearer access
      await host.triggerEmergencyStop('remote', 'Companion safety test');
      await expect(
        host.updateCompanionAudioRoute({
          mode: 'PHONE_SPEAKER',
          headsetLabel: 'Phone Speaker',
          deviceId: device.id,
          micRelayEnabled: false,
          ttsPlaybackOnPhone: true,
        })
      ).rejects.toThrow(/ERR_EMERGENCY_STOP_ACTIVE/);

      expect(() => host.authenticateCompanionBearer(sessionToken, 'status.read')).toThrow();
    } finally {
      host.stopSidecar();
    }
  }, 25000);

  it('executes Phase 11 companion.status AI Brain tool safely', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();
      const { plan } = await host.submitAiPrompt({
        prompt: 'Check Android companion audio route and push alerts',
        provider: 'local',
        cloudConsentGranted: false,
      });
      const exec = await host.executeAiPlan(plan.id);
      expect(exec.plan.status).toBe('COMPLETED');
      expect(
        exec.plan.steps.some((step) => step.toolName === 'companion.status' && step.status === 'VERIFIED')
      ).toBe(true);
    } finally {
      host.stopSidecar();
    }
  });
});
