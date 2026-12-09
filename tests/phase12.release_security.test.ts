import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { JarvisHostEngine } from '../server/hostEngine';

const tempDirs: string[] = [];

function createTempHost(): { engine: JarvisHostEngine; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-p12-'));
  tempDirs.push(dir);
  return { engine: new JarvisHostEngine(dir), dir };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Phase 12 Optimization, Red-Team Security Audit & Release Readiness', () => {
  it('exposes phase 12 status, profiler telemetry, and passing OWASP/red-team audit suite', async () => {
    const { engine } = createTempHost();
    try {
      await engine.startSidecar();
      expect(engine.getStatus().phase).toBe(12);

      const profiler = await engine.getProfilerSnapshot();
      expect(profiler.nodeHeapUsedMb).toBeGreaterThan(0);
      expect(profiler.nodeRssMb).toBeGreaterThan(0);
      expect(profiler.pythonPid).toBeGreaterThan(0);
      expect(profiler.sidecarLatencyMs).toBeGreaterThanOrEqual(0);

      const audit = await engine.runFullSecurityAudit();
      expect(audit.overallPassed).toBe(true);
      expect(audit.passedCount).toBe(audit.totalCount);
      expect(audit.redTeamVectorsTested).toBeGreaterThanOrEqual(19);
      expect(audit.dependencySummary.hardcodedSecretsDetected).toBe(0);
    } finally {
      engine.stopSidecar();
    }
  });

  it('creates path-confined DLP-scrubbed state backup snapshots and verifies release readiness', async () => {
    const { engine, dir } = createTempHost();
    try {
      await engine.startSidecar();

      const backup = engine.createStateBackupSnapshot();
      expect(backup.backupFile.startsWith('state-backup-')).toBe(true);
      expect(backup.backupFile.endsWith('.json.bak')).toBe(true);

      const backupPath = path.resolve(dir, backup.backupFile);
      expect(fs.existsSync(backupPath)).toBe(true);
      const raw = fs.readFileSync(backupPath, 'utf8');
      const digest = crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
      expect(digest).toBe(backup.sha256);

      const readiness = engine.getReleaseReadiness();
      expect(readiness.phase).toBe(12);
      expect(readiness.version).toBe('1.0.0');
      expect(readiness.tauriConfigured).toBe(true);
      expect(readiness.nsisAndMsiTargetsReady).toBe(true);
      expect(readiness.updaterEd25519Configured).toBe(true);
      expect(readiness.androidCompanionScaffoldReady).toBe(true);
      expect(readiness.auditChainValid).toBe(true);
      expect(readiness.lastBackupFile).toBe(backup.backupFile);
      expect(readiness.artifacts.every((a) => a.verified)).toBe(true);
    } finally {
      engine.stopSidecar();
    }
  });

  it('plans and verifies system.release_audit via the Phase 12 AI Brain', async () => {
    const { engine } = createTempHost();
    try {
      await engine.startSidecar();

      const { plan } = await engine.submitAiPrompt({
        prompt: 'Run Phase 12 security audit and profiler check',
        provider: 'local',
        cloudConsentGranted: false,
      });
      expect(plan.intent).toBe('RELEASE_SECURITY_AUDIT');
      expect(plan.steps.some((s) => s.toolName === 'system.release_audit')).toBe(true);

      const executed = await engine.executeAiPlan(plan.id);
      expect(executed.plan.status).toBe('COMPLETED');
      const step = executed.plan.steps.find((s) => s.toolName === 'system.release_audit');
      expect(step?.status).toBe('VERIFIED');
      expect(step?.verification?.verified).toBe(true);
      expect(step?.outputSummary).toContain('Phase 12 audit PASSED');
    } finally {
      engine.stopSidecar();
    }
  });
});
