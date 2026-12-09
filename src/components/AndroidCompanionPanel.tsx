import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Bluetooth,
  CheckCircle2,
  Eye,
  Headphones,
  KeyRound,
  Mic,
  OctagonAlert,
  Phone,
  Power,
  ShieldCheck,
  Smartphone,
  Terminal,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  CompanionAudioRouteMode,
  RemotePairingTicket,
  RemoteScope,
} from '../../packages/shared-contracts/src/index';
import { ipcClient } from '../services/ipcClient';
import { useJarvis } from '../state/JarvisContext';
import {
  generateBrowserEd25519Identity,
  parseCompanionPairUri,
  playCompanionAlertTone,
  signUtf8Ed25519,
} from '../utils/companionCrypto';

type CompanionTab = 'status' | 'voice' | 'approvals' | 'screen';

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const ALL_COMPANION_SCOPES: RemoteScope[] = [
  'status.read',
  'screen.preview',
  'voice.command',
  'approvals.decide',
  'terminal.propose',
  'emergency.stop',
];

const AUDIO_ROUTE_OPTIONS: Array<{
  mode: CompanionAudioRouteMode;
  label: string;
  shortDesc: string;
}> = [
  {
    mode: 'BLUETOOTH_HEADSET',
    label: 'Bluetooth Headset',
    shortDesc: 'HFP mic + A2DP TTS earbuds',
  },
  {
    mode: 'PHONE_SPEAKER',
    label: 'Phone Speaker',
    shortDesc: 'Hands-free Android speakerphone',
  },
  {
    mode: 'PHONE_EARPIECE',
    label: 'Phone Earpiece',
    shortDesc: 'Private earpiece audio output',
  },
  {
    mode: 'HOST_DEFAULT',
    label: 'Host Audio Only',
    shortDesc: 'Play audio on Windows host',
  },
];

interface AndroidCompanionPanelProps {
  standalone?: boolean;
  initialPairUri?: string;
  externalToken?: string | null;
  externalDeviceId?: string | null;
  onExternalTokenChange?: (token: string | null, deviceId: string | null) => void;
  activeTicket?: RemotePairingTicket | null;
}

export function AndroidCompanionPanel({
  standalone = false,
  initialPairUri = '',
  externalToken = null,
  externalDeviceId = null,
  onExternalTokenChange,
  activeTicket = null,
}: AndroidCompanionPanelProps) {
  const {
    status,
    approvals,
    remoteStatus,
    remoteDevices,
    companionAlerts,
    companionAudioRoute,
    companionSseConnected,
    setMobileCompanionMode,
    connectRemoteGateway,
    issuePairingTicket,
    completeDevicePairing,
    runRemoteGatewayCommand,
    refreshRemoteState,
    acknowledgeCompanionAlert,
    saveCompanionAudioRoute,
    speakText,
  } = useJarvis();

  const [tab, setTab] = useState<CompanionTab>('status');
  const [deviceName, setDeviceName] = useState('Pixel 9 Pro Companion');
  const [pairUriInput, setPairUriInput] = useState(initialPairUri);

  const [localKeys, setLocalKeys] = useState<Record<string, CryptoKey>>({});
  const [localToken, setLocalToken] = useState<string | null>(null);
  const [localDeviceId, setLocalDeviceId] = useState<string | null>(null);

  const effectiveToken = externalToken ?? localToken;
  const effectiveDeviceId = externalDeviceId ?? localDeviceId;

  const setSessionState = (token: string | null, devId: string | null) => {
    setLocalToken(token);
    setLocalDeviceId(devId);
    onExternalTokenChange?.(token, devId);
  };

  useEffect(() => {
    if (initialPairUri) {
      setPairUriInput(initialPairUri);
    }
  }, [initialPairUri]);

  // Voice & Audio routing form synced with host state
  const [routeMode, setRouteMode] = useState<CompanionAudioRouteMode>(companionAudioRoute.mode);
  const [headsetLabel, setHeadsetLabel] = useState<string>(companionAudioRoute.headsetLabel);
  const [micRelayEnabled, setMicRelayEnabled] = useState<boolean>(
    companionAudioRoute.micRelayEnabled
  );
  const [ttsPlaybackOnPhone, setTtsPlaybackOnPhone] = useState<boolean>(
    companionAudioRoute.ttsPlaybackOnPhone
  );

  useEffect(() => {
    setRouteMode(companionAudioRoute.mode);
    setHeadsetLabel(companionAudioRoute.headsetLabel);
    setMicRelayEnabled(companionAudioRoute.micRelayEnabled);
    setTtsPlaybackOnPhone(companionAudioRoute.ttsPlaybackOnPhone);
  }, [companionAudioRoute]);

  const [voiceTranscript, setVoiceTranscript] = useState(
    'Check host status and bluetooth audio route'
  );
  const [lastVoiceReply, setLastVoiceReply] = useState<string | null>(null);
  const [pttListening, setPttListening] = useState(false);
  const [audioDataUrl, setAudioDataUrl] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<SpeechRecLike | null>(null);

  // Screen preview & terminal quick propose
  const [screenPreviewQuestion, setScreenPreviewQuestion] = useState(
    'Summarize active desktop window cleanly.'
  );
  const [screenPreviewOutput, setScreenPreviewOutput] = useState<Record<string, unknown> | null>(
    null
  );
  const [statusOutput, setStatusOutput] = useState<Record<string, unknown> | null>(null);
  const [proposeCommandText, setProposeCommandText] = useState('git status');
  const [chimeEnabled, setChimeEnabled] = useState(true);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const prevPendingIdsRef = useRef<Set<string>>(new Set());

  const pendingApprovals = useMemo(
    () => approvals.filter((a) => a.status === 'PENDING'),
    [approvals]
  );

  const pendingAlerts = useMemo(
    () => companionAlerts.filter((a) => a.status === 'PENDING'),
    [companionAlerts]
  );

  useEffect(() => {
    const currentIds = new Set(pendingAlerts.map((a) => a.approvalId));
    let hasNew = false;
    for (const id of currentIds) {
      if (!prevPendingIdsRef.current.has(id)) {
        hasNew = true;
        break;
      }
    }
    if (hasNew && prevPendingIdsRef.current.size > 0 && chimeEnabled) {
      playCompanionAlertTone();
    }
    prevPendingIdsRef.current = currentIds;
  }, [pendingAlerts, chimeEnabled]);

  const stopped = status?.emergencyStopActive ?? false;
  const tunnelConnected = remoteStatus?.tunnelState === 'CONNECTED';

  const activeDevice = useMemo(
    () => remoteDevices.find((d) => d.id === effectiveDeviceId) ?? null,
    [remoteDevices, effectiveDeviceId]
  );

  const handleOneTapAndroidPairAndUnlock = async () => {
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      if (!tunnelConnected) {
        await connectRemoteGateway();
      }

      const parsedUri = pairUriInput.trim() ? parseCompanionPairUri(pairUriInput) : null;
      let pairingId = parsedUri?.pairingId ?? activeTicket?.id;
      let pairCode = parsedUri?.pairCode ?? activeTicket?.pairCode;

      if (!pairingId || !pairCode || (activeTicket && activeTicket.consumed && !parsedUri)) {
        const fresh = await issuePairingTicket(ALL_COMPANION_SCOPES);
        pairingId = fresh.id;
        pairCode = fresh.pairCode;
        setPairUriInput(fresh.companionUri);
      }

      const { publicKeyPem, privateKey } = await generateBrowserEd25519Identity();
      const ts = new Date().toISOString();
      const material = `${pairingId}|${pairCode}|${deviceName.trim() || 'Android Companion'}|android|${ts}`;
      const sig = await signUtf8Ed25519(privateKey, material);

      const paired = await completeDevicePairing({
        pairingId,
        pairCode,
        deviceName: deviceName.trim() || 'Android Companion',
        platform: 'android',
        publicKeyPem,
        signatureBase64: sig,
        timestamp: ts,
        requestedScopes: ALL_COMPANION_SCOPES,
      });

      setLocalKeys((prev) => ({ ...prev, [paired.id]: privateKey }));

      const challenge = await ipcClient.requestRemoteChallenge(paired.id);
      const challengeSig = await signUtf8Ed25519(
        privateKey,
        `${challenge.challengeId}|${challenge.nonce}|${paired.id}`
      );
      const opened = await ipcClient.openRemoteSession({
        deviceId: paired.id,
        challengeId: challenge.challengeId,
        nonce: challenge.nonce,
        signatureBase64: challengeSig,
      });

      setSessionState(opened.sessionToken, paired.id);
      await refreshRemoteState();
      setInfoMsg(
        `Android companion '${paired.deviceName}' paired via Ed25519 and unlocked (${opened.session.e2eeCipher}).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Android companion pairing failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAudioRoute = async (nextMode?: CompanionAudioRouteMode) => {
    const modeToUse = nextMode ?? routeMode;
    setRouteMode(modeToUse);
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const saved = await saveCompanionAudioRoute(
        {
          mode: modeToUse,
          headsetLabel: headsetLabel.trim() || 'Phone Audio Endpoint',
          deviceId: effectiveDeviceId ?? activeDevice?.id ?? null,
          micRelayEnabled,
          ttsPlaybackOnPhone,
        },
        effectiveToken ?? undefined
      );
      setInfoMsg(`Audio route updated: ${saved.mode} (${saved.headsetLabel}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update companion audio route.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendVoiceCommand = async (overrideText?: string) => {
    const text = (overrideText ?? voiceTranscript).trim();
    if (!text) return;
    if (!effectiveToken) {
      setErrorMsg('Pair & unlock an Android companion session first to relay voice commands.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await runRemoteGatewayCommand(effectiveToken, {
        type: 'voice.command',
        transcript: text,
        speakAudio: ttsPlaybackOnPhone,
        mode: 'PUSH_TO_TALK',
      });
      const replyText =
        typeof res.replyText === 'string'
          ? res.replyText
          : typeof res.actionTaken === 'string'
            ? res.actionTaken
            : 'Command acknowledged by host.';
      setLastVoiceReply(replyText);

      const audioBase64 = typeof res.audioBase64 === 'string' ? res.audioBase64 : null;
      const audioMimeType =
        typeof res.audioMimeType === 'string' ? res.audioMimeType : 'audio/wav';

      if (ttsPlaybackOnPhone) {
        if (audioBase64) {
          const url = `data:${audioMimeType};base64,${audioBase64}`;
          setAudioDataUrl(url);
          setTimeout(() => {
            void audioRef.current?.play().catch(() => {
              speakText(replyText);
            });
          }, 30);
        } else {
          speakText(replyText);
        }
      }
      setInfoMsg(`Voice command processed over ${String(res.e2eeCipher ?? 'AES-256-GCM-HKDF')}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Remote voice command failed.';
      setErrorMsg(msg);
      if (msg.includes('ERR_AUTH_INVALID') || msg.includes('ERR_APPROVAL_EXPIRED')) {
        setSessionState(null, effectiveDeviceId);
      }
    } finally {
      setBusy(false);
    }
  };

  const togglePushToTalkCapture = () => {
    if (pttListening) {
      recognitionRef.current?.stop();
      setPttListening(false);
      return;
    }
    const SpeechRecCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecLike })
        .webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      setErrorMsg(
        'Browser SpeechRecognition is unavailable here; type your voice phrase below or use the native Android APK microphone.'
      );
      return;
    }

    try {
      const rec = new SpeechRecCtor();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim() ?? '';
        if (transcript) {
          setVoiceTranscript(transcript);
          void handleSendVoiceCommand(transcript);
        }
      };
      rec.onerror = () => {
        setPttListening(false);
      };
      rec.onend = () => {
        setPttListening(false);
      };
      recognitionRef.current = rec;
      rec.start();
      setPttListening(true);
    } catch {
      setPttListening(false);
      setErrorMsg('Unable to start browser microphone recognition.');
    }
  };

  const handleRefreshRemoteStatus = async () => {
    if (!effectiveToken) {
      setErrorMsg('Pair & unlock an Android companion session first.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await runRemoteGatewayCommand(effectiveToken, { type: 'status.read' });
      setStatusOutput(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to read remote host status.');
    } finally {
      setBusy(false);
    }
  };

  const handleScreenPreview = async () => {
    if (!effectiveToken) {
      setErrorMsg('Pair & unlock an Android companion session first.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await runRemoteGatewayCommand(effectiveToken, {
        type: 'screen.preview',
        question: screenPreviewQuestion.trim() || undefined,
      });
      setScreenPreviewOutput(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load redacted screen preview.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoteApprovalDecision = async (
    approvalId: string,
    decision: 'APPROVE' | 'DENY',
    alertId?: string
  ) => {
    if (!effectiveToken) {
      setErrorMsg('Pair & unlock an Android companion session first to decide approvals remotely.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await runRemoteGatewayCommand(effectiveToken, {
        type: 'approvals.decide',
        approvalId,
        decision,
      });
      if (alertId) {
        await acknowledgeCompanionAlert(alertId, effectiveToken).catch(() => undefined);
      }
      setInfoMsg(`Approval ${approvalId} marked ${decision} remotely.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Remote approval decision rejected.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoteEmergencyStop = async () => {
    if (!effectiveToken) {
      setErrorMsg('Pair & unlock an Android companion session first.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await runRemoteGatewayCommand(effectiveToken, {
        type: 'emergency.stop',
        reason: 'Triggered from Android Companion kill switch',
      });
      setInfoMsg('Emergency Stop activated on host from Android Companion.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Emergency stop failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleProposeRemoteTerminal = async () => {
    if (!effectiveToken || !proposeCommandText.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await runRemoteGatewayCommand(effectiveToken, {
        type: 'terminal.propose',
        shell: 'git',
        command: proposeCommandText.trim(),
        purpose: 'Proposed from Android Companion',
      });
      setTab('approvals');
      setInfoMsg('Command queued into host 10-step approval inbox with push alert.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Terminal proposal rejected.');
    } finally {
      setBusy(false);
    }
  };

  const shellClasses = standalone
    ? 'min-h-screen bg-[#050811] text-slate-100 flex flex-col'
    : 'rounded-xl border border-cyan-400/20 bg-[#0B1221] overflow-hidden';

  return (
    <div className={shellClasses}>
      {/* Top Companion Bar */}
      <header className="px-4 sm:px-6 py-4 border-b border-white/10 bg-[#070C18] flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-400">
            <span>Phase 11 Android Companion</span>
            <span aria-hidden="true">·</span>
            <span className={companionSseConnected ? 'text-emerald-300' : 'text-amber-300'}>
              {companionSseConnected ? 'SSE Live Alerts Connected' : 'SSE Connecting'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-cyan-300 tabular-nums">
              Pending Alerts: {pendingAlerts.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-cyan-400 shrink-0" />
            <h2 className="font-[Outfit] text-lg font-semibold text-white truncate">
              {activeDevice?.deviceName ?? deviceName}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 px-2.5 py-2 min-h-[44px]">
            <input
              type="checkbox"
              checked={chimeEnabled}
              onChange={(e) => setChimeEnabled(e.target.checked)}
              className="accent-cyan-400"
            />
            Alert Chime
          </label>

          {standalone ? (
            <button
              type="button"
              onClick={() => setMobileCompanionMode(false)}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-[#050811] hover:bg-white/5 text-xs font-medium text-slate-200 whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" />
              Return to Desktop Host
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setMobileCompanionMode(true)}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-cyan-400/35 bg-cyan-500/15 hover:bg-cyan-500/25 text-xs font-medium text-cyan-100 whitespace-nowrap"
            >
              <Smartphone className="w-4 h-4" />
              Open Standalone Mobile View
            </button>
          )}
        </div>
      </header>

      {/* Main Responsive Workspace */}
      <div className="flex-1 p-4 sm:p-6 max-w-5xl w-full mx-auto space-y-5">
        {/* Session Pairing & Keystore Enrollment Bar */}
        <section className="p-4 rounded-lg border border-white/10 bg-[#050811] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-0.5 text-xs">
              <div className="font-medium text-white">
                {effectiveToken
                  ? `Encrypted Companion Session Armed (${activeDevice?.platform ?? 'android'})`
                  : 'Pair & Unlock Android Companion Session'}
              </div>
              <div className="text-slate-400">
                {effectiveToken
                  ? 'Ed25519 challenge-response complete · Short-lived Bearer session ready.'
                  : 'Connects outbound tunnel, parses optional jarvis://pair URI, enrolls Ed25519 keypair, and opens a short-lived session.'}
              </div>
            </div>
            <button
              type="button"
              disabled={busy || stopped}
              onClick={() => void handleOneTapAndroidPairAndUnlock()}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/40 hover:bg-cyan-500/30 text-xs font-semibold text-cyan-100 whitespace-nowrap disabled:opacity-40"
            >
              <KeyRound className="w-4 h-4" />
              {effectiveToken ? 'Re-Pair New Android Session' : 'Pair & Unlock Android Companion'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1 text-slate-300">
              <span>Android Device Label</span>
              <input
                type="text"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#0B1221] border border-white/15 text-xs text-white"
              />
            </label>
            <label className="space-y-1 text-slate-300">
              <span>Optional jarvis://pair Deep-Link URI</span>
              <input
                type="text"
                value={pairUriInput}
                onChange={(e) => setPairUriInput(e.target.value)}
                placeholder="jarvis://pair?id=...&code=..."
                className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#0B1221] border border-white/15 font-mono text-xs text-white"
              />
            </label>
          </div>

          {localKeys && Object.keys(localKeys).length > 0 && !effectiveToken && (
            <div className="text-[11px] font-mono text-amber-300">
              Previous keypair stored in volatile memory — click Pair & Unlock Android Companion to open a new session.
            </div>
          )}
        </section>

        {(errorMsg || infoMsg) && (
          <div
            className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-3 ${
              errorMsg
                ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                : 'border-cyan-400/30 bg-cyan-500/10 text-cyan-100'
            }`}
          >
            <span>{errorMsg ?? infoMsg}</span>
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className="text-slate-300 hover:text-white text-xs px-2 py-1"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Touch-First Segmented Tab Navigation (min 44px target height) */}
        <nav
          aria-label="Android Companion views"
          className="grid grid-cols-2 sm:grid-cols-4 gap-2"
        >
          {(
            [
              { id: 'status', label: 'Status & Kill Switch', icon: ShieldCheck },
              { id: 'voice', label: 'Voice & Bluetooth', icon: Headphones },
              {
                id: 'approvals',
                label: `Approvals (${pendingApprovals.length})`,
                icon: Bell,
              },
              { id: 'screen', label: 'Screen & Terminal', icon: Eye },
            ] as Array<{
              id: CompanionTab;
              label: string;
              icon: React.ComponentType<{ className?: string }>;
            }>
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-cyan-400/45 bg-cyan-500/20 text-cyan-100'
                    : 'border-white/10 bg-[#050811] text-slate-300 hover:bg-white/5'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Tab 1: Status & Kill Switch */}
        {tab === 'status' && (
          <section className="p-4 sm:p-5 rounded-lg border border-white/10 bg-[#050811] space-y-5">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 border-b border-white/10 pb-4 text-xs">
              <div>
                <div className="text-slate-400">Host State</div>
                <div
                  className={`mt-1 font-mono font-semibold ${
                    stopped ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  {stopped ? 'EMERGENCY LOCKED' : 'OPERATIONAL'}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Audio Output Route</div>
                <div className="mt-1 font-mono text-cyan-300 truncate">
                  {companionAudioRoute.mode}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Paired Tunnel</div>
                <div className="mt-1 font-mono text-white">
                  {remoteStatus?.tunnelState ?? 'DISCONNECTED'}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Pending Push Alerts</div>
                <div className="mt-1 font-mono text-white tabular-nums">
                  {pendingAlerts.length} unreviewed
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={!effectiveToken || busy}
                onClick={() => void handleRefreshRemoteStatus()}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-white/15 bg-[#0B1221] hover:bg-white/5 text-xs font-medium text-slate-200 disabled:opacity-40 whitespace-nowrap"
              >
                <Power className="w-4 h-4 text-cyan-400" />
                Query Host Telemetry
              </button>

              <button
                type="button"
                disabled={!effectiveToken || busy}
                onClick={() => void handleRemoteEmergencyStop()}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-rose-500/45 bg-rose-500/20 hover:bg-rose-500/30 text-xs font-semibold text-rose-100 disabled:opacity-40 whitespace-nowrap"
              >
                <OctagonAlert className="w-4 h-4" />
                Trigger Remote Emergency Stop
              </button>
            </div>

            {statusOutput && (
              <pre className="p-3 rounded-lg border border-white/10 bg-[#0B1221] font-mono text-[11px] text-cyan-100 overflow-x-auto">
                {JSON.stringify(statusOutput, null, 2)}
              </pre>
            )}
          </section>
        )}

        {/* Tab 2: Voice & Bluetooth Audio Routing */}
        {tab === 'voice' && (
          <section className="p-4 sm:p-5 rounded-lg border border-white/10 bg-[#050811] space-y-5">
            <div className="space-y-3 border-b border-white/10 pb-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Bluetooth className="w-4 h-4 text-cyan-400" />
                  Bluetooth & Android Audio Endpoint Routing
                </h3>
                <span className="font-mono text-[11px] text-cyan-300">
                  Active: {companionAudioRoute.mode}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {AUDIO_ROUTE_OPTIONS.map((opt) => {
                  const selected = routeMode === opt.mode;
                  return (
                    <button
                      key={opt.mode}
                      type="button"
                      disabled={busy || stopped}
                      onClick={() => void handleSaveAudioRoute(opt.mode)}
                      className={`min-h-[54px] text-left p-3 rounded-lg border transition-colors ${
                        selected
                          ? 'border-cyan-400/45 bg-cyan-500/15 text-white'
                          : 'border-white/10 bg-[#0B1221] text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      <div className="text-xs font-semibold flex items-center gap-1.5">
                        {opt.mode === 'BLUETOOTH_HEADSET' ? (
                          <Bluetooth className="w-3.5 h-3.5 text-cyan-300" />
                        ) : opt.mode === 'HOST_DEFAULT' ? (
                          <Volume2 className="w-3.5 h-3.5 text-slate-400" />
                        ) : (
                          <Phone className="w-3.5 h-3.5 text-cyan-300" />
                        )}
                        {opt.label}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">{opt.shortDesc}</div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end pt-1 text-xs">
                <label className="sm:col-span-2 space-y-1 text-slate-300">
                  <span>Connected Headset / Audio Output Name</span>
                  <input
                    type="text"
                    value={headsetLabel}
                    onChange={(e) => setHeadsetLabel(e.target.value)}
                    placeholder="Pixel Buds Pro (Bluetooth HFP)"
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#0B1221] border border-white/15 text-xs text-white"
                  />
                </label>

                <button
                  type="button"
                  disabled={busy || stopped}
                  onClick={() => void handleSaveAudioRoute()}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-40"
                >
                  Save Audio Route
                </button>
              </div>

              <div className="flex flex-wrap gap-5 pt-1 text-xs text-slate-300">
                <label className="inline-flex items-center gap-2 min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={micRelayEnabled}
                    onChange={(e) => setMicRelayEnabled(e.target.checked)}
                    className="accent-cyan-400"
                  />
                  Relay Phone/Headset Mic to Host AI
                </label>
                <label className="inline-flex items-center gap-2 min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={ttsPlaybackOnPhone}
                    onChange={(e) => setTtsPlaybackOnPhone(e.target.checked)}
                    className="accent-cyan-400"
                  />
                  Play Host TTS Replies on Companion Audio
                </label>
              </div>
            </div>

            {/* Push-to-Talk Voice Command Console */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">
                  Companion Voice Command & Spoken TTS Reply
                </h3>
                <span className="font-mono text-[11px] text-slate-400">
                  {pttListening ? 'Listening via Mic...' : 'Push-to-Talk Ready'}
                </span>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  disabled={!effectiveToken || busy || stopped}
                  onClick={togglePushToTalkCapture}
                  className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border text-xs font-semibold whitespace-nowrap disabled:opacity-40 ${
                    pttListening
                      ? 'border-rose-500/45 bg-rose-500/20 text-rose-100'
                      : 'border-cyan-400/40 bg-cyan-500/15 text-cyan-100 hover:bg-cyan-500/25'
                  }`}
                >
                  <Mic className="w-4 h-4" />
                  {pttListening ? 'Stop Mic' : 'Push-to-Talk Mic'}
                </button>

                <input
                  type="text"
                  value={voiceTranscript}
                  onChange={(e) => setVoiceTranscript(e.target.value)}
                  placeholder="Speak or type command to JARVIS host..."
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-lg bg-[#0B1221] border border-white/15 text-xs text-white"
                />

                <button
                  type="button"
                  disabled={!effectiveToken || busy || stopped || !voiceTranscript.trim()}
                  onClick={() => void handleSendVoiceCommand()}
                  className="min-h-[44px] px-4 py-2 rounded-lg bg-cyan-500/25 border border-cyan-400/45 hover:bg-cyan-500/35 text-xs font-semibold text-cyan-100 whitespace-nowrap disabled:opacity-40"
                >
                  Send to Host
                </button>
              </div>

              {lastVoiceReply && (
                <div className="p-3.5 rounded-lg border border-cyan-400/25 bg-[#0B1221] space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-cyan-300">
                      JARVIS Reply · Route: {companionAudioRoute.headsetLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (audioDataUrl && audioRef.current) {
                          void audioRef.current.play().catch(() => speakText(lastVoiceReply));
                        } else {
                          speakText(lastVoiceReply);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-cyan-400/35 bg-cyan-500/15 text-[11px] text-cyan-100"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Replay Audio
                    </button>
                  </div>
                  <p className="text-slate-100 leading-relaxed">{lastVoiceReply}</p>
                </div>
              )}

              <audio ref={audioRef} src={audioDataUrl ?? undefined} className="hidden" />
            </div>
          </section>
        )}

        {/* Tab 3: Live Push Notification Alerts & Remote Approvals */}
        {tab === 'approvals' && (
          <section className="p-4 sm:p-5 rounded-lg border border-white/10 bg-[#050811] space-y-5">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">
                  Real-Time Companion Push Alerts ({companionAlerts.length})
                </h3>
                <span className="font-mono text-[11px] text-slate-400">
                  DLP Secret Scrubbing Active
                </span>
              </div>

              {companionAlerts.length === 0 ? (
                <div className="p-4 rounded-lg border border-white/10 bg-[#0B1221] text-xs text-slate-400">
                  No companion push notifications yet. Propose a terminal or desktop action to receive instant real-time alerts.
                </div>
              ) : (
                <div className="divide-y divide-white/10 border border-white/10 rounded-lg bg-[#0B1221]">
                  {companionAlerts.slice(0, 10).map((alert) => {
                    const pending = alert.status === 'PENDING';
                    const acked = effectiveDeviceId
                      ? alert.acknowledgedByDeviceIds.includes(effectiveDeviceId)
                      : alert.acknowledgedByDeviceIds.length > 0;
                    return (
                      <div key={alert.id} className="p-3.5 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-cyan-300 font-semibold">
                            {alert.requestType} · {alert.target}
                          </span>
                          <span
                            className={`font-mono text-[11px] font-semibold ${
                              pending
                                ? 'text-amber-300'
                                : alert.status === 'APPROVED'
                                  ? 'text-emerald-300'
                                  : 'text-rose-400'
                            }`}
                          >
                            {alert.status} {acked ? '· ACK' : ''}
                          </span>
                        </div>
                        <p className="text-slate-300 text-[11px] leading-relaxed">
                          {alert.rationale}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {pending && (
                            <>
                              <button
                                type="button"
                                disabled={!effectiveToken || busy}
                                onClick={() =>
                                  void handleRemoteApprovalDecision(
                                    alert.approvalId,
                                    'APPROVE',
                                    alert.id
                                  )
                                }
                                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-40"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                Remote Approve
                              </button>
                              <button
                                type="button"
                                disabled={!effectiveToken || busy}
                                onClick={() =>
                                  void handleRemoteApprovalDecision(
                                    alert.approvalId,
                                    'DENY',
                                    alert.id
                                  )
                                }
                                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-500/15 border border-rose-500/40 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-40"
                              >
                                <XCircle className="w-4 h-4" />
                                Remote Deny
                              </button>
                            </>
                          )}
                          {!acked && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void acknowledgeCompanionAlert(
                                  alert.id,
                                  effectiveToken ?? undefined
                                )
                              }
                              className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-[#050811] hover:bg-white/5 text-xs text-slate-300"
                            >
                              Acknowledge Alert
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Tab 4: Redacted Screen Preview & Terminal Proposal */}
        {tab === 'screen' && (
          <section className="p-4 sm:p-5 rounded-lg border border-white/10 bg-[#050811] space-y-5">
            <div className="space-y-3 border-b border-white/10 pb-5">
              <h3 className="text-sm font-semibold text-white">
                DLP-Redacted Remote Screen Preview
              </h3>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={screenPreviewQuestion}
                  onChange={(e) => setScreenPreviewQuestion(e.target.value)}
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-lg bg-[#0B1221] border border-white/15 text-xs text-white"
                />
                <button
                  type="button"
                  disabled={!effectiveToken || busy}
                  onClick={() => void handleScreenPreview()}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-cyan-400/40 bg-cyan-500/15 hover:bg-cyan-500/25 text-xs font-semibold text-cyan-100 whitespace-nowrap disabled:opacity-40"
                >
                  <Eye className="w-4 h-4" />
                  Fetch Safe Preview
                </button>
              </div>

              {screenPreviewOutput && (
                <pre className="p-3 rounded-lg border border-white/10 bg-[#0B1221] font-mono text-[11px] text-cyan-100 overflow-x-auto max-h-60">
                  {JSON.stringify(screenPreviewOutput, null, 2)}
                </pre>
              )}
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-white">
                Propose Terminal Command from Android Companion
              </h3>
              <p className="text-xs text-slate-400">
                Submitted commands never bypass host security; they enter the 10-step hash-locked approval queue and trigger push alerts.
              </p>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={proposeCommandText}
                  onChange={(e) => setProposeCommandText(e.target.value)}
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-lg bg-[#0B1221] border border-white/15 font-mono text-xs text-white"
                />
                <button
                  type="button"
                  disabled={!effectiveToken || busy || !proposeCommandText.trim()}
                  onClick={() => void handleProposeRemoteTerminal()}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-40"
                >
                  <Terminal className="w-4 h-4" />
                  Queue Terminal Proposal
                </button>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
