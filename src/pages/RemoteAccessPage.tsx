import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  KeyRound,
  Mic,
  OctagonAlert,
  Power,
  Radio,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_REMOTE_GATEWAY_CONFIG,
  RemoteDevicePlatform,
  RemoteGatewayConfig,
  RemotePairingTicket,
  RemoteRelayMode,
  RemoteScope,
} from '../../packages/shared-contracts/src/index';
import { AndroidCompanionPanel } from '../components/AndroidCompanionPanel';
import { PairingUriCard } from '../components/PairingUriCard';
import { ipcClient } from '../services/ipcClient';
import { useJarvis } from '../state/JarvisContext';
import {
  generateBrowserEd25519Identity,
  signUtf8Ed25519,
} from '../utils/companionCrypto';

const ALL_SCOPES: RemoteScope[] = [
  'status.read',
  'screen.preview',
  'voice.command',
  'approvals.decide',
  'terminal.propose',
  'emergency.stop',
];

export function RemoteAccessPage() {
  const {
    status,
    approvals,
    remoteStatus,
    remoteDevices,
    remoteSessions,
    saveRemoteConfig,
    connectRemoteGateway,
    disconnectRemoteGateway,
    runRemotePostureAudit,
    issuePairingTicket,
    completeDevicePairing,
    revokeRemoteDevice,
    revokeRemoteSession,
    runRemoteGatewayCommand,
    refreshRemoteState,
    setActivePage,
  } = useJarvis();

  const effectiveConfig: RemoteGatewayConfig =
    remoteStatus?.config ?? DEFAULT_REMOTE_GATEWAY_CONFIG;

  const [relayMode, setRelayMode] = useState<RemoteRelayMode>(effectiveConfig.relayMode);
  const [relayUrl, setRelayUrl] = useState<string>(effectiveConfig.relayUrl);
  const [tokenTtlSec, setTokenTtlSec] = useState<number>(effectiveConfig.tokenTtlSec);

  const [ticket, setTicket] = useState<RemotePairingTicket | null>(null);
  const [selectedScopes, setSelectedScopes] = useState<RemoteScope[]>(ALL_SCOPES);
  const [companionName, setCompanionName] = useState<string>('Pixel Companion');
  const [companionPlatform, setCompanionPlatform] = useState<RemoteDevicePlatform>('web-companion');

  // External / manual Ed25519 inputs
  const [manualPubKeyPem, setManualPubKeyPem] = useState<string>('');
  const [manualSignature, setManualSignature] = useState<string>('');
  const [manualTimestamp, setManualTimestamp] = useState<string>('');
  const [showManualPair, setShowManualPair] = useState<boolean>(false);

  // In-memory browser companion keys & short-lived session token (never persisted to disk)
  const [companionPrivateKeys, setCompanionPrivateKeys] = useState<Record<string, CryptoKey>>({});
  const [activeRemoteToken, setActiveRemoteToken] = useState<string | null>(null);
  const [activeRemoteDeviceId, setActiveRemoteDeviceId] = useState<string | null>(null);

  // Remote parity command console inputs
  const [remoteVoicePrompt, setRemoteVoicePrompt] = useState<string>(
    'Inspect host status and check workspace'
  );
  const [remoteShell, setRemoteShell] = useState<'git' | 'python' | 'node' | 'powershell'>('git');
  const [remoteCommand, setRemoteCommand] = useState<string>('git status');
  const [commandOutput, setCommandOutput] = useState<Record<string, unknown> | null>(null);

  const [viewMode, setViewMode] = useState<'gateway' | 'companion'>('gateway');
  const [loadedPairUri, setLoadedPairUri] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const stopped = status?.emergencyStopActive ?? false;
  const tunnelConnected = remoteStatus?.tunnelState === 'CONNECTED';
  const pendingApprovals = useMemo(
    () => approvals.filter((a) => a.status === 'PENDING'),
    [approvals]
  );

  const toggleScope = (scope: RemoteScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope)
        ? prev.length > 1
          ? prev.filter((s) => s !== scope)
          : prev
        : [...prev, scope]
    );
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      await saveRemoteConfig({
        enabled: effectiveConfig.enabled,
        relayMode,
        relayUrl,
        tokenTtlSec: Number(tokenTtlSec),
        requireE2eeEnvelope: true,
        rawInboundPortsExposed: false,
      });
      setInfoMsg('Encrypted outbound gateway settings saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save remote gateway config.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleGateway = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      if (tunnelConnected) {
        await disconnectRemoteGateway('Operator disconnected outbound remote tunnel');
        setActiveRemoteToken(null);
        setInfoMsg('Outbound remote gateway disconnected and active sessions revoked.');
      } else {
        await connectRemoteGateway();
        setInfoMsg('Outbound encrypted relay connected with zero inbound ports exposed.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to toggle remote gateway.');
    } finally {
      setBusy(false);
    }
  };

  const handleAuditPosture = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const checks = await runRemotePostureAudit();
      const passed = checks.filter((c) => c.passed).length;
      setInfoMsg(`Security posture check completed: ${passed}/${checks.length} checks passed.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Security posture check failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleIssueTicket = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const next = await issuePairingTicket(selectedScopes);
      setTicket(next);
      setInfoMsg(`Issued single-use pairing code ${next.pairCode} (expires in 120s).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to issue pairing ticket.');
    } finally {
      setBusy(false);
    }
  };

  const handlePairWithBrowserEd25519 = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const activeTicket =
        ticket && !ticket.consumed ? ticket : await issuePairingTicket(selectedScopes);
      setTicket(activeTicket);

      const { publicKeyPem, privateKey } = await generateBrowserEd25519Identity();
      const ts = new Date().toISOString();
      const material = `${activeTicket.id}|${activeTicket.pairCode}|${companionName.trim()}|${companionPlatform}|${ts}`;
      const signatureBase64 = await signUtf8Ed25519(privateKey, material);

      const device = await completeDevicePairing({
        pairingId: activeTicket.id,
        pairCode: activeTicket.pairCode,
        deviceName: companionName.trim() || 'Companion Device',
        platform: companionPlatform,
        publicKeyPem,
        signatureBase64,
        timestamp: ts,
        requestedScopes: selectedScopes,
      });

      setCompanionPrivateKeys((prev) => ({ ...prev, [device.id]: privateKey }));
      setTicket((prev) => (prev ? { ...prev, consumed: true } : null));
      setInfoMsg(`Paired '${device.deviceName}' using verified Ed25519 public key.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ed25519 pairing failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleManualPairing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticket) {
      setErrorMsg('Generate a pairing ticket first.');
      return;
    }
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const device = await completeDevicePairing({
        pairingId: ticket.id,
        pairCode: ticket.pairCode,
        deviceName: companionName.trim(),
        platform: companionPlatform,
        publicKeyPem: manualPubKeyPem.trim(),
        signatureBase64: manualSignature.trim(),
        timestamp: manualTimestamp.trim() || new Date().toISOString(),
        requestedScopes: selectedScopes,
      });
      setTicket((prev) => (prev ? { ...prev, consumed: true } : null));
      setManualPubKeyPem('');
      setManualSignature('');
      setInfoMsg(`Paired external Ed25519 companion '${device.deviceName}'.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'External pairing verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenSessionForDevice = async (deviceId: string) => {
    const privKey = companionPrivateKeys[deviceId];
    if (!privKey) {
      setErrorMsg(
        'Private key for this device is held externally; open sessions from that companion or pair a browser Ed25519 companion to test locally.'
      );
      return;
    }
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const challenge = await ipcClient.requestRemoteChallenge(deviceId);
      const sig = await signUtf8Ed25519(
        privKey,
        `${challenge.challengeId}|${challenge.nonce}|${deviceId}`
      );
      const opened = await ipcClient.openRemoteSession({
        deviceId,
        challengeId: challenge.challengeId,
        nonce: challenge.nonce,
        signatureBase64: sig,
      });
      setActiveRemoteToken(opened.sessionToken);
      setActiveRemoteDeviceId(deviceId);
      await refreshRemoteState();
      setInfoMsg(
        `Opened short-lived ${opened.session.e2eeCipher} session for ${opened.session.deviceName}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to open short-lived session.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeDevice = async (id: string) => {
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await revokeRemoteDevice(id);
      if (activeRemoteDeviceId === id) {
        setActiveRemoteToken(null);
        setActiveRemoteDeviceId(null);
      }
      setInfoMsg('Device and all associated remote sessions revoked.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to revoke device.');
    }
  };

  const handleRevokeSession = async (id: string) => {
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await revokeRemoteSession(id);
      setActiveRemoteToken(null);
      setInfoMsg('Remote session token revoked immediately.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to revoke session.');
    }
  };

  const invokeRemoteCommand = async (
    cmd: Parameters<typeof runRemoteGatewayCommand>[1],
    label: string
  ) => {
    if (!activeRemoteToken) {
      setErrorMsg('Open a short-lived remote session first.');
      return;
    }
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const result = await runRemoteGatewayCommand(activeRemoteToken, cmd);
      setCommandOutput(result);
      setInfoMsg(`Remote command '${label}' completed over ${String(result.e2eeCipher ?? 'E2EE')}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Remote command rejected.';
      setErrorMsg(msg);
      if (msg.includes('ERR_AUTH_INVALID') || msg.includes('ERR_APPROVAL_EXPIRED')) {
        setActiveRemoteToken(null);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header & Outbound Gateway Control */}
      <section className="rounded-xl border border-cyan-400/20 bg-[#0B1221] p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-5 border-b border-white/10">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-400">
              <span>Phase 11 Android Companion & Remote Access</span>
              <span aria-hidden="true">·</span>
              <span>Outbound Encrypted Relay</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-cyan-300 tabular-nums">
                Inbound Open Ports: 0
              </span>
            </div>
            <h1 className="font-[Outfit] text-2xl font-semibold text-white">
              Outbound Gateway, Ed25519 Pairing & Android Companion
            </h1>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              Connects strictly outbound over TLS/WireGuard without exposing raw host ports. Paired Android and browser companions authenticate via Ed25519 signatures, receive live push alerts, route Bluetooth headset audio, and honor 10-step terminal approval parity.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="inline-flex rounded-lg border border-white/15 bg-[#050811] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('gateway')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  viewMode === 'gateway'
                    ? 'bg-cyan-500/20 text-cyan-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Host Gateway & Pairing
              </button>
              <button
                type="button"
                onClick={() => setViewMode('companion')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  viewMode === 'companion'
                    ? 'bg-cyan-500/20 text-cyan-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                Android Companion Console
              </button>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleAuditPosture()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-[#050811] hover:bg-white/5 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
              Run Posture Audit
            </button>
            <button
              type="button"
              disabled={busy || (stopped && !tunnelConnected)}
              onClick={() => void handleToggleGateway()}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                tunnelConnected
                  ? 'border-rose-500/45 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30'
                  : 'border-cyan-400/45 bg-cyan-500/20 text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-50'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              {tunnelConnected ? 'Emergency Disconnect' : 'Connect Outbound Gateway'}
            </button>
          </div>
        </div>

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
              className="text-slate-300 hover:text-white text-xs"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Single-elevation metric summary strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 border-b border-white/10 pb-5 text-xs">
          <div>
            <div className="text-slate-400">Tunnel State</div>
            <div
              className={`mt-1 font-mono font-semibold ${
                tunnelConnected
                  ? 'text-emerald-300'
                  : stopped
                    ? 'text-rose-300'
                    : 'text-slate-200'
              }`}
            >
              {remoteStatus?.tunnelState ?? 'DISCONNECTED'}
            </div>
          </div>
          <div>
            <div className="text-slate-400">Host Ed25519 Fingerprint</div>
            <div className="mt-1 font-mono text-cyan-300 truncate tabular-nums">
              {remoteStatus?.hostKeyFingerprint ?? 'initializing'}
            </div>
          </div>
          <div>
            <div className="text-slate-400">Paired Devices</div>
            <div className="mt-1 font-mono text-white font-semibold tabular-nums">
              {remoteStatus?.activeDevicesCount ?? 0} active
            </div>
          </div>
          <div>
            <div className="text-slate-400">Short-Lived Sessions</div>
            <div className="mt-1 font-mono text-white font-semibold tabular-nums">
              {remoteStatus?.activeSessionsCount ?? 0} active
            </div>
          </div>
        </div>

        {/* Gateway Transport Settings + Posture Checklist */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={(e) => void handleSaveConfig(e)} className="lg:col-span-6 space-y-3">
            <h2 className="font-[Outfit] text-base font-medium text-white">
              Outbound Relay Configuration
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-slate-300 space-y-1">
                <span>Encrypted Transport</span>
                <select
                  value={relayMode}
                  onChange={(e) => setRelayMode(e.target.value as RemoteRelayMode)}
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-xs text-white"
                >
                  <option value="WSS_E2EE_RELAY">TLS 1.3 Outbound Relay (wss://)</option>
                  <option value="WIREGUARD_TUNNEL">WireGuard E2EE Tunnel (wg://)</option>
                </select>
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Token Lifetime (60–3600s)</span>
                <input
                  type="number"
                  min={60}
                  max={3600}
                  value={tokenTtlSec}
                  onChange={(e) => setTokenTtlSec(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 font-mono text-xs text-white tabular-nums"
                />
              </label>
            </div>
            <label className="block text-xs text-slate-300 space-y-1">
              <span>Relay Endpoint (Encrypted Only)</span>
              <input
                type="text"
                value={relayUrl}
                onChange={(e) => setRelayUrl(e.target.value)}
                placeholder="wss://relay.jarvis.local/v1/outbound-tunnel"
                className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 font-mono text-xs text-white"
              />
            </label>
            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-slate-400">
                AES-256-GCM-HKDF payload envelope mandatory · Raw HTTP/WS blocked
              </span>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors whitespace-nowrap"
              >
                Save Relay Policy
              </button>
            </div>
          </form>

          <div className="lg:col-span-6 space-y-2.5 border-t lg:border-t-0 lg:border-l border-white/10 pt-4 lg:pt-0 lg:pl-6">
            <h2 className="font-[Outfit] text-base font-medium text-white">
              Security Posture Verification
            </h2>
            <div className="divide-y divide-white/8 text-xs">
              {(remoteStatus?.lastAuditChecks ?? []).map((chk) => (
                <div key={chk.id} className="py-2 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-medium text-slate-200">{chk.label}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{chk.detail}</div>
                  </div>
                  <span
                    className={`font-mono text-[11px] font-semibold shrink-0 ${
                      chk.passed ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {chk.passed ? 'PASS' : 'FAIL'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Ed25519 Device Pairing & Trusted Companions */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <h2 className="font-[Outfit] text-lg font-semibold text-white">
              Ed25519 Device Pairing & Revocation
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Issue a single-use 120-second pairing code, grant least-privilege remote scopes, and verify companion Ed25519 signatures.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busy || stopped}
              onClick={() => void handleIssueTicket()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-[#050811] hover:bg-white/5 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5 text-cyan-400" />
              Generate 120s Pairing Code
            </button>
            <button
              type="button"
              disabled={busy || stopped}
              onClick={() => void handlePairWithBrowserEd25519()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/40 hover:bg-cyan-500/30 text-xs font-semibold text-cyan-100 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Radio className="w-3.5 h-3.5" />
              Pair Browser Companion (Ed25519)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
          <div className="md:col-span-5 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-slate-300 space-y-1">
                <span>Companion Name</span>
                <input
                  type="text"
                  value={companionName}
                  onChange={(e) => setCompanionName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-xs text-white"
                />
              </label>
              <label className="text-xs text-slate-300 space-y-1">
                <span>Platform</span>
                <select
                  value={companionPlatform}
                  onChange={(e) => setCompanionPlatform(e.target.value as RemoteDevicePlatform)}
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-xs text-white"
                >
                  <option value="web-companion">web-companion</option>
                  <option value="android">android</option>
                  <option value="ios">ios</option>
                  <option value="desktop-cli">desktop-cli</option>
                </select>
              </label>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs text-slate-300">Granted Remote Scopes</div>
              <div className="flex flex-wrap gap-1.5">
                {ALL_SCOPES.map((sc) => {
                  const active = selectedScopes.includes(sc);
                  return (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => toggleScope(sc)}
                      className={`px-2.5 py-1 rounded text-[11px] font-mono border transition-colors ${
                        active
                          ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                          : 'border-white/10 bg-[#050811] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {sc}
                    </button>
                  );
                })}
              </div>
            </div>

            {ticket && (
              <PairingUriCard
                ticket={ticket}
                onUseInCompanion={(uri) => {
                  setLoadedPairUri(uri);
                  setViewMode('companion');
                }}
              />
            )}

            <button
              type="button"
              onClick={() => setShowManualPair((v) => !v)}
              className="text-xs text-cyan-300 hover:underline"
            >
              {showManualPair ? 'Hide External Ed25519 Signature Form' : 'Pair External Device via Public Key & Signature'}
            </button>

            {showManualPair && (
              <form onSubmit={(e) => void handleManualPairing(e)} className="space-y-2 pt-1">
                <textarea
                  rows={3}
                  value={manualPubKeyPem}
                  onChange={(e) => setManualPubKeyPem(e.target.value)}
                  placeholder="-----BEGIN PUBLIC KEY----- (Ed25519 SPKI PEM)"
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 font-mono text-[11px] text-slate-200"
                  required
                />
                <input
                  type="text"
                  value={manualSignature}
                  onChange={(e) => setManualSignature(e.target.value)}
                  placeholder="Base64 Ed25519 signature over pairingId|pairCode|deviceName|platform|timestamp"
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 font-mono text-[11px] text-slate-200"
                  required
                />
                <input
                  type="text"
                  value={manualTimestamp}
                  onChange={(e) => setManualTimestamp(e.target.value)}
                  placeholder="ISO timestamp used in signature"
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 font-mono text-[11px] text-slate-200"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
                >
                  Verify & Complete External Pairing
                </button>
              </form>
            )}
          </div>

          <div className="md:col-span-7 overflow-x-auto">
            {remoteDevices.length === 0 ? (
              <div className="p-6 rounded-lg border border-white/10 bg-[#050811] text-xs text-slate-400">
                No paired companion devices yet. Click <span className="text-slate-200 font-medium">Pair Browser Companion (Ed25519)</span> to verify cryptographic pairing and test remote sessions.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="py-2 pr-3 font-medium">Device</th>
                    <th className="py-2 pr-3 font-medium">Ed25519 Fingerprint</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/8">
                  {remoteDevices.map((dev) => (
                    <tr key={dev.id} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-white">{dev.deviceName}</div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {dev.platform} · {dev.scopes.length} scopes
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-cyan-300 tabular-nums">
                        {dev.keyFingerprint.slice(0, 16)}
                      </td>
                      <td className="py-2.5 pr-3 font-mono font-semibold">
                        <span
                          className={
                            dev.status === 'ACTIVE' ? 'text-emerald-300' : 'text-rose-400'
                          }
                        >
                          {dev.status}
                        </span>
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                        {dev.status === 'ACTIVE' && companionPrivateKeys[dev.id] && (
                          <button
                            type="button"
                            disabled={!tunnelConnected || stopped || busy}
                            onClick={() => void handleOpenSessionForDevice(dev.id)}
                            className="px-2.5 py-1 rounded border border-cyan-400/35 bg-cyan-500/15 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
                          >
                            Open Session
                          </button>
                        )}
                        {dev.status === 'ACTIVE' && (
                          <button
                            type="button"
                            onClick={() => void handleRevokeDevice(dev.id)}
                            aria-label={`Revoke device ${dev.deviceName}`}
                            className="px-2.5 py-1 rounded border border-rose-500/35 bg-rose-500/10 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20"
                          >
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </section>

      {/* Short-Lived Sessions & Remote Approval Parity Console */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <h2 className="font-[Outfit] text-lg font-semibold text-white">
              Short-Lived Sessions & Remote Approval Parity
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Remote companions operate with bounded-TTL tokens, strict DLP screen preview redaction, and identical 10-step terminal approval gating.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refreshRemoteState()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-[#050811] text-xs text-slate-300 hover:text-white self-start"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Sessions
          </button>
        </div>

        {/* Sessions Table */}
        <div className="overflow-x-auto">
          {remoteSessions.length === 0 ? (
            <div className="p-4 rounded-lg border border-white/10 bg-[#050811] text-xs text-slate-400">
              No remote sessions opened yet. Connect the outbound gateway and click <span className="text-slate-200 font-medium">Open Session</span> on a paired device.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="py-2 pr-3 font-medium">Session ID</th>
                  <th className="py-2 pr-3 font-medium">Device</th>
                  <th className="py-2 pr-3 font-medium">Cipher</th>
                  <th className="py-2 pr-3 font-medium">Expires</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {remoteSessions.map((sess) => (
                  <tr key={sess.id} className="hover:bg-white/[0.02]">
                    <td className="py-2 pr-3 font-mono text-slate-300">{sess.id}</td>
                    <td className="py-2 pr-3 font-medium text-white">{sess.deviceName}</td>
                    <td className="py-2 pr-3 font-mono text-cyan-300">{sess.e2eeCipher}</td>
                    <td className="py-2 pr-3 font-mono text-slate-400 tabular-nums">
                      {new Date(sess.expiresAt).toLocaleTimeString()}
                    </td>
                    <td className="py-2 pr-3 font-mono font-semibold">
                      <span
                        className={
                          sess.status === 'ACTIVE'
                            ? 'text-emerald-300'
                            : sess.status === 'EXPIRED'
                              ? 'text-amber-300'
                              : 'text-rose-400'
                        }
                      >
                        {sess.status}
                      </span>
                    </td>
                    <td className="py-2 text-right">
                      {sess.status === 'ACTIVE' && (
                        <button
                          type="button"
                          onClick={() => void handleRevokeSession(sess.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-500/35 text-[11px] text-rose-200 hover:bg-rose-500/15"
                        >
                          <Trash2 className="w-3 h-3" />
                          Revoke Token
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Interactive Remote Companion Parity Console */}
        <div className="border-t border-white/10 pt-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Companion Gateway Console
              </h3>
              <span className="font-mono text-[11px] text-slate-400">
                {activeRemoteToken ? 'Short-lived Bearer session armed' : 'No active companion token'}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!activeRemoteToken || busy}
                onClick={() => void invokeRemoteCommand({ type: 'status.read' }, 'status.read')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-[#050811] hover:bg-white/5 text-xs text-slate-200 disabled:opacity-40"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                Remote Status
              </button>
              <button
                type="button"
                disabled={!activeRemoteToken || busy}
                onClick={() =>
                  void invokeRemoteCommand(
                    { type: 'screen.preview', question: 'Summarize active screen safely.' },
                    'screen.preview'
                  )
                }
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-[#050811] hover:bg-white/5 text-xs text-slate-200 disabled:opacity-40"
              >
                <Eye className="w-3.5 h-3.5 text-cyan-400" />
                Redacted Screen Preview
              </button>
              <button
                type="button"
                disabled={!activeRemoteToken || busy}
                onClick={() =>
                  void invokeRemoteCommand(
                    { type: 'emergency.stop', reason: 'Remote companion Emergency Stop' },
                    'emergency.stop'
                  )
                }
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-xs font-medium text-rose-100 disabled:opacity-40"
              >
                <OctagonAlert className="w-3.5 h-3.5" />
                Remote Emergency Stop
              </button>
            </div>

            {/* Remote Voice Command */}
            <div className="flex gap-2">
              <input
                type="text"
                value={remoteVoicePrompt}
                onChange={(e) => setRemoteVoicePrompt(e.target.value)}
                placeholder="Remote voice/AI transcript..."
                className="flex-1 px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-xs text-white"
              />
              <button
                type="button"
                disabled={!activeRemoteToken || busy || !remoteVoicePrompt.trim()}
                onClick={() =>
                  void invokeRemoteCommand(
                    { type: 'voice.command', transcript: remoteVoicePrompt },
                    'voice.command'
                  )
                }
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-cyan-400/35 bg-cyan-500/15 hover:bg-cyan-500/25 text-xs font-medium text-cyan-100 disabled:opacity-40 whitespace-nowrap"
              >
                <Mic className="w-3.5 h-3.5" />
                Send Voice Cmd
              </button>
            </div>

            {/* Remote Terminal Propose (Enforces 10-step hash-locked approval parity) */}
            <div className="flex gap-2">
              <select
                value={remoteShell}
                onChange={(e) =>
                  setRemoteShell(e.target.value as 'git' | 'python' | 'node' | 'powershell')
                }
                aria-label="Remote terminal shell"
                className="px-2.5 py-2 rounded-lg bg-[#050811] border border-white/15 text-xs text-white font-mono"
              >
                <option value="git">git</option>
                <option value="python">python</option>
                <option value="node">node</option>
                <option value="powershell">powershell</option>
              </select>
              <input
                type="text"
                value={remoteCommand}
                onChange={(e) => setRemoteCommand(e.target.value)}
                placeholder="Command to propose (enters 10-step approval queue)..."
                className="flex-1 px-3 py-2 rounded-lg bg-[#050811] border border-white/15 font-mono text-xs text-white"
              />
              <button
                type="button"
                disabled={!activeRemoteToken || busy || !remoteCommand.trim()}
                onClick={() =>
                  void invokeRemoteCommand(
                    {
                      type: 'terminal.propose',
                      shell: remoteShell,
                      command: remoteCommand,
                      purpose: 'Remote companion command proposal',
                    },
                    'terminal.propose'
                  )
                }
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white disabled:opacity-40 whitespace-nowrap"
              >
                <Terminal className="w-3.5 h-3.5" />
                Propose Terminal
              </button>
            </div>

            {commandOutput && (
              <pre className="p-3 rounded-lg border border-white/10 bg-[#050811] font-mono text-[11px] text-cyan-100 overflow-x-auto max-h-56">
                {JSON.stringify(commandOutput, null, 2)}
              </pre>
            )}
          </div>

          {/* Pending Approvals Parity Queue */}
          <div className="lg:col-span-5 space-y-3 border-t lg:border-t-0 lg:border-l border-white/10 pt-4 lg:pt-0 lg:pl-6">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">
                Pending Approvals ({pendingApprovals.length})
              </h3>
              <button
                type="button"
                onClick={() => setActivePage('terminal-control')}
                className="text-[11px] text-cyan-300 hover:underline"
              >
                Open Terminal Queue
              </button>
            </div>

            {pendingApprovals.length === 0 ? (
              <div className="p-4 rounded-lg border border-white/10 bg-[#050811] text-xs text-slate-400">
                No pending approvals. Propose a remote terminal command or desktop sensitive action to test remote approval parity.
              </div>
            ) : (
              <div className="space-y-2.5">
                {pendingApprovals.map((apr) => (
                  <div
                    key={apr.id}
                    className="p-3 rounded-lg border border-white/10 bg-[#050811] space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-cyan-300">{apr.requestType}</span>
                      <span className="font-mono text-[11px] text-slate-400 truncate">
                        {apr.target}
                      </span>
                    </div>
                    <p className="text-slate-300 text-[11px] leading-relaxed">{apr.rationale}</p>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={!activeRemoteToken || busy}
                        onClick={() =>
                          void invokeRemoteCommand(
                            {
                              type: 'approvals.decide',
                              approvalId: apr.id,
                              decision: 'APPROVE',
                            },
                            'approvals.decide(APPROVE)'
                          )
                        }
                        className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/20 border border-emerald-400/40 text-[11px] font-semibold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-40"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Remote Approve
                      </button>
                      <button
                        type="button"
                        disabled={!activeRemoteToken || busy}
                        onClick={() =>
                          void invokeRemoteCommand(
                            {
                              type: 'approvals.decide',
                              approvalId: apr.id,
                              decision: 'DENY',
                            },
                            'approvals.decide(DENY)'
                          )
                        }
                        className="flex items-center gap-1 px-2.5 py-1 rounded bg-rose-500/15 border border-rose-500/35 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-40"
                      >
                        <XCircle className="w-3 h-3" />
                        Remote Deny
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {viewMode === 'companion' && (
        <AndroidCompanionPanel
          initialPairUri={loadedPairUri || ticket?.companionUri || ''}
          activeTicket={ticket}
          externalToken={activeRemoteToken}
          externalDeviceId={activeRemoteDeviceId}
          onExternalTokenChange={(tok, devId) => {
            setActiveRemoteToken(tok);
            setActiveRemoteDeviceId(devId);
          }}
        />
      )}
    </div>
  );
}
