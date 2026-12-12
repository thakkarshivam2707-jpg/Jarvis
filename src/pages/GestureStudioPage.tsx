import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Crosshair,
  Hand,
  KeyRound,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Trash2,
} from 'lucide-react';
import {
  CustomFingerVector,
  GestureActionId,
  GestureEngineConfig,
  GestureEvaluationSnapshot,
  GestureState,
  HandLandmark,
  TrackedHand,
  VisionCalibrationProfile,
} from '../../packages/shared-contracts/src/index';
import { ipcClient } from '../services/ipcClient';
import { useJarvis } from '../state/JarvisContext';
import { HAND_CONNECTIONS } from '../vision/handGeometry';
import {
  CALIBRATION_CAPTURE_TIMEOUT_MS,
  CalibrationFrameRejectCounts,
  MIN_CALIBRATION_FRAMES,
  computeMedianNumber,
  evaluateLiveCalibrationFrame,
  inspectHandForCalibration,
  normalizeLandmarkFrame,
  summarizeCalibrationRejection,
} from '../vision/calibrationCollector';

const FSM_STATES: GestureState[] = [
  'IDLE',
  'DETECTED',
  'RECOGNIZING',
  'ACTIVATED',
  'EXECUTING',
  'COOLDOWN',
  'RELEASED',
];

const ACTION_OPTIONS: Array<{ id: GestureActionId; label: string }> = [
  { id: 'toggle_gesture_control', label: 'Toggle Gesture Control' },
  { id: 'pause_gesture_control', label: 'Pause Gesture Control (Clutch)' },
  { id: 'mouse_move', label: 'Air Mouse Move' },
  { id: 'left_click', label: 'Left Click / Hold Drag' },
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

type SandboxPose =
  | 'OPEN_PALM'
  | 'INDEX_POINT'
  | 'PINCH'
  | 'MIDDLE_PINCH'
  | 'TWO_FINGER'
  | 'CLOSED_FIST';

function buildTestPose(pose: SandboxPose): HandLandmark[] {
  const pts: HandLandmark[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8, z: 0 }));
  pts[0] = { x: 0.5, y: 0.8, z: 0 };
  pts[5] = { x: 0.45, y: 0.62, z: 0 };
  pts[9] = { x: 0.5, y: 0.6, z: 0 };
  pts[13] = { x: 0.55, y: 0.62, z: 0 };
  pts[17] = { x: 0.6, y: 0.65, z: 0 };

  const indexUp =
    pose === 'OPEN_PALM' ||
    pose === 'INDEX_POINT' ||
    pose === 'TWO_FINGER' ||
    pose === 'PINCH' ||
    pose === 'MIDDLE_PINCH';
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
  } else if (pose === 'MIDDLE_PINCH') {
    pts[12] = { x: 0.49, y: 0.48, z: 0 };
    pts[4] = { x: 0.485, y: 0.49, z: 0 };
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
    visionCalibration,
    gestureConfig,
    gestureProfiles,
    gestureSnapshot,
    liveHands,
    cameraRunning,
    cameraStream,
    cameraDevices,
    selectedCameraId,
    setSelectedCameraId,
    cameraInitializing,
    cameraError,
    startLocalCamera,
    stopLocalCamera,
    refreshCameraDevices,
    saveVisionCalibration,
    gestureControlArmed,
    setGestureControlArmed,
    resumeGestureClutch,
    lastGestureFeedback,
    pipelineDiagnostics,
    clearPipelineDiagnostics,
    rotateIpcKey,
    saveGestureConfig,
    createGestureProfile,
    editGestureProfile,
    removeGestureProfile,
  } = useJarvis();

  const [draftConfig, setDraftConfig] = useState<GestureEngineConfig>(gestureConfig);
  const [configMsg, setConfigMsg] = useState<string | null>(null);
  const [hmacMsg, setHmacMsg] = useState<string | null>(null);
  const [rotatingKey, setRotatingKey] = useState(false);
  const [sandboxSnap, setSandboxSnap] = useState<GestureEvaluationSnapshot | null>(null);
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const simTimeRef = useRef<number>(1000);

  // Guided calibration state
  const calVideoRef = useRef<HTMLVideoElement | null>(null);
  const calCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveHandsRef = useRef<TrackedHand[]>(liveHands);
  liveHandsRef.current = liveHands;
  const calCancelledRef = useRef<boolean>(false);

  const [calStage, setCalStage] = useState<'IDLE' | 'COLLECTING' | 'SAVING' | 'SUCCESS' | 'FAILED'>('IDLE');
  const [calValidCount, setCalValidCount] = useState<number>(0);
  const [calRejectedCounts, setCalRejectedCounts] = useState<CalibrationFrameRejectCounts>({
    noHand: 0,
    lowConfidence: 0,
    incompleteOrClipped: 0,
    notOpenPalm: 0,
    unstableMotion: 0,
  });
  const [calLiveMedian, setCalLiveMedian] = useState<number | null>(null);
  const [calMessage, setCalMessage] = useState<string | null>(null);
  const [calSavedThisSession, setCalSavedThisSession] = useState<boolean>(false);
  const [calHmacErrorStage, setCalHmacErrorStage] = useState<string | null>(null);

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

  // Attach/detach webcam MediaStream to Gesture Studio guided calibration preview
  useEffect(() => {
    const video = calVideoRef.current;
    if (!video) return;
    if (cameraRunning && cameraStream) {
      if (video.srcObject !== cameraStream) {
        video.srcObject = cameraStream;
      }
      void video.play().catch(() => undefined);
    } else {
      video.srcObject = null;
      const canvas = calCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    return () => {
      if (video) {
        video.srcObject = null;
      }
    };
  }, [cameraRunning, cameraStream]);

  const drawCalibrationOverlay = useCallback(
    (hands: TrackedHand[], video: HTMLVideoElement | null) => {
      const canvas = calCanvasRef.current;
      if (!canvas) return;
      const w = video?.videoWidth || 1280;
      const h = video?.videoHeight || 720;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      if (!cameraRunning) return;

      const pad = visionCalibration.roiPadding;
      if (pad > 0) {
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 6]);
        ctx.strokeRect(w * pad, h * pad, w * (1 - pad * 2), h * (1 - pad * 2));
        ctx.setLineDash([]);
      }

      const hand = hands[0];
      if (!hand) return;

      const vis = inspectHandForCalibration(hand, visionCalibration.minDetectionConfidence);
      const strokeColor = vis.all21Visible && vis.isOpenPalm ? '#10B981' : '#00E5FF';
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2;

      for (const [a, b] of HAND_CONNECTIONS) {
        const pA = hand.landmarks[a];
        const pB = hand.landmarks[b];
        if (!pA || !pB) continue;
        const xA = (visionCalibration.mirrored ? 1 - pA.x : pA.x) * w;
        const yA = pA.y * h;
        const xB = (visionCalibration.mirrored ? 1 - pB.x : pB.x) * w;
        const yB = pB.y * h;
        ctx.beginPath();
        ctx.moveTo(xA, yA);
        ctx.lineTo(xB, yB);
        ctx.stroke();
      }

      for (let idx = 0; idx < hand.landmarks.length; idx++) {
        const pt = hand.landmarks[idx]!;
        const px = (visionCalibration.mirrored ? 1 - pt.x : pt.x) * w;
        const py = pt.y * h;
        ctx.fillStyle = idx === 0 || idx === 9 ? '#FFFFFF' : strokeColor;
        ctx.beginPath();
        ctx.arc(px, py, idx === 0 || idx === 9 ? 5 : 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    [cameraRunning, visionCalibration.minDetectionConfidence, visionCalibration.mirrored, visionCalibration.roiPadding]
  );

  useEffect(() => {
    drawCalibrationOverlay(liveHands, calVideoRef.current);
  }, [drawCalibrationOverlay, liveHands]);

  const handleStartGuidedCalibration = async () => {
    if (!cameraRunning) {
      setCalStage('FAILED');
      setCalMessage('Start the local camera before running guided calibration.');
      return;
    }

    calCancelledRef.current = false;
    setCalStage('COLLECTING');
    setCalValidCount(0);
    setCalLiveMedian(null);
    setCalHmacErrorStage(null);
    const counts: CalibrationFrameRejectCounts = {
      noHand: 0,
      lowConfidence: 0,
      incompleteOrClipped: 0,
      notOpenPalm: 0,
      unstableMotion: 0,
    };
    setCalRejectedCounts({ ...counts });
    setCalMessage('Show an open palm facing the camera inside the ROI box and hold steady...');

    const frames: HandLandmark[][] = [];
    const confidences: number[] = [];
    const spans: number[] = [];
    let prevAccepted: { wristX: number; wristY: number; palmSpan: number } | null = null;
    const startedAt = Date.now();

    try {
      while (
        frames.length < MIN_CALIBRATION_FRAMES &&
        !calCancelledRef.current &&
        Date.now() - startedAt < CALIBRATION_CAPTURE_TIMEOUT_MS
      ) {
        await new Promise((resolve) => setTimeout(resolve, 45));
        if (calCancelledRef.current) break;

        const hand = liveHandsRef.current[0];
        const evalRes = evaluateLiveCalibrationFrame(
          hand,
          visionCalibration.minDetectionConfidence,
          prevAccepted
        );
        if (!evalRes.accepted || !hand || !evalRes.wrist) {
          if (evalRes.reasonKey) {
            counts[evalRes.reasonKey] += 1;
            setCalRejectedCounts({ ...counts });
          }
          if (evalRes.reasonText) {
            setCalMessage(evalRes.reasonText);
          }
          continue;
        }

        frames.push(normalizeLandmarkFrame(hand.landmarks));
        confidences.push(Number(hand.confidence.toFixed(4)));
        spans.push(evalRes.palmSpan);
        prevAccepted = {
          wristX: evalRes.wrist.x,
          wristY: evalRes.wrist.y,
          palmSpan: evalRes.palmSpan,
        };
        setCalValidCount(frames.length);
        setCalLiveMedian(computeMedianNumber(spans));
        setCalMessage(
          `Capturing steady open palm (${frames.length}/${MIN_CALIBRATION_FRAMES} valid frames)...`
        );
      }

      if (calCancelledRef.current) {
        setCalStage('IDLE');
        setCalMessage('Calibration cancelled. Your previous saved calibration remains active.');
        return;
      }

      if (frames.length < MIN_CALIBRATION_FRAMES) {
        setCalStage('FAILED');
        setCalMessage(summarizeCalibrationRejection(frames.length, MIN_CALIBRATION_FRAMES, counts));
        return;
      }

      setCalStage('SAVING');
      setCalMessage('Signing & saving median calibration via HMAC-verified IPC...');

      const activeDevice = cameraDevices.find((d) => d.deviceId === selectedCameraId);
      const payloadDraft: VisionCalibrationProfile = {
        ...visionCalibration,
        deviceId: selectedCameraId || visionCalibration.deviceId || 'default',
        deviceLabel: activeDevice?.label || visionCalibration.deviceLabel || 'Local Webcam',
      };

      const saved = await saveVisionCalibration(payloadDraft, frames, confidences);
      setCalSavedThisSession(true);
      setCalStage('SUCCESS');
      setCalLiveMedian(saved.neutralPalmSpan);
      setCalMessage(
        `Saved neutral palm span ${saved.neutralPalmSpan.toFixed(4)} (median of ${
          saved.calibrationSampleCount ?? frames.length
        } steady frames, ${saved.calibrationRejectedCount ?? 0} rejected) for ${
          saved.deviceLabel ?? 'Webcam'
        }.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Guided calibration failed.';
      setCalStage('FAILED');
      if (msg.includes('ERR_AUTH_INVALID') || /HMAC/i.test(msg)) {
        const stageMatch = /\[([A-Z0-9_]+)\]/.exec(msg);
        setCalHmacErrorStage(stageMatch?.[1] ?? status?.sidecar.hmacFailureStage ?? 'REQUEST_VERIFY');
      }
      setCalMessage(msg);
    }
  };

  const handleCancelGuidedCalibration = () => {
    calCancelledRef.current = true;
  };

  // Detect duplicate enabled action bindings across active gesture profiles
  const actionConflicts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of gestureProfiles) {
      if (!p.enabled) continue;
      counts.set(p.actionId, (counts.get(p.actionId) ?? 0) + 1);
    }
    return counts;
  }, [gestureProfiles]);

  const handleSaveConfig = async () => {
    setConfigMsg(null);
    await saveGestureConfig(draftConfig);
    setConfigMsg('7-state gesture engine parameters synced with Python sidecar.');
  };

  const handleToggleEmergencyPause = async () => {
    const next = { ...draftConfig, emergencyPaused: !draftConfig.emergencyPaused };
    setDraftConfig(next);
    await saveGestureConfig(next);
  };

  const handleRotateKey = async () => {
    setRotatingKey(true);
    setHmacMsg(null);
    try {
      const res = await rotateIpcKey();
      setHmacMsg(`IPC HMAC key rotated to ${res.keyId} (${res.authenticated ? 'Verified' : 'Pending'}).`);
    } catch (err) {
      setHmacMsg(err instanceof Error ? err.message : 'HMAC key rotation failed.');
    } finally {
      setRotatingKey(false);
    }
  };

  const handleRunSandboxStep = async (pose: SandboxPose, frames: number, stepMs: number) => {
    setSandboxError(null);
    try {
      let lastRes: GestureEvaluationSnapshot | null = null;
      const pts = buildTestPose(pose);
      for (let i = 0; i < frames; i++) {
        simTimeRef.current += stepMs;
        lastRes = await ipcClient.evaluateGestureOnSidecar([pts], simTimeRef.current);
      }
      if (lastRes) setSandboxSnap(lastRes);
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
  const handConf = liveHands[0]?.confidence ?? displayedSnap?.trackingConfidence ?? 0;
  const gestureConf = displayedSnap?.gestureConfidence ?? displayedSnap?.confidence ?? 0;
  const execStatus = displayedSnap?.actionExecutionStatus ?? 'IDLE';
  const liveHandCheck = useMemo(
    () => inspectHandForCalibration(liveHands[0], visionCalibration.minDetectionConfidence),
    [liveHands, visionCalibration.minDetectionConfidence]
  );
  const totalLiveRejected =
    calRejectedCounts.noHand +
    calRejectedCounts.lowConfidence +
    calRejectedCounts.incompleteOrClipped +
    calRejectedCounts.notOpenPalm +
    calRejectedCounts.unstableMotion;
  const activeCameraObj = cameraDevices.find((d) => d.deviceId === selectedCameraId);
  const cameraMismatch =
    Boolean(visionCalibration.calibratedAt) &&
    Boolean(selectedCameraId) &&
    visionCalibration.deviceId !== 'default' &&
    visionCalibration.deviceId !== selectedCameraId;
  const hmacStage = calHmacErrorStage ?? status?.sidecar.hmacFailureStage ?? null;
  const hmacOk = status?.sidecar.hmacVerificationOk !== false && !calHmacErrorStage;

  return (
    <div className="space-y-6 max-w-6xl">
      {/* State Machine Header & Live 7-State FSM Visualizer */}
      <section className="rounded-xl border border-cyan-400/20 bg-[#0B1221] p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span>Phase 3 Gesture Engine</span>
              <span aria-hidden="true">·</span>
              <span>7-State FSM & Multi-Frame Stabilization</span>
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
              onClick={() => {
                if (!gestureControlArmed) {
                  resumeGestureClutch();
                } else {
                  setGestureControlArmed(false);
                }
              }}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-40 ${
                gestureControlArmed
                  ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-100'
                  : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
              {gestureControlArmed ? 'Gesture Dispatch: Armed' : 'Arm Gesture Dispatch'}
            </button>
            {displayedSnap?.pausedByClutch && (
              <button
                type="button"
                onClick={resumeGestureClutch}
                className="flex items-center gap-2 px-4 py-2 rounded-lg border border-cyan-400/45 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-100 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                Resume Clutch
              </button>
            )}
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

        {/* 7-State Machine Stepper */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 border-t border-white/10 pt-5">
          {FSM_STATES.map((st) => {
            const isCurrent = activeState === st;
            return (
              <div
                key={st}
                className={`px-2.5 py-2.5 rounded-lg border text-center font-mono text-[11px] transition-colors ${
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

        {/* Separated Pipeline Telemetry Panels */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 border-t border-white/8 pt-4 text-xs">
          <div className="rounded-lg border border-white/8 bg-[#050811] p-3.5 space-y-1">
            <div className="text-slate-400">1. Hand Detection</div>
            <div className="font-mono tabular-nums text-sm text-white">
              Confidence: {(handConf * 100).toFixed(1)}%
            </div>
            <div className="font-mono text-[11px] text-slate-400">
              Span Baseline: {visionCalibration.neutralPalmSpan.toFixed(4)}
            </div>
          </div>

          <div className="rounded-lg border border-white/8 bg-[#050811] p-3.5 space-y-1">
            <div className="text-slate-400">2. Gesture Recognition</div>
            <div className="font-mono text-sm text-cyan-300">
              {displayedSnap?.activeGesture ?? displayedSnap?.detectedGesture ?? 'None'}
            </div>
            <div className="font-mono tabular-nums text-[11px] text-slate-400">
              Conf {(gestureConf * 100).toFixed(0)}% · Frames {displayedSnap?.consecutiveValidFrames ?? 0} · Debounce {Math.round((displayedSnap?.debounceProgress ?? 0) * 100)}%
            </div>
          </div>

          <div className="rounded-lg border border-white/8 bg-[#050811] p-3.5 space-y-1">
            <div className="text-slate-400">3. Action Authorization</div>
            <div className="font-mono text-sm text-white">
              {displayedSnap?.mappedAction ?? 'Standby'}
            </div>
            <div className="font-mono text-[11px] text-slate-400">
              {!gestureControlArmed && status?.cameraActive
                ? 'Blocked: Click Arm Gesture Dispatch above'
                : displayedSnap?.pausedByClutch
                ? 'Paused by Fist Clutch — Open all 5 fingers or click Resume Clutch'
                : status?.sidecar.hmacVerificationOk === false
                ? `HMAC Rejected: ${status.sidecar.lastHmacError ?? 'verify failed'}`
                : `HMAC Verified (${status?.sidecar.hmacKeyId ?? 'active'})`}
            </div>
          </div>

          <div className="rounded-lg border border-white/8 bg-[#050811] p-3.5 space-y-1">
            <div className="text-slate-400">4. Windows Execution</div>
            <div
              className={`font-mono text-sm ${
                execStatus === 'EXECUTED'
                  ? 'text-emerald-300'
                  : execStatus === 'REJECTED'
                  ? 'text-rose-300'
                  : 'text-slate-200'
              }`}
            >
              {execStatus}
              {displayedSnap?.dragActive ? ' · DRAGGING' : ''}
            </div>
            <div className="font-mono text-[11px] text-slate-400 truncate">
              {lastGestureFeedback ??
                displayedSnap?.rejectionReason ??
                (visionCalibration.globalDesktopControl
                  ? `Global Desktop (${visionCalibration.targetMonitorId ?? 'primary'})`
                  : 'App-only mode')}
            </div>
          </div>
        </div>
      </section>

      {/* Sidecar HMAC Security & Key Rotation Bar */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4 text-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-white font-medium">
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
            <span>Sidecar IPC HMAC Integrity & Persistent Keyring</span>
          </div>
          <div className="font-mono text-slate-400">
            Status: {hmacOk ? 'VERIFIED' : `FAILED @ ${hmacStage ?? 'VERIFY'}`} · Active Key ID:{' '}
            {status?.sidecar.hmacKeyId ?? 'sidecar-boot'} · Sidecar State: {status?.sidecar.status ?? 'UNKNOWN'}
          </div>
          {hmacMsg && <div className="text-cyan-300">{hmacMsg}</div>}
          {(status?.sidecar.lastHmacError || status?.sidecar.hmacMismatchDetail) && (
            <div className="font-mono text-rose-300">
              Stage [{hmacStage ?? 'UNKNOWN'}]: {status?.sidecar.hmacMismatchDetail ?? status?.sidecar.lastHmacError}
            </div>
          )}
        </div>
        <button
          type="button"
          disabled={rotatingKey}
          onClick={() => void handleRotateKey()}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-cyan-400/35 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-100 font-medium whitespace-nowrap disabled:opacity-50"
        >
          <KeyRound className="w-3.5 h-3.5" />
          {rotatingKey ? 'Rotating Key...' : 'Rotate IPC HMAC Key'}
        </button>
      </section>

      {/* Guided Calibration Studio */}
      <section className="rounded-xl border border-cyan-400/20 bg-[#0B1221] p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-white/8 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span>Guided Palm-Span Calibration</span>
              <span aria-hidden="true">·</span>
              <span>30+ Steady Open-Palm Frames</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-cyan-300">Auto-Loaded on Startup</span>
            </div>
            <h2 className="font-[Outfit] text-lg font-medium text-white">
              Camera Positioning & Median Neutral Span Workflow
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <select
              value={selectedCameraId}
              onChange={(e) => setSelectedCameraId(e.target.value)}
              disabled={cameraRunning}
              aria-label="Select calibration camera device"
              className="px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-200 max-w-[210px] truncate disabled:opacity-50"
            >
              {cameraDevices.length === 0 ? (
                <option value="">Default Webcam</option>
              ) : (
                cameraDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              onClick={() => void refreshCameraDevices()}
              disabled={cameraRunning}
              aria-label="Refresh calibration camera list"
              className="p-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 disabled:opacity-40"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            {cameraRunning ? (
              <button
                type="button"
                onClick={() => void stopLocalCamera()}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-400/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-100 font-semibold whitespace-nowrap"
              >
                <CameraOff className="w-3.5 h-3.5" />
                Stop Camera
              </button>
            ) : (
              <button
                type="button"
                disabled={cameraInitializing || Boolean(status?.emergencyStopActive)}
                onClick={() => void startLocalCamera()}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-cyan-400/45 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-100 font-semibold whitespace-nowrap disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" />
                {cameraInitializing ? 'Starting Camera...' : 'Start Camera'}
              </button>
            )}
          </div>
        </div>

        {/* 5 Independent Calibration & Verification Statuses */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div className="rounded-lg border border-white/8 bg-[#050811] p-3.5 space-y-1">
            <div className="text-slate-400">1. Hand Detection</div>
            <div
              className={`font-mono text-sm font-medium ${
                !cameraRunning
                  ? 'text-slate-400'
                  : liveHands[0]
                  ? 'text-emerald-400'
                  : 'text-amber-400'
              }`}
            >
              {!cameraRunning ? 'CAMERA OFF' : liveHands[0] ? 'DETECTED' : 'WAITING FOR HAND'}
            </div>
            <div className="font-mono tabular-nums text-[11px] text-slate-400">
              Confidence: {liveHands[0] ? `${(liveHands[0].confidence * 100).toFixed(1)}%` : '0.0%'}
            </div>
          </div>

          <div className="rounded-lg border border-white/8 bg-[#050811] p-3.5 space-y-1">
            <div className="text-slate-400">2. Landmark Validity</div>
            <div
              className={`font-mono text-sm font-medium ${
                !cameraRunning || !liveHands[0]
                  ? 'text-slate-400'
                  : liveHandCheck.all21Visible && liveHandCheck.facingCamera
                  ? 'text-emerald-400'
                  : 'text-amber-400'
              }`}
            >
              {!cameraRunning || !liveHands[0]
                ? 'AWAITING 21 PTS'
                : liveHandCheck.all21Visible && liveHandCheck.facingCamera
                ? '21 / 21 VALID'
                : `CLIPPED (${liveHandCheck.visibleInBounds}/21)`}
            </div>
            <div className="font-mono text-[11px] text-slate-400 truncate">
              {liveHands[0]
                ? liveHandCheck.isOpenPalm
                  ? 'Open palm verified'
                  : 'Extend all 5 fingers'
                : 'No landmarks extracted'}
            </div>
          </div>

          <div className="rounded-lg border border-white/8 bg-[#050811] p-3.5 space-y-1">
            <div className="text-slate-400">3. Calibration Measurement</div>
            <div
              className={`font-mono text-sm tabular-nums font-medium ${
                calStage === 'SUCCESS'
                  ? 'text-emerald-400'
                  : calStage === 'FAILED'
                  ? 'text-rose-400'
                  : calStage === 'COLLECTING' || calStage === 'SAVING'
                  ? 'text-cyan-300'
                  : 'text-white'
              }`}
            >
              {calStage === 'COLLECTING'
                ? `${calValidCount} / ${MIN_CALIBRATION_FRAMES} FRAMES`
                : calStage === 'SAVING'
                ? 'COMPUTING MEDIAN...'
                : calStage === 'FAILED'
                ? 'CAPTURE FAILED'
                : `MEDIAN ${visionCalibration.neutralPalmSpan.toFixed(4)}`}
            </div>
            <div className="font-mono tabular-nums text-[11px] text-slate-400">
              {calStage === 'COLLECTING'
                ? `Rejected: ${totalLiveRejected} · Spread pending`
                : `${visionCalibration.calibrationSampleCount ?? 0} samples · Rej ${
                    visionCalibration.calibrationRejectedCount ?? 0
                  }`}
            </div>
          </div>

          <div className="rounded-lg border border-white/8 bg-[#050811] p-3.5 space-y-1">
            <div className="text-slate-400">4. HMAC Verification</div>
            <div
              className={`font-mono text-sm font-medium ${
                hmacOk ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {hmacOk ? 'VERIFIED' : `FAILED · ${hmacStage ?? 'VERIFY'}`}
            </div>
            <div className="font-mono text-[11px] text-slate-400 truncate">
              {hmacOk
                ? `Key ${status?.sidecar.hmacKeyId ?? 'active'} · Constant-time`
                : status?.sidecar.hmacMismatchDetail ?? status?.sidecar.lastHmacError ?? 'Verification mismatch'}
            </div>
          </div>

          <div className="rounded-lg border border-white/8 bg-[#050811] p-3.5 space-y-1">
            <div className="text-slate-400">5. Calibration Persistence</div>
            <div
              className={`font-mono text-sm font-medium ${
                calStage === 'FAILED'
                  ? 'text-rose-400'
                  : visionCalibration.calibratedAt
                  ? 'text-emerald-400'
                  : 'text-slate-300'
              }`}
            >
              {calStage === 'FAILED'
                ? 'SAVE ABORTED'
                : calSavedThisSession
                ? 'SAVED SECURELY'
                : visionCalibration.calibratedAt
                ? 'AUTO-LOADED'
                : 'DEFAULT BASELINE'}
            </div>
            <div className="font-mono text-[11px] text-slate-400 truncate">
              {visionCalibration.calibratedAt
                ? `${visionCalibration.deviceLabel} · ${new Date(
                    visionCalibration.calibratedAt
                  ).toLocaleTimeString()}`
                : 'Cursor works without calibrating'}
            </div>
          </div>
        </div>

        {/* Camera Preview + Step-by-Step Instructions & Collector */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-6 rounded-lg border border-white/10 bg-[#050811] overflow-hidden">
            <div className="relative aspect-video flex items-center justify-center">
              <video
                ref={calVideoRef}
                playsInline
                muted
                className={`w-full h-full object-contain ${
                  visionCalibration.mirrored ? '-scale-x-100' : ''
                } ${cameraRunning ? 'opacity-100' : 'opacity-0'}`}
              />
              <canvas
                ref={calCanvasRef}
                className="absolute inset-0 w-full h-full object-contain pointer-events-none"
              />
              {!cameraRunning && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center space-y-2">
                  <CameraOff className="w-7 h-7 text-slate-500" />
                  <div className="text-xs font-medium text-slate-200">
                    Camera Offline — Start Camera to Calibrate
                  </div>
                  <p className="text-[11px] text-slate-400 max-w-sm">
                    Already calibrated earlier? Your saved baseline ({visionCalibration.neutralPalmSpan.toFixed(4)}) loaded automatically at startup — no recalibration required unless you change camera or lighting.
                  </p>
                </div>
              )}
            </div>
            <div className="px-4 py-2.5 border-t border-white/8 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400">
              <span>
                Bound Camera: {visionCalibration.deviceLabel ?? activeCameraObj?.label ?? 'Local Webcam'}
              </span>
              <span>
                ROI {Math.round(visionCalibration.roiPadding * 100)}% · {visionCalibration.maxHands} Hands ·{' '}
                {visionCalibration.mirrored ? 'Mirrored' : 'Unmirrored'}
              </span>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-4 text-xs">
            <div className="space-y-2">
              <div className="font-medium text-white">Step-by-Step Positioning Instructions</div>
              <ol className="space-y-1.5 text-slate-300 list-decimal list-inside">
                <li>
                  Sit <span className="font-mono text-white">35–65 cm</span> from the webcam with even front lighting so your hand is not backlit.
                </li>
                <li>
                  Hold one <span className="text-cyan-300 font-medium">open, neutral palm facing the camera</span> with fingers comfortably separated.
                </li>
                <li>
                  Keep all <span className="font-mono text-white">21 landmarks</span> inside the dashed ROI box (wrist to fingertips unclipped).
                </li>
                <li>
                  Hold still for ~2 seconds while JARVIS collects <span className="font-mono text-white">30 valid frames</span>, discards any unstable or low-confidence flickers, computes the <span className="font-mono text-white">median</span> span, and saves it via HMAC-verified IPC.
                </li>
              </ol>
            </div>

            {/* Live capture progress + rejected breakdown */}
            <div className="border-t border-white/8 pt-3 space-y-2.5">
              <div className="flex items-center justify-between font-mono tabular-nums text-[11px]">
                <span className="text-slate-300">
                  Progress: {calStage === 'SUCCESS' ? MIN_CALIBRATION_FRAMES : calValidCount} / {MIN_CALIBRATION_FRAMES} valid frames
                </span>
                <span className="text-cyan-300">
                  Median Span:{' '}
                  {(calLiveMedian ?? visionCalibration.neutralPalmSpan).toFixed(4)}
                </span>
              </div>
              <div className="h-2 rounded bg-[#050811] border border-white/10 overflow-hidden">
                <div
                  className={`h-full transition-all duration-150 ${
                    calStage === 'FAILED'
                      ? 'bg-rose-500'
                      : calStage === 'SUCCESS'
                      ? 'bg-emerald-500'
                      : 'bg-cyan-400'
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        ((calStage === 'SUCCESS' ? MIN_CALIBRATION_FRAMES : calValidCount) /
                          MIN_CALIBRATION_FRAMES) *
                          100
                      )
                    )}%`,
                  }}
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono tabular-nums text-[11px] text-slate-400">
                <div>Low Conf: {calRejectedCounts.lowConfidence}</div>
                <div>Clipped/&lt;21: {calRejectedCounts.incompleteOrClipped}</div>
                <div>Not Open: {calRejectedCounts.notOpenPalm}</div>
                <div>Unstable: {calRejectedCounts.unstableMotion}</div>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {calStage === 'COLLECTING' ? (
                <button
                  type="button"
                  onClick={handleCancelGuidedCalibration}
                  className="px-4 py-2 rounded-lg border border-amber-400/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-100 font-semibold whitespace-nowrap"
                >
                  Cancel Capture
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!cameraRunning || calStage === 'SAVING'}
                  onClick={() => void handleStartGuidedCalibration()}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg border border-cyan-400/45 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-100 font-semibold whitespace-nowrap disabled:opacity-40"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {calStage === 'FAILED'
                    ? 'Retry Guided Calibration'
                    : visionCalibration.calibratedAt
                    ? 'Recalibrate Neutral Palm Span'
                    : 'Start Guided Calibration (30 Frames)'}
                </button>
              )}
            </div>

            {cameraMismatch && (
              <div className="text-[11px] text-amber-300">
                Active camera ({activeCameraObj?.label ?? selectedCameraId}) differs from saved calibration camera ({visionCalibration.deviceLabel}). Recalibrate if hand size changed.
              </div>
            )}

            {cameraError && <div className="text-[11px] text-rose-300">{cameraError}</div>}

            {calMessage && (
              <div
                className={`p-3 rounded-lg border text-[11px] flex items-start gap-2 ${
                  calStage === 'FAILED'
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                    : calStage === 'SUCCESS'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                    : 'border-white/10 bg-[#050811] text-slate-200'
                }`}
              >
                {calStage === 'SUCCESS' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />}
                <span>{calMessage}</span>
              </div>
            )}
          </div>
        </div>

        {/* Geometry Dependency Guide: Palm-Span vs Independent Geometry */}
        <div className="border-t border-white/8 pt-4 grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
          <div className="space-y-1.5">
            <div className="font-medium text-emerald-300">
              Independent Landmark &amp; Screen Geometry (Never Blocked on Calibration)
            </div>
            <p className="text-slate-400">
              These controls work immediately on launch using raw 2D landmark coordinates and temporal motion — cursor movement never requires palm-span calibration:
            </p>
            <ul className="space-y-1 text-slate-300 font-mono text-[11px]">
              <li>INDEX_POINT → Air Mouse: Index fingertip (x, y) mapped via ROI + sensitivity</li>
              <li>TWO_FINGER_MOVE → Scroll: Frame-to-frame fingertip (dx, dy) movement deltas</li>
              <li>SWIPE_LEFT/RIGHT/UP/DOWN → Wrist velocity (vx, vy) vector over sliding window</li>
              <li>TWO_HAND_ZOOM → Wrist-to-wrist spread delta between Hand 1 &amp; Hand 2</li>
            </ul>
          </div>

          <div className="space-y-1.5">
            <div className="font-medium text-cyan-300">
              Palm-Span Referenced Gestures (Adaptive Per-Frame Scale + Optional Baseline)
            </div>
            <p className="text-slate-400">
              Pinch &amp; posture ratios divide distances by your live wrist-to-middle-MCP span so pinch works right away, while median calibration sharpens baseline accuracy for your camera distance:
            </p>
            <ul className="space-y-1 text-slate-300 font-mono text-[11px]">
              <li>PINCH → Left Click / Drag: Thumb-to-index distance / palmSpan ratio</li>
              <li>MIDDLE_PINCH → Right Click: Thumb-to-middle distance / palmSpan ratio</li>
              <li>OPEN_PALM &amp; CLOSED_FIST → 5-finger extension normalized by palmSpan</li>
              <li>Saved Config Binding: {visionCalibration.deviceLabel} · Sens {(visionCalibration.pointerSensitivity ?? 1.25).toFixed(2)}x · Monitor {visionCalibration.targetMonitorId ?? 'primary'}</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Engine Thresholds + Deterministic Sidecar Sandbox */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-white/8 pb-3">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-cyan-400" />
              <h2 className="font-[Outfit] text-base font-medium text-white">Thresholds & Temporal Stabilization</h2>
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
              <span>Stabilization Window (Consecutive Valid Frames)</span>
              <span className="font-mono tabular-nums text-cyan-300">{draftConfig.stabilizationWindowFrames ?? 3} frames</span>
            </div>
            <input
              type="range"
              min={1}
              max={10}
              step={1}
              value={draftConfig.stabilizationWindowFrames ?? 3}
              onChange={(e) =>
                setDraftConfig({ ...draftConfig, stabilizationWindowFrames: Number(e.target.value) })
              }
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
              <span>Drag Hold Threshold (ms)</span>
              <span className="font-mono tabular-nums text-cyan-300">{draftConfig.dragHoldMs ?? 280} ms</span>
            </div>
            <input
              type="range"
              min={140}
              max={900}
              step={20}
              value={draftConfig.dragHoldMs ?? 280}
              onChange={(e) => setDraftConfig({ ...draftConfig, dragHoldMs: Number(e.target.value) })}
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
                Verify HMAC-signed evaluation across multi-frame DETECTED, RECOGNIZING, ACTIVATED, and RELEASED transitions.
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
              onClick={() => void handleRunSandboxStep('INDEX_POINT', 1, 30)}
              className="px-3 py-2 rounded-lg border border-white/15 bg-[#050811] hover:border-cyan-400/50 text-left text-slate-200"
            >
              Index Point (1 Frame · Detect)
            </button>
            <button
              type="button"
              onClick={() => void handleRunSandboxStep('INDEX_POINT', 3, 70)}
              className="px-3 py-2 rounded-lg border border-cyan-400/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-left text-cyan-200"
            >
              Hold Index (3 Frames · Activate)
            </button>
            <button
              type="button"
              onClick={() => void handleRunSandboxStep('PINCH', 3, 70)}
              className="px-3 py-2 rounded-lg border border-white/15 bg-[#050811] hover:border-cyan-400/50 text-left text-slate-200"
            >
              Index Pinch (3 Frames · Left Click)
            </button>
            <button
              type="button"
              onClick={() => void handleRunSandboxStep('MIDDLE_PINCH', 3, 70)}
              className="px-3 py-2 rounded-lg border border-white/15 bg-[#050811] hover:border-cyan-400/50 text-left text-slate-200"
            >
              Middle Pinch (3 Frames · Right Click)
            </button>
            <button
              type="button"
              onClick={() => void handleRunSandboxStep('TWO_FINGER', 3, 70)}
              className="px-3 py-2 rounded-lg border border-white/15 bg-[#050811] hover:border-cyan-400/50 text-left text-slate-200"
            >
              Two-Finger (3 Frames · Scroll)
            </button>
            <button
              type="button"
              onClick={() => void handleRunSandboxStep('CLOSED_FIST', 3, 80)}
              className="px-3 py-2 rounded-lg border border-amber-400/30 bg-amber-500/10 hover:bg-amber-500/20 text-left text-amber-200"
            >
              Closed Fist (Clutch Pause)
            </button>
            <button
              type="button"
              onClick={() => void handleRunSandboxStep('OPEN_PALM', 3, 80)}
              className="col-span-2 px-3 py-2 rounded-lg border border-white/15 bg-[#050811] hover:border-cyan-400/50 text-left text-slate-200"
            >
              Open Palm (3 Frames · Toggle Armed / Resume)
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
        <div className="flex items-center justify-between">
          <h2 className="font-[Outfit] text-base font-medium text-white">Gesture-to-Action Mappings</h2>
          <span className="text-xs text-slate-400">Conflicts flagged automatically</span>
        </div>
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
              {gestureProfiles.map((prof) => {
                const isConflict = prof.enabled && (actionConflicts.get(prof.actionId) ?? 0) > 1;
                return (
                  <tr key={prof.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 pr-4">
                      <div className="font-medium text-white">{prof.name}</div>
                      <div className="font-mono text-[11px] text-cyan-300">{prof.gestureKey}</div>
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-300">{prof.gestureType}</td>
                    <td className="py-2.5 pr-4">
                      <div className="flex items-center gap-2">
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
                        {isConflict && (
                          <span
                            title="Multiple enabled gestures share this action"
                            className="inline-flex items-center gap-1 text-[11px] text-amber-300"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Duplicate
                          </span>
                        )}
                      </div>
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
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Live 11-Stage Pipeline Diagnostic Log */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-white/8 pb-3">
          <div>
            <h2 className="font-[Outfit] text-base font-medium text-white">Pipeline Stage Diagnostic Trace</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Inspect hand detection confidence, gesture FSM transitions, policy authorization, and native execution verification.
            </p>
          </div>
          <button
            type="button"
            onClick={clearPipelineDiagnostics}
            className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs text-slate-200"
          >
            Clear Trace
          </button>
        </div>

        {pipelineDiagnostics.length === 0 ? (
          <div className="py-4 text-xs text-slate-400">
            Start the Live Camera to record stage-by-stage gesture pipeline diagnostics.
          </div>
        ) : (
          <div className="max-h-72 overflow-y-auto divide-y divide-white/5 text-[11px] font-mono">
            {pipelineDiagnostics.map((row) => (
              <div key={row.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-slate-300">
                  <span className="text-slate-500 tabular-nums">
                    {new Date(row.timestamp).toLocaleTimeString()}
                  </span>
                  <span className="text-cyan-300">{row.stage}</span>
                  <span>{row.handId}</span>
                  <span>State:{row.fsmState}</span>
                  <span>Gest:{row.recognizedGesture ?? 'NONE'}</span>
                  <span className="tabular-nums">
                    H:{(row.trackingConfidence * 100).toFixed(0)}% / G:{(row.gestureConfidence * 100).toFixed(0)}%
                  </span>
                  {row.actionRequested && <span className="text-white">Act:{row.actionRequested}</span>}
                </div>
                <div
                  className={
                    row.decision === 'REJECTED'
                      ? 'text-rose-300'
                      : row.decision === 'ACCEPTED'
                      ? 'text-emerald-300'
                      : 'text-slate-400'
                  }
                >
                  {row.decision}
                  {row.rejectionReason ? ` · ${row.rejectionReason}` : ''}
                  {row.executionResult ? ` · ${row.executionResult}` : ''}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
