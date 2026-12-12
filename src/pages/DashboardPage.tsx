import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Lock,
  Mic,
  MicOff,
  OctagonAlert,
  PictureInPicture2,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useJarvis } from '../state/JarvisContext';

export function DashboardPage() {
  const {
    status,
    policies,
    auditLogs,
    voiceConfig,
    voiceRms,
    voiceVadActive,
    voiceSpeaking,
    voiceProcessing,
    voiceTranscript,
    voiceReply,
    voiceDetection,
    voiceNotice,
    voiceError,
    voiceEnrolling,
    voiceEnrollProgress,
    lastVoiceMatchScore,
    pendingBrowserPrompt,
    confirmBrowserFallback,
    lastSearchUrl,
    popoutHudOpen,
    openPopoutVoiceHud,
    closePopoutVoiceHud,
    enrollMyVoice,
    loading,
    error,
    refreshAll,
    triggerEmergencyStop,
    resetEmergencyStop,
    setActivePage,
    startVoiceCapture,
    stopVoiceCapture,
    analyzeVoiceTranscript,
    speakText,
    interruptSpeech,
    submitAiCommand,
    activeWindowContext,
    backgroundServices,
    globalControls,
    refreshActiveWindowContext,
  } = useJarvis();

  const [sampleTranscript, setSampleTranscript] = useState<string>(
    'Hey Jarvis, bhai terminal kholo'
  );

  if (loading && !status) {
    return (
      <div className="space-y-6">
        <div className="h-28 rounded-xl border border-white/10 bg-[#0B1221] animate-pulse" />
        <div className="h-64 rounded-xl border border-white/10 bg-[#0B1221] animate-pulse" />
      </div>
    );
  }

  const stopped = status?.emergencyStopActive ?? false;
  const sidecarReady = status?.sidecar.authenticated && !stopped;
  const recentLogs = auditLogs.slice(0, 6);

  return (
    <div className="space-y-6 max-w-6xl">
      {error && (
        <div className="p-4 rounded-xl border border-rose-500/35 bg-rose-500/10 text-sm text-rose-200 flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void refreshAll()}
            className="px-3 py-1.5 rounded-lg border border-rose-400/30 text-xs font-medium hover:bg-rose-500/20 transition-colors"
          >
            Retry Connection
          </button>
        </div>
      )}

      {/* Primary Hero Anchor: Host Security & Emergency Control */}
      <section className="rounded-xl border border-cyan-400/20 bg-[#0B1221]/90 backdrop-blur-md p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span>Phase 12 · Release v1.0.0</span>
              <span aria-hidden="true">·</span>
              <span>Local-First Security Host</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-cyan-300">
                {status?.runtimeEnvironment === 'windows-tauri-host' ? 'Tauri Windows TCB' : 'Local Host Bridge'}
              </span>
            </div>
            <h1 className="font-[Outfit] text-2xl font-semibold text-white tracking-tight">
              {stopped ? 'System Halted by Emergency Stop' : 'JARVIS Core Host Operational'}
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl leading-relaxed">
              {stopped
                ? `All autonomous planners, remote gateways, workflow runners, voice capture, gesture outputs, terminal runners, screen intelligence, and sidecar loops are locked. Reason: ${status?.emergencyStopReason ?? 'Manual halt'}.`
                : 'Desktop shell, authenticated Python sidecar, MediaPipe vision, 5-state gesture engine, desktop control, multilingual voice, DAG AI brain, Terminal Control, Screen Intelligence, Automation Studio, Memory Vault, Secure Remote Access, Android Companion, and Release Security Audit are active.'}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="flex items-center gap-2 px-4 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh Telemetry
            </button>

            {stopped ? (
              <button
                type="button"
                onClick={() => void resetEmergencyStop()}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-100 hover:bg-cyan-500/30 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Resume Operations
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void triggerEmergencyStop('ui', 'Operator triggered Emergency Stop from Dashboard')}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-500/20 border border-rose-400/45 text-rose-100 hover:bg-rose-500/30 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <OctagonAlert className="w-3.5 h-3.5" />
                Emergency Stop
              </button>
            )}
          </div>
        </div>

        {/* Single-Elevation KPI Strip separated by hairline dividers */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 border-t border-white/10 mt-6 pt-5">
          <div>
            <div className="text-xs text-slate-400">Sidecar IPC Handshake</div>
            <div className="mt-1 flex items-center gap-2 text-sm font-medium text-white">
              {sidecarReady ? (
                <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              )}
              <span className="font-mono tabular-nums">
                {status?.sidecar.authenticated ? `HMAC OK · PID ${status.sidecar.pid}` : status?.sidecar.status ?? 'Offline'}
              </span>
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400">Audit Chain Integrity</div>
            <div className="mt-1 flex items-center gap-2 text-sm font-medium text-white">
              <ShieldCheck className={`w-4 h-4 shrink-0 ${status?.auditChainValid ? 'text-cyan-400' : 'text-rose-400'}`} />
              <span className="font-mono tabular-nums">
                {status?.auditChainValid ? `Verified · ${status.auditEntriesCount} rows` : 'Integrity Alert'}
              </span>
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400">Active Permission Rules</div>
            <div className="mt-1 flex items-center gap-2 text-sm font-medium text-white">
              <Lock className="w-4 h-4 text-blue-400 shrink-0" />
              <span className="font-mono tabular-nums">{policies.length} scoped rules</span>
            </div>
          </div>

          <div>
            <div className="text-xs text-slate-400">Pending Approvals</div>
            <button
              type="button"
              onClick={() => setActivePage('desktop-control')}
              className="mt-1 flex items-center gap-2 text-sm font-medium text-white hover:text-cyan-300 transition-colors"
            >
              <Activity className="w-4 h-4 text-violet-400 shrink-0" />
              <span className="font-mono tabular-nums">{status?.pendingApprovalsCount ?? 0} queued</span>
            </button>
          </div>
        </div>
      </section>

      {/* Hardware & AI Posture Summary */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6">
        <div className="flex items-center justify-between pb-4 border-b border-white/8">
          <div>
            <h2 className="font-[Outfit] text-lg font-medium text-white">Active Boundary & Hardware State</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Reflects verified runtime flags from the host gateway—no simulated sensors or AI output.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActivePage('settings')}
            className="text-xs font-medium text-cyan-300 hover:text-cyan-200 transition-colors whitespace-nowrap"
          >
            Configure Defaults
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 text-sm">
          <div className="space-y-1">
            <div className="text-xs text-slate-400">Camera & Computer Vision (Phase 2)</div>
            <div className="font-medium text-slate-100">
              {status?.cameraActive
                ? `Active (Local) · ${status.cameraDeviceLabel ?? 'Webcam'}`
                : 'Off · Ready in Live Camera'}
            </div>
            <div className="text-xs text-slate-400 flex items-center justify-between gap-2">
              <span>21-landmark local MediaPipe tracking; zero cloud upload.</span>
              <button
                type="button"
                onClick={() => setActivePage('live-camera')}
                className="text-cyan-300 hover:text-cyan-200 font-medium whitespace-nowrap"
              >
                Open Camera
              </button>
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-xs text-slate-400">Voice & Microphone (Phase 5)</div>
            <div className="font-medium text-slate-100">
              {status?.micActive ? `Listening · ${voiceConfig.inputDeviceLabel}` : 'Off · Ready (PTT / Wake Word)'}
            </div>
            <div className="text-xs text-slate-400 flex items-center justify-between gap-2">
              <span>14-language detector, local VAD & TTS barge-in.</span>
              <button
                type="button"
                onClick={() => setActivePage('settings')}
                className="text-cyan-300 hover:text-cyan-200 font-medium whitespace-nowrap"
              >
                Voice Matrix
              </button>
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-xs text-slate-400">AI Provider Boundary</div>
            <div className="font-medium text-slate-100 font-mono">
              {status?.aiProviderMode === 'CLOUD_CONSENT_REQUIRED' ? 'Local Default · Cloud Consent Gate' : 'Local Only'}
            </div>
            <div className="text-xs text-slate-400">
              Python Sidecar {status?.sidecar.pythonVersion ? `v${status.sidecar.pythonVersion}` : 'pending'} authenticated via SHA-256 HMAC.
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-t border-white/8 mt-5 pt-4 text-sm">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Active Foreground Window Context</span>
              <button
                type="button"
                onClick={() => void refreshActiveWindowContext()}
                className="text-cyan-300 hover:text-cyan-200 font-medium whitespace-nowrap"
              >
                Poll Context
              </button>
            </div>
            <div className="font-medium text-slate-100 truncate">
              {activeWindowContext
                ? `${activeWindowContext.processName} — ${activeWindowContext.title}`
                : 'Awaiting foreground window telemetry'}
            </div>
            <div className="text-xs text-slate-400 font-mono tabular-nums">
              {activeWindowContext
                ? `Category: ${activeWindowContext.appCategory} · Monitor: ${activeWindowContext.monitorId} · Desktop: ${activeWindowContext.virtualDesktopId}${activeWindowContext.isElevated ? ' · Elevated (UIPI)' : ''}${activeWindowContext.isLockScreen ? ' · LOCK SCREEN (Cut Off)' : ''}`
                : 'Contextual hotkeys & UIPI status active'}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-xs text-slate-400">Global Background Services &amp; Router</div>
            <div className="font-medium text-slate-100 font-mono tabular-nums">
              {backgroundServices
                ? `${backgroundServices.lifecyclePhase} · Voice ${backgroundServices.voiceService.recoveryStatus} · Routed ${backgroundServices.router.totalRouted} cmds`
                : `Voice ${globalControls.globalVoiceControl ? 'On' : 'Off'} · Gesture ${globalControls.globalGestureControl ? 'On' : 'Off'}`}
            </div>
            <div className="text-xs text-slate-400 font-mono tabular-nums">
              Voice: {globalControls.globalVoiceControl ? 'Enabled' : 'Off'} · Gesture: {globalControls.globalGestureControl ? 'Enabled' : 'Off'} · Tray BG: {globalControls.backgroundOperation ? 'Active' : 'Paused'}
            </div>
          </div>
        </div>
      </section>

      {/* Voice & Multilingual Engine Console */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-white/8 pb-4">
          <div>
            <h2 className="font-[Outfit] text-lg font-medium text-white">Voice & Multilingual Engine</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Wake-word ({voiceConfig.wakeWordPhrase}), Push-to-Talk, local RMS VAD noise gate, language detection, and TTS barge-in.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {status?.micActive ? (
              <button
                type="button"
                onClick={() => void stopVoiceCapture()}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-500/20 border border-rose-400/45 text-rose-100 hover:bg-rose-500/30 text-xs font-semibold whitespace-nowrap"
              >
                <MicOff className="w-3.5 h-3.5" />
                Stop Microphone
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={stopped}
                  onClick={() => void startVoiceCapture('PUSH_TO_TALK').catch(() => undefined)}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/45 text-cyan-100 hover:bg-cyan-500/30 text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
                >
                  <Mic className="w-3.5 h-3.5" />
                  Push-to-Talk
                </button>
                <button
                  type="button"
                  disabled={stopped || !voiceConfig.wakeWordEnabled}
                  onClick={() => void startVoiceCapture('WAKE_WORD').catch(() => undefined)}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-medium disabled:opacity-40 whitespace-nowrap"
                >
                  <Radio className="w-3.5 h-3.5 text-cyan-400" />
                  Wake Word Mode
                </button>
              </>
            )}

            <button
              type="button"
              disabled={stopped || voiceEnrolling}
              onClick={() => void enrollMyVoice().catch(() => undefined)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-medium disabled:opacity-40 whitespace-nowrap"
            >
              <Mic className="w-3.5 h-3.5 text-cyan-400" />
              {voiceEnrolling
                ? `Enrolling ${Math.round(voiceEnrollProgress * 100)}%`
                : voiceConfig.speakerProfile
                ? 'Re-Enroll Voice'
                : 'Enroll Voice'}
            </button>

            <button
              type="button"
              onClick={() => {
                if (popoutHudOpen) {
                  closePopoutVoiceHud();
                } else {
                  void openPopoutVoiceHud();
                }
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-medium whitespace-nowrap"
            >
              <PictureInPicture2 className="w-3.5 h-3.5 text-cyan-400" />
              {popoutHudOpen ? 'Close Voice Popout' : 'Popout Voice HUD'}
            </button>

            {voiceSpeaking && (
              <button
                type="button"
                onClick={interruptSpeech}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-400/40 bg-amber-500/15 text-amber-200 text-xs font-semibold whitespace-nowrap"
              >
                <VolumeX className="w-3.5 h-3.5" />
                Barge-In Interrupt
              </button>
            )}
          </div>
        </div>

        {voiceNotice && !voiceError && (
          <div className="p-3 rounded-lg border border-cyan-400/30 bg-cyan-500/10 text-xs text-cyan-200">
            {voiceNotice}
          </div>
        )}

        {voiceError && (
          <div className="p-3 rounded-lg border border-rose-500/35 bg-rose-500/10 text-xs text-rose-200">
            {voiceError}
          </div>
        )}

        {pendingBrowserPrompt && (
          <div className="p-3 rounded-lg border border-amber-400/35 bg-amber-500/10 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <span className="text-amber-200">
              <strong>{pendingBrowserPrompt.browserName}</strong> is not installed. Search{' '}
              <span className="font-mono text-white">&quot;{pendingBrowserPrompt.query}&quot;</span> in default browser?
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void confirmBrowserFallback('CONFIRM')}
                className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-100 font-medium hover:bg-cyan-500/30 whitespace-nowrap"
              >
                Use Default Browser
              </button>
              <button
                type="button"
                onClick={() => void confirmBrowserFallback('CANCEL')}
                className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-slate-300 hover:bg-white/10 whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {lastSearchUrl && (
          <a
            href={lastSearchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-cyan-400/30 bg-cyan-950/30 text-xs font-mono text-cyan-200 hover:bg-cyan-950/50 transition-colors"
          >
            <span>Open Search Tab: {lastSearchUrl}</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          </a>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Live Audio & VAD Telemetry */}
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between text-slate-300">
              <span>Live Audio Energy (RMS VAD)</span>
              <span className="font-mono tabular-nums text-cyan-300">
                {voiceRms.toFixed(4)} · {voiceProcessing ? 'Processing...' : voiceVadActive ? 'Speech Detected' : 'Quiet'}
              </span>
            </div>
            <div className="h-2 bg-[#050811] rounded overflow-hidden border border-white/10">
              <div
                className={`h-full transition-all duration-75 ${voiceVadActive ? 'bg-cyan-400' : 'bg-blue-500/60'}`}
                style={{ width: `${Math.min(100, Math.round(voiceRms * 500))}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
              <span>Input: {voiceConfig.inputDeviceLabel}</span>
              <span>
                Speed: {voiceConfig.speakingSpeed.toFixed(1)}x
                {voiceConfig.speakerProfile
                  ? ` · Voiceprint ${lastVoiceMatchScore !== null ? `${Math.round(lastVoiceMatchScore * 100)}%` : 'Enrolled'}`
                  : ''}
              </span>
            </div>
            <div className="text-xs text-slate-300 pt-1">
              Live Transcript:{' '}
              <span className="font-mono text-slate-200">
                {voiceTranscript || 'Microphone idle — speak after enabling mic or test a phrase on the right.'}
              </span>
            </div>
            {voiceReply && (
              <div className="p-3 rounded-lg bg-cyan-950/25 border border-cyan-400/25 text-xs text-slate-100 flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-[11px] text-cyan-300 block mb-0.5">JARVIS Reply</span>
                  <span>{voiceReply}</span>
                </div>
                <button
                  type="button"
                  disabled={stopped}
                  onClick={() => speakText(voiceReply, voiceDetection?.language)}
                  aria-label="Replay JARVIS voice reply"
                  className="p-1.5 rounded border border-cyan-400/30 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 shrink-0"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Multilingual Language Detection & TTS Verification */}
          <div className="space-y-3 text-xs">
            <div className="flex gap-2">
              <input
                type="text"
                value={sampleTranscript}
                onChange={(e) => setSampleTranscript(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void analyzeVoiceTranscript(sampleTranscript, false).catch(() => undefined);
                  }
                }}
                aria-label="Test voice command or language sample"
                className="flex-1 px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-200"
              />
              <button
                type="button"
                onClick={() => void analyzeVoiceTranscript(sampleTranscript, false).catch(() => undefined)}
                className="px-3 py-2 rounded-lg border border-cyan-400/35 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-100 font-medium whitespace-nowrap"
              >
                Detect
              </button>
              <button
                type="button"
                disabled={stopped}
                onClick={() => speakText(sampleTranscript, voiceDetection?.language)}
                className="flex items-center gap-1 px-3 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 disabled:opacity-40 whitespace-nowrap"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Speak
              </button>
            </div>

            {voiceDetection && (
              <div className="p-3 rounded-lg bg-[#050811] border border-white/10 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                <span className="text-cyan-300">
                  {voiceDetection.languageName} ({voiceDetection.language}) · {voiceDetection.script}
                </span>
                <span className="text-slate-300">
                  Conf {(voiceDetection.confidence * 100).toFixed(0)}% · Wake: {voiceDetection.wakeWordDetected ? 'Matched' : 'Direct'}
                </span>
                <div className="w-full flex items-center justify-between gap-2 pt-1 border-t border-white/8">
                  <span className="text-slate-300 truncate">
                    Parsed Command: {voiceDetection.commandText}
                  </span>
                  <button
                    type="button"
                    disabled={stopped || !voiceDetection.commandText}
                    onClick={() => {
                      void submitAiCommand({
                        prompt: voiceDetection.commandText,
                        provider: 'local',
                        cloudConsentGranted: false,
                      })
                        .then(() => setActivePage('ai-assistant'))
                        .catch(() => undefined);
                    }}
                    className="px-2.5 py-1 rounded border border-cyan-400/35 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 font-sans font-medium whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    Plan in AI Brain
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Recent Audit Stream */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6">
        <div className="flex items-center justify-between pb-4 border-b border-white/8">
          <div>
            <h2 className="font-[Outfit] text-lg font-medium text-white">Recent Audit Ledger Events</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Append-only SHA-256 hash-chained log of host, IPC, policy, and safety actions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActivePage('security-center')}
            className="text-xs font-medium text-cyan-300 hover:text-cyan-200 transition-colors whitespace-nowrap"
          >
            Inspect Full Ledger
          </button>
        </div>

        {recentLogs.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-400">
            No audit events recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto pt-2">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/8 text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Seq</th>
                  <th className="py-2.5 pr-4 font-medium">Timestamp</th>
                  <th className="py-2.5 pr-4 font-medium">Module</th>
                  <th className="py-2.5 pr-4 font-medium">Action</th>
                  <th className="py-2.5 pr-4 font-medium">Outcome</th>
                  <th className="py-2.5 font-medium text-right">Entry Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {recentLogs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-300">#{entry.seq}</td>
                    <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-400">
                      {new Date(entry.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-cyan-300">{entry.module}</td>
                    <td className="py-2.5 pr-4 font-mono text-slate-200">{entry.action}</td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={`font-mono font-medium ${
                          entry.outcome === 'SUCCESS'
                            ? 'text-emerald-400'
                            : entry.outcome === 'DENIED'
                            ? 'text-amber-300'
                            : 'text-rose-400'
                        }`}
                      >
                        {entry.outcome}
                      </span>
                    </td>
                    <td className="py-2.5 font-mono tabular-nums text-slate-400 text-right">
                      {entry.entryHash.slice(0, 12)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
