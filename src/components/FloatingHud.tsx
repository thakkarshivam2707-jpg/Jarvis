import React, { useRef, useState } from 'react';
import { Camera, CameraOff, GripHorizontal, Mic, MicOff, OctagonAlert, RotateCcw, ShieldCheck, VolumeX, X } from 'lucide-react';
import { useJarvis } from '../state/JarvisContext';

export function FloatingHud() {
  const {
    hudVisible,
    setHudVisible,
    status,
    settings,
    voiceSpeaking,
    voiceProcessing,
    voiceTranscript,
    voiceReply,
    voiceDetection,
    voiceNotice,
    voiceError,
    cameraRunning,
    gestureControlArmed,
    setGestureControlArmed,
    lastGestureFeedback,
    startLocalCamera,
    stopLocalCamera,
    startVoiceCapture,
    stopVoiceCapture,
    interruptSpeech,
    submitAiCommand,
    triggerEmergencyStop,
    resetEmergencyStop,
    setActivePage,
    setMinimizedToTray,
  } = useJarvis();

  const [pos, setPos] = useState({ x: 24, y: 80 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  if (!hudVisible) return null;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) {
      return;
    }
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setPos({
      x: Math.max(12, Math.min(window.innerWidth - 360, dragRef.current.origX + dx)),
      y: Math.max(12, Math.min(window.innerHeight - 220, dragRef.current.origY + dy)),
    });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const stopped = status?.emergencyStopActive ?? false;
  const activeVoiceCmd = voiceDetection?.commandText || voiceTranscript;

  return (
    <aside
      aria-label="Floating Assistant HUD"
      style={{
        transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
        opacity: settings.hudOpacity,
      }}
      className="fixed top-0 left-0 z-50 w-[340px] rounded-xl border border-cyan-400/25 bg-[#0B1221]/95 backdrop-blur-xl shadow-2xl"
    >
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
          <GripHorizontal className="w-4 h-4 text-cyan-400" />
          <span className="font-[Outfit] tracking-wide text-sm text-white">JARVIS HUD</span>
        </div>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setHudVisible(false);
          }}
          aria-label="Hide floating assistant"
          className="p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between text-xs text-slate-300">
          <span>Assistant State</span>
          <span className={`font-mono font-medium ${stopped ? 'text-rose-400' : 'text-cyan-300'}`}>
            {stopped ? 'Emergency Stopped' : voiceSpeaking ? 'Speaking (TTS)' : `Standby (Phase ${status?.phase ?? 10})`}
          </span>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-400 border-t border-white/8 pt-2.5">
          <span className={`flex items-center gap-1.5 ${status?.cameraActive ? 'text-cyan-300' : ''}`}>
            {status?.cameraActive ? (
              <Camera className="w-3.5 h-3.5 text-cyan-400" />
            ) : (
              <CameraOff className="w-3.5 h-3.5 text-slate-500" />
            )}
            {status?.cameraActive ? 'Camera On' : 'Camera Off'}
          </span>
          <span aria-hidden="true">·</span>
          <span className={`flex items-center gap-1.5 ${status?.micActive ? 'text-cyan-300' : ''}`}>
            {status?.micActive ? (
              <Mic className="w-3.5 h-3.5 text-cyan-400" />
            ) : (
              <MicOff className="w-3.5 h-3.5 text-slate-500" />
            )}
            {status?.micActive ? 'Mic On' : 'Mic Off'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-slate-300">
            Approvals: {status?.pendingApprovalsCount ?? 0}
          </span>
        </div>

        <div className="flex items-center gap-2 border-t border-white/8 pt-2.5">
          <button
            type="button"
            disabled={stopped}
            onClick={() =>
              void (status?.micActive ? stopVoiceCapture() : startVoiceCapture('PUSH_TO_TALK'))
            }
            className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/15 hover:bg-cyan-500/25 text-xs text-cyan-100 disabled:opacity-40 whitespace-nowrap"
          >
            {status?.micActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            {status?.micActive ? 'Stop Mic' : voiceProcessing ? 'Thinking...' : 'Push-to-Talk'}
          </button>
          <button
            type="button"
            disabled={stopped}
            onClick={() => void (cameraRunning ? stopLocalCamera() : startLocalCamera())}
            className={`px-2.5 py-1.5 rounded-lg border text-xs whitespace-nowrap ${
              cameraRunning
                ? 'border-rose-400/35 bg-rose-500/15 text-rose-100'
                : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
            }`}
          >
            {cameraRunning ? 'Cam Off' : 'Cam On'}
          </button>
          {voiceSpeaking && (
            <button
              type="button"
              onClick={interruptSpeech}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-400/35 bg-amber-500/15 text-xs text-amber-200 whitespace-nowrap"
            >
              <VolumeX className="w-3.5 h-3.5" />
              Interrupt
            </button>
          )}
        </div>

        {cameraRunning && (
          <div className="flex items-center justify-between gap-2 text-[11px] border-t border-white/8 pt-2">
            <span className="font-mono text-slate-300 truncate">
              {lastGestureFeedback || 'Gestures ready'}
            </span>
            <button
              type="button"
              disabled={stopped}
              onClick={() => setGestureControlArmed((v) => !v)}
              className={`px-2 py-0.5 rounded border shrink-0 whitespace-nowrap ${
                gestureControlArmed
                  ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-200'
                  : 'border-white/15 bg-white/5 text-slate-200'
              }`}
            >
              {gestureControlArmed ? 'Gestures Armed' : 'Arm Gestures'}
            </button>
          </div>
        )}

        {activeVoiceCmd && (
          <div className="flex items-center justify-between gap-2 text-[11px] border-t border-white/8 pt-2">
            <span className="font-mono text-slate-300 truncate">Heard: {activeVoiceCmd}</span>
            <button
              type="button"
              disabled={stopped}
              onClick={() => {
                void submitAiCommand({
                  prompt: activeVoiceCmd,
                  provider: 'local',
                  cloudConsentGranted: false,
                })
                  .then(() => {
                    setMinimizedToTray(false);
                    setActivePage('ai-assistant');
                  })
                  .catch(() => undefined);
              }}
              className="px-2 py-0.5 rounded border border-cyan-400/35 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 shrink-0 whitespace-nowrap"
            >
              Plan AI
            </button>
          </div>
        )}

        {voiceReply && (
          <div className="text-[11px] text-cyan-100 bg-cyan-950/25 border border-cyan-400/20 rounded-lg p-2 leading-snug">
            {voiceReply}
          </div>
        )}

        {voiceNotice && !voiceError && (
          <div className="text-[11px] text-cyan-300 border-t border-white/8 pt-2 leading-snug">
            {voiceNotice}
          </div>
        )}

        {voiceError && (
          <div className="text-[11px] text-rose-300 border-t border-white/8 pt-2 leading-snug">
            {voiceError}
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-slate-400 border-t border-white/8 pt-2.5">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
            Sidecar Auth
          </span>
          <span className="font-mono text-slate-200">
            {status?.sidecar.authenticated ? `HMAC Verified (PID ${status.sidecar.pid})` : 'Offline'}
          </span>
        </div>

        <div className="flex items-center gap-2 pt-1">
          {stopped ? (
            <button
              type="button"
              onClick={() => void resetEmergencyStop()}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 hover:bg-cyan-500/25 text-xs font-medium transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Resume System
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void triggerEmergencyStop('ui', 'Emergency Stop triggered from Floating HUD')}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-200 hover:bg-rose-500/25 text-xs font-medium transition-colors whitespace-nowrap"
            >
              <OctagonAlert className="w-3.5 h-3.5" />
              Emergency Stop
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setMinimizedToTray(false);
              setActivePage('security-center');
            }}
            className="px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-slate-200 hover:bg-white/10 text-xs font-medium transition-colors whitespace-nowrap"
          >
            Security
          </button>
        </div>
      </div>
    </aside>
  );
}
