import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  OctagonAlert,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  XCircle,
} from 'lucide-react';
import { TerminalJob, TerminalShell } from '../../packages/shared-contracts/src/index';
import { useJarvis } from '../state/JarvisContext';

const QUICK_COMMANDS: Array<{ shell: TerminalShell; command: string; purpose: string }> = [
  {
    shell: 'python',
    command: '-c "import platform; print(platform.platform(), platform.python_version())"',
    purpose: 'Inspect Python runtime environment and host OS details.',
  },
  {
    shell: 'node',
    command: '-e "console.log({ node: process.version, arch: process.arch })"',
    purpose: 'Inspect active Node.js runtime architecture and version.',
  },
  {
    shell: 'git',
    command: 'status --short',
    purpose: 'Inspect current workspace repository working tree status.',
  },
  {
    shell: 'python',
    command: '-c "import time; print(\'started\'); time.sleep(8); print(\'done\')"',
    purpose: 'Test supervised process streaming and instant cancellation.',
  },
];

export function TerminalControlPage() {
  const {
    status,
    terminalRunners,
    terminalJobs,
    proposeTerminal,
    pollTerminal,
    cancelTerminal,
    decideApprovalRequest,
    setActivePage,
  } = useJarvis();

  const [shell, setShell] = useState<TerminalShell>('python');
  const [command, setCommand] = useState<string>('-c "print(\'JARVIS Phase 7 Verified\')"');
  const [workingDir, setWorkingDir] = useState<string>('');
  const [purpose, setPurpose] = useState<string>('');
  const [requestElevation, setRequestElevation] = useState<boolean>(false);
  const [timeoutSec, setTimeoutSec] = useState<number>(30);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const stopped = status?.emergencyStopActive ?? false;
  const activeJob: TerminalJob | null =
    terminalJobs.find((j) => j.id === selectedJobId) ?? terminalJobs[0] ?? null;

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const handlePropose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!command.trim() || busy || stopped) return;
    setBusy(true);
    setErrMsg(null);
    try {
      const { job } = await proposeTerminal({
        shell,
        command: command.trim(),
        workingDir: workingDir.trim() || undefined,
        purpose: purpose.trim() || undefined,
        requestElevation,
        timeoutSec,
      });
      setSelectedJobId(job.id);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to propose terminal command.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveAndRun = async (approvalId: string) => {
    setBusy(true);
    setErrMsg(null);
    try {
      await decideApprovalRequest(approvalId, 'APPROVE');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Terminal approval execution failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeny = async (approvalId: string) => {
    setBusy(true);
    setErrMsg(null);
    try {
      await decideApprovalRequest(approvalId, 'DENY');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to deny command.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (jobId: string) => {
    setBusy(true);
    setErrMsg(null);
    try {
      await cancelTerminal(jobId);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to cancel running job.');
    } finally {
      setBusy(false);
    }
  };

  const remainingSec =
    activeJob && activeJob.status === 'PENDING_APPROVAL'
      ? Math.max(0, Math.ceil((Date.parse(activeJob.expiresAt) - nowMs) / 1000))
      : 0;

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header & Security Contract Anchor */}
      <section className="rounded-xl border border-cyan-400/20 bg-[#0B1221]/90 p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span>Phase 7 Terminal & SysAdmin</span>
              <span aria-hidden="true">·</span>
              <span>10-Step Command Preview</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-cyan-300">SHA-256 Hash Lock · 60s Single-Use Token</span>
            </div>
            <h1 className="font-[Outfit] text-2xl font-semibold text-white tracking-tight">
              Terminal Control & Supervised Execution
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl">
              Zero silent shell execution. Every command requires workspace confinement validation, a 10-step risk & implication preview, and a cryptographic SHA-256 hash-locked approval before spawning with <span className="font-mono text-slate-100">shell=False</span>.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setActivePage('security-center')}
            className="flex items-center gap-2 px-4 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
            Inspect Audit Ledger
          </button>
        </div>

        {/* Verified Runner Availability Matrix */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 border-t border-white/10 mt-5 pt-4 text-xs">
          {terminalRunners.map((runner) => (
            <button
              key={runner.shell}
              type="button"
              onClick={() => setShell(runner.shell)}
              className={`p-2.5 rounded-lg border text-left transition-colors ${
                shell === runner.shell
                  ? 'border-cyan-400/45 bg-cyan-500/15 text-white'
                  : 'border-white/10 bg-[#050811] text-slate-300 hover:border-white/25'
              }`}
            >
              <div className="font-mono font-semibold text-[11px]">{runner.shell}</div>
              <div className={`mt-1 text-[10px] font-mono ${runner.available ? 'text-emerald-400' : 'text-slate-500'}`}>
                {runner.available ? 'Installed' : 'Not on Host'}
              </div>
            </button>
          ))}
        </div>
      </section>

      {errMsg && (
        <div className="p-4 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>{errMsg}</span>
          <button
            type="button"
            onClick={() => setErrMsg(null)}
            className="font-medium hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Command Proposal Composer & Recent Jobs */}
        <section className="lg:col-span-5 space-y-6">
          <div className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-white/8 pb-3">
              <Terminal className="w-4 h-4 text-cyan-400" />
              <h2 className="font-[Outfit] text-base font-medium text-white">
                Propose Hash-Locked Command
              </h2>
            </div>

            <form onSubmit={handlePropose} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Runner / Shell</label>
                  <select
                    value={shell}
                    onChange={(e) => setShell(e.target.value as TerminalShell)}
                    className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-100 font-mono"
                  >
                    {terminalRunners.map((r) => (
                      <option key={r.shell} value={r.shell}>
                        {r.shell} {r.available ? '' : '(missing)'}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Timeout (sec)</label>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={timeoutSec}
                    onChange={(e) => setTimeoutSec(Number(e.target.value) || 30)}
                    className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-100 font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Exact Command String</label>
                <textarea
                  rows={2}
                  value={command}
                  disabled={stopped || busy}
                  onChange={(e) => setCommand(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-100 font-mono resize-none"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Working Directory (Optional, Workspace-Confined)
                </label>
                <input
                  type="text"
                  value={workingDir}
                  onChange={(e) => setWorkingDir(e.target.value)}
                  placeholder="Defaults to workspace root"
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-200 font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Plain-English Purpose</label>
                <input
                  type="text"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="Describe why this command is needed..."
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-200"
                />
              </div>

              <label className="flex items-center gap-2 text-slate-300 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requestElevation}
                  onChange={(e) => setRequestElevation(e.target.checked)}
                  className="accent-amber-400"
                />
                <span>Request Just-In-Time OS Elevation (Windows UAC runas)</span>
              </label>

              <button
                type="submit"
                disabled={stopped || busy || !command.trim()}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500/20 border border-cyan-400/45 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-40 transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                Generate 10-Step Approval Preview
              </button>
            </form>

            <div className="border-t border-white/8 pt-3 space-y-1.5">
              <div className="text-[11px] text-slate-400">Safe Test Commands</div>
              <div className="space-y-1.5">
                {QUICK_COMMANDS.map((preset) => (
                  <button
                    key={preset.command}
                    type="button"
                    onClick={() => {
                      setShell(preset.shell);
                      setCommand(preset.command);
                      setPurpose(preset.purpose);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded border border-white/10 bg-[#050811] hover:border-cyan-400/35 text-[11px] text-slate-300 hover:text-white transition-colors"
                  >
                    <span className="font-mono text-cyan-300 mr-2">{preset.shell}</span>
                    <span className="truncate">{preset.purpose}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Job History List */}
          <div className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-3">
            <h2 className="font-[Outfit] text-sm font-medium text-white border-b border-white/8 pb-2.5">
              Recent Supervised Jobs ({terminalJobs.length})
            </h2>
            {terminalJobs.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                No terminal commands proposed yet.
              </div>
            ) : (
              <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                {terminalJobs.map((job) => (
                  <button
                    key={job.id}
                    type="button"
                    onClick={() => setSelectedJobId(job.id)}
                    className={`w-full text-left p-3 rounded-lg border text-xs transition-colors ${
                      activeJob?.id === job.id
                        ? 'border-cyan-400/45 bg-cyan-500/10'
                        : 'border-white/10 bg-[#050811] hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="text-cyan-300">{job.shell} · {job.id}</span>
                      <span
                        className={
                          job.status === 'COMPLETED'
                            ? 'text-emerald-400'
                            : job.status === 'PENDING_APPROVAL'
                              ? 'text-amber-300'
                              : job.status === 'RUNNING'
                                ? 'text-cyan-300'
                                : 'text-rose-400'
                        }
                      >
                        {job.status}
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-200 truncate">
                      {job.command}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right Column: Mandatory 10-Step Preview & Live Stream Console */}
        <section className="lg:col-span-7 rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-3">
            <div>
              <h2 className="font-[Outfit] text-base font-medium text-white">
                10-Step Command Preview & Execution Stream
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {activeJob
                  ? `Job ${activeJob.id} · Status: ${activeJob.status}`
                  : 'Propose a command to review its cryptographic hash lock and security implications.'}
              </p>
            </div>

            {activeJob && (
              <div className="flex items-center gap-2">
                {activeJob.status === 'RUNNING' && (
                  <>
                    <button
                      type="button"
                      onClick={() => void pollTerminal(activeJob.id)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-xs text-slate-200 hover:bg-white/10"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Poll Output
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCancel(activeJob.id)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/45 text-xs font-semibold text-rose-100 hover:bg-rose-500/30"
                    >
                      <OctagonAlert className="w-3.5 h-3.5" />
                      Kill Process
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {!activeJob ? (
            <div className="py-16 text-center text-xs text-slate-400">
              No command selected.
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              {activeJob.implications.destructiveWarning && (
                <div className="p-3.5 rounded-lg border border-rose-500/35 bg-rose-500/10 flex items-start gap-2.5 text-rose-200">
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Destructive Pattern Warning</div>
                    <div className="mt-0.5">{activeJob.implications.destructiveWarning}</div>
                  </div>
                </div>
              )}

              {/* 10-Step Verification Breakdown */}
              <div className="rounded-lg border border-white/10 bg-[#050811] divide-y divide-white/8">
                <div className="p-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <span className="text-slate-400">1. Exact Command</span>
                  <code className="sm:col-span-2 font-mono text-cyan-200 break-all">{activeJob.command}</code>
                </div>
                <div className="p-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <span className="text-slate-400">2. Runner Executable</span>
                  <code className="sm:col-span-2 font-mono text-slate-200 break-all">
                    {activeJob.shell} ({activeJob.resolvedExecutable})
                  </code>
                </div>
                <div className="p-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <span className="text-slate-400">3. Working Directory</span>
                  <code className="sm:col-span-2 font-mono text-slate-200 break-all">{activeJob.workingDir}</code>
                </div>
                <div className="p-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <span className="text-slate-400">4. Stated Purpose</span>
                  <span className="sm:col-span-2 text-slate-200">{activeJob.purpose}</span>
                </div>
                <div className="p-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <span className="text-slate-400">5. Implications (FS / Net / Priv)</span>
                  <div className="sm:col-span-2 space-y-1 text-slate-300">
                    <div>Filesystem: {activeJob.implications.filesystem}</div>
                    <div>Network: {activeJob.implications.network}</div>
                    <div className={activeJob.implications.requiresElevation ? 'text-amber-300' : ''}>
                      Privilege: {activeJob.implications.privilege}
                    </div>
                  </div>
                </div>
                <div className="p-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <span className="text-slate-400">6–7. SHA-256 Command Lock</span>
                  <div className="sm:col-span-2 space-y-1">
                    <div className="font-mono text-[11px] text-emerald-300 break-all flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 shrink-0" />
                      {activeJob.commandHash}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      Single-Use Token: {activeJob.singleUseConsumed ? 'Consumed' : 'Unconsumed'}
                      {activeJob.status === 'PENDING_APPROVAL' ? ` · Expires in ${remainingSec}s` : ''}
                    </div>
                  </div>
                </div>
                <div className="p-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <span className="text-slate-400">8. Parsed Argv (shell=False)</span>
                  <code className="sm:col-span-2 font-mono text-[11px] text-slate-300 break-all">
                    {JSON.stringify(activeJob.argv)}
                  </code>
                </div>
              </div>

              {/* Explicit Per-Command Approval Action Bar */}
              {activeJob.status === 'PENDING_APPROVAL' && activeJob.approvalId && (
                <div className="p-4 rounded-lg border border-amber-400/35 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-amber-100">
                    <Clock className="w-4 h-4 text-amber-300 shrink-0" />
                    <span>
                      Default action is Deny. Approve within <span className="font-mono font-semibold">{remainingSec}s</span> to unlock execution.
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={stopped || busy || remainingSec === 0}
                      onClick={() => void handleApproveAndRun(activeJob.approvalId!)}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500/20 border border-emerald-400/45 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-40"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Approve & Run Once
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeny(activeJob.approvalId!)}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-400/40 bg-rose-500/15 text-xs font-semibold text-rose-100 hover:bg-rose-500/25"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Deny
                    </button>
                  </div>
                </div>
              )}

              {/* Step 9–10: Live Output Stream & Exit Verification */}
              <div className="rounded-lg border border-white/10 bg-[#050811] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-2 font-mono text-[11px]">
                  <span className="text-slate-300 flex items-center gap-1.5">
                    {activeJob.status === 'COMPLETED' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : activeJob.status === 'RUNNING' ? (
                      <RefreshCw className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
                    )}
                    9–10. Live Output Stream (DLP Redacted · UNTRUSTED_DATA)
                  </span>
                  <span className="text-slate-400 tabular-nums">
                    PID: {activeJob.pid ?? '—'} · Exit: {activeJob.exitCode ?? '—'} · DLP Redacted: {activeJob.dlpRedactedCount}
                  </span>
                </div>

                <div>
                  <div className="text-[10px] font-mono text-slate-500 mb-1">STDOUT</div>
                  <pre className="p-3 rounded bg-[#070C18] border border-white/8 font-mono text-[11px] text-emerald-200 whitespace-pre-wrap max-h-48 overflow-y-auto">
                    {activeJob.stdout || '(empty stdout)'}
                  </pre>
                </div>

                {activeJob.stderr && (
                  <div>
                    <div className="text-[10px] font-mono text-rose-400 mb-1">STDERR</div>
                    <pre className="p-3 rounded bg-[#070C18] border border-rose-500/25 font-mono text-[11px] text-rose-200 whitespace-pre-wrap max-h-36 overflow-y-auto">
                      {activeJob.stderr}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
