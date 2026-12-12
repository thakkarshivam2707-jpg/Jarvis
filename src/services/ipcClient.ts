import {
  ActiveWindowContext,
  AiChatMessage,
  AiPlan,
  AiPromptRequest,
  AllowedApp,
  AllowedAppInput,
  ApprovalRequest,
  AuditLogEntry,
  AudioOrigin,
  BackgroundServiceSnapshot,
  CameraLifecycleRequest,
  CompanionAudioRoute,
  CompanionAudioRouteInput,
  CompanionPushAlert,
  CompanionSseEvent,
  DesktopActionRequest,
  DesktopSnapshot,
  GestureEngineConfig,
  GestureEvaluationSnapshot,
  GestureProfile,
  GestureProfileInput,
  GlobalControlSettings,
  HandLandmark,
  MemoryCategory,
  MemoryItem,
  MemoryItemInput,
  PairedRemoteDevice,
  PermissionPolicy,
  PermissionPolicyInput,
  ProactiveSuggestion,
  ProfilerSnapshot,
  ReleaseReadinessChecklist,
  RemoteCommandRequest,
  RemoteGatewayConfig,
  RemoteGatewayStatus,
  RemotePairCompleteInput,
  RemotePairingTicket,
  RemotePostureCheck,
  RemoteScope,
  RemoteSessionChallenge,
  RemoteSessionOpenInput,
  RemoteSessionRecord,
  ScreenAnalysisRequest,
  ScreenAnalysisResult,
  ScreenCapabilityMatrix,
  SecurityAuditReport,
  SettingsMap,
  SystemStatus,
  TerminalJob,
  TerminalProposalInput,
  TerminalRunnerCapability,
  ToolDefinition,
  UnifiedCommandRequest,
  UnifiedCommandResult,
  VisionCalibrationProfile,
  VoiceCapabilityMatrix,
  VoiceConfig,
  VoiceDetectResult,
  VoiceDeviceEvent,
  VoiceMicStartRequest,
  VoiceProbePayload,
  VoiceTranscribeResponse,
  VoiceTurnResponse,
  WorkflowDefinition,
  WorkflowDefinitionInput,
  WorkflowRun,
} from '../../packages/shared-contracts/src/index';

class JarvisIpcClient {
  private sessionToken: string | null = null;
  private handshakePromise: Promise<{ status: SystemStatus }> | null = null;

  public async handshake(): Promise<{ status: SystemStatus }> {
    if (this.handshakePromise) {
      return this.handshakePromise;
    }
    this.handshakePromise = (async () => {
      const res = await fetch('/api/auth/handshake', { method: 'POST' });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(errBody.message || 'Failed to authenticate with local JARVIS host');
      }
      const data = (await res.json()) as { token: string; status: SystemStatus };
      this.sessionToken = data.token;
      return { status: data.status };
    })();

    try {
      return await this.handshakePromise;
    } finally {
      this.handshakePromise = null;
    }
  }

  private async authedFetch<T>(url: string, init?: RequestInit): Promise<T> {
    if (!this.sessionToken) {
      await this.handshake();
    }
    const headers = new Headers(init?.headers);
    if (this.sessionToken) {
      headers.set('Authorization', `Bearer ${this.sessionToken}`);
    }
    if (init?.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(url, { ...init, headers });
    if (res.status === 401) {
      this.sessionToken = null;
      await this.handshake();
      headers.set('Authorization', `Bearer ${this.sessionToken ?? ''}`);
      const retry = await fetch(url, { ...init, headers });
      if (!retry.ok) {
        const errBody = (await retry.json().catch(() => ({}))) as { message?: string };
        throw new Error(errBody.message ?? `Host error ${retry.status}`);
      }
      return (await retry.json()) as T;
    }

    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(errBody.message ?? `Host error ${res.status}`);
    }
    return (await res.json()) as T;
  }

  public getStatus(): Promise<SystemStatus> {
    return this.authedFetch<SystemStatus>('/api/system/status');
  }

  public triggerEmergencyStop(source: 'ui' | 'hotkey' | 'tray', reason: string): Promise<SystemStatus> {
    return this.authedFetch<SystemStatus>('/api/system/emergency-stop', {
      method: 'POST',
      body: JSON.stringify({ source, reason }),
    });
  }

  public resetEmergencyStop(): Promise<SystemStatus> {
    return this.authedFetch<SystemStatus>('/api/system/reset-emergency-stop', {
      method: 'POST',
    });
  }

  public rotateIpcKey(): Promise<{ keyId: string; rotatedAt: string; authenticated: boolean }> {
    return this.authedFetch('/api/system/rotate-ipc-key', {
      method: 'POST',
    });
  }

  public getSettings(): Promise<SettingsMap> {
    return this.authedFetch<SettingsMap>('/api/settings');
  }

  public updateSettings(settings: SettingsMap): Promise<SettingsMap> {
    return this.authedFetch<SettingsMap>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
  }

  public listPolicies(): Promise<PermissionPolicy[]> {
    return this.authedFetch<PermissionPolicy[]>('/api/permissions');
  }

  public addPolicy(input: PermissionPolicyInput): Promise<PermissionPolicy> {
    return this.authedFetch<PermissionPolicy>('/api/permissions', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  public deletePolicy(id: string): Promise<{ deleted: boolean }> {
    return this.authedFetch<{ deleted: boolean }>(`/api/permissions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  public queryAudit(moduleFilter = 'all', outcomeFilter = 'all'): Promise<AuditLogEntry[]> {
    const params = new URLSearchParams();
    if (moduleFilter !== 'all') params.set('module', moduleFilter);
    if (outcomeFilter !== 'all') params.set('outcome', outcomeFilter);
    const qs = params.toString();
    return this.authedFetch<AuditLogEntry[]>(`/api/audit${qs ? `?${qs}` : ''}`);
  }

  public verifyAuditChain(): Promise<{ valid: boolean; checkedRows: number; brokenAtSeq: number | null }> {
    return this.authedFetch('/api/audit/verify', { method: 'POST' });
  }

  public runDlpScan(sample: string): Promise<{ sanitized: string; redactedCount: number; matchedTypes: string[] }> {
    return this.authedFetch('/api/security/dlp-scan', {
      method: 'POST',
      body: JSON.stringify({ sample }),
    });
  }

  public getVisionCalibration(): Promise<VisionCalibrationProfile> {
    return this.authedFetch<VisionCalibrationProfile>('/api/vision/calibration');
  }

  public updateVisionCalibration(
    calibration: VisionCalibrationProfile,
    landmarksOrFrames?: HandLandmark[] | HandLandmark[][],
    confidences?: number[]
  ): Promise<VisionCalibrationProfile> {
    const isMultiFrame =
      Array.isArray(landmarksOrFrames) &&
      landmarksOrFrames.length > 0 &&
      Array.isArray(landmarksOrFrames[0]);
    const bodyPayload = isMultiFrame
      ? { calibration, frames: landmarksOrFrames as HandLandmark[][], confidences }
      : { calibration, landmarks: landmarksOrFrames as HandLandmark[] | undefined };
    return this.authedFetch<VisionCalibrationProfile>('/api/vision/calibration', {
      method: 'PUT',
      body: JSON.stringify(bodyPayload),
    });
  }

  public startCamera(req: CameraLifecycleRequest): Promise<SystemStatus> {
    return this.authedFetch<SystemStatus>('/api/vision/camera/start', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  public stopCamera(): Promise<SystemStatus> {
    return this.authedFetch<SystemStatus>('/api/vision/camera/stop', {
      method: 'POST',
    });
  }

  public getGestureConfig(): Promise<GestureEngineConfig> {
    return this.authedFetch<GestureEngineConfig>('/api/gestures/config');
  }

  public updateGestureConfig(config: GestureEngineConfig): Promise<GestureEngineConfig> {
    return this.authedFetch<GestureEngineConfig>('/api/gestures/config', {
      method: 'PUT',
      body: JSON.stringify(config),
    });
  }

  public listGestureProfiles(): Promise<GestureProfile[]> {
    return this.authedFetch<GestureProfile[]>('/api/gestures/profiles');
  }

  public addGestureProfile(input: GestureProfileInput): Promise<GestureProfile> {
    return this.authedFetch<GestureProfile>('/api/gestures/profiles', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  public updateGestureProfile(id: string, input: GestureProfileInput): Promise<GestureProfile> {
    return this.authedFetch<GestureProfile>(`/api/gestures/profiles/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  }

  public deleteGestureProfile(id: string): Promise<{ deleted: boolean }> {
    return this.authedFetch<{ deleted: boolean }>(`/api/gestures/profiles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  public evaluateGestureOnSidecar(
    hands: HandLandmark[][],
    timestampMs: number
  ): Promise<GestureEvaluationSnapshot> {
    return this.authedFetch<GestureEvaluationSnapshot>('/api/gestures/evaluate', {
      method: 'POST',
      body: JSON.stringify({ hands, timestampMs }),
    });
  }

  public getDesktopState(): Promise<DesktopSnapshot> {
    return this.authedFetch<DesktopSnapshot>('/api/desktop/state');
  }

  public executeDesktopAction(req: DesktopActionRequest): Promise<{
    status: 'EXECUTED' | 'PENDING_APPROVAL';
    approval: ApprovalRequest | null;
    snapshot: DesktopSnapshot | null;
  }> {
    return this.authedFetch('/api/desktop/execute', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  public listAllowedApps(): Promise<AllowedApp[]> {
    return this.authedFetch<AllowedApp[]>('/api/desktop/apps');
  }

  public addAllowedApp(input: AllowedAppInput): Promise<AllowedApp> {
    return this.authedFetch<AllowedApp>('/api/desktop/apps', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  public deleteAllowedApp(id: string): Promise<{ deleted: boolean }> {
    return this.authedFetch<{ deleted: boolean }>(`/api/desktop/apps/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  public listApprovals(): Promise<ApprovalRequest[]> {
    return this.authedFetch<ApprovalRequest[]>('/api/approvals');
  }

  public decideApproval(
    id: string,
    decision: 'APPROVE' | 'DENY'
  ): Promise<{ approval: ApprovalRequest; snapshot: DesktopSnapshot | null }> {
    return this.authedFetch(`/api/approvals/${encodeURIComponent(id)}/decide`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
  }

  public getVoiceConfig(): Promise<VoiceConfig> {
    return this.authedFetch<VoiceConfig>('/api/voice/config');
  }

  public updateVoiceConfig(config: VoiceConfig): Promise<VoiceConfig> {
    return this.authedFetch<VoiceConfig>('/api/voice/config', {
      method: 'PUT',
      body: JSON.stringify(config),
    });
  }

  public startMic(req: VoiceMicStartRequest): Promise<SystemStatus> {
    return this.authedFetch<SystemStatus>('/api/voice/mic/start', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  public stopMic(): Promise<SystemStatus> {
    return this.authedFetch<SystemStatus>('/api/voice/mic/stop', {
      method: 'POST',
    });
  }

  public getVoiceCapabilities(probe: VoiceProbePayload): Promise<VoiceCapabilityMatrix> {
    return this.authedFetch<VoiceCapabilityMatrix>('/api/voice/capabilities', {
      method: 'POST',
      body: JSON.stringify(probe),
    });
  }

  public detectVoiceCommand(text: string): Promise<VoiceDetectResult> {
    return this.authedFetch<VoiceDetectResult>('/api/voice/detect', {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  }

  public transcribeVoiceAudio(payload: {
    audioBase64: string;
    mimeType?: 'audio/wav' | 'audio/webm' | 'audio/ogg' | 'audio/mp3';
    languageHint?: string;
  }): Promise<VoiceTranscribeResponse> {
    return this.authedFetch<VoiceTranscribeResponse>('/api/voice/transcribe', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public respondToVoiceCommand(payload: {
    text: string;
    mode?: 'WAKE_WORD' | 'PUSH_TO_TALK';
    speakAudio?: boolean;
  }): Promise<VoiceTurnResponse> {
    return this.authedFetch<VoiceTurnResponse>('/api/voice/respond', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public confirmVoiceBrowserFallback(payload: {
    decision: 'CONFIRM' | 'CANCEL';
    speakAudio?: boolean;
  }): Promise<VoiceTurnResponse> {
    return this.authedFetch<VoiceTurnResponse>('/api/voice/confirm-fallback', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public checkDesktopApp(appName: string): Promise<{
    requested: string;
    key: string;
    displayName: string;
    executable: string;
    installed: boolean;
    resolvedPath: string | null;
    driverMode: string;
    installedBrowsers: string[];
  }> {
    return this.authedFetch('/api/desktop/check-app', {
      method: 'POST',
      body: JSON.stringify({ appName }),
    });
  }

  public getAiState(): Promise<{ plans: AiPlan[]; messages: AiChatMessage[] }> {
    return this.authedFetch('/api/ai/state');
  }

  public listAiTools(): Promise<{
    tools: ToolDefinition[];
    ollamaAvailable: boolean;
    ollamaModels: string[];
  }> {
    return this.authedFetch('/api/ai/tools');
  }

  public submitAiPrompt(req: AiPromptRequest): Promise<{
    plan: AiPlan;
    messages: AiChatMessage[];
    ollamaAvailable: boolean;
  }> {
    return this.authedFetch('/api/ai/plan', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  public executeAiPlan(planId: string): Promise<{
    plan: AiPlan;
    desktopSnapshot: DesktopSnapshot | null;
    approvals: ApprovalRequest[];
  }> {
    return this.authedFetch(`/api/ai/plans/${encodeURIComponent(planId)}/execute`, {
      method: 'POST',
    });
  }

  public rejectAiPlan(planId: string): Promise<AiPlan> {
    return this.authedFetch(`/api/ai/plans/${encodeURIComponent(planId)}/reject`, {
      method: 'POST',
    });
  }

  public clearAiSession(): Promise<{ plans: AiPlan[]; messages: AiChatMessage[] }> {
    return this.authedFetch('/api/ai/clear', {
      method: 'POST',
    });
  }

  public getTerminalCapabilities(): Promise<{ runners: TerminalRunnerCapability[] }> {
    return this.authedFetch('/api/terminal/capabilities');
  }

  public listTerminalJobs(): Promise<TerminalJob[]> {
    return this.authedFetch('/api/terminal/jobs');
  }

  public proposeTerminalCommand(input: TerminalProposalInput): Promise<{
    job: TerminalJob;
    approval: ApprovalRequest;
  }> {
    return this.authedFetch('/api/terminal/propose', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  public pollTerminalJob(jobId: string): Promise<TerminalJob> {
    return this.authedFetch(`/api/terminal/jobs/${encodeURIComponent(jobId)}/poll`);
  }

  public cancelTerminalJob(jobId: string): Promise<TerminalJob> {
    return this.authedFetch(`/api/terminal/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
    });
  }

  public getScreenCapabilities(browserDisplayMediaSupported: boolean): Promise<ScreenCapabilityMatrix> {
    return this.authedFetch('/api/screen/capabilities', {
      method: 'POST',
      body: JSON.stringify({ browserDisplayMediaSupported }),
    });
  }

  public listScreenAnalyses(): Promise<ScreenAnalysisResult[]> {
    return this.authedFetch('/api/screen/analyses');
  }

  public analyzeScreen(req: Partial<ScreenAnalysisRequest>): Promise<{
    result: ScreenAnalysisResult;
    approval: ApprovalRequest | null;
  }> {
    return this.authedFetch('/api/screen/analyze', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  public proposeCloudScreenAnalysis(req: Partial<ScreenAnalysisRequest>): Promise<{
    result: ScreenAnalysisResult;
    approval: ApprovalRequest;
  }> {
    return this.authedFetch('/api/screen/propose-cloud', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  }

  public listMemoryItems(category?: MemoryCategory | 'all'): Promise<MemoryItem[]> {
    const qs = category && category !== 'all' ? `?category=${encodeURIComponent(category)}` : '';
    return this.authedFetch<MemoryItem[]>(`/api/memory${qs}`);
  }

  public createMemoryItem(input: MemoryItemInput): Promise<MemoryItem> {
    return this.authedFetch<MemoryItem>('/api/memory', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  public updateMemoryItem(id: string, input: MemoryItemInput): Promise<MemoryItem> {
    return this.authedFetch<MemoryItem>(`/api/memory/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  }

  public deleteMemoryItem(id: string): Promise<{ deleted: boolean }> {
    return this.authedFetch<{ deleted: boolean }>(`/api/memory/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  public purgeMemoryItems(): Promise<{ purgedCount: number }> {
    return this.authedFetch<{ purgedCount: number }>('/api/memory/purge', {
      method: 'POST',
    });
  }

  public exportMemoryJson(): Promise<{ exportedAt: string; count: number; json: string }> {
    return this.authedFetch('/api/memory/export');
  }

  public listWorkflows(): Promise<WorkflowDefinition[]> {
    return this.authedFetch<WorkflowDefinition[]>('/api/automation/workflows');
  }

  public createWorkflow(input: WorkflowDefinitionInput): Promise<WorkflowDefinition> {
    return this.authedFetch<WorkflowDefinition>('/api/automation/workflows', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  public updateWorkflow(id: string, input: WorkflowDefinitionInput): Promise<WorkflowDefinition> {
    return this.authedFetch<WorkflowDefinition>(`/api/automation/workflows/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  }

  public toggleWorkflowPause(id: string, paused: boolean): Promise<WorkflowDefinition> {
    return this.authedFetch<WorkflowDefinition>(
      `/api/automation/workflows/${encodeURIComponent(id)}/pause`,
      {
        method: 'POST',
        body: JSON.stringify({ paused }),
      }
    );
  }

  public deleteWorkflow(id: string): Promise<{ deleted: boolean }> {
    return this.authedFetch<{ deleted: boolean }>(
      `/api/automation/workflows/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  }

  public runWorkflow(
    id: string,
    triggerSource: 'manual' | 'trigger_match' | 'suggestion' = 'manual'
  ): Promise<WorkflowRun> {
    return this.authedFetch<WorkflowRun>(`/api/automation/workflows/${encodeURIComponent(id)}/run`, {
      method: 'POST',
      body: JSON.stringify({ triggerSource }),
    });
  }

  public listWorkflowRuns(): Promise<WorkflowRun[]> {
    return this.authedFetch<WorkflowRun[]>('/api/automation/runs');
  }

  public pauseWorkflowRun(id: string): Promise<WorkflowRun> {
    return this.authedFetch<WorkflowRun>(`/api/automation/runs/${encodeURIComponent(id)}/pause`, {
      method: 'POST',
    });
  }

  public resumeWorkflowRun(id: string): Promise<WorkflowRun> {
    return this.authedFetch<WorkflowRun>(`/api/automation/runs/${encodeURIComponent(id)}/resume`, {
      method: 'POST',
    });
  }

  public cancelWorkflowRun(id: string): Promise<WorkflowRun> {
    return this.authedFetch<WorkflowRun>(`/api/automation/runs/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    });
  }

  public getProactiveSuggestions(): Promise<ProactiveSuggestion[]> {
    return this.authedFetch<ProactiveSuggestion[]>('/api/automation/suggestions');
  }

  public getRemoteStatus(): Promise<RemoteGatewayStatus> {
    return this.authedFetch<RemoteGatewayStatus>('/api/remote/status');
  }

  public updateRemoteConfig(config: RemoteGatewayConfig): Promise<RemoteGatewayConfig> {
    return this.authedFetch<RemoteGatewayConfig>('/api/remote/config', {
      method: 'PUT',
      body: JSON.stringify(config),
    });
  }

  public connectRemoteGateway(): Promise<RemoteGatewayStatus> {
    return this.authedFetch<RemoteGatewayStatus>('/api/remote/connect', {
      method: 'POST',
    });
  }

  public disconnectRemoteGateway(reason?: string): Promise<RemoteGatewayStatus> {
    return this.authedFetch<RemoteGatewayStatus>('/api/remote/disconnect', {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }

  public runRemotePostureAudit(): Promise<RemotePostureCheck[]> {
    return this.authedFetch<RemotePostureCheck[]>('/api/remote/audit', {
      method: 'POST',
    });
  }

  public createPairingTicket(scopes?: RemoteScope[]): Promise<RemotePairingTicket> {
    return this.authedFetch<RemotePairingTicket>('/api/remote/pairing/ticket', {
      method: 'POST',
      body: JSON.stringify({ scopes }),
    });
  }

  public async completeDevicePairing(input: RemotePairCompleteInput): Promise<PairedRemoteDevice> {
    const res = await fetch('/api/remote/pairing/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(errBody.message ?? `Pairing error ${res.status}`);
    }
    return (await res.json()) as PairedRemoteDevice;
  }

  public listRemoteDevices(): Promise<PairedRemoteDevice[]> {
    return this.authedFetch<PairedRemoteDevice[]>('/api/remote/devices');
  }

  public revokeRemoteDevice(id: string): Promise<PairedRemoteDevice> {
    return this.authedFetch<PairedRemoteDevice>(`/api/remote/devices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  public listRemoteSessions(): Promise<RemoteSessionRecord[]> {
    return this.authedFetch<RemoteSessionRecord[]>('/api/remote/sessions');
  }

  public revokeRemoteSession(id: string): Promise<RemoteSessionRecord> {
    return this.authedFetch<RemoteSessionRecord>(`/api/remote/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  public async requestRemoteChallenge(deviceId: string): Promise<RemoteSessionChallenge> {
    const res = await fetch('/api/remote/sessions/challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId }),
    });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(errBody.message ?? `Challenge error ${res.status}`);
    }
    return (await res.json()) as RemoteSessionChallenge;
  }

  public async openRemoteSession(
    input: RemoteSessionOpenInput
  ): Promise<{ session: RemoteSessionRecord; sessionToken: string }> {
    const res = await fetch('/api/remote/sessions/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(errBody.message ?? `Remote session error ${res.status}`);
    }
    return (await res.json()) as { session: RemoteSessionRecord; sessionToken: string };
  }

  public async executeRemoteGatewayCommand(
    sessionToken: string,
    cmd: RemoteCommandRequest
  ): Promise<Record<string, unknown>> {
    const res = await fetch('/api/remote/gateway/command', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify(cmd),
    });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(errBody.message ?? `Remote gateway command error ${res.status}`);
    }
    return (await res.json()) as Record<string, unknown>;
  }

  private async authedOrOverrideFetch<T>(
    url: string,
    init?: RequestInit,
    overrideToken?: string
  ): Promise<T> {
    if (!overrideToken) {
      return this.authedFetch<T>(url, init);
    }
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${overrideToken}`);
    if (init?.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await fetch(url, { ...init, headers });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(errBody.message ?? `Companion error ${res.status}`);
    }
    return (await res.json()) as T;
  }

  public listCompanionAlerts(overrideToken?: string): Promise<CompanionPushAlert[]> {
    return this.authedOrOverrideFetch<CompanionPushAlert[]>(
      '/api/remote/companion/notifications',
      undefined,
      overrideToken
    );
  }

  public acknowledgeCompanionAlert(
    id: string,
    overrideToken?: string
  ): Promise<CompanionPushAlert> {
    return this.authedOrOverrideFetch<CompanionPushAlert>(
      `/api/remote/companion/notifications/${encodeURIComponent(id)}/ack`,
      { method: 'POST' },
      overrideToken
    );
  }

  public getCompanionAudioRoute(overrideToken?: string): Promise<CompanionAudioRoute> {
    return this.authedOrOverrideFetch<CompanionAudioRoute>(
      '/api/remote/companion/audio-route',
      undefined,
      overrideToken
    );
  }

  public updateCompanionAudioRoute(
    input: CompanionAudioRouteInput,
    overrideToken?: string
  ): Promise<CompanionAudioRoute> {
    return this.authedOrOverrideFetch<CompanionAudioRoute>(
      '/api/remote/companion/audio-route',
      {
        method: 'PUT',
        body: JSON.stringify(input),
      },
      overrideToken
    );
  }

  public streamCompanionEvents(
    onEvent: (evt: CompanionSseEvent) => void,
    overrideToken?: string,
    onError?: (message: string) => void
  ): () => void {
    const controller = new AbortController();
    let closed = false;

    void (async () => {
      try {
        let token = overrideToken ?? this.sessionToken;
        if (!token) {
          await this.handshake();
          token = this.sessionToken;
        }
        if (!token || closed) return;

        const res = await fetch('/api/remote/companion/events', {
          method: 'GET',
          headers: {
            Accept: 'text/event-stream',
            Authorization: `Bearer ${token}`,
          },
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          throw new Error(`Companion SSE stream error ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!closed) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const lines = frame.split('\n');
            for (const line of lines) {
              if (!line.startsWith('data:')) continue;
              const raw = line.slice(5).trim();
              if (!raw) continue;
              try {
                const parsed = JSON.parse(raw) as CompanionSseEvent;
                onEvent(parsed);
              } catch {
                // Ignore malformed keepalive chunks
              }
            }
          }
        }
      } catch (err) {
        if (!closed && err instanceof Error && err.name !== 'AbortError') {
          onError?.(err.message);
        }
      }
    })();

    return () => {
      closed = true;
      controller.abort();
    };
  }

  // Phase 12: Profiler, Security Audit, Backup Snapshot & Release Readiness
  public getProfilerSnapshot(): Promise<ProfilerSnapshot> {
    return this.authedFetch<ProfilerSnapshot>('/api/system/profiler');
  }

  public runFullSecurityAudit(): Promise<SecurityAuditReport> {
    return this.authedFetch<SecurityAuditReport>('/api/security/audit', {
      method: 'POST',
    });
  }

  public createStateBackup(): Promise<{
    backupFile: string;
    bytes: number;
    sha256: string;
    createdAt: string;
  }> {
    return this.authedFetch('/api/system/backup', {
      method: 'POST',
    });
  }

  public getReleaseReadiness(): Promise<ReleaseReadinessChecklist> {
    return this.authedFetch<ReleaseReadinessChecklist>('/api/release/readiness');
  }

  public getGlobalControls(): Promise<GlobalControlSettings> {
    return this.authedFetch<GlobalControlSettings>('/api/system/global-controls');
  }

  public updateGlobalControls(
    input: Partial<GlobalControlSettings>
  ): Promise<GlobalControlSettings> {
    return this.authedFetch<GlobalControlSettings>('/api/system/global-controls', {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  }

  public getBackgroundServices(): Promise<BackgroundServiceSnapshot> {
    return this.authedFetch<BackgroundServiceSnapshot>('/api/system/background-services');
  }

  public setLifecyclePhase(
    phase: 'FOREGROUND' | 'BACKGROUND_TRAY'
  ): Promise<BackgroundServiceSnapshot> {
    return this.authedFetch<BackgroundServiceSnapshot>('/api/system/lifecycle', {
      method: 'POST',
      body: JSON.stringify({ phase }),
    });
  }

  public shutdownHost(reason?: string): Promise<{
    shutdown: boolean;
    lifecyclePhase: string;
    cameraActive: boolean;
    micActive: boolean;
    inputsReleased: boolean;
    revokedRemoteSessions: number;
    cancelledTerminalJobs: number;
    cancelledWorkflowRuns: number;
    calibrationSaved: boolean;
  }> {
    return this.authedFetch('/api/system/shutdown', {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }

  public getActiveWindowContext(): Promise<ActiveWindowContext> {
    return this.authedFetch<ActiveWindowContext>('/api/desktop/active-context');
  }

  public routeCommand(input: UnifiedCommandRequest): Promise<UnifiedCommandResult> {
    return this.authedFetch<UnifiedCommandResult>('/api/command/route', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  public reportVoiceDeviceEvent(evt: VoiceDeviceEvent): Promise<BackgroundServiceSnapshot> {
    return this.authedFetch<BackgroundServiceSnapshot>('/api/voice/device-event', {
      method: 'POST',
      body: JSON.stringify(evt),
    });
  }

  public respondToVoiceCommandWithOrigin(input: {
    text: string;
    mode?: 'WAKE_WORD' | 'PUSH_TO_TALK';
    speakAudio?: boolean;
    audioOrigin?: AudioOrigin;
    backgroundContext?: boolean;
  }): Promise<VoiceTurnResponse> {
    return this.authedFetch<VoiceTurnResponse>('/api/voice/respond', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }
}

export const ipcClient = new JarvisIpcClient();
