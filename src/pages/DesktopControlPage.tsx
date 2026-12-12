import React, { useState } from 'react';
import {
  AppWindow,
  Check,
  Clipboard,
  Hand,
  Keyboard,
  Maximize2,
  Minimize2,
  Monitor,
  MousePointerClick,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { DesktopActionType } from '../../packages/shared-contracts/src/index';
import { useJarvis } from '../state/JarvisContext';

export function DesktopControlPage() {
  const {
    status,
    desktopState,
    allowedApps,
    approvals,
    gestureControlArmed,
    setGestureControlArmed,
    runDesktopAction,
    decideApprovalRequest,
    addAllowlistedApp,
    removeAllowlistedApp,
    refreshAll,
  } = useJarvis();

  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'pending' | 'error'; message: string } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Pointer & monitor coordinates
  const [mouseX, setMouseX] = useState<number>(0.5);
  const [mouseY, setMouseY] = useState<number>(0.5);
  const [selectedMonitorId, setSelectedMonitorId] = useState<string>('mon_1');

  // Window resize draft
  const [resizeWidth, setResizeWidth] = useState<number>(1280);
  const [resizeHeight, setResizeHeight] = useState<number>(720);

  // Keyboard & clipboard inputs
  const [hotkeyText, setHotkeyText] = useState<string>('Alt+Tab');
  const [typeText, setTypeText] = useState<string>('Hello from JARVIS Desktop Control');
  const [clipboardText, setClipboardText] = useState<string>('JARVIS workspace note');

  // New allowlisted app form
  const [newAppName, setNewAppName] = useState<string>('');
  const [newAppExe, setNewAppExe] = useState<string>('');
  const [newAppCat, setNewAppCat] = useState<'editor' | 'browser' | 'utility' | 'terminal'>('utility');

  const stopped = status?.emergencyStopActive ?? false;
  const monitors = desktopState?.monitors ?? [];
  const windows = desktopState?.windows ?? [];
  const uiaElements = desktopState?.uiaElements ?? [];
  const pendingApprovals = approvals.filter((a) => a.status === 'PENDING');
  const recentApprovals = approvals.filter((a) => a.status !== 'PENDING').slice(0, 5);

  const dispatchAction = async (
    label: string,
    action: DesktopActionType,
    params: Record<string, unknown> = {}
  ) => {
    setFeedback(null);
    setBusyAction(label);
    try {
      const res = await runDesktopAction({ action, params, source: 'ui' });
      if (res.status === 'PENDING_APPROVAL' && res.approval) {
        setFeedback({
          kind: 'pending',
          message: `Approval queued (${res.approval.id}) for ${action}. Review in the Pending Approvals panel below.`,
        });
      } else {
        setFeedback({
          kind: 'ok',
          message: res.snapshot?.lastActionResult ?? `Executed ${action}.`,
        });
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : `Action ${action} blocked.`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDecision = async (id: string, decision: 'APPROVE' | 'DENY') => {
    setFeedback(null);
    setBusyAction(id);
    try {
      await decideApprovalRequest(id, decision);
      setFeedback({
        kind: decision === 'APPROVE' ? 'ok' : 'pending',
        message:
          decision === 'APPROVE'
            ? `Approval ${id} authorized and executed.`
            : `Approval ${id} denied and logged.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Approval decision failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAppName.trim() || !newAppExe.trim()) return;
    setFeedback(null);
    try {
      await addAllowlistedApp({
        name: newAppName.trim(),
        executable: newAppExe.trim(),
        category: newAppCat,
        enabled: true,
      });
      setNewAppName('');
      setNewAppExe('');
      setFeedback({ kind: 'ok', message: 'Executable added to allowlist.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Failed to add executable.',
      });
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header & Driver Status */}
      <section className="rounded-xl border border-cyan-400/20 bg-[#0B1221] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span>Phase 4 Desktop Control</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-cyan-300">
                Driver: {desktopState?.driverMode ?? 'unavailable'} ({desktopState?.platform ?? 'unknown'})
              </span>
              <span aria-hidden="true">·</span>
              <span>{monitors.length} Displays · {windows.length} Windows</span>
            </div>
            <h1 className="font-[Outfit] text-xl font-semibold text-white">
              Windows Desktop Control & Approval Gate
            </h1>
            <p className="text-xs text-slate-400 max-w-2xl">
              {desktopState?.driverMode === 'win32_native'
                ? 'Native Win32 SendInput global pointer/keyboard control, virtual-desktop multi-monitor placement, and allowlisted subprocess launch are active across your entire Windows desktop (even when minimized to tray).'
                : 'Running on non-Windows host in verified dry-run mode; Win32 SendInput virtual-desktop global bindings activate automatically on Windows 10/11.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={stopped}
              onClick={() => setGestureControlArmed((v) => !v)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-40 ${
                gestureControlArmed
                  ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                  : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
              {gestureControlArmed ? 'Gesture Dispatch: Armed' : 'Arm Gesture Dispatch'}
            </button>

            <button
              type="button"
              onClick={() => void refreshAll()}
              className="flex items-center gap-2 px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sync Desktop
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`mt-4 p-3 rounded-lg border text-xs flex items-center justify-between gap-3 ${
              feedback.kind === 'error'
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                : feedback.kind === 'pending'
                ? 'border-amber-400/40 bg-amber-500/10 text-amber-200'
                : 'border-cyan-400/35 bg-cyan-500/10 text-cyan-100'
            }`}
          >
            <span className="font-mono">{feedback.message}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Dismiss notification"
              className="text-slate-400 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* Pending Approvals Queue */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-white/8 pb-3">
          <div>
            <h2 className="font-[Outfit] text-base font-medium text-white">
              Sensitive Desktop Approval Queue
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Actions configured with ASK policy (such as automated typing or clipboard reads) wait here for explicit confirmation.
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs text-cyan-300">
            {pendingApprovals.length} pending
          </span>
        </div>

        {pendingApprovals.length === 0 ? (
          <div className="py-3 text-xs text-slate-400">
            No pending approvals. Trigger an ASK-scoped action (such as Keyboard Type or Clipboard Read) to inspect the approval gate.
          </div>
        ) : (
          <div className="divide-y divide-white/8">
            {pendingApprovals.map((apr) => (
              <div key={apr.id} className="py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="font-mono font-semibold text-white">{apr.scope}</span>
                    <span className="text-slate-500">·</span>
                    <span className="font-mono text-cyan-300 truncate">{apr.target}</span>
                    <span className="text-slate-500">·</span>
                    <span className="font-mono tabular-nums text-slate-400">
                      Expires {new Date(apr.expiresAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">{apr.rationale}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={stopped || busyAction === apr.id}
                    onClick={() => void handleDecision(apr.id, 'APPROVE')}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busyAction === apr.id}
                    onClick={() => void handleDecision(apr.id, 'DENY')}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-400/35 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-40 whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    Deny
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {recentApprovals.length > 0 && (
          <div className="border-t border-white/8 pt-3 space-y-1.5">
            <div className="text-[11px] font-medium text-slate-400">Recent Approval Decisions</div>
            <div className="space-y-1">
              {recentApprovals.map((apr) => (
                <div key={apr.id} className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span className="truncate">
                    {apr.id} · {apr.scope} ({apr.target})
                  </span>
                  <span
                    className={
                      apr.status === 'EXECUTED'
                        ? 'text-emerald-400'
                        : apr.status === 'DENIED'
                        ? 'text-amber-300'
                        : 'text-rose-400'
                    }
                  >
                    {apr.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Multi-Monitor Map & Window Manager */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <section className="lg:col-span-2 rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-white/8 pb-3">
            <div>
              <h2 className="font-[Outfit] text-base font-medium text-white">
                Multi-Monitor Layout & Active Windows
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Inspect virtual display bounds and execute focus, minimize, maximize, resize, or monitor-move operations.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono text-slate-300">
              <input
                type="number"
                min={320}
                max={3840}
                value={resizeWidth}
                onChange={(e) => setResizeWidth(Number(e.target.value))}
                aria-label="Resize width"
                className="w-16 px-2 py-1 rounded bg-[#050811] border border-white/15 text-right tabular-nums"
              />
              <span className="text-slate-500">×</span>
              <input
                type="number"
                min={240}
                max={2160}
                value={resizeHeight}
                onChange={(e) => setResizeHeight(Number(e.target.value))}
                aria-label="Resize height"
                className="w-16 px-2 py-1 rounded bg-[#050811] border border-white/15 text-right tabular-nums"
              />
            </div>
          </div>

          {/* Display Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {monitors.map((mon) => (
              <div
                key={mon.id}
                className={`rounded-lg border p-4 space-y-1.5 ${
                  selectedMonitorId === mon.id
                    ? 'border-cyan-400/40 bg-[#070C18]'
                    : 'border-white/10 bg-[#050811]'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 font-medium text-white">
                    <Monitor className="w-3.5 h-3.5 text-cyan-400" />
                    {mon.name}
                  </span>
                  <span className="font-mono text-[11px] text-cyan-300">
                    {mon.isPrimary ? 'Primary' : 'Extended'}
                  </span>
                </div>
                <div className="font-mono tabular-nums text-[11px] text-slate-400">
                  {mon.width}×{mon.height} · Origin ({mon.x}, {mon.y}) · Scale {mon.scaleFactor}x
                </div>
              </div>
            ))}
          </div>

          {/* Window Controls */}
          <div className="divide-y divide-white/8">
            {windows.map((win) => (
              <div key={win.hwnd} className="py-3 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <AppWindow className={`w-3.5 h-3.5 shrink-0 ${win.focused ? 'text-cyan-400' : 'text-slate-400'}`} />
                    <span className="font-medium text-white truncate">{win.title}</span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {win.processName} · {win.hwnd}
                    </span>
                  </div>
                  <div className="font-mono tabular-nums text-[11px] text-slate-400">
                    Display: {win.monitorId} · {win.width}×{win.height} at ({win.x}, {win.y}) · State: {win.state}
                    {win.focused ? ' · Focused' : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={stopped || busyAction !== null}
                    onClick={() => void dispatchAction(`focus-${win.hwnd}`, 'window.focus', { hwnd: win.hwnd })}
                    className="px-2.5 py-1 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-[11px] text-slate-200 disabled:opacity-40"
                  >
                    Focus
                  </button>
                  <button
                    type="button"
                    disabled={stopped || busyAction !== null}
                    onClick={() => void dispatchAction(`min-${win.hwnd}`, 'window.minimize', { hwnd: win.hwnd })}
                    aria-label={`Minimize ${win.title}`}
                    className="p-1.5 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 disabled:opacity-40"
                  >
                    <Minimize2 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={stopped || busyAction !== null}
                    onClick={() => void dispatchAction(`max-${win.hwnd}`, 'window.maximize', { hwnd: win.hwnd })}
                    aria-label={`Maximize ${win.title}`}
                    className="p-1.5 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 disabled:opacity-40"
                  >
                    <Maximize2 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={stopped || busyAction !== null}
                    onClick={() =>
                      void dispatchAction(`resize-${win.hwnd}`, 'window.resize', {
                        hwnd: win.hwnd,
                        width: resizeWidth,
                        height: resizeHeight,
                      })
                    }
                    className="px-2.5 py-1 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-[11px] text-slate-200 disabled:opacity-40"
                  >
                    Resize
                  </button>
                  {monitors.map((mon) =>
                    mon.id !== win.monitorId ? (
                      <button
                        key={mon.id}
                        type="button"
                        disabled={stopped || busyAction !== null}
                        onClick={() =>
                          void dispatchAction(`move-${win.hwnd}-${mon.id}`, 'window.move_to_monitor', {
                            hwnd: win.hwnd,
                            monitorId: mon.id,
                          })
                        }
                        className="px-2.5 py-1 rounded border border-cyan-400/35 bg-cyan-500/15 hover:bg-cyan-500/25 text-[11px] text-cyan-200 disabled:opacity-40 whitespace-nowrap"
                      >
                        Move to {mon.id}
                      </button>
                    ) : null
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Allowlisted Application Launcher */}
        <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-4">
          <div className="border-b border-white/8 pb-3">
            <h2 className="font-[Outfit] text-base font-medium text-white">Allowlisted Applications</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Only explicitly allowlisted executables can launch via subprocess (`shell=False`).
            </p>
          </div>

          <div className="divide-y divide-white/8">
            {allowedApps.map((app) => (
              <div key={app.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white truncate">{app.name}</div>
                  <div className="font-mono text-[11px] text-slate-400">
                    {app.executable} · {app.category}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={stopped || !app.enabled || busyAction !== null}
                    onClick={() =>
                      void dispatchAction(`launch-${app.executable}`, 'app.launch', {
                        executable: app.executable,
                      })
                    }
                    className="flex items-center gap-1 px-2.5 py-1 rounded border border-cyan-400/35 bg-cyan-500/15 hover:bg-cyan-500/25 text-[11px] text-cyan-200 disabled:opacity-40"
                  >
                    <Play className="w-3 h-3" />
                    Launch
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeAllowlistedApp(app.id)}
                    aria-label={`Remove ${app.executable}`}
                    className="p-1.5 rounded text-slate-400 hover:text-rose-300 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={(e) => void handleAddApp(e)} className="border-t border-white/8 pt-3 space-y-2 text-xs">
            <div className="font-medium text-slate-300">Add Executable to Allowlist</div>
            <input
              type="text"
              placeholder="Display Name (e.g. Calculator)"
              value={newAppName}
              onChange={(e) => setNewAppName(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded bg-[#050811] border border-white/15 text-slate-200"
            />
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="calc.exe"
                value={newAppExe}
                onChange={(e) => setNewAppExe(e.target.value)}
                className="flex-1 px-2.5 py-1.5 rounded bg-[#050811] border border-white/15 font-mono text-slate-200"
              />
              <select
                value={newAppCat}
                onChange={(e) =>
                  setNewAppCat(e.target.value as 'editor' | 'browser' | 'utility' | 'terminal')
                }
                aria-label="App category"
                className="px-2 py-1.5 rounded bg-[#050811] border border-white/15 text-slate-200"
              >
                <option value="utility">utility</option>
                <option value="editor">editor</option>
                <option value="browser">browser</option>
                <option value="terminal">terminal</option>
              </select>
            </div>
            <button
              type="submit"
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              Authorize Executable
            </button>
          </form>
        </section>
      </div>

      {/* Pointer, Keyboard, Clipboard & UI Automation Deck */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Mouse Control */}
        <section className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-white/8 pb-3">
            <MousePointerClick className="w-4 h-4 text-cyan-400" />
            <h2 className="font-[Outfit] text-sm font-medium text-white">Pointer & Scroll Control</h2>
          </div>

          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="text-slate-400">Target Monitor</span>
              <select
                value={selectedMonitorId}
                onChange={(e) => setSelectedMonitorId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-[#050811] border border-white/15 text-slate-200"
              >
                {monitors.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.width}×{m.height})
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <div className="flex justify-between text-slate-400">
                  <span>Norm X</span>
                  <span className="font-mono tabular-nums text-cyan-300">{mouseX.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={mouseX}
                  onChange={(e) => setMouseX(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-slate-400">
                  <span>Norm Y</span>
                  <span className="font-mono tabular-nums text-cyan-300">{mouseY.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={mouseY}
                  onChange={(e) => setMouseY(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={stopped || busyAction !== null}
                onClick={() =>
                  void dispatchAction('mouse-click', 'mouse.click', {
                    x: mouseX,
                    y: mouseY,
                    monitorId: selectedMonitorId,
                  })
                }
                className="py-1.5 rounded border border-cyan-400/35 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 font-medium disabled:opacity-40"
              >
                Left Click
              </button>
              <button
                type="button"
                disabled={stopped || busyAction !== null}
                onClick={() =>
                  void dispatchAction('mouse-dbl', 'mouse.double_click', {
                    x: mouseX,
                    y: mouseY,
                    monitorId: selectedMonitorId,
                  })
                }
                className="py-1.5 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 disabled:opacity-40"
              >
                Double Click
              </button>
              <button
                type="button"
                disabled={stopped || busyAction !== null}
                onClick={() =>
                  void dispatchAction('mouse-right', 'mouse.right_click', {
                    x: mouseX,
                    y: mouseY,
                    monitorId: selectedMonitorId,
                  })
                }
                className="py-1.5 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 disabled:opacity-40"
              >
                Right Click
              </button>
              <button
                type="button"
                disabled={stopped || busyAction !== null}
                onClick={() =>
                  void dispatchAction('mouse-scroll', 'mouse.scroll', { deltaX: 0, deltaY: -240 })
                }
                className="py-1.5 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 disabled:opacity-40"
              >
                Scroll Down
              </button>
            </div>
          </div>
        </section>

        {/* Keyboard & Clipboard */}
        <section className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-white/8 pb-3">
            <Keyboard className="w-4 h-4 text-cyan-400" />
            <h2 className="font-[Outfit] text-sm font-medium text-white">Keyboard & Clipboard (DLP Protected)</h2>
          </div>

          <div className="space-y-3 text-xs">
            <div className="flex gap-2">
              <input
                type="text"
                value={hotkeyText}
                onChange={(e) => setHotkeyText(e.target.value)}
                aria-label="Keyboard hotkey"
                className="flex-1 px-2.5 py-1.5 rounded bg-[#050811] border border-white/15 font-mono text-slate-200"
              />
              <button
                type="button"
                disabled={stopped || busyAction !== null}
                onClick={() =>
                  void dispatchAction('hotkey', 'keyboard.hotkey', {
                    keys: hotkeyText
                      .split('+')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
                className="px-3 py-1.5 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 disabled:opacity-40 whitespace-nowrap"
              >
                Send Hotkey
              </button>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={typeText}
                onChange={(e) => setTypeText(e.target.value)}
                aria-label="Keyboard text to type"
                className="flex-1 px-2.5 py-1.5 rounded bg-[#050811] border border-white/15 text-slate-200"
              />
              <button
                type="button"
                disabled={stopped || busyAction !== null}
                onClick={() => void dispatchAction('kb-type', 'keyboard.type', { text: typeText })}
                className="px-3 py-1.5 rounded border border-amber-400/35 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 disabled:opacity-40 whitespace-nowrap"
              >
                Type (ASK)
              </button>
            </div>

            <div className="border-t border-white/8 pt-3 space-y-2">
              <div className="flex items-center gap-1.5 text-slate-400">
                <Clipboard className="w-3.5 h-3.5" />
                <span>Clipboard Preview: {desktopState?.clipboardPreview || '(empty)'}</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={clipboardText}
                  onChange={(e) => setClipboardText(e.target.value)}
                  aria-label="Clipboard write text"
                  className="flex-1 px-2.5 py-1.5 rounded bg-[#050811] border border-white/15 text-slate-200"
                />
                <button
                  type="button"
                  disabled={stopped || busyAction !== null}
                  onClick={() =>
                    void dispatchAction('clip-write', 'clipboard.write', { text: clipboardText })
                  }
                  className="px-2.5 py-1.5 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 disabled:opacity-40"
                >
                  Write
                </button>
                <button
                  type="button"
                  disabled={stopped || busyAction !== null}
                  onClick={() => void dispatchAction('clip-read', 'clipboard.read', {})}
                  className="px-2.5 py-1.5 rounded border border-amber-400/35 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 disabled:opacity-40"
                >
                  Read (ASK)
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* UI Automation Inspector */}
        <section className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-3">
          <div className="border-b border-white/8 pb-3">
            <h2 className="font-[Outfit] text-sm font-medium text-white">UI Automation Element Tree</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Accessible controls exposed by the focused window.
            </p>
          </div>

          <div className="divide-y divide-white/8 text-xs">
            {uiaElements.map((el) => (
              <div key={el.elementId} className="py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-white truncate">{el.name}</div>
                  <div className="font-mono text-[11px] text-slate-400 truncate">
                    {el.controlType} · {el.automationId}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={stopped || !el.isEnabled || busyAction !== null}
                  onClick={() =>
                    void dispatchAction(`uia-${el.elementId}`, 'uia.invoke', {
                      elementId: el.elementId,
                    })
                  }
                  className="px-2.5 py-1 rounded border border-cyan-400/35 bg-cyan-500/15 hover:bg-cyan-500/25 text-[11px] text-cyan-200 disabled:opacity-40 shrink-0"
                >
                  Invoke
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
