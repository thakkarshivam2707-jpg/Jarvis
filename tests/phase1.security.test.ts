import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PAGE_MANIFEST, redactSecrets } from '../packages/shared-contracts/src/index';
import { JarvisHostEngine, verifyAuditChainRecords } from '../server/hostEngine';

const tempDirs: string[] = [];

function createTempHost(): JarvisHostEngine {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-test-'));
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

describe('Phase 1 Desktop & Security Foundation', () => {
  it('registers all 12 core pages with honest Phase gating', () => {
    expect(PAGE_MANIFEST).toHaveLength(12);
    const enabledInPhase1 = PAGE_MANIFEST.filter((p) => p.enabledInPhase === 1).map((p) => p.id);
    expect(enabledInPhase1).toEqual(['dashboard', 'security-center', 'settings']);
  });

  it('redacts secrets before audit persistence', () => {
    const host = createTempHost();
    const entry = host.appendAudit(
      'user:ui',
      'security',
      'dlp.test',
      'memory',
      'CONFIDENTIAL',
      'SUCCESS',
      { raw: 'Bearer abcdefghijklmnop12345 and AIzaSyDummySecretValue1234567890' }
    );
    const serialized = JSON.stringify(entry.detailsRedacted);
    expect(serialized).not.toContain('abcdefghijklmnop12345');
    expect(serialized).not.toContain('AIzaSyDummySecretValue');
    expect(entry.detailsRedacted._dlpRedactedCount).toBe(2);
  });

  it('detects tampering in the SHA-256 audit hash chain', () => {
    const host = createTempHost();
    host.addPolicy({
      scope: 'fs.workspace.read',
      targetPattern: 'C:\\Projects\\*',
      decision: 'ALLOW',
      maxDataClass: 'PERSONAL',
    });

    const records = host.queryAudit().reverse();
    expect(verifyAuditChainRecords(records).valid).toBe(true);

    // Tamper with a record action
    records[0]!.action = 'tampered.action';
    const tamperedCheck = verifyAuditChainRecords(records);
    expect(tamperedCheck.valid).toBe(false);
    expect(tamperedCheck.brokenAtSeq).toBe(records[0]!.seq);
  });

  it('performs authenticated HMAC handshake and emergency stop with Python sidecar', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();
      const status = host.getStatus();
      expect(status.sidecar.authenticated).toBe(true);
      expect(status.sidecar.status).toBe('READY');
      expect(status.sidecar.pid).toBeTypeOf('number');

      const stopped = await host.triggerEmergencyStop('hotkey', 'Test emergency stop');
      expect(stopped.emergencyStopActive).toBe(true);
      expect(stopped.sidecar.status).toBe('STOPPED');

      const resumed = await host.resetEmergencyStop();
      expect(resumed.emergencyStopActive).toBe(false);
      expect(resumed.sidecar.status).toBe('READY');
    } finally {
      host.stopSidecar();
    }
  });

  it('redacts direct DLP helper inputs accurately', () => {
    const result = redactSecrets('ghp_1234567890abcdef1234567890abcdef');
    expect(result.redactedCount).toBe(1);
    expect(result.matchedTypes).toContain('GITHUB_TOKEN');
    expect(result.sanitized).toBe('[REDACTED:GITHUB_TOKEN]');
  });
});
