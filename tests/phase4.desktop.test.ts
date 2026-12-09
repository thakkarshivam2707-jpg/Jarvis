import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { JarvisHostEngine } from '../server/hostEngine';

const tempDirs: string[] = [];

function createTempHost(): JarvisHostEngine {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-p4-'));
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

describe('Phase 4 Windows Desktop Control & Approval Gate', () => {
  it('moves windows across multi-monitor bounds and executes allowlisted apps through Python sidecar', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();
      const initial = await host.getDesktopState();
      expect(initial.monitors.length).toBeGreaterThanOrEqual(2);

      const moveRes = await host.executeDesktopAction({
        action: 'window.move_to_monitor',
        params: { hwnd: '0x002B04', monitorId: 'mon_2' },
        source: 'ui',
      });
      expect(moveRes.status).toBe('EXECUTED');
      const movedWin = moveRes.snapshot?.windows.find((w) => w.hwnd === '0x002B04');
      expect(movedWin?.monitorId).toBe('mon_2');

      const launchRes = await host.executeDesktopAction({
        action: 'app.launch',
        params: { executable: 'code.exe' },
        source: 'ui',
      });
      expect(launchRes.status).toBe('EXECUTED');
      expect(launchRes.snapshot?.lastActionResult).toContain('code.exe');

      // Non-allowlisted executable must be rejected
      await expect(
        host.executeDesktopAction({
          action: 'app.launch',
          params: { executable: 'powershell.exe' },
          source: 'ui',
        })
      ).rejects.toThrow(/ERR_PERMISSION_DENIED/);
    } finally {
      host.stopSidecar();
    }
  });

  it('queues ASK-scoped desktop actions into ApprovalRequest and executes only after APPROVE', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();
      const queued = await host.executeDesktopAction({
        action: 'keyboard.type',
        params: { text: 'Build verified' },
        source: 'ui',
      });
      expect(queued.status).toBe('PENDING_APPROVAL');
      expect(queued.approval?.status).toBe('PENDING');
      expect(host.getStatus().pendingApprovalsCount).toBe(1);

      const approved = await host.decideApproval(queued.approval!.id, 'APPROVE');
      expect(approved.approval.status).toBe('EXECUTED');
      expect(approved.snapshot?.lastActionResult).toContain('keyboard.type');
      expect(host.getStatus().pendingApprovalsCount).toBe(0);
    } finally {
      host.stopSidecar();
    }
  });

  it('blocks secret leaks via DLP, policy DENY rules, and Emergency Stop', async () => {
    const host = createTempHost();
    try {
      await host.startSidecar();

      await expect(
        host.executeDesktopAction({
          action: 'clipboard.write',
          params: { text: 'api_key=sk-live-1234567890abcdef1234' },
          source: 'ui',
        })
      ).rejects.toThrow(/ERR_SECRET_DETECTED/);

      host.addPolicy({
        scope: 'desktop.control',
        targetPattern: '*',
        decision: 'DENY',
        maxDataClass: 'PERSONAL',
      });

      await expect(
        host.executeDesktopAction({
          action: 'mouse.click',
          params: { x: 0.5, y: 0.5 },
          source: 'gesture',
        })
      ).rejects.toThrow(/ERR_PERMISSION_DENIED/);

      await host.triggerEmergencyStop('ui', 'Phase 4 stop test');
      await expect(
        host.executeDesktopAction({
          action: 'app.launch',
          params: { executable: 'notepad.exe' },
          source: 'ui',
        })
      ).rejects.toThrow(/ERR_EMERGENCY_STOP_ACTIVE/);
    } finally {
      host.stopSidecar();
    }
  });
});
