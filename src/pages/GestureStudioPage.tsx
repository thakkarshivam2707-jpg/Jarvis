import React, { useMemo, useRef, useState } from 'react';
import { Hand, Pause, Play, Plus, RotateCcw, Save, Sliders, Trash2 } from 'lucide-react';
import {
  CustomFingerVector,
  GestureActionId,
  GestureEngineConfig,
  GestureEvaluationSnapshot,
  GestureState,
  HandLandmark,
} from '../../packages/shared-contracts/src/index';
import { ipcClient } from '../services/ipcClient';
import { useJarvis } from '../state/JarvisContext';

const FSM_STATES: GestureState[] = ['IDLE', 'DETECTED', 'ACTIVATED', 'EXECUTING', 'RELEASED'];

const ACTION_OPTIONS: Array<{ id: GestureActionId; label: string }> = [
  { id: 'toggle_gesture_control', label: 'Toggle Gesture Control' },
  { id: 'pause_gesture_control', label: 'Pause Gesture Control (Clutch)' },
  { id: 'mouse_move', label: 'Air Mouse Move' },
  { id: 'left_click', label: 'Left Click' },
  { id: 'right_click', label: 'Right Click' },
  { id: 'double_click', label: 'Double Click' },
  { id: 'drag_drop', label: 'Drag & Drop' },
  { id: 'scroll', label: 'Two-Finger Scroll' },
  { id: 'window_switch', label: 'Window Switch' },
  { id: 'tab_nav', label: 'Tab Navigation' },
  { id: 'zoom_resize', label: 'Two-Hand Zoom / Resize' },
  { id: 'minimize_window', label: 'Minimize Window' },
  { id: 'maximize_window', label: 'Maximize Window' },
];

function buildTestPose(pose: 'OPEN_PALM' | 'INDEX_POINT' | 'PINCH' | 'TWO_FINGER' | 'CLOSED_FIST'): HandLandmark[] {
  const pts: HandLandmark[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8, z: 0 }));
  pts[0] = { x: 0.5, y: 0.8, z: 0 };
  pts[5] = { x: 0.45, y: 0.62, z: 0 };
  pts[9] = { x: 0.5, y: 0.6, z: 0 };
  pts[13] = { x: 0.55, y: 0.62, z: 0 };
  pts[17] = { x: 0.6, y: 0.65, z: 0 };

  const indexUp = pose === 'OPEN_PALM' || pose === 'INDEX_POINT' || pose === 'TWO_FINGER' || pose === 'PINCH';
  const middleUp = pose === 'OPEN_PALM' || pose === 'TWO_FINGER';
  const ringUp = pose === 'OPEN_PALM';
  const pinkyUp = pose === 'OPEN_PALM';

  pts[8] = { x: 0.44, y: indexUp ? 0.36 : 0.64, z: 0 };
  pts[12] = { x: 0.5, y: middleUp ? 0.34 : 0.64, z: 0 };
  pts[16] = { x: 0.56, y: ringUp ? 0.37 : 0.64, z: 0 };
  pts[20] = { x: 0.64, y: pinkyUp ? 0.44 : 0.66, z: 0 };

  if (pose === 'PINCH') {
    pts[8] = { x: 0.44, y: 0.4, z: 0 };
    pts[4] = { x: 0.445, y: 0.41, z: 0 };
  } else if (pose === 'OPEN_PALM') {
    pts[4] = { x: 0.3, y: 0.56, z: 0 };
  } else {
    pts[4] = { x: 0.52, y: 0.62, z: 0 };
  }
  return pts;
}

export function GestureStudioPage() {
  const {
    status,
    gestureConfig,
    gestureProfiles,
    gestureSnapshot,
    liveHands,
    cameraRunning,
    gestureControlArmed,
    setGestureControlArmed,
    lastGestureFeedback,
    saveGestureConfig,
    createGestureProfile,
    editGestureProfile,
    removeGestureProfile,
  } = useJarvis();

  const [draftConfig, setDraftConfig] = useState<GestureEngineConfig>(gestureConfig);
  const [configMsg, setConfigMsg] = useState<string | null>(null);
  const [sandboxSnap, setSandboxSnap] = useState<GestureEvaluationSnapshot | null>(null);
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const simTimeRef = useRef<number>(1000);

  // Custom gesture form
  const [customName, setCustomName] = useState('');
  const [customKey, setCustomKey] = useState('');
  const [customAction, setCustomAction] = useState<GestureActionId>('tab_nav');
  const [customVec, setCustomVec] = useState<CustomFingerVector>({
    thumb: 1,
    index: 0,
    middle: 0,
    ring: 0,
    pinky: 1,
  });
  const [customErr, setCustomErr] = useState<string | null>(null);

  const displayedSnap = useMemo(
    () => (status?.cameraActive && gestureSnapshot ? gestureSnapshot : sandboxSnap),
    [status?.cameraActive, gestureSnapshot, sandboxSnap]
  );

  const handleSaveConfig = async () => {
    setConfigMsg(null);
    await saveGestureConfig(draftConfig);
    setConfigMsg('Gesture engine parameters synced with Python sidecar.');
  };

  const handleToggleEmergencyPause = async () => {
    const next = { ...draftConfig, emergencyPaused: !draftConfig.emergencyPaused };
    setDraftConfig(next);
    await saveGestureConfig(next);
  };

  const handleRunSandboxStep = async (pose: 'OPEN_PALM' | 'INDEX_POINT' | 'PINCH' | 'TWO_FINGER' | 'CLOSED_FIST', deltaMs: number) => {
    setSandboxError(null);
    simTimeRef.current += deltaMs;
    try {
      const res = await ipcClient.evaluateGestureOnSidecar([buildTestPose(pose)], simTimeRef.current);
      setSandboxSnap(res);
    } catch (err) {
      setSandboxError(err instanceof Error ? err.message : 'Sidecar evaluation error');
    }
  };

  const handleClearSandbox = async () => {
    simTimeRef.current += 200;
    try {
      const res = await ipcClient.evaluateGestureOnSidecar([], simTimeRef.current);
      setSandboxSnap(res);
    } catch {
      setSandboxSnap(null);
    }
  };

  const handleCaptureLiveVector = () => {
    const hand = liveHands[0];
    if (!hand) {
      setCustomErr('No live hand detected. Enable Live Camera or adjust sliders manually.');
      return;
    }
    setCustomErr(null);
    setCustomVec(hand.orientation.fingerExtension);
  };

  const handleCreateCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomErr(null);
    const normalizedKey = customKey.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    try {
      await createGestureProfile({
        name: customName.trim(),
        gestureKey: normalizedKey,
        gestureType: 'CUSTOM',
        actionId: customAction,
        confidenceThreshold: 0.76,
        debounceMs: 140,
        cooldownMs: 400,
        enabled: true,
        customVector: customVec,
      });
      setCustomName('');
      setCustomKey('');
    } catch (err) {
      setCustomErr(err instanceof Error ? err.message : 'Failed to create custom gesture');
    }
  };

  const activeState = displayedSnap?.state ?? 'IDLE';

  return (
    <div className="space-y-6 max-w-6xl">
      {/* State Machine Header & Live FSM Visualizer */}
      <section className="rounded-xl border border-cyan-400/20 bg-[#0B1221] p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span>Phase 3 Gesture Engine</span>
              <span aria-hidden="true">·</span>
              <span>5-State FSM & Anti-Jitter Filter</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-cyan-300">
                {status?.cameraActive ? 'Live Camera Stream' : 'Sidecar Sandbox Ready'}
              </span>
            </div>
            <h1 className="font-[Outfit] text-xl font-semibold text-white">Gesture Studio</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={!cameraRunning || Boolean(status?.emergencyStopActive)}
              onClick={() => setGestureControlArmed((v) => !v)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-40 ${
                gestureControlArmed
                  ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-100'
                  : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
              {gestureControlArmed ? 'Gesture Dispatch: Armed' : 'Arm Gesture Dispatch'}
            </button>
            <button
              type="button"
              onClick={() => void handleToggleEmergencyPause()}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                draftConfig.emergencyPaused
                  ? 'border-cyan-400/40 bg-cyan-500/20 text-cyan-100'
                  : 'border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
              }`}
            >
              {draftConfig.emergencyPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {draftConfig.emergencyPaused ? 'Resume Gesture Engine' : 'Emergency Pause Gestures'}
            </button>
          </div>
        </div>

        {lastGestureFeedback && (
          <div className="text-xs font-mono text-emerald-300 border-t border-white/8 pt-3">
            Last Dispatch: {lastGestureFeedback}
          </div>
        )}

        {/* 5-State Machine Stepper */}
        <div className="grid grid-cols-5 gap-2 border-t border-white/10 pt-5">
          {FSM_STATES.map((st) => {
            const isCurrent = activeState === st;
            return (
              <div
                key={st}
                className={`px-3 py-2.5 rounded-lg border text-center font-mono text-xs transition-colors ${
                  isCurrent
                    ? 'border-cyan-400 bg-cyan-500/20 text-white font-semibold'
                    : 'border-white/10 bg-[#050811] text-slate-400'
                }`}
              >
                {st}
              </div>
            );
          })}
        </div>

        {/* Live Telemetry Readout */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-5 border-t border-white/8 pt-4 text-xs">
          <div>
            <div className="text-slate-400">Detected / Active</div>
            <div className="mt-1 font-mono text-sm text-white">
              {displayedSnap?.activeGesture ?? displayedSnap?.detectedGesture ?? 'None'}
            </div>
          </div>
          <div>
            <div className="text-slate-400">Mapped Action</div>
            <div className="mt-1 font-mono text-sm text-cyan-300">
              {displayedSnap?.mappedAction ?? 'None'}
            </div>
          </div>
          <div>
            <div className="text-slate-400">Confidence · Debounce</div>
            <div className="mt-1 font-mono tabular-nums text-sm text-white">
              {((displayedSnap?.confidence ?? 0) * 100).toFixed(0)}% · {Math.round((displayedSnap?.debounceProgress ?? 0) * 100)}%
            </div>
          </div>
          <div>
            <div className="text-slate-400">Safety Clutch / Cursor</div>
            <div className="mt-1 font-mono tabular-nums text-sm text-slate-200">
              {displayedSnap?.pausedByClutch
                ? 'Paused (Fist Clutch)'
                : displayedSnap?.cursor
                ? `(${displayedSnap.cursor.x.toFixed(2)}, ${displayedSnap.cursor.y.toFixed(2)})`
                : 'Standby'}
            </div>
          </div>
        </div>
      </section>

      {/* Engine Thresholds + Deterministic Sidecar Sandbox */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-white/8 pb-3">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-cyan-400" />
              <h2 className="font-[Outfit] text-base font-medium text-white">Thresholds & Filtering</h2>
            </div>
            <button
              type="button"
              onClick={() => void handleSaveConfig()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-100 hover:bg-cyan-500/30 font-semibold"
            >
              <Save className="w-3.5 h-3.5" />
              Apply
            </button>
          </div>

          <label className="flex items-center justify-between cursor-pointer">
            <span className="text-slate-300">Gesture Classification Enabled</span>
            <input
              type="checkbox"
              checked={draftConfig.enabled}
              onChange={(e) => setDraftConfig({ ...draftConfig, enabled: e.target.checked })}
              className="accent-cyan-400"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-slate-300">
              <span>Confidence Threshold</span>
              <span className="font-mono tabular-nums text-cyan-300">{draftConfig.confidenceThreshold.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.45}
              max={0.95}
              step={0.02}
              value={draftConfig.confidenceThreshold}
              onChange={(e) => setDraftConfig({ ...draftConfig, confidenceThreshold: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-slate-300">
              <span>Debounce Dwell (ms)</span>
              <span className="font-mono tabular-nums text-cyan-300">{draftConfig.debounceMs} ms</span>
            </div>
            <input
              type="range"
              min={40}
              max={600}
              step={20}
              value={draftConfig.debounceMs}
              onChange={(e) => setDraftConfig({ ...draftConfig, debounceMs: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-slate-300">
              <span>Action Cooldown (ms)</span>
              <span className="font-mono tabular-nums text-cyan-300">{draftConfig.cooldownMs} ms</span>
            </div>
            <input
              type="range"
              min={0}
              max={1500}
              step={50}
              value={draftConfig.cooldownMs}
              onChange={(e) => setDraftConfig({ ...draftConfig, cooldownMs: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-slate-300">
              <span>Pinch Sensitivity Ratio</span>
              <span className="font-mono tabular-nums text-cyan-300">{draftConfig.pinchThresholdRatio.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.18}
              max={0.55}
              step={0.02}
              value={draftConfig.pinchThresholdRatio}
              onChange={(e) => setDraftConfig({ ...draftConfig, pinchThresholdRatio: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-slate-300">
              <span>One-Euro Cursor Smoothing (Beta)</span>
              <span className="font-mono tabular-nums text-cyan-300">{draftConfig.cursorSmoothingBeta.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.05}
              max={0.8}
              step={0.05}
              value={draftConfig.cursorSmoothingBeta}
              onChange={(e) => setDraftConfig({ ...draftConfig, cursorSmoothingBeta: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </label>

          {configMsg && <p className="text-cyan-300">{configMsg}</p>}
        </section>

        {/* Deterministic Sidecar Sandbox Tester */}
        <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-white/8 pb-3">
            <div>
              <h2 className="font-[Outfit] text-base font-medium text-white">Python Sidecar FSM Sandbox</h2>
              <p className="text-slate-400 mt-0.5">
                Send deterministic 21-landmark pose frames to verify debounce, activation, and clutch state transitions.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleClearSandbox()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Release Hand
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handleRunSandboxStep('INDEX_POINT', 40)}
              className="px-3 py-2 rounded-lg border border-white/15 bg-[#050811] hover:border-cyan-400/50 text-left text-slate-200"
            >
              Index Point (+40ms · Detect)
            </button>
            <button
              type="button"
              onClick={() => void handleRunSandboxStep('INDEX_POINT', 180)}
              className="px-3 py-2 rounded-lg border border-cyan-400/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-left text-cyan-200"
            >
              Hold Index (+180ms · Activate)
            </button>
            <button
              type="button"
              onClick={() => void handleRunSandboxStep('PINCH', 180)}
              className="px-3 py-2 rounded-lg border border-white/15 bg-[#050811] hover:border-cyan-400/50 text-left text-slate-200"
            >
              Pinch (+180ms · Click)
            </button>
            <button
              type="button"
              onClick={() => void handleRunSandboxStep('TWO_FINGER', 180)}
              className="px-3 py-2 rounded-lg border border-white/15 bg-[#050811] hover:border-cyan-400/50 text-left text-slate-200"
            >
              Two-Finger (+180ms · Scroll)
            </button>
            <button
              type="button"
              onClick={() => void handleRunSandboxStep('CLOSED_FIST', 200)}
              className="px-3 py-2 rounded-lg border border-amber-400/30 bg-amber-500/10 hover:bg-amber-500/20 text-left text-amber-200"
            >
              Closed Fist (+200ms · Clutch Pause)
            </button>
            <button
              type="button"
              onClick={() => void handleRunSandboxStep('OPEN_PALM', 200)}
              className="px-3 py-2 rounded-lg border border-white/15 bg-[#050811] hover:border-cyan-400/50 text-left text-slate-200"
            >
              Open Palm (+200ms · Toggle)
            </button>
          </div>

          {sandboxError && <p className="text-rose-400">{sandboxError}</p>}

          <div className="border-t border-white/8 pt-3 space-y-1 font-mono text-[11px] text-slate-300">
            <div>FSM State: {sandboxSnap?.state ?? 'IDLE'}</div>
            <div>Cooldown Remaining: {sandboxSnap?.cooldownRemainingMs ?? 0} ms</div>
            <div>Clutch Paused: {sandboxSnap?.pausedByClutch ? 'Yes' : 'No'}</div>
          </div>
        </section>
      </div>

      {/* Custom Gesture Creator */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-white/8 pb-3">
          <div>
            <h2 className="font-[Outfit] text-base font-medium text-white">Custom Gesture Template Builder</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Define a 5-finger extension signature (captured from live camera or set manually) and bind it to an action.
            </p>
          </div>
          <button
            type="button"
            onClick={handleCaptureLiveVector}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/10 hover:bg-cyan-500/20 text-xs font-medium text-cyan-200 whitespace-nowrap"
          >
            <Hand className="w-3.5 h-3.5" />
            Capture From Live Hand
          </button>
        </div>

        <form onSubmit={(e) => void handleCreateCustom(e)} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Display Name (e.g. Shaka Switch)"
              required
              className="px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <input
              type="text"
              value={customKey}
              onChange={(e) => setCustomKey(e.target.value)}
              placeholder="Key (e.g. SHAKA_CUSTOM)"
              required
              className="px-3 py-2 rounded-lg bg-[#050811] border border-white/15 font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <select
              value={customAction}
              onChange={(e) => setCustomAction(e.target.value as GestureActionId)}
              aria-label="Custom gesture mapped action"
              className="px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-white focus:outline-none focus:border-cyan-400"
            >
              {ACTION_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {(['thumb', 'index', 'middle', 'ring', 'pinky'] as const).map((digit) => (
              <label key={digit} className="space-y-1">
                <div className="flex justify-between capitalize text-slate-300">
                  <span>{digit}</span>
                  <span className="font-mono tabular-nums text-cyan-300">{customVec[digit].toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={customVec[digit]}
                  onChange={(e) => setCustomVec({ ...customVec, [digit]: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </label>
            ))}
          </div>

          {customErr && <p className="text-rose-400">{customErr}</p>}

          <button
            type="submit"
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Save Custom Gesture
          </button>
        </form>
      </section>

      {/* Gesture Mapping Table */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-4">
        <h2 className="font-[Outfit] text-base font-medium text-white">Gesture-to-Action Mappings</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/8 text-slate-400">
                <th className="py-2 pr-4 font-medium">Gesture</th>
                <th className="py-2 pr-4 font-medium">Type</th>
                <th className="py-2 pr-4 font-medium">Mapped Action</th>
                <th className="py-2 pr-4 font-medium">Conf / Debounce</th>
                <th className="py-2 pr-4 font-medium">Enabled</th>
                <th className="py-2 font-medium text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {gestureProfiles.map((prof) => (
                <tr key={prof.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 pr-4">
                    <div className="font-medium text-white">{prof.name}</div>
                    <div className="font-mono text-[11px] text-cyan-300">{prof.gestureKey}</div>
                  </td>
                  <td className="py-2.5 pr-4 font-mono text-slate-300">{prof.gestureType}</td>
                  <td className="py-2.5 pr-4">
                    <select
                      value={prof.actionId}
                      onChange={(e) =>
                        void editGestureProfile(prof.id, {
                          name: prof.name,
                          gestureKey: prof.gestureKey,
                          gestureType: prof.gestureType,
                          actionId: e.target.value as GestureActionId,
                          confidenceThreshold: prof.confidenceThreshold,
                          debounceMs: prof.debounceMs,
                          cooldownMs: prof.cooldownMs,
                          enabled: prof.enabled,
                          customVector: prof.customVector,
                        })
                      }
                      aria-label={`Action for ${prof.name}`}
                      className="px-2.5 py-1 rounded bg-[#050811] border border-white/15 text-xs text-slate-200"
                    >
                      {ACTION_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-300">
                    {prof.confidenceThreshold.toFixed(2)} · {prof.debounceMs}ms
                  </td>
                  <td className="py-2.5 pr-4">
                    <input
                      type="checkbox"
                      checked={prof.enabled}
                      onChange={(e) =>
                        void editGestureProfile(prof.id, {
                          name: prof.name,
                          gestureKey: prof.gestureKey,
                          gestureType: prof.gestureType,
                          actionId: prof.actionId,
                          confidenceThreshold: prof.confidenceThreshold,
                          debounceMs: prof.debounceMs,
                          cooldownMs: prof.cooldownMs,
                          enabled: e.target.checked,
                          customVector: prof.customVector,
                        })
                      }
                      aria-label={`Enable ${prof.name}`}
                      className="accent-cyan-400"
                    />
                  </td>
                  <td className="py-2.5 text-right">
                    {prof.gestureType === 'CUSTOM' ? (
                      <button
                        type="button"
                        onClick={() => void removeGestureProfile(prof.id)}
                        aria-label={`Delete ${prof.name}`}
                        className="p-1.5 text-slate-400 hover:text-rose-400 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <span className="text-slate-600 font-mono">Built-in</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
