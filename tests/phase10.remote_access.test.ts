import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { JarvisHostEngine } from '../server/hostEngine';

const tempDirs: string[] = [];

function createTempHost(): JarvisHostEngine {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-p10-'));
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

describe('Phase 10 Secure Remote Access, Ed25519 Pairing & Revocation Parity', () => {
  it('enforces outbound-only encrypted gateway config and authenticates Ed25519 device pairing', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();
      expect(host.getStatus().phase).toBeGreaterThanOrEqual(10);

      const initialRemote = host.getRemoteStatus();
      expect(initialRemote.tunnelState).toBe('DISCONNECTED');
      expect(initialRemote.rawInboundPortsExposed).toBe(false);
      expect(initialRemote.lastAuditChecks.every((c) => c.passed)).toBe(true);

      // Rejects plaintext ws:// and prohibited bind/metadata hosts
      await expect(
        host.updateRemoteConfig({
          enabled: false,
          relayMode: 'WSS_E2EE_RELAY',
          relayUrl: 'ws://0.0.0.0:9000/raw',
          tokenTtlSec: 900,
          requireE2eeEnvelope: true,
          rawInboundPortsExposed: false,
        })
      ).rejects.toThrow();

      // Generate real Ed25519 keypair + rogue keypair
      const companionKeys = crypto.generateKeyPairSync('ed25519');
      const rogueKeys = crypto.generateKeyPairSync('ed25519');
      const pubPem = companionKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString();

      const ticket = host.createPairingTicket([
        'status.read',
        'screen.preview',
        'voice.command',
        'approvals.decide',
        'terminal.propose',
        'emergency.stop',
      ]);

      const ts = new Date().toISOString();
      const material = `${ticket.id}|${ticket.pairCode}|Pixel Companion|android|${ts}`;

      // Rejects forged signature signed with wrong key
      const badSig = crypto.sign(null, Buffer.from(material, 'utf8'), rogueKeys.privateKey).toString('base64');
      expect(() =>
        host.completeDevicePairing({
          pairingId: ticket.id,
          pairCode: ticket.pairCode,
          deviceName: 'Pixel Companion',
          platform: 'android',
          publicKeyPem: pubPem,
          signatureBase64: badSig,
          timestamp: ts,
        })
      ).toThrow(/ERR_AUTH_INVALID/);

      // Rejects non-Ed25519 RSA key
      const rsaKeys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
      const rsaPem = rsaKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
      expect(() =>
        host.completeDevicePairing({
          pairingId: ticket.id,
          pairCode: ticket.pairCode,
          deviceName: 'Pixel Companion',
          platform: 'android',
          publicKeyPem: rsaPem,
          signatureBase64: badSig,
          timestamp: ts,
        })
      ).toThrow(/ERR_AUTH_INVALID/);

      // Succeeds with valid Ed25519 signature, then ticket is single-use
      const goodSig = crypto
        .sign(null, Buffer.from(material, 'utf8'), companionKeys.privateKey)
        .toString('base64');
      const device = host.completeDevicePairing({
        pairingId: ticket.id,
        pairCode: ticket.pairCode,
        deviceName: 'Pixel Companion',
        platform: 'android',
        publicKeyPem: pubPem,
        signatureBase64: goodSig,
        timestamp: ts,
      });
      expect(device.status).toBe('ACTIVE');
      expect(device.keyFingerprint).toHaveLength(24);

      expect(() =>
        host.completeDevicePairing({
          pairingId: ticket.id,
          pairCode: ticket.pairCode,
          deviceName: 'Replay Clone',
          platform: 'android',
          publicKeyPem: pubPem,
          signatureBase64: goodSig,
          timestamp: ts,
        })
      ).toThrow(/ERR_AUTH_INVALID/);
    } finally {
      host.stopSidecar();
    }
  });

  it('enforces short-lived token TTL, anti-replay nonces, remote terminal approval parity, and revocation', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();

      const companionKeys = crypto.generateKeyPairSync('ed25519');
      const pubPem = companionKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
      const ticket = host.createPairingTicket();
      const ts = new Date().toISOString();
      const pairMat = `${ticket.id}|${ticket.pairCode}|Secure Phone|android|${ts}`;
      const pairSig = crypto
        .sign(null, Buffer.from(pairMat, 'utf8'), companionKeys.privateKey)
        .toString('base64');

      const device = host.completeDevicePairing({
        pairingId: ticket.id,
        pairCode: ticket.pairCode,
        deviceName: 'Secure Phone',
        platform: 'android',
        publicKeyPem: pubPem,
        signatureBase64: pairSig,
        timestamp: ts,
      });

      // Must fail to open session while gateway is disconnected
      expect(() => host.createSessionChallenge({ deviceId: device.id })).toThrow(
        /ERR_PERMISSION_DENIED/
      );

      const connected = await host.connectRemoteGateway();
      expect(connected.tunnelState).toBe('CONNECTED');

      const challenge = host.createSessionChallenge({ deviceId: device.id });
      const chalMat = `${challenge.challengeId}|${challenge.nonce}|${device.id}`;
      const chalSig = crypto
        .sign(null, Buffer.from(chalMat, 'utf8'), companionKeys.privateKey)
        .toString('base64');

      const { session, sessionToken } = host.openRemoteSession({
        deviceId: device.id,
        challengeId: challenge.challengeId,
        nonce: challenge.nonce,
        signatureBase64: chalSig,
        ttlSec: 120,
      });
      expect(session.status).toBe('ACTIVE');
      expect(sessionToken.startsWith('jrem_')).toBe(true);

      // Replaying the same challenge/nonce must fail
      expect(() =>
        host.openRemoteSession({
          deviceId: device.id,
          challengeId: challenge.challengeId,
          nonce: challenge.nonce,
          signatureBase64: chalSig,
        })
      ).toThrow(/ERR_AUTH_INVALID/);

      // Remote screen preview applies DLP scrubbing
      const screenRes = await host.executeRemoteCommand(sessionToken, {
        type: 'screen.preview',
        question: 'Inspect active desktop safely',
      });
      expect(screenRes.commandType).toBe('screen.preview');
      expect(screenRes.e2eeCipher).toBe('AES-256-GCM-HKDF');

      // Remote terminal proposal MUST queue 10-step hash-locked approval instead of running silently
      const proposed = (await host.executeRemoteCommand(sessionToken, {
        type: 'terminal.propose',
        shell: 'node',
        command: 'node -e "console.log(42)"',
        purpose: 'Remote approval parity test',
      })) as {
        requiresApproval: boolean;
        job: { id: string; status: string; hashLocked: boolean };
        approval: { id: string; status: string };
      };
      expect(proposed.requiresApproval).toBe(true);
      expect(proposed.job.status).toBe('PENDING_APPROVAL');
      expect(proposed.job.hashLocked).toBe(true);
      expect(proposed.approval.status).toBe('PENDING');

      // Remote approve parity executes the terminal job and records remote actor in audit log
      const decided = (await host.executeRemoteCommand(sessionToken, {
        type: 'approvals.decide',
        approvalId: proposed.approval.id,
        decision: 'APPROVE',
      })) as { approval: { status: string } };
      expect(decided.approval.status).toBe('EXECUTED');
      expect(host.queryAudit().some((a) => a.actor === 'remote:Secure Phone')).toBe(true);

      // Token expiry check (simulate time past 120s TTL)
      await expect(
        host.executeRemoteCommand(
          sessionToken,
          { type: 'status.read' },
          { nowMs: Date.now() + 180_000 }
        )
      ).rejects.toThrow(/ERR_APPROVAL_EXPIRED/);

      // Re-open fresh session and test immediate device revocation + Emergency Stop disconnect
      const ch2 = host.createSessionChallenge({ deviceId: device.id });
      const sig2 = crypto
        .sign(null, Buffer.from(`${ch2.challengeId}|${ch2.nonce}|${device.id}`, 'utf8'), companionKeys.privateKey)
        .toString('base64');
      const { session: sess2, sessionToken: tok2 } = host.openRemoteSession({
        deviceId: device.id,
        challengeId: ch2.challengeId,
        nonce: ch2.nonce,
        signatureBase64: sig2,
      });

      host.revokeRemoteSession(sess2.id);
      await expect(host.executeRemoteCommand(tok2, { type: 'status.read' })).rejects.toThrow(
        /ERR_AUTH_INVALID/
      );

      const ch3 = host.createSessionChallenge({ deviceId: device.id });
      const sig3 = crypto
        .sign(null, Buffer.from(`${ch3.challengeId}|${ch3.nonce}|${device.id}`, 'utf8'), companionKeys.privateKey)
        .toString('base64');
      const { sessionToken: tok3 } = host.openRemoteSession({
        deviceId: device.id,
        challengeId: ch3.challengeId,
        nonce: ch3.nonce,
        signatureBase64: sig3,
      });

      // Remote Emergency Stop disconnects tunnel & revokes active session
      await host.executeRemoteCommand(tok3, {
        type: 'emergency.stop',
        reason: 'Remote kill-switch verification',
      });
      expect(host.getRemoteStatus().tunnelState).toBe('EMERGENCY_LOCKED');
      await expect(host.connectRemoteGateway()).rejects.toThrow(/ERR_EMERGENCY_STOP_ACTIVE/);

      // Device revocation permanently invalidates companion
      host.revokeRemoteDevice(device.id);
      const revokedDev = host.listPairedDevices().find((d) => d.id === device.id);
      expect(revokedDev?.status).toBe('REVOKED');
    } finally {
      host.stopSidecar();
    }
  });

  it('executes Phase 10 remote.status AI Brain tool safely', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();
      const { plan } = await host.submitAiPrompt({
        prompt: 'Check remote access gateway and paired devices',
        provider: 'local',
        cloudConsentGranted: false,
      });
      const exec = await host.executeAiPlan(plan.id);
      expect(exec.plan.status).toBe('COMPLETED');
      expect(
        exec.plan.steps.some((step) => step.toolName === 'remote.status' && step.status === 'VERIFIED')
      ).toBe(true);
    } finally {
      host.stopSidecar();
    }
  });
});
