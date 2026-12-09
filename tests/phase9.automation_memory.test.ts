import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { JarvisHostEngine } from '../server/hostEngine';

const tempDirs: string[] = [];

function createTempHost(): JarvisHostEngine {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-p9-'));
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

describe('Phase 9 Automation Studio & Zero-Secret Memory Vault', () => {
  it('enforces DLP secret exclusion on memory CRUD, exports clean JSON, and purges safely', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();
      expect(host.getStatus().phase).toBeGreaterThanOrEqual(9);

      const initial = host.listMemoryItems();
      expect(initial.length).toBeGreaterThanOrEqual(1);

      for (const secretSample of [
        'api_key=AIzaSyDummySecretValue1234567890',
        'token=ghp_1234567890abcdefghijklmnop',
        'password=supersecretpassword99',
        '-----BEGIN RSA PRIVATE KEY-----\nABC123\n-----END RSA PRIVATE KEY-----',
      ]) {
        await expect(
          host.upsertMemoryItem({
            category: 'instruction',
            key: 'blocked_secret',
            content: secretSample,
            source: 'explicit_user',
            dataClass: 'PERSONAL',
          })
        ).rejects.toThrow(/ERR_SECRET_DETECTED/);
      }

      const created = await host.upsertMemoryItem({
        category: 'project_context',
        key: 'build_monitor_layout',
        content: 'Keep terminal docked on Primary monitor while coding in VS Code.',
        source: 'explicit_user',
        dataClass: 'PERSONAL',
      });
      expect(created.id).toMatch(/^mem_/);

      const updated = await host.upsertMemoryItem(
        {
          category: 'preference',
          key: 'build_monitor_layout',
          content: 'Keep terminal docked on Secondary monitor for build logs.',
          source: 'explicit_user',
          dataClass: 'PERSONAL',
        },
        created.id
      );
      expect(updated.category).toBe('preference');
      expect(updated.content).toContain('Secondary monitor');

      const exported = host.exportMemoryJson();
      const parsedExport = JSON.parse(exported.json) as {
        zeroSecretsVerified: boolean;
        count: number;
        items: Array<{ id: string }>;
      };
      expect(parsedExport.zeroSecretsVerified).toBe(true);
      expect(parsedExport.count).toBe(host.listMemoryItems().length);
      expect(parsedExport.items.some((m) => m.id === created.id)).toBe(true);

      expect(host.deleteMemoryItem(created.id)).toBe(true);
      expect(host.listMemoryItems().some((m) => m.id === created.id)).toBe(false);

      const purged = host.purgeMemoryItems();
      expect(purged.purgedCount).toBeGreaterThanOrEqual(1);
      expect(host.listMemoryItems()).toHaveLength(0);
    } finally {
      host.stopSidecar();
    }
  });

  it('evaluates workflow conditions, verifies steps, pauses/resumes/cancels, enforces terminal approval, and halts on Emergency Stop', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();

      const wf = host.createWorkflow({
        name: 'Morning Workspace Routine',
        description: 'Checks workspace conditions, pauses briefly, verifies window, and checks git status via approved terminal.',
        enabled: true,
        paused: false,
        trigger: { type: 'MANUAL', value: 'operator' },
        conditions: [
          { id: 'c_stop', kind: 'EMERGENCY_STOP_CLEAR', value: '' },
          { id: 'c_time', kind: 'TIME_AFTER', value: '08:00' },
          { id: 'c_app', kind: 'APP_RUNNING', value: 'code.exe' },
        ],
        steps: [
          {
            id: 's_delay',
            title: 'Warmup Pause',
            type: 'DELAY',
            params: { delayMs: 20 },
            delayBeforeMs: 0,
            verification: { type: 'NONE', target: '' },
          },
          {
            id: 's_verify',
            title: 'Verify VS Code Window',
            type: 'VERIFY_WINDOW',
            params: { target: 'code.exe' },
            delayBeforeMs: 0,
            verification: { type: 'WINDOW_EXISTS', target: 'code.exe' },
          },
          {
            id: 's_term',
            title: 'Check Python Runtime',
            type: 'TERMINAL_PROPOSE',
            params: { shell: 'python', command: 'python3 --version', purpose: 'Verify Python sidecar runtime' },
            delayBeforeMs: 0,
            verification: { type: 'NONE', target: '' },
          },
        ],
      });

      // Deterministic condition failure test
      const blockedRun = await host.runWorkflow(wf.id, 'manual', { currentTimeHhmm: '07:15' });
      expect(blockedRun.status).toBe('FAILED');
      expect(blockedRun.conditionSummary).toContain('07:15');

      // Run passing conditions -> stops at s_term for mandatory 10-step approval
      const run = await host.runWorkflow(wf.id, 'manual', { currentTimeHhmm: '09:30' });
      expect(run.status).toBe('AWAITING_APPROVAL');
      expect(run.stepLogs[0]?.status).toBe('SUCCESS');
      expect(run.stepLogs[1]?.status).toBe('SUCCESS');
      expect(run.stepLogs[1]?.verificationPassed).toBe(true);
      expect(run.stepLogs[2]?.status).toBe('AWAITING_APPROVAL');

      const approvalId = run.stepLogs[2]?.approvalId;
      expect(approvalId).toBeTruthy();

      await host.decideApproval(approvalId!, 'APPROVE');
      const completed = host.listWorkflowRuns().find((r) => r.id === run.id);
      expect(completed?.status).toBe('SUCCESS');
      expect(completed?.stepLogs[2]?.status).toBe('SUCCESS');

      // Pause / Resume / Cancel workflow run during interruptible delay
      const timedWf = host.createWorkflow({
        name: 'Interruptible Delay Routine',
        description: 'Tests mid-run pause, resume, and cancel.',
        enabled: true,
        paused: false,
        trigger: { type: 'MANUAL', value: 'operator' },
        conditions: [{ id: 'c_stop', kind: 'EMERGENCY_STOP_CLEAR', value: '' }],
        steps: [
          {
            id: 's_wait',
            title: 'Timed Wait',
            type: 'DELAY',
            params: { delayMs: 2500 },
            delayBeforeMs: 0,
            verification: { type: 'NONE', target: '' },
          },
          {
            id: 's_after',
            title: 'Post Wait Verification',
            type: 'VERIFY_WINDOW',
            params: { target: 'code.exe' },
            delayBeforeMs: 0,
            verification: { type: 'WINDOW_EXISTS', target: 'code.exe' },
          },
        ],
      });

      const runPromise = host.runWorkflow(timedWf.id, 'manual');
      await new Promise((r) => setTimeout(r, 40));
      const activeRun = host.listWorkflowRuns().find((r) => r.workflowId === timedWf.id)!;
      expect(activeRun.status).toBe('RUNNING');

      const paused = host.pauseWorkflowRun(activeRun.id);
      expect(paused.status).toBe('PAUSED');
      await runPromise;

      const cancelled = host.cancelWorkflowRun(activeRun.id);
      expect(cancelled.status).toBe('CANCELLED');

      // Resume capability on a newly paused run, followed by Emergency Stop
      const runPromise2 = host.runWorkflow(timedWf.id, 'manual');
      await new Promise((r) => setTimeout(r, 40));
      const activeRun2 = host.listWorkflowRuns()[0]!;
      host.pauseWorkflowRun(activeRun2.id);
      await runPromise2;

      await host.triggerEmergencyStop('ui', 'Phase 9 halt verification');
      const haltedRun2 = host.listWorkflowRuns().find((r) => r.id === activeRun2.id);
      expect(haltedRun2?.status).toBe('CANCELLED');

      await expect(host.resumeWorkflowRun(activeRun2.id)).rejects.toThrow(/ERR_EMERGENCY_STOP_ACTIVE/);
    } finally {
      host.stopSidecar();
    }
  });

  it('generates non-auto-executing proactive suggestions and executes Phase 9 AI Brain tools', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();

      const suggestions = await host.getProactiveSuggestions();
      expect(suggestions.length).toBeGreaterThanOrEqual(1);
      for (const s of suggestions) {
        expect(s.autoExecute).toBe(false);
        expect(s.draftWorkflow.steps.length).toBeGreaterThanOrEqual(1);
      }

      const { plan } = await host.submitAiPrompt({
        prompt: 'Suggest automation workflows and inspect my saved memory',
        provider: 'local',
        cloudConsentGranted: false,
      });
      const exec = await host.executeAiPlan(plan.id);
      expect(exec.plan.status).toBe('COMPLETED');
      expect(
        exec.plan.steps.some((step) => step.toolName === 'automation.suggest' && step.status === 'VERIFIED')
      ).toBe(true);
      expect(
        exec.plan.steps.some((step) => step.toolName === 'memory.list' && step.status === 'VERIFIED')
      ).toBe(true);
    } finally {
      host.stopSidecar();
    }
  });
});
