import React, { useCallback, useEffect, useState } from 'react';
import { Check, Mic, RefreshCw, Save, Trash2, Volume2 } from 'lucide-react';
import { SettingsMap, VoiceConfig, VoiceLanguageCode } from '../../packages/shared-contracts/src/index';
import { useJarvis } from '../state/JarvisContext';
import { AudioDeviceOption, listAudioDevices } from '../voice/voiceController';

export function SettingsPage() {
  const {
    settings,
    voiceConfig,
    voiceCapabilities,
    voiceRms,
    voiceEnrolling,
    voiceEnrollProgress,
    globalControls,
    backgroundServices,
    updateGlobalControls,
    saveSettings,
    saveVoiceConfig,
    refreshVoiceCapabilities,
    speakText,
    enrollMyVoice,
    clearVoiceProfile,
  } = useJarvis();

  const [draft, setDraft] = useState<SettingsMap>(settings);
  const [voiceDraft, setVoiceDraft] = useState<VoiceConfig>(voiceConfig);
  const [audioDevices, setAudioDevices] = useState<AudioDeviceOption[]>([]);
  const [browserVoices, setBrowserVoices] = useState<Array<{ name: string; lang: string }>>([]);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    setVoiceDraft(voiceConfig);
  }, [voiceConfig]);

  const probeDevicesAndVoices = useCallback(async () => {
    const devs = await listAudioDevices();
    setAudioDevices(devs);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      setBrowserVoices(
        window.speechSynthesis.getVoices().map((v) => ({ name: v.name, lang: v.lang }))
      );
    }
    await refreshVoiceCapabilities();
  }, [refreshVoiceCapabilities]);

  useEffect(() => {
    void probeDevicesAndVoices();
    const mediaDevices = navigator.mediaDevices;
    if (!mediaDevices?.addEventListener) return;
    const onDeviceChange = () => {
      void probeDevicesAndVoices();
    };
    mediaDevices.addEventListener('devicechange', onDeviceChange);
    return () => {
      mediaDevices.removeEventListener('devicechange', onDeviceChange);
    };
  }, [probeDevicesAndVoices]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await saveSettings({
        ...draft,
        preferredLanguage: voiceDraft.selectedLanguage,
        audioInputDevice: voiceDraft.inputDeviceLabel,
        audioOutputDevice: voiceDraft.outputDeviceLabel,
      });
      await saveVoiceConfig(voiceDraft);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    }
  };

  const inputDevices = audioDevices.filter((d) => d.kind === 'audioinput');
  const outputDevices = audioDevices.filter((d) => d.kind === 'audiooutput');

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6 max-w-5xl">
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-6">
        <div className="flex items-center justify-between border-b border-white/8 pb-4">
          <div>
            <h1 className="font-[Outfit] text-xl font-semibold text-white">Host, Audio & Security Settings</h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Persisted configuration stored locally on the host. No credentials or API keys are saved here.
            </p>
          </div>
          <button
            type="submit"
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-100 hover:bg-cyan-500/30 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            {savedNotice ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            {savedNotice ? 'Saved' : 'Save Settings'}
          </button>
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-sm">
          <label className="space-y-1.5">
            <span className="text-xs text-slate-300 block">Host Identifier</span>
            <input
              type="text"
              value={draft.hostName}
              onChange={(e) => setDraft({ ...draft, hostName: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs text-slate-300 block">Emergency Stop Hotkey</span>
            <input
              type="text"
              value={draft.emergencyStopHotkey}
              onChange={(e) => setDraft({ ...draft, emergencyStopHotkey: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs text-slate-300 block">Primary Language Profile (Phase 5)</span>
            <select
              value={voiceDraft.selectedLanguage}
              onChange={(e) =>
                setVoiceDraft({ ...voiceDraft, selectedLanguage: e.target.value as VoiceLanguageCode })
              }
              className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-xs text-white focus:outline-none focus:border-cyan-400"
            >
              <option value="en-US">English (en-US)</option>
              <option value="hi-IN">Hindi (hi-IN)</option>
              <option value="hi-Latn">Hinglish (hi-Latn)</option>
              <option value="gu-IN">Gujarati (gu-IN)</option>
              <option value="mr-IN">Marathi (mr-IN)</option>
              <option value="pa-IN">Punjabi (pa-IN)</option>
              <option value="ta-IN">Tamil (ta-IN)</option>
              <option value="te-IN">Telugu (te-IN)</option>
              <option value="bn-IN">Bengali (bn-IN)</option>
              <option value="es-ES">Spanish (es-ES)</option>
              <option value="fr-FR">French (fr-FR)</option>
              <option value="de-DE">German (de-DE)</option>
              <option value="ar-SA">Arabic (ar-SA)</option>
              <option value="ja-JP">Japanese (ja-JP)</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-xs text-slate-300 flex justify-between">
              <span>Floating HUD Opacity</span>
              <span className="font-mono tabular-nums text-cyan-300">{Math.round(draft.hudOpacity * 100)}%</span>
            </span>
            <input
              type="range"
              min={0.6}
              max={1}
              step={0.02}
              value={draft.hudOpacity}
              onChange={(e) => setDraft({ ...draft, hudOpacity: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </label>
        </div>

        <div className="border-t border-white/8 pt-5 space-y-3 text-xs">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="font-medium text-slate-200">Local-First AI Execution Default</div>
              <div className="text-slate-400">Prefer local Ollama/llama.cpp models when AI orchestration activates in Phase 6.</div>
            </div>
            <input
              type="checkbox"
              checked={draft.localAiDefault}
              onChange={(e) => setDraft({ ...draft, localAiDefault: e.target.checked })}
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="font-medium text-slate-200">Require Explicit Consent for Cloud AI</div>
              <div className="text-slate-400">Block automatic transmission of personal or confidential context to cloud providers.</div>
            </div>
            <input
              type="checkbox"
              checked={draft.cloudAiRequiresExplicitConsent}
              onChange={(e) => setDraft({ ...draft, cloudAiRequiresExplicitConsent: e.target.checked })}
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="font-medium text-slate-200">Prevent Automatic Camera Activation</div>
              <div className="text-slate-400">Camera remains off until explicitly enabled by the operator.</div>
            </div>
            <input
              type="checkbox"
              checked={draft.cameraAutoStartBlocked}
              onChange={(e) => setDraft({ ...draft, cameraAutoStartBlocked: e.target.checked })}
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="font-medium text-slate-200">Minimize to System Tray on Close</div>
              <div className="text-slate-400">Keep host security gateway and emergency stop active in the Windows tray.</div>
            </div>
            <input
              type="checkbox"
              checked={draft.minimizeToTrayOnClose}
              onChange={(e) => setDraft({ ...draft, minimizeToTrayOnClose: e.target.checked })}
              className="w-4 h-4 accent-cyan-400"
            />
          </label>
        </div>
      </section>

      {/* 8 Independent Global System-Wide Control Switches */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-white/8 pb-4">
          <div>
            <h2 className="font-[Outfit] text-lg font-medium text-white">
              Global System-Wide Control Switches
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Eight independent OS-wide safety and hardware switches. Disabling one modality never locks out the others.
            </p>
          </div>
          {backgroundServices && (
            <div className="text-[11px] font-mono tabular-nums text-slate-400">
              Phase: {backgroundServices.lifecyclePhase} · Voice: {backgroundServices.voiceService.recoveryStatus}
              {backgroundServices.voiceService.bluetoothDeviceActive ? ' · BT Active' : ''}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <label className="flex items-center justify-between gap-4 p-3 rounded-lg bg-[#050811] border border-white/10 cursor-pointer">
            <div>
              <div className="font-medium text-slate-200">1. Global Voice Control</div>
              <div className="text-slate-400">Allow voice command routing across all apps and tabs.</div>
            </div>
            <input
              type="checkbox"
              checked={globalControls.globalVoiceControl}
              onChange={(e) =>
                void updateGlobalControls({ globalVoiceControl: e.target.checked }).catch((err) =>
                  setError(err instanceof Error ? err.message : 'Failed to update switch')
                )
              }
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="flex items-center justify-between gap-4 p-3 rounded-lg bg-[#050811] border border-white/10 cursor-pointer">
            <div>
              <div className="font-medium text-slate-200">2. Global Gesture Control</div>
              <div className="text-slate-400">Allow background camera hand gestures to drive OS input.</div>
            </div>
            <input
              type="checkbox"
              checked={globalControls.globalGestureControl}
              onChange={(e) =>
                void updateGlobalControls({ globalGestureControl: e.target.checked }).catch((err) =>
                  setError(err instanceof Error ? err.message : 'Failed to update switch')
                )
              }
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="flex items-center justify-between gap-4 p-3 rounded-lg bg-[#050811] border border-white/10 cursor-pointer">
            <div>
              <div className="font-medium text-slate-200">3. Wake Word Detection</div>
              <div className="text-slate-400">Enable hands-free &quot;{voiceDraft.wakeWordPhrase}&quot; spotting.</div>
            </div>
            <input
              type="checkbox"
              checked={globalControls.wakeWordDetection}
              onChange={(e) =>
                void updateGlobalControls({ wakeWordDetection: e.target.checked }).catch((err) =>
                  setError(err instanceof Error ? err.message : 'Failed to update switch')
                )
              }
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="flex items-center justify-between gap-4 p-3 rounded-lg bg-[#050811] border border-white/10 cursor-pointer">
            <div>
              <div className="font-medium text-slate-200">4. Push-to-Talk Fallback</div>
              <div className="text-slate-400">Allow explicit Push-to-Talk even if Wake Word is off.</div>
            </div>
            <input
              type="checkbox"
              checked={globalControls.pushToTalk}
              onChange={(e) =>
                void updateGlobalControls({ pushToTalk: e.target.checked }).catch((err) =>
                  setError(err instanceof Error ? err.message : 'Failed to update switch')
                )
              }
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="flex items-center justify-between gap-4 p-3 rounded-lg bg-[#050811] border border-white/10 cursor-pointer">
            <div>
              <div className="font-medium text-slate-200">5. Background Operation</div>
              <div className="text-slate-400">Keep voice &amp; gesture services active when minimized to tray.</div>
            </div>
            <input
              type="checkbox"
              checked={globalControls.backgroundOperation}
              onChange={(e) =>
                void updateGlobalControls({ backgroundOperation: e.target.checked }).catch((err) =>
                  setError(err instanceof Error ? err.message : 'Failed to update switch')
                )
              }
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="flex items-center justify-between gap-4 p-3 rounded-lg bg-[#050811] border border-white/10 cursor-pointer">
            <div>
              <div className="font-medium text-slate-200">6. Active Camera Hardware</div>
              <div className="text-slate-400">Master hardware gate for local webcam tracking.</div>
            </div>
            <input
              type="checkbox"
              checked={Boolean(globalControls.activeCamera)}
              onChange={(e) =>
                void updateGlobalControls({ activeCamera: e.target.checked ? 'default' : null }).catch((err) =>
                  setError(err instanceof Error ? err.message : 'Failed to update switch')
                )
              }
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="space-y-1.5 p-3 rounded-lg bg-[#050811] border border-white/10">
            <span className="font-medium text-slate-200 block">7. Active Microphone Route</span>
            <select
              value={globalControls.activeMicrophone}
              onChange={(e) =>
                void updateGlobalControls({ activeMicrophone: e.target.value }).catch((err) =>
                  setError(err instanceof Error ? err.message : 'Failed to update microphone switch')
                )
              }
              className="w-full px-2.5 py-1.5 rounded bg-[#0B1221] border border-white/15 text-xs text-white"
            >
              <option value="System Default">System Default</option>
              <option value="None">None (Microphone Disabled)</option>
              {inputDevices.map((d) => (
                <option key={d.deviceId} value={d.label}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center justify-between gap-4 p-3 rounded-lg bg-[#050811] border border-rose-500/30 cursor-pointer">
            <div>
              <div className="font-medium text-rose-200">8. Global Emergency Stop</div>
              <div className="text-slate-400">Immediate OS-wide cutoff of camera, mic, and input dispatch.</div>
            </div>
            <input
              type="checkbox"
              checked={globalControls.globalEmergencyStop}
              onChange={(e) =>
                void updateGlobalControls({ globalEmergencyStop: e.target.checked }).catch((err) =>
                  setError(err instanceof Error ? err.message : 'Failed to update Emergency Stop')
                )
              }
              className="w-4 h-4 accent-rose-500"
            />
          </label>
        </div>
      </section>

      {/* Audio Device & Voice Engine Settings */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-white/8 pb-4">
          <div>
            <h2 className="font-[Outfit] text-lg font-medium text-white">Voice & Headset Audio Pipeline</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Configure headset microphone/speaker routing, wake-word phrase, noise suppression, speaking speed, and barge-in.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => speakText('JARVIS voice output calibrated.', voiceDraft.selectedLanguage)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs text-slate-200 whitespace-nowrap"
            >
              <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
              Test Voice
            </button>
            <button
              type="button"
              onClick={() => void probeDevicesAndVoices()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs text-slate-200 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Probe Devices
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
          <label className="space-y-1.5">
            <span className="text-slate-300 block">Headset / Microphone Input</span>
            <select
              value={voiceDraft.inputDeviceId}
              onChange={(e) => {
                const chosen = inputDevices.find((d) => d.deviceId === e.target.value);
                setVoiceDraft({
                  ...voiceDraft,
                  inputDeviceId: e.target.value,
                  inputDeviceLabel: chosen?.label ?? 'System Default Microphone',
                });
              }}
              className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-white"
            >
              <option value="default">System Default Microphone</option>
              {inputDevices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-slate-300 block">Audio Output / Headset Speaker</span>
            <select
              value={voiceDraft.outputDeviceId}
              onChange={(e) => {
                const chosen = outputDevices.find((d) => d.deviceId === e.target.value);
                setVoiceDraft({
                  ...voiceDraft,
                  outputDeviceId: e.target.value,
                  outputDeviceLabel: chosen?.label ?? 'System Default Output',
                });
              }}
              className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-white"
            >
              <option value="default">System Default Output</option>
              {outputDevices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-slate-300 block">Wake Word Phrase</span>
            <input
              type="text"
              value={voiceDraft.wakeWordPhrase}
              onChange={(e) => setVoiceDraft({ ...voiceDraft, wakeWordPhrase: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-white font-mono"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-slate-300 block">TTS Voice Selection</span>
            <select
              value={voiceDraft.preferredVoiceName}
              onChange={(e) => setVoiceDraft({ ...voiceDraft, preferredVoiceName: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-white"
            >
              <option value="">Auto-Match Selected Language</option>
              {browserVoices.map((v) => (
                <option key={`${v.name}-${v.lang}`} value={v.name}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="text-slate-300 flex justify-between">
              <span>Speaking Speed</span>
              <span className="font-mono tabular-nums text-cyan-300">{voiceDraft.speakingSpeed.toFixed(1)}x</span>
            </span>
            <input
              type="range"
              min={0.6}
              max={1.8}
              step={0.1}
              value={voiceDraft.speakingSpeed}
              onChange={(e) => setVoiceDraft({ ...voiceDraft, speakingSpeed: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-slate-300 flex justify-between">
              <span>VAD Speech Gate Threshold</span>
              <span className="font-mono tabular-nums text-cyan-300">{voiceDraft.vadThreshold.toFixed(3)}</span>
            </span>
            <input
              type="range"
              min={0.004}
              max={0.12}
              step={0.002}
              value={voiceDraft.vadThreshold}
              onChange={(e) => setVoiceDraft({ ...voiceDraft, vadThreshold: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </label>
        </div>

        <div className="border-t border-white/8 pt-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-slate-200">Noise Suppression & High-Pass Filter</span>
            <input
              type="checkbox"
              checked={voiceDraft.noiseSuppression}
              onChange={(e) => setVoiceDraft({ ...voiceDraft, noiseSuppression: e.target.checked })}
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-slate-200">Barge-In Interruption (Cancel TTS on Speech)</span>
            <input
              type="checkbox"
              checked={voiceDraft.bargeInEnabled}
              onChange={(e) => setVoiceDraft({ ...voiceDraft, bargeInEnabled: e.target.checked })}
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-slate-200">Wake-Word Listening Mode Allowed</span>
            <input
              type="checkbox"
              checked={voiceDraft.wakeWordEnabled}
              onChange={(e) => setVoiceDraft({ ...voiceDraft, wakeWordEnabled: e.target.checked })}
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-slate-200">Automatic Language Detection</span>
            <input
              type="checkbox"
              checked={voiceDraft.autoDetectLanguage}
              onChange={(e) => setVoiceDraft({ ...voiceDraft, autoDetectLanguage: e.target.checked })}
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-slate-200">Auto-Start Hands-Free Wake Listening</span>
            <input
              type="checkbox"
              checked={voiceDraft.autoStartWakeListening}
              onChange={(e) => setVoiceDraft({ ...voiceDraft, autoStartWakeListening: e.target.checked })}
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-slate-200">Verify Enrolled Voiceprint on Wake</span>
            <input
              type="checkbox"
              checked={voiceDraft.requireSpeakerMatch}
              onChange={(e) => setVoiceDraft({ ...voiceDraft, requireSpeakerMatch: e.target.checked })}
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-slate-200">Pop Up HUD &amp; Focus on &quot;Jarvis&quot; Wake</span>
            <input
              type="checkbox"
              checked={voiceDraft.wakePopoutOnDetect}
              onChange={(e) => setVoiceDraft({ ...voiceDraft, wakePopoutOnDetect: e.target.checked })}
              className="w-4 h-4 accent-cyan-400"
            />
          </label>
        </div>

        {/* Voiceprint Enrollment & Speaker Verification */}
        <div className="border-t border-white/8 pt-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-sm font-medium text-white">Voiceprint Enrollment &amp; Hands-Free Wake</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Store your vocal signature locally so saying &quot;Jarvis&quot; wakes the assistant without clicking buttons.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={voiceEnrolling}
                onClick={() => void enrollMyVoice().catch((err) => setError(err instanceof Error ? err.message : 'Enrollment failed'))}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/20 hover:bg-cyan-500/30 text-xs font-medium text-cyan-100 disabled:opacity-50 whitespace-nowrap"
              >
                <Mic className="w-3.5 h-3.5" />
                {voiceEnrolling
                  ? `Recording ${Math.round(voiceEnrollProgress * 100)}%`
                  : voiceConfig.speakerProfile
                  ? 'Re-Enroll My Voice'
                  : 'Enroll My Voice'}
              </button>
              {voiceConfig.speakerProfile && (
                <button
                  type="button"
                  onClick={() => void clearVoiceProfile().catch(() => undefined)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-400/35 bg-rose-500/15 hover:bg-rose-500/25 text-xs text-rose-100 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Reset Voiceprint
                </button>
              )}
            </div>
          </div>

          {voiceEnrolling && (
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-cyan-200 font-mono tabular-nums">
                <span>Speak naturally: &quot;Hey Jarvis, open my workspace&quot;</span>
                <span>{Math.round(voiceEnrollProgress * 100)}% · RMS {voiceRms.toFixed(3)}</span>
              </div>
              <div className="h-1.5 rounded bg-[#050811] border border-white/10 overflow-hidden">
                <div
                  className="h-full bg-cyan-400 transition-all duration-75"
                  style={{ width: `${Math.round(voiceEnrollProgress * 100)}%` }}
                />
              </div>
            </div>
          )}

          {voiceConfig.speakerProfile ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs pt-1">
              <div className="p-3 rounded-lg bg-[#050811] border border-white/10 space-y-1 font-mono tabular-nums">
                <div className="text-cyan-300">
                  Enrolled: {voiceConfig.speakerProfile.ownerLabel} · {Math.round(voiceConfig.speakerProfile.pitchHz)} Hz
                </div>
                <div className="text-slate-400">
                  Centroid {Math.round(voiceConfig.speakerProfile.spectralCentroidHz)} Hz ·{' '}
                  {new Date(voiceConfig.speakerProfile.enrolledAt).toLocaleString()}
                </div>
              </div>

              <label className="space-y-1.5">
                <span className="text-slate-300 flex justify-between">
                  <span>Voiceprint Similarity Threshold</span>
                  <span className="font-mono tabular-nums text-cyan-300">
                    {Math.round((voiceDraft.speakerProfile?.similarityThreshold ?? voiceConfig.speakerProfile.similarityThreshold) * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  min={0.45}
                  max={0.95}
                  step={0.05}
                  value={voiceDraft.speakerProfile?.similarityThreshold ?? voiceConfig.speakerProfile.similarityThreshold}
                  onChange={(e) => {
                    const threshold = Number(e.target.value);
                    const baseProfile = voiceDraft.speakerProfile ?? voiceConfig.speakerProfile;
                    if (!baseProfile) return;
                    setVoiceDraft({
                      ...voiceDraft,
                      speakerProfile: {
                        ...baseProfile,
                        similarityThreshold: threshold,
                      },
                    });
                  }}
                  className="w-full accent-cyan-400"
                />
              </label>
            </div>
          ) : (
            <div className="text-xs text-slate-400">
              No voiceprint enrolled yet. Enroll your voice above so wake listening learns your vocal profile.
            </div>
          )}
        </div>
      </section>

      {/* Honest 14-Language Capability Matrix */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-white/8 pb-3">
          <div>
            <h2 className="font-[Outfit] text-lg font-medium text-white">
              Verified 14-Language Voice Capability Matrix
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Reports only engines and OS/browser voice packs actually detected at runtime—never claims unsupported speech packs.
            </p>
          </div>
          {voiceCapabilities && (
            <div className="text-[11px] font-mono text-slate-400">
              Whisper: {voiceCapabilities.engines.fasterWhisperInstalled ? 'Installed' : 'None'} ·
              Piper: {voiceCapabilities.engines.piperInstalled ? 'Installed' : 'None'} ·
              Browser Voices: {voiceCapabilities.engines.browserVoiceCount}
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 text-slate-400">
                <th className="py-2 pr-4 font-medium">Language</th>
                <th className="py-2 pr-4 font-medium">Code</th>
                <th className="py-2 pr-4 font-medium">STT Provider</th>
                <th className="py-2 pr-4 font-medium">TTS Provider</th>
                <th className="py-2 font-medium">Wake Word</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6">
              {(voiceCapabilities?.languages ?? []).map((lang) => (
                <tr key={lang.code} className="hover:bg-white/[0.02]">
                  <td className="py-2 pr-4 text-slate-200 font-medium">
                    {lang.name} <span className="text-slate-400 font-normal">· {lang.nativeName}</span>
                  </td>
                  <td className="py-2 pr-4 font-mono text-cyan-300">{lang.code}</td>
                  <td className={`py-2 pr-4 font-mono ${lang.sttSupported ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {lang.sttProvider}
                  </td>
                  <td className={`py-2 pr-4 font-mono ${lang.ttsSupported ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {lang.ttsProvider}
                  </td>
                  <td className="py-2 font-mono text-slate-300">
                    {lang.wakeWordSupported ? 'Local Spotter' : 'Unavailable'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </form>
  );
}
