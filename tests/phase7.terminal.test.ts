import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { JarvisHostEngine } from '../server/hostEngine';

const tempDirs: string[] = [];

function createTempHost(): JarvisHostEngine {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-p7-'));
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

describe('Phase 7 Terminal & System Administration', () => {
  it('enforces 10-step proposal, hash-locked approval, single-use execution, DLP scrubbing, and audit logging', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();
      expect(host.getStatus().phase).toBeGreaterThanOrEqual(7);

      const runners = await host.getTerminalCapabilities();
      expect(runners.map((r) => r.shell)).toEqual(
        expect.arrayContaining(['powershell', 'cmd', 'python', 'node', 'git', 'docker', 'ssh', 'bash'])
      );

      // Block directory traversal and secret leakage on proposal
      await expect(
        host.proposeTerminalCommand({
          shell: 'python',
          command: '-c "print(1)"',
          workingDir: '../../etc',
        })
      ).rejects.toThrow(/ERR_PERMISSION_DENIED/);

      await expect(
        host.proposeTerminalCommand({
          shell: 'python',
          command: '-c "print(\'AIzaSyB1234567890abcdefghijklmnop\')"',
        })
      ).rejects.toThrow(/ERR_SECRET_DETECTED/);

      const { job, approval } = await host.proposeTerminalCommand({
        shell: 'python',
        command: '-c "print(\'jarvis-p7-ok\'); print(\'secret=\' + \'topsecret999\')"',
        purpose: 'Verify hash-locked Python execution and stdout DLP redaction',
      });
      expect(job.status).toBe('PENDING_APPROVAL');
      expect(job.hashLocked).toBe(true);
      expect(job.singleUseConsumed).toBe(false);
      expect(approval.requestType).toBe('TERMINAL_CMD');

      // Mismatched hash must be refused at sidecar level
      await expect(
        host.callSidecar('terminal.start', {
          jobId: 'tamper_test',
          shell: job.shell,
          workingDir: job.workingDir,
          command: job.command,
          expectedHash: 'f'.repeat(64),
        })
      ).rejects.toThrow(/ERR_COMMAND_HASH_MISMATCH/);

      // Approve and execute exact hash-locked command
      await host.decideApproval(approval.id, 'APPROVE');

      let polled = await host.pollTerminalJob(job.id);
      for (let i = 0; i < 20 && polled.status === 'RUNNING'; i += 1) {
        await new Promise((r) => setTimeout(r, 50));
        polled = await host.pollTerminalJob(job.id);
      }

      expect(polled.status).toBe('COMPLETED');
      expect(polled.exitCode).toBe(0);
      expect(polled.singleUseConsumed).toBe(true);
      expect(polled.stdout).toContain('jarvis-p7-ok');
      expect(polled.stdout).toContain('[REDACTED_SECRET]');
      expect(polled.stdout).not.toContain('topsecret999');

      // Reusing approval is rejected
      await expect(host.decideApproval(approval.id, 'APPROVE')).rejects.toThrow(/already EXECUTED/);

      const audit = host.queryAudit({ module: 'terminal' });
      expect(audit.some((e) => e.action === 'terminal.executed' && e.outcome === 'SUCCESS')).toBe(true);
    } finally {
      host.stopSidecar();
    }
  });

  it('supports process cancellation, Emergency Stop termination, and UAC elevation gating', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();

      // UAC elevation flags ELEVATION requestType cleanly and refuses unverified non-Win32 elevation
      const elev = await host.proposeTerminalCommand({
        shell: 'python',
        command: '-c "print(1)"',
        requestElevation: true,
      });
      expect(elev.approval.requestType).toBe('ELEVATION');
      expect(elev.job.implications.requiresElevation).toBe(true);
      if (process.platform !== 'win32') {
        await expect(host.decideApproval(elev.approval.id, 'APPROVE')).rejects.toThrow(
          /ERR_PERMISSION_DENIED/
        );
      }

      // Kill/Cancel active process
      const { job, approval } = await host.proposeTerminalCommand({
        shell: 'python',
        command: '-c "import time; time.sleep(15)"',
      });
      await host.decideApproval(approval.id, 'APPROVE');
      const cancelled = await host.cancelTerminalJob(job.id);
      expect(cancelled.status).toBe('CANCELLED');

      // Emergency Stop halts active processes and blocks proposals
      const { job: job2, approval: apr2 } = await host.proposeTerminalCommand({
        shell: 'python',
        command: '-c "import time; time.sleep(15)"',
      });
      await host.decideApproval(apr2.id, 'APPROVE');
      await host.triggerEmergencyStop('ui', 'Phase 7 kill test');
      const stoppedJob = await host.pollTerminalJob(job2.id);
      expect(stoppedJob.status).toBe('CANCELLED');

      await expect(
        host.proposeTerminalCommand({
          shell: 'python',
          command: '-c "print(1)"',
        })
      ).rejects.toThrow(/ERR_EMERGENCY_STOP_ACTIVE/);
    } finally {
      host.stopSidecar();
    }
  });
});
