import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Crosshair, Hand, Monitor, RefreshCw, Save, ShieldCheck } from 'lucide-react';
import { HandLandmark, TrackedHand, VisionCalibrationProfile } from '../../packages/shared-contracts/src/index';
import { useJarvis } from '../state/JarvisContext';
import { HAND_CONNECTIONS } from '../vision/handGeometry';
import {
  CALIBRATION_CAPTURE_TIMEOUT_MS,
  CalibrationFrameRejectCounts,
  MIN_CALIBRATION_FRAMES,
  evaluateLiveCalibrationFrame,
  normalizeLandmarkFrame,
  summarizeCalibrationRejection,
} from '../vision/calibrationCollector';

const CALIBRATION_TARGET_FRAMES = MIN_CALIBRATION_FRAMES;

export function LiveCameraPage() {
  const {
    status,
    desktopState,
    visionCalibration,
    liveHands,
    gestureSnapshot,
    gestureControlArmed,
    setGestureControlArmed,
    resumeGestureClutch,
    lastGestureFeedback,
    cameraRunning,
    cameraStream,
    cameraDevices,
    selectedCameraId,
    setSelectedCameraId,
    cameraInitializing,
    cameraError,
    cameraFps,
    cameraInferenceMs,
    startLocalCamera,
    stopLocalCamera,
    refreshCameraDevices,
    saveVisionCalibration,
  } = useJarvis();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveHandsRef = useRef<TrackedHand[]>(liveHands);
  liveHandsRef.current = liveHands;

  const [calDraft, setCalDraft] = useState<VisionCalibrationProfile>(visionCalibration);
  const [calStatusMsg, setCalStatusMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const [calibratingProgress, setCalibratingProgress] = useState<{ count: number; total: number } | null>(null);

  useEffect(() => {
    setCalDraft(visionCalibration);
  }, [visionCalibration]);

  // Attach/detach preview <video> element without stopping background MediaStream on tab switch
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (cameraRunning && cameraStream) {
      if (video.srcObject !== cameraStream) {
        video.srcObject = cameraStream;
      }
      void video.play().catch(() => undefined);
    } else {
      video.srcObject = null;
      const canvas = canvasRef.current;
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

  const drawOverlay = useCallback(
    (hands: TrackedHand[], video: HTMLVideoElement | null) => {
      const canvas = canvasRef.current;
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

      // Draw calibration ROI boundary
      const pad = calDraft.roiPadding;
      if (pad > 0) {
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.28)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 6]);
        ctx.strokeRect(w * pad, h * pad, w * (1 - pad * 2), h * (1 - pad * 2));
        ctx.setLineDash([]);
      }

      for (const hand of hands) {
        const strokeColor = hand.handIndex === 0 ? '#00E5FF' : '#7C4DFF';
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2;

        // Bones
        for (const [a, b] of HAND_CONNECTIONS) {
          const pA = hand.landmarks[a];
          const pB = hand.landmarks[b];
          if (!pA || !pB) continue;
          const xA = (calDraft.mirrored ? 1 - pA.x : pA.x) * w;
          const yA = pA.y * h;
          const xB = (calDraft.mirrored ? 1 - pB.x : pB.x) * w;
          const yB = pB.y * h;
          ctx.beginPath();
          ctx.moveTo(xA, yA);
          ctx.lineTo(xB, yB);
          ctx.stroke();
        }

        // 21 Landmarks
        for (let idx = 0; idx < hand.landmarks.length; idx++) {
          const pt = hand.landmarks[idx]!;
          const px = (calDraft.mirrored ? 1 - pt.x : pt.x) * w;
          const py = pt.y * h;
          ctx.fillStyle =
            idx === 0 || idx === 4 || idx === 8 || idx === 12 || idx === 16 || idx === 20
              ? '#FFFFFF'
              : strokeColor;
          ctx.beginPath();
          ctx.arc(px, py, idx === 0 ? 5 : 3.5, 0, Math.PI * 2);
          ctx.fill();
        }

        // Wrist label
        const wrist = hand.landmarks[0]!;
        const wx = (calDraft.mirrored ? 1 - wrist.x : wrist.x) * w;
        const wy = wrist.y * h;
        ctx.fillStyle = '#050811';
        ctx.fillRect(wx - 4, wy + 10, 150, 22);
        ctx.fillStyle = strokeColor;
        ctx.font = '12px "JetBrains Mono", monospace';
        ctx.fillText(`${hand.handedness} · ${(hand.confidence * 100).toFixed(0)}%`, wx + 4, wy + 25);
      }
    },
    [calDraft.mirrored, calDraft.roiPadding, cameraRunning]
  );

  useEffect(() => {
    drawOverlay(liveHands, videoRef.current);
  }, [drawOverlay, liveHands]);

  const handleCalibrateSpan = async () => {
    if (!cameraRunning) {
      setCalStatusMsg({ kind: 'error', text: 'Start the local camera before calibrating neutral palm span.' });
      return;
    }
    const frames: HandLandmark[][] = [];
    const confidences: number[] = [];
    const rejectCounts: CalibrationFrameRejectCounts = {
      noHand: 0,
      lowConfidence: 0,
      incompleteOrClipped: 0,
      notOpenPalm: 0,
      unstableMotion: 0,
    };
    let prevAccepted: { wristX: number; wristY: number; palmSpan: number } | null = null;
    const startedAt = Date.now();

    setCalStatusMsg({
      kind: 'info',
      text: 'Show an open, neutral palm facing the camera inside the ROI frame (collecting 30 valid frames)...',
    });
    setCalibratingProgress({ count: 0, total: CALIBRATION_TARGET_FRAMES });

    try {
      while (
        frames.length < CALIBRATION_TARGET_FRAMES &&
        Date.now() - startedAt < CALIBRATION_CAPTURE_TIMEOUT_MS
      ) {
        await new Promise((resolve) => setTimeout(resolve, 45));
        const hand = liveHandsRef.current[0];
        const evalRes = evaluateLiveCalibrationFrame(
          hand,
          calDraft.minDetectionConfidence,
          prevAccepted
        );
        if (!evalRes.accepted || !hand || !evalRes.wrist) {
          if (evalRes.reasonKey) {
            rejectCounts[evalRes.reasonKey] += 1;
          }
          continue;
        }
        frames.push(normalizeLandmarkFrame(hand.landmarks));
        confidences.push(Number(hand.confidence.toFixed(4)));
        prevAccepted = {
          wristX: evalRes.wrist.x,
          wristY: evalRes.wrist.y,
          palmSpan: evalRes.palmSpan,
        };
        setCalibratingProgress({ count: frames.length, total: CALIBRATION_TARGET_FRAMES });
      }

      if (frames.length < CALIBRATION_TARGET_FRAMES) {
        setCalStatusMsg({
          kind: 'error',
          text: summarizeCalibrationRejection(frames.length, CALIBRATION_TARGET_FRAMES, rejectCounts),
        });
        return;
      }

      const activeDevice = cameraDevices.find((d) => d.deviceId === selectedCameraId);
      const payloadDraft: VisionCalibrationProfile = {
        ...calDraft,
        deviceId: selectedCameraId || calDraft.deviceId || 'default',
        deviceLabel: activeDevice?.label || calDraft.deviceLabel || 'Local Webcam',
      };

      const saved = await saveVisionCalibration(payloadDraft, frames, confidences);
      setCalDraft(saved);
      setCalStatusMsg({
        kind: 'ok',
        text: `Calibrated median neutral palm span ${saved.neutralPalmSpan.toFixed(4)} across ${saved.calibrationSampleCount ?? frames.length} valid frames (rejected ${saved.calibrationRejectedCount ?? 0}).`,
      });
    } catch (err) {
      setCalStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Multi-frame calibration failed.',
      });
    } finally {
      setCalibratingProgress(null);
    }
  };

  const handleSaveThresholds = async () => {
    setCalStatusMsg(null);
    try {
      const saved = await saveVisionCalibration(calDraft);
      setCalDraft(saved);
      setCalStatusMsg({
        kind: 'ok',
        text: 'Vision thresholds, target monitor, and desktop sensitivity saved.',
      });
    } catch (err) {
      setCalStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Calibration update failed.',
      });
    }
  };

  const primaryHandConf = liveHands[0]?.confidence ?? 0;
  const gestureConf = gestureSnapshot?.gestureConfidence ?? gestureSnapshot?.confidence ?? 0;
  const execStatus = gestureSnapshot?.actionExecutionStatus ?? 'IDLE';
  const monitors = desktopState?.monitors ?? [];

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header & Camera Lifecycle Control */}
      <section className="rounded-xl border border-cyan-400/20 bg-[#0B1221] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span>Phase 2 Computer Vision</span>
              <span aria-hidden="true">·</span>
              <span>Persistent Local MediaPipe 21-Landmark Engine</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-cyan-300">Zero Cloud Upload</span>
            </div>
            <h1 className="font-[Outfit] text-xl font-semibold text-white">Live Camera & Hand Tracking</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={selectedCameraId}
              onChange={(e) => setSelectedCameraId(e.target.value)}
              disabled={cameraRunning}
              aria-label="Select camera device"
              className="px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-xs text-slate-200 max-w-[220px] truncate disabled:opacity-50"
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
              aria-label="Refresh camera list"
              className="p-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 disabled:opacity-50"
            >
              <RefreshCw className="w-4 h-4" />
            </button>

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
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-40 ${
                gestureControlArmed
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100'
                  : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
              }`}
            >
              <Hand className="w-4 h-4" />
              {gestureControlArmed ? 'Gesture Dispatch: Armed' : 'Arm Gesture Dispatch'}
            </button>

            {cameraRunning ? (
              <button
                type="button"
                onClick={() => void stopLocalCamera()}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-500/20 border border-rose-400/45 text-rose-100 hover:bg-rose-500/30 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <CameraOff className="w-4 h-4" />
                Stop Camera
              </button>
            ) : (
              <button
                type="button"
                disabled={cameraInitializing || Boolean(status?.emergencyStopActive)}
                onClick={() => void startLocalCamera()}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/45 text-cyan-100 hover:bg-cyan-500/30 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Camera className="w-4 h-4" />
                {cameraInitializing ? 'Initializing Local Model...' : 'Start Local Camera'}
              </button>
            )}
          </div>
        </div>

        {/* Separated Confidence & Execution Pipeline Strip */}
        <div className="mt-4 pt-4 border-t border-white/8 grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-slate-400">Hand Detection Confidence</div>
            <div className="mt-0.5 font-mono tabular-nums text-sm text-white">
              {(primaryHandConf * 100).toFixed(1)}%
            </div>
          </div>
          <div>
            <div className="text-slate-400">Gesture Classification</div>
            <div className="mt-0.5 font-mono tabular-nums text-sm text-cyan-300">
              {gestureSnapshot?.detectedGesture ?? 'None'} · {(gestureConf * 100).toFixed(0)}%
            </div>
          </div>
          <div>
            <div className="text-slate-400">Action Execution Status</div>
            <div
              className={`mt-0.5 font-mono text-sm ${
                execStatus === 'EXECUTED'
                  ? 'text-emerald-300'
                  : execStatus === 'REJECTED'
                  ? 'text-rose-300'
                  : 'text-slate-200'
              }`}
            >
              {execStatus}
              {gestureSnapshot?.dragActive ? ' (DRAG HOLD)' : ''}
            </div>
          </div>
          <div>
            <div className="text-slate-400">HMAC Channel & Calibrated Span</div>
            <div className="mt-0.5 font-mono tabular-nums text-sm text-slate-200">
              {status?.sidecar.hmacVerificationOk === false ? 'HMAC Error' : 'HMAC Verified'} ·{' '}
              {calDraft.neutralPalmSpan.toFixed(4)}
            </div>
          </div>
        </div>

        {cameraError && (
          <div className="mt-4 p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-200">
            {cameraError}
          </div>
        )}
      </section>

      {/* Main Split: Local Video + 21-Landmark Canvas & Live Telemetry */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <section className="lg:col-span-2 rounded-xl border border-white/10 bg-[#0B1221] overflow-hidden">
          <div className="relative aspect-video bg-[#050811] flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-contain ${calDraft.mirrored ? '-scale-x-100' : ''} ${
                cameraRunning ? 'opacity-100' : 'opacity-0'
              }`}
            />
            <canvas
              ref={canvasRef}
              className="absolute inset-0 w-full h-full object-contain pointer-events-none"
            />
            {!cameraRunning && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center space-y-2">
                <CameraOff className="w-8 h-8 text-slate-500" />
                <div className="text-sm font-medium text-slate-200">Camera Inactive</div>
                <p className="text-xs text-slate-400 max-w-md">
                  Webcam hardware remains powered off until you click Start Local Camera. Once enabled, tracking and global desktop control stay active across tabs and outside the JARVIS window.
                </p>
              </div>
            )}
          </div>

          <div className="px-5 py-3 border-t border-white/8 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-400">
            <div className="flex items-center gap-3 font-mono tabular-nums">
              <span>FPS: {cameraFps}</span>
              <span aria-hidden="true">·</span>
              <span>Inference: {cameraInferenceMs} ms</span>
              <span aria-hidden="true">·</span>
              <span>Hands: {liveHands.length} / {calDraft.maxHands}</span>
              <span aria-hidden="true">·</span>
              <span className="text-cyan-300">
                FSM: {gestureSnapshot?.state ?? 'IDLE'}
                {gestureSnapshot?.activeGesture ? ` (${gestureSnapshot.activeGesture})` : ''}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-cyan-300">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{lastGestureFeedback ?? 'Persistent Local WASM · 0 Frames Uploaded'}</span>
            </div>
          </div>
        </section>

        {/* Live Landmark Orientation & Calibration */}
        <section className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-5">
          <div className="border-b border-white/8 pb-3">
            <h2 className="font-[Outfit] text-base font-medium text-white">Tracked Hand Telemetry</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              21 landmarks, confidence score, palm span, and finger extension.
            </p>
          </div>

          {liveHands.length === 0 ? (
            <div className="py-4 text-xs text-slate-400">
              {cameraRunning ? 'No hand detected inside camera frame.' : 'Start the camera to inspect live landmarks.'}
            </div>
          ) : (
            <div className="space-y-4">
              {liveHands.map((hand) => (
                <div key={hand.handIndex} className="space-y-2 border-b border-white/8 pb-3 last:border-b-0 last:pb-0">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-semibold text-cyan-300">
                      Hand {hand.handIndex + 1} ({hand.handedness})
                    </span>
                    <span className="font-mono tabular-nums text-white">
                      Conf {(hand.confidence * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
                    <span>Heading: {hand.orientation.headingDeg}°</span>
                    <span>Span: {hand.orientation.palmSpan}</span>
                  </div>
                  <div className="space-y-1 pt-1">
                    {Object.entries(hand.orientation.fingerExtension).map(([finger, ratio]) => (
                      <div key={finger} className="flex items-center gap-2 text-[11px]">
                        <span className="w-14 capitalize text-slate-400">{finger}</span>
                        <div className="flex-1 h-1.5 bg-[#050811] rounded overflow-hidden">
                          <div
                            className="h-full bg-cyan-400"
                            style={{ width: `${Math.round(ratio * 100)}%` }}
                          />
                        </div>
                        <span className="w-9 text-right font-mono tabular-nums text-slate-300">
                          {Math.round(ratio * 100)}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Calibration & Global Desktop Mapping Controls */}
          <div className="border-t border-white/8 pt-4 space-y-3 text-xs">
            <h3 className="font-[Outfit] text-sm font-medium text-white">Calibration & Desktop Mapping</h3>

            <div className="flex items-center justify-between">
              <span className="text-slate-300">Max Tracked Hands</span>
              <div className="flex gap-1 bg-[#050811] p-1 rounded-lg border border-white/10">
                {([1, 2] as const).map((count) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => setCalDraft({ ...calDraft, maxHands: count })}
                    className={`px-2.5 py-1 rounded text-xs font-mono ${
                      calDraft.maxHands === count ? 'bg-cyan-500/25 text-cyan-200' : 'text-slate-400'
                    }`}
                  >
                    {count}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-300">Mirror Preview & Pointer X</span>
              <input
                type="checkbox"
                checked={calDraft.mirrored}
                onChange={(e) => setCalDraft({ ...calDraft, mirrored: e.target.checked })}
                className="accent-cyan-400"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-300">Global Windows Desktop Control</span>
              <input
                type="checkbox"
                checked={calDraft.globalDesktopControl ?? true}
                onChange={(e) =>
                  setCalDraft({ ...calDraft, globalDesktopControl: e.target.checked })
                }
                className="accent-cyan-400"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex items-center justify-between text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Monitor className="w-3.5 h-3.5 text-cyan-400" />
                  Target Display
                </span>
              </div>
              <select
                value={calDraft.targetMonitorId ?? 'primary'}
                onChange={(e) => setCalDraft({ ...calDraft, targetMonitorId: e.target.value })}
                aria-label="Target monitor for air mouse"
                className="w-full px-2.5 py-1.5 rounded bg-[#050811] border border-white/15 text-slate-200"
              >
                <option value="primary">Primary Display (Auto)</option>
                {monitors.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.width}×{m.height} · {m.scaleFactor}x)
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-slate-300">
                <span>Pointer Sensitivity</span>
                <span className="font-mono tabular-nums text-cyan-300">
                  {(calDraft.pointerSensitivity ?? 1.25).toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={0.6}
                max={2.5}
                step={0.05}
                value={calDraft.pointerSensitivity ?? 1.25}
                onChange={(e) =>
                  setCalDraft({ ...calDraft, pointerSensitivity: Number(e.target.value) })
                }
                className="w-full accent-cyan-400"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-slate-300">
                <span>Detection Confidence</span>
                <span className="font-mono tabular-nums text-cyan-300">
                  {calDraft.minDetectionConfidence.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.35}
                max={0.9}
                step={0.05}
                value={calDraft.minDetectionConfidence}
                onChange={(e) =>
                  setCalDraft({ ...calDraft, minDetectionConfidence: Number(e.target.value) })
                }
                className="w-full accent-cyan-400"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-slate-300">
                <span>ROI Margin</span>
                <span className="font-mono tabular-nums text-cyan-300">
                  {Math.round(calDraft.roiPadding * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.2}
                step={0.02}
                value={calDraft.roiPadding}
                onChange={(e) => setCalDraft({ ...calDraft, roiPadding: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </label>

            <div className="text-[11px] font-mono tabular-nums text-slate-400 space-y-0.5">
              <div>Neutral Palm Span: {calDraft.neutralPalmSpan.toFixed(4)}</div>
              <div>
                Saved Profile:{' '}
                {calDraft.calibratedAt
                  ? `${new Date(calDraft.calibratedAt).toLocaleString()} (${calDraft.deviceLabel ?? 'Webcam'})`
                  : 'Default (click Calibrate Span with open palm)'}
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCalibrateSpan()}
                disabled={!cameraRunning || calibratingProgress !== null}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-cyan-400/35 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 font-medium disabled:opacity-40 whitespace-nowrap"
              >
                <Crosshair className="w-3.5 h-3.5" />
                {calibratingProgress
                  ? `Sampling ${calibratingProgress.count}/${calibratingProgress.total}`
                  : 'Calibrate Span'}
              </button>
              <button
                type="button"
                onClick={() => void handleSaveThresholds()}
                disabled={calibratingProgress !== null}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 font-medium whitespace-nowrap disabled:opacity-40"
              >
                <Save className="w-3.5 h-3.5" />
                Save
              </button>
            </div>

            {calStatusMsg && (
              <p
                className={`text-[11px] ${
                  calStatusMsg.kind === 'error'
                    ? 'text-rose-300'
                    : calStatusMsg.kind === 'ok'
                    ? 'text-emerald-300'
                    : 'text-cyan-300'
                }`}
              >
                {calStatusMsg.text}
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
