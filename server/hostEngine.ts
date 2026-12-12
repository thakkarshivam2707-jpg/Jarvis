import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import {
  type ActiveWindowContext,
  ActiveWindowContextSchema,
  type AiChatMessage,
  type AiPlan,
  type AiPlanStep,
  AiPromptRequestSchema,
  type AllowedApp,
  type AllowedAppInput,
  AllowedAppInputSchema,
  type ApprovalRequest,
  type AuditLogEntry,
  type BackgroundServiceSnapshot,
  CameraLifecycleRequestSchema,
  canonicalIpcJson,
  type DataClassification,
  type CompanionAudioRoute,
  CompanionAudioRouteInputSchema,
  type CompanionPushAlert,
  type CompanionSseEvent,
  DEFAULT_COMPANION_AUDIO_ROUTE,
  DEFAULT_GESTURE_CONFIG,
  DEFAULT_GLOBAL_CONTROL_SETTINGS,
  DEFAULT_REMOTE_GATEWAY_CONFIG,
  DEFAULT_SETTINGS,
  DEFAULT_VISION_CALIBRATION,
  DEFAULT_VOICE_CONFIG,
  DesktopActionRequestSchema,
  type DesktopActionType,
  type DesktopSnapshot,
  type GestureEngineConfig,
  GestureEngineConfigSchema,
  type GestureProfile,
  type GestureProfileInput,
  GestureProfileInputSchema,
  type GlobalControlSettings,
  GlobalControlSettingsSchema,
  HandLandmarkSchema,
  type MemoryCategory,
  type MemoryItem,
  MemoryItemInputSchema,
  normalizeIpcValue,
  type PageId,
  type PairedRemoteDevice,
  type PermissionDecision,
  type PermissionPolicy,
  type PermissionPolicyInput,
  PermissionPolicyInputSchema,
  type ProactiveSuggestion,
  type ProfilerSnapshot,
  redactSecrets,
  type ReleaseReadinessChecklist,
  type RemoteCommandRequest,
  RemoteCommandRequestSchema,
  type RemoteGatewayConfig,
  RemoteGatewayConfigSchema,
  type RemoteGatewayStatus,
  type RemotePairCompleteInput,
  RemotePairCompleteSchema,
  type RemotePairingTicket,
  type RemotePostureCheck,
  type RemoteScope,
  RemoteScopeSchema,
  type RemoteSessionChallenge,
  RemoteSessionChallengeRequestSchema,
  type RemoteSessionOpenInput,
  RemoteSessionOpenSchema,
  type RemoteSessionRecord,
  ScreenAnalysisRequestSchema,
  type ScreenAnalysisResult,
  type ScreenCapabilityMatrix,
  type ScreenChartTableExtraction,
  type SecurityAuditCheck,
  type SecurityAuditReport,
  type SettingsMap,
  SettingsMapSchema,
  type SidecarHealth,
  type SystemStatus,
  type TerminalImplications,
  type TerminalJob,
  TerminalProposalInputSchema,
  type TerminalRunnerCapability,
  type TerminalShell,
  type ToolDefinition,
  type UiaElement,
  UnifiedCommandRequestSchema,
  type UnifiedCommandResult,
  type VisionCalibrationProfile,
  VisionCalibrationProfileSchema,
  type VoiceCapabilityMatrix,
  type VoiceConfig,
  VoiceConfigSchema,
  type VoiceDetectResult,
  VoiceDeviceEventSchema,
  VoiceMicStartSchema,
  type VoiceTranscribeResponse,
  type VoiceTurnResponse,
  type WorkflowDefinition,
  WorkflowDefinitionInputSchema,
  type WorkflowRun,
  type WorkflowStep,
} from '../packages/shared-contracts/src/index.ts';
import {
  buildBlockedUnifiedResult,
  resolveCanonicalCommand,
} from './commandRouter.ts';
import {
  analyzeScreenWithGeminiCloud,
  generateVoiceReplyWithGemini,
  isCloudVisionConfigured,
  mapToolNameToDesktopAction,
  parseStepArgsJson,
  planWithGeminiCloud,
  synthesizeVoiceSpeechWithGemini,
  transcribeVoiceAudioWithGemini,
  verifyToolExecutionResult,
} from './geminiBrain.ts';

interface PersistedHostState {
  settings: SettingsMap;
  policies: PermissionPolicy[];
  auditLogs: AuditLogEntry[];
  visionCalibration: VisionCalibrationProfile;
  gestureConfig: GestureEngineConfig;
  gestureProfiles: GestureProfile[];
  allowedApps: AllowedApp[];
  approvals: ApprovalRequest[];
  voiceConfig: VoiceConfig;
  aiPlans: AiPlan[];
  aiMessages: AiChatMessage[];
  terminalJobs: TerminalJob[];
  screenAnalyses: ScreenAnalysisResult[];
  memoryItems: MemoryItem[];
  workflows: WorkflowDefinition[];
  workflowRuns: WorkflowRun[];
  remoteConfig: RemoteGatewayConfig;
  remoteDevices: PairedRemoteDevice[];
  remoteSessions: RemoteSessionRecord[];
  companionAudioRoute: CompanionAudioRoute;
  companionAlerts: CompanionPushAlert[];
  globalControls: GlobalControlSettings;
}

interface PendingRpc {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

function canonicalJson(obj: Record<string, unknown>): string {
  return canonicalIpcJson(obj);
}

export function computeAuditEntryHash(
  seq: number,
  timestamp: string,
  actor: string,
  module: string,
  action: string,
  outcome: string,
  detailsRedactedJson: string,
  prevHash: string
): string {
  const material = `${seq}|${timestamp}|${actor}|${module}|${action}|${outcome}|${detailsRedactedJson}|${prevHash}`;
  return crypto.createHash('sha256').update(material, 'utf8').digest('hex');
}

export function verifyAuditChainRecords(records: AuditLogEntry[]): {
  valid: boolean;
  checkedRows: number;
  brokenAtSeq: number | null;
} {
  let expectedPrev = 'GENESIS';
  for (const rec of records) {
    if (rec.prevHash !== expectedPrev) {
      return { valid: false, checkedRows: records.length, brokenAtSeq: rec.seq };
    }
    const calc = computeAuditEntryHash(
      rec.seq,
      rec.timestamp,
      rec.actor,
      rec.module,
      rec.action,
      rec.outcome,
      JSON.stringify(rec.detailsRedacted),
      rec.prevHash
    );
    if (calc !== rec.entryHash) {
      return { valid: false, checkedRows: records.length, brokenAtSeq: rec.seq };
    }
    expectedPrev = rec.entryHash;
  }
  return { valid: true, checkedRows: records.length, brokenAtSeq: null };
}

function defaultPolicies(now: string): PermissionPolicy[] {
  return [
    {
      id: 'pol_terminal_exec',
      scope: 'terminal.exec',
      targetPattern: '*',
      decision: 'ASK',
      maxDataClass: 'CONFIDENTIAL',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'pol_ai_cloud',
      scope: 'ai.cloud.infer',
      targetPattern: 'gemini-api',
      decision: 'ASK',
      maxDataClass: 'PUBLIC',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'pol_vision_camera',
      scope: 'vision.camera.start',
      targetPattern: 'local-webcam',
      decision: 'ASK',
      maxDataClass: 'PERSONAL',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'pol_desktop_read',
      scope: 'desktop.window.inspect',
      targetPattern: 'active-window',
      decision: 'ALLOW',
      maxDataClass: 'PERSONAL',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function defaultGestureProfiles(now: string): GestureProfile[] {
  const base = [
    { id: 'gest_open_palm', name: 'Open Palm (Wake / Resume Control)', gestureKey: 'OPEN_PALM', gestureType: 'STATIC', actionId: 'toggle_gesture_control', confidenceThreshold: 0.68, debounceMs: 120, cooldownMs: 400, enabled: true, customVector: null },
    { id: 'gest_index_point', name: 'Index Finger (Air Mouse)', gestureKey: 'INDEX_POINT', gestureType: 'STATIC', actionId: 'mouse_move', confidenceThreshold: 0.68, debounceMs: 60, cooldownMs: 0, enabled: true, customVector: null },
    { id: 'gest_pinch', name: 'Thumb+Index Pinch (Click / Hold Drag)', gestureKey: 'PINCH', gestureType: 'STATIC', actionId: 'left_click', confidenceThreshold: 0.72, debounceMs: 100, cooldownMs: 280, enabled: true, customVector: null },
    { id: 'gest_middle_pinch', name: 'Thumb+Middle Pinch (Right Click)', gestureKey: 'MIDDLE_PINCH', gestureType: 'STATIC', actionId: 'right_click', confidenceThreshold: 0.72, debounceMs: 110, cooldownMs: 360, enabled: true, customVector: null },
    { id: 'gest_double_pinch', name: 'Double Pinch (Double Click)', gestureKey: 'DOUBLE_PINCH', gestureType: 'DYNAMIC', actionId: 'double_click', confidenceThreshold: 0.80, debounceMs: 60, cooldownMs: 450, enabled: true, customVector: null },
    { id: 'gest_two_finger', name: 'Two-Finger Move (Scroll)', gestureKey: 'TWO_FINGER_MOVE', gestureType: 'STATIC', actionId: 'scroll', confidenceThreshold: 0.70, debounceMs: 100, cooldownMs: 80, enabled: true, customVector: null },
    { id: 'gest_swipe_left', name: 'Swipe Left (Switch Window)', gestureKey: 'SWIPE_LEFT', gestureType: 'DYNAMIC', actionId: 'window_switch', confidenceThreshold: 0.72, debounceMs: 40, cooldownMs: 500, enabled: true, customVector: null },
    { id: 'gest_swipe_right', name: 'Swipe Right (Tab Nav)', gestureKey: 'SWIPE_RIGHT', gestureType: 'DYNAMIC', actionId: 'tab_nav', confidenceThreshold: 0.72, debounceMs: 40, cooldownMs: 500, enabled: true, customVector: null },
    { id: 'gest_closed_fist', name: 'Closed Fist (Safety Pause)', gestureKey: 'CLOSED_FIST', gestureType: 'STATIC', actionId: 'pause_gesture_control', confidenceThreshold: 0.75, debounceMs: 140, cooldownMs: 500, enabled: true, customVector: null },
    { id: 'gest_two_hand_zoom', name: 'Two-Hand Spread/Pinch (Zoom)', gestureKey: 'TWO_HAND_ZOOM', gestureType: 'DYNAMIC', actionId: 'zoom_resize', confidenceThreshold: 0.72, debounceMs: 60, cooldownMs: 250, enabled: true, customVector: null },
  ] as const;

  return base.map((item) => ({ ...item, updatedAt: now }));
}

function defaultAllowedApps(now: string): AllowedApp[] {
  const base: Array<Omit<AllowedApp, 'addedAt'>> = [
    { id: 'app_vscode', name: 'Visual Studio Code', executable: 'code.exe', category: 'editor', enabled: true },
    { id: 'app_notepad', name: 'Notepad', executable: 'notepad.exe', category: 'editor', enabled: true },
    { id: 'app_explorer', name: 'File Explorer', executable: 'explorer.exe', category: 'utility', enabled: true },
    { id: 'app_edge', name: 'Microsoft Edge', executable: 'msedge.exe', category: 'browser', enabled: true },
    { id: 'app_chrome', name: 'Google Chrome', executable: 'chrome.exe', category: 'browser', enabled: true },
    { id: 'app_firefox', name: 'Mozilla Firefox', executable: 'firefox.exe', category: 'browser', enabled: true },
    { id: 'app_brave', name: 'Brave Browser', executable: 'brave.exe', category: 'browser', enabled: true },
    { id: 'app_opera', name: 'Opera Browser', executable: 'opera.exe', category: 'browser', enabled: true },
    { id: 'app_terminal', name: 'Windows Terminal', executable: 'wt.exe', category: 'terminal', enabled: true },
    { id: 'app_calc', name: 'Calculator', executable: 'calc.exe', category: 'utility', enabled: true },
    { id: 'app_paint', name: 'Paint', executable: 'mspaint.exe', category: 'utility', enabled: true },
  ];
  return base.map((item) => ({ ...item, addedAt: now }));
}

function defaultMemoryItems(now: string): MemoryItem[] {
  return [
    {
      id: 'mem_default_editor',
      category: 'frequent_app',
      key: 'primary_code_editor',
      content: 'Visual Studio Code (code.exe) on secondary monitor mon_2',
      source: 'explicit_user',
      confidence: 1,
      dataClass: 'PERSONAL',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'mem_default_workflow',
      category: 'instruction',
      key: 'terminal_approval_reminder',
      content: 'Always keep Windows Terminal beside VS Code and require per-command confirmation before running scripts.',
      source: 'explicit_user',
      confidence: 1,
      dataClass: 'PERSONAL',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function defaultWorkflows(now: string): WorkflowDefinition[] {
  return [
    {
      id: 'wf_daily_dev_focus',
      name: 'Daily Dev Workspace Focus',
      description: 'Verify Visual Studio Code is active, inspect screen context locally, and verify window state.',
      enabled: true,
      paused: false,
      trigger: { type: 'MANUAL', target: '' },
      conditions: [
        { id: 'cond_estop', kind: 'EMERGENCY_STOP_CLEAR', value: '' },
        { id: 'cond_vscode', kind: 'APP_RUNNING', value: 'code.exe' },
      ],
      steps: [
        {
          id: 'step_verify_code',
          title: 'Verify VS Code window presence',
          type: 'VERIFY_WINDOW',
          params: { target: 'code.exe' },
          delayBeforeMs: 0,
          verification: { type: 'WINDOW_EXISTS', target: 'code.exe' },
        },
        {
          id: 'step_screen_local',
          title: 'Analyze active screen context locally',
          type: 'SCREEN_ANALYZE',
          params: { question: "Analyze what's happening on my screen." },
          delayBeforeMs: 50,
          verification: { type: 'SCREEN_NON_EMPTY', target: '' },
        },
      ],
      createdAt: now,
      updatedAt: now,
      lastRunAt: null,
    },
  ];
}

export class JarvisHostEngine {
  private readonly dataDir: string;
  private readonly dataFilePath: string;
  private readonly keyringFilePath: string;
  private ipcKeyId: string;
  private ipcSecret: Buffer;
  private sidecarWriteQueue: Promise<unknown> = Promise.resolve();
  private state: PersistedHostState;
  private sidecarProc: ChildProcessWithoutNullStreams | null = null;
  private sidecarSeq = 0;
  private pendingRpcs = new Map<string, PendingRpc>();
  private sidecarHealth: SidecarHealth = {
    status: 'UNREACHABLE',
    pid: null,
    authenticated: false,
    protocolVersion: '1.0',
    lastHandshakeAt: null,
    emergencyStopped: false,
    pythonVersion: null,
    hmacKeyId: null,
    hmacVerificationOk: false,
    lastHmacError: null,
    hmacFailureStage: null,
    hmacMismatchDetail: null,
    lastHmacVerifiedAt: null,
  };
  private emergencyStopActive = false;
  private emergencyStopReason: string | null = null;
  private cameraActive = false;
  private cameraDeviceLabel: string | null = null;
  private micActive = false;
  private pendingCloudScreens = new Map<
    string,
    {
      analysisId: string;
      imageBase64?: string;
      mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
      question: string;
      ocrText: string;
      activeWindowTitle: string | null;
      uiaLabels: string[];
    }
  >();
  private activeRunWaiters = new Map<string, () => void>();
  private sidecarBootPromise: Promise<void> | null = null;
  private readonly remoteHostKeyPair = crypto.generateKeyPairSync('ed25519');
  private readonly remoteHostPublicKeyPem: string;
  private readonly remoteHostKeyFingerprint: string;
  private remoteTunnelConnectedSince: string | null = null;
  private remotePairingTickets = new Map<string, RemotePairingTicket>();
  private remoteChallenges = new Map<string, RemoteSessionChallenge>();
  private usedRemoteNonces = new Set<string>();
  private lastRemoteAuditChecks: RemotePostureCheck[] = [];
  private companionSubscribers = new Set<(event: CompanionSseEvent) => void>();
  private lastSecurityAuditReport: SecurityAuditReport | null = null;
  private lastBackupFilename: string | null = null;
  private pendingBrowserSearch: {
    id: string;
    query: string;
    requestedBrowser: string;
    fallbackUrl: string;
    createdAtMs: number;
  } | null = null;
  private lifecyclePhase: 'FOREGROUND' | 'BACKGROUND_TRAY' | 'SHUTTING_DOWN' | 'STOPPED' = 'FOREGROUND';
  private voiceRecoveryState: {
    recoveryStatus: 'IDLE' | 'READY' | 'DISCONNECTED' | 'RECOVERING' | 'FALLBACK_ACTIVE' | 'BLOCKED';
    bluetoothDeviceActive: boolean;
    reconnectCount: number;
    lastDisconnectReason: string | null;
    lastRecoveredAt: string | null;
    blockedMediaAudioCount: number;
  } = {
    recoveryStatus: 'IDLE',
    bluetoothDeviceActive: false,
    reconnectCount: 0,
    lastDisconnectReason: null,
    lastRecoveredAt: null,
    blockedMediaAudioCount: 0,
  };
  private totalRoutedCommands = 0;
  private lastRouteDecision: BackgroundServiceSnapshot['router']['lastDecision'] = null;

  constructor(dataDir = path.resolve(process.cwd(), '.jarvis-data')) {
    let resolvedDir = dataDir;
    try {
      fs.mkdirSync(resolvedDir, { recursive: true });
      fs.accessSync(resolvedDir, fs.constants.W_OK);
    } catch {
      resolvedDir = path.join(os.tmpdir(), 'jarvis-data');
      fs.mkdirSync(resolvedDir, { recursive: true });
    }
    this.dataDir = path.resolve(resolvedDir);
    this.dataFilePath = path.join(this.dataDir, 'host-state.json');
    this.keyringFilePath = path.join(this.dataDir, 'ipc-keyring.json');
    const loadedKey = this.loadOrInitIpcKey();
    this.ipcKeyId = loadedKey.keyId;
    this.ipcSecret = loadedKey.secret;
    this.sidecarHealth.hmacKeyId = this.ipcKeyId;
    this.remoteHostPublicKeyPem = this.remoteHostKeyPair.publicKey
      .export({ type: 'spki', format: 'pem' })
      .toString();
    this.remoteHostKeyFingerprint = crypto
      .createHash('sha256')
      .update(this.remoteHostKeyPair.publicKey.export({ type: 'spki', format: 'der' }))
      .digest('hex')
      .slice(0, 24);
    this.state = this.loadOrInitState();
    this.lastRemoteAuditChecks = this.computeLocalRemotePosture();
  }

  private loadOrInitIpcKey(): { keyId: string; secret: Buffer } {
    if (fs.existsSync(this.keyringFilePath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.keyringFilePath, 'utf8')) as {
          keyId?: string;
          secretHex?: string;
        };
        if (
          typeof raw.keyId === 'string' &&
          typeof raw.secretHex === 'string' &&
          /^[0-9a-f]{64}$/i.test(raw.secretHex)
        ) {
          return { keyId: raw.keyId, secret: Buffer.from(raw.secretHex, 'hex') };
        }
      } catch {
        // Re-generate below if unreadable
      }
    }
    const keyId = `ipc_k_${crypto.randomBytes(4).toString('hex')}`;
    const secret = crypto.randomBytes(32);
    this.persistIpcKey(keyId, secret, null);
    return { keyId, secret };
  }

  private persistIpcKey(keyId: string, secret: Buffer, previousKeyId: string | null): void {
    const tmp = `${this.keyringFilePath}.tmp`;
    const body = JSON.stringify(
      {
        keyId,
        secretHex: secret.toString('hex'),
        previousKeyId,
        updatedAt: new Date().toISOString(),
      },
      null,
      2
    );
    fs.writeFileSync(tmp, body, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.keyringFilePath);
    try {
      fs.chmodSync(this.keyringFilePath, 0o600);
    } catch {
      // Ignore chmod limits on Windows filesystems
    }
  }

  public async rotateIpcKey(): Promise<{ keyId: string; rotatedAt: string; authenticated: boolean }> {
    const prevKeyId = this.ipcKeyId;
    const nextKeyId = `ipc_k_${crypto.randomBytes(4).toString('hex')}`;
    const nextSecret = crypto.randomBytes(32);
    const rotatedAt = new Date().toISOString();
    this.persistIpcKey(nextKeyId, nextSecret, prevKeyId);
    this.ipcKeyId = nextKeyId;
    this.ipcSecret = nextSecret;
    this.sidecarSeq = 0;
    this.sidecarHealth = {
      ...this.sidecarHealth,
      hmacKeyId: nextKeyId,
      hmacVerificationOk: false,
      lastHmacError: null,
      hmacFailureStage: null,
      hmacMismatchDetail: null,
    };

    if (this.sidecarProc) {
      this.stopSidecar();
      await this.startSidecar();
    }

    this.appendAudit(
      'user:ui',
      'ipc',
      'ipc.key_rotated',
      nextKeyId,
      'SECRET',
      'SUCCESS',
      { previousKeyId: prevKeyId, rotatedAt }
    );

    return {
      keyId: this.ipcKeyId,
      rotatedAt,
      authenticated: this.sidecarHealth.authenticated,
    };
  }

  private loadOrInitState(): PersistedHostState {
    const now = new Date().toISOString();
    if (fs.existsSync(this.dataFilePath)) {
      try {
        const raw = fs.readFileSync(this.dataFilePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<PersistedHostState>;
        return {
          settings: SettingsMapSchema.parse(parsed.settings),
          policies: parsed.policies ?? [],
          auditLogs: parsed.auditLogs ?? [],
          visionCalibration: parsed.visionCalibration
            ? VisionCalibrationProfileSchema.parse(parsed.visionCalibration)
            : DEFAULT_VISION_CALIBRATION,
          gestureConfig: parsed.gestureConfig
            ? GestureEngineConfigSchema.parse(parsed.gestureConfig)
            : DEFAULT_GESTURE_CONFIG,
          gestureProfiles: (() => {
            const loaded = parsed.gestureProfiles ?? [];
            const defaults = defaultGestureProfiles(now);
            const seen = new Set(loaded.map((g) => g.gestureKey));
            return [...loaded, ...defaults.filter((d) => !seen.has(d.gestureKey))];
          })(),
          allowedApps: (() => {
            const loaded = parsed.allowedApps ?? [];
            const defaults = defaultAllowedApps(now);
            const seen = new Set(loaded.map((a) => a.executable.toLowerCase()));
            return [...loaded, ...defaults.filter((d) => !seen.has(d.executable.toLowerCase()))];
          })(),
          approvals: parsed.approvals ?? [],
          voiceConfig: parsed.voiceConfig
            ? VoiceConfigSchema.parse(parsed.voiceConfig)
            : DEFAULT_VOICE_CONFIG,
          aiPlans: parsed.aiPlans ?? [],
          aiMessages: parsed.aiMessages ?? [],
          terminalJobs: parsed.terminalJobs ?? [],
          screenAnalyses: parsed.screenAnalyses ?? [],
          memoryItems: parsed.memoryItems ?? [],
          workflows: parsed.workflows ?? defaultWorkflows(now),
          workflowRuns: parsed.workflowRuns ?? [],
          remoteConfig: parsed.remoteConfig
            ? { ...RemoteGatewayConfigSchema.parse(parsed.remoteConfig), enabled: false }
            : DEFAULT_REMOTE_GATEWAY_CONFIG,
          remoteDevices: parsed.remoteDevices ?? [],
          remoteSessions: parsed.remoteSessions ?? [],
          companionAudioRoute: parsed.companionAudioRoute ?? DEFAULT_COMPANION_AUDIO_ROUTE,
          companionAlerts: parsed.companionAlerts ?? [],
          globalControls: parsed.globalControls
            ? GlobalControlSettingsSchema.parse(parsed.globalControls)
            : { ...DEFAULT_GLOBAL_CONTROL_SETTINGS },
        };
      } catch {
        // Fall through to clean initialization if state file is corrupted
      }
    }
    const initial: PersistedHostState = {
      settings: DEFAULT_SETTINGS,
      policies: defaultPolicies(now),
      auditLogs: [],
      visionCalibration: DEFAULT_VISION_CALIBRATION,
      gestureConfig: DEFAULT_GESTURE_CONFIG,
      gestureProfiles: defaultGestureProfiles(now),
      allowedApps: defaultAllowedApps(now),
      approvals: [],
      voiceConfig: DEFAULT_VOICE_CONFIG,
      aiPlans: [],
      aiMessages: [],
      terminalJobs: [],
      screenAnalyses: [],
      memoryItems: defaultMemoryItems(now),
      workflows: defaultWorkflows(now),
      workflowRuns: [],
      remoteConfig: DEFAULT_REMOTE_GATEWAY_CONFIG,
      remoteDevices: [],
      remoteSessions: [],
      companionAudioRoute: DEFAULT_COMPANION_AUDIO_ROUTE,
      companionAlerts: [],
      globalControls: { ...DEFAULT_GLOBAL_CONTROL_SETTINGS },
    };
    this.state = initial;
    this.appendAudit(
      'host',
      'security',
      'host.initialized',
      'jarvis-host',
      'PERSONAL',
      'SUCCESS',
      { phase: 1, vaultMode: 'dpapi-bridge' }
    );
    return this.state;
  }

  private persistState(): void {
    const tmpPath = `${this.dataFilePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.dataFilePath);
  }

  public appendAudit(
    actor: string,
    module: string,
    action: string,
    target: string | null,
    dataClass: DataClassification,
    outcome: 'SUCCESS' | 'DENIED' | 'FAILED' | 'CANCELLED',
    details: Record<string, unknown>
  ): AuditLogEntry {
    const rawJson = JSON.stringify(details);
    const { sanitized, redactedCount } = redactSecrets(rawJson);
    let parsedDetails: Record<string, unknown>;
    try {
      parsedDetails = JSON.parse(sanitized) as Record<string, unknown>;
    } catch {
      parsedDetails = { message: sanitized };
    }
    if (redactedCount > 0) {
      parsedDetails._dlpRedactedCount = redactedCount;
    }

    const seq = (this.state.auditLogs.at(-1)?.seq ?? 0) + 1;
    const prevHash = this.state.auditLogs.at(-1)?.entryHash ?? 'GENESIS';
    const timestamp = new Date().toISOString();
    const detailsRedactedJson = JSON.stringify(parsedDetails);
    const entryHash = computeAuditEntryHash(
      seq,
      timestamp,
      actor,
      module,
      action,
      outcome,
      detailsRedactedJson,
      prevHash
    );

    const entry: AuditLogEntry = {
      seq,
      id: `aud_${crypto.randomUUID()}`,
      timestamp,
      actor,
      module,
      action,
      target,
      dataClass,
      outcome,
      detailsRedacted: parsedDetails,
      prevHash,
      entryHash,
    };

    this.state.auditLogs.push(entry);
    this.persistState();
    return entry;
  }

  private rejectPendingRpcs(reason: string): void {
    for (const [id, pending] of this.pendingRpcs.entries()) {
      clearTimeout(pending.timer);
      this.pendingRpcs.delete(id);
      pending.reject(new Error(reason));
    }
  }

  private async launchSidecarBinary(
    pythonBin: string,
    sidecarCwd: string
  ): Promise<'READY' | 'ENOENT' | 'FAILED'> {
    let spawnErrorCode: string | null = null;
    const proc = spawn(pythonBin, ['-m', 'jarvis_core.main'], {
      cwd: sidecarCwd,
      env: {
        ...process.env,
        JARVIS_IPC_SECRET: this.ipcSecret.toString('hex'),
        PYTHONUNBUFFERED: '1',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.sidecarProc = proc;

    proc.on('error', (err: NodeJS.ErrnoException) => {
      spawnErrorCode = err.code ?? 'SPAWN_ERROR';
      if (this.sidecarProc === proc) {
        this.sidecarProc = null;
      }
      this.sidecarHealth = {
        ...this.sidecarHealth,
        status: 'UNREACHABLE',
        pid: null,
        authenticated: false,
      };
      this.rejectPendingRpcs(`ERR_SIDECAR_UNAVAILABLE: ${err.message}`);
    });

    proc.stdin.on('error', () => {
      // Prevent unhandled EPIPE if sidecar exits while writing
    });

    const rl = readline.createInterface({ input: proc.stdout });

    rl.on('line', (line) => {
      try {
        const msg = JSON.parse(line) as {
          id?: string;
          ok?: boolean;
          result?: Record<string, unknown>;
          error?: { code: string; message: string };
          hmac?: string;
        };
        if (!msg.id) return;
        const pending = this.pendingRpcs.get(msg.id);
        if (!pending) return;

        // Verify sidecar response HMAC
        const { hmac: tag, ...unsigned } = msg;
        const expected = crypto
          .createHmac('sha256', this.ipcSecret)
          .update(canonicalJson(unsigned))
          .digest('hex');

        if (
          typeof tag !== 'string' ||
          tag.length !== expected.length ||
          !crypto.timingSafeEqual(Buffer.from(tag, 'utf8'), Buffer.from(expected, 'utf8'))
        ) {
          const detail = `Response HMAC mismatch on id=${msg.id} (keyId=${this.ipcKeyId}, tagLen=${
            typeof tag === 'string' ? tag.length : 0
          }, expectedLen=${expected.length})`;
          this.sidecarHealth = {
            ...this.sidecarHealth,
            hmacVerificationOk: false,
            lastHmacError: detail,
            hmacFailureStage: 'RESPONSE_VERIFY',
            hmacMismatchDetail: detail,
          };
          clearTimeout(pending.timer);
          this.pendingRpcs.delete(msg.id);
          pending.reject(new Error(`ERR_AUTH_INVALID: [RESPONSE_VERIFY] ${detail}`));
          return;
        }

        clearTimeout(pending.timer);
        this.pendingRpcs.delete(msg.id);
        this.sidecarHealth = {
          ...this.sidecarHealth,
          hmacVerificationOk: true,
          lastHmacError: null,
          hmacFailureStage: null,
          hmacMismatchDetail: null,
          lastHmacVerifiedAt: new Date().toISOString(),
        };
        if (msg.ok && msg.result) {
          pending.resolve(msg.result);
        } else {
          const errMsg = msg.error?.message ?? 'Sidecar RPC error';
          if (msg.error?.code === 'ERR_AUTH_INVALID') {
            const stageMatch = /^\[([A-Z0-9_]+)\]\s*(.*)$/.exec(errMsg);
            const stage = stageMatch?.[1] ?? 'REQUEST_VERIFY';
            this.sidecarHealth = {
              ...this.sidecarHealth,
              hmacVerificationOk: false,
              lastHmacError: `${errMsg} (keyId=${this.ipcKeyId})`,
              hmacFailureStage: stage,
              hmacMismatchDetail: `${stageMatch?.[2] ?? errMsg} (keyId=${this.ipcKeyId})`,
            };
          }
          pending.reject(new Error(errMsg));
        }
      } catch {
        // Ignore non-JSON lines on stdout
      }
    });

    proc.on('exit', () => {
      if (this.sidecarProc === proc) {
        this.sidecarProc = null;
        this.sidecarHealth = {
          ...this.sidecarHealth,
          status: 'UNREACHABLE',
          pid: null,
          authenticated: false,
          hmacVerificationOk: false,
        };
        this.rejectPendingRpcs('ERR_SIDECAR_UNAVAILABLE: Sidecar exited.');
      }
    });

    try {
      const challenge = crypto.randomBytes(16).toString('hex');
      const hs = await this.callSidecar('core.handshake', { challenge });
      const expectedResp = crypto
        .createHmac('sha256', this.ipcSecret)
        .update(`handshake:${challenge}`)
        .digest('hex');

      if (hs.hmacResponse !== expectedResp) {
        this.sidecarHealth = {
          ...this.sidecarHealth,
          hmacVerificationOk: false,
          hmacFailureStage: 'HANDSHAKE_CHALLENGE',
          hmacMismatchDetail: `Sidecar handshake challenge response mismatch (keyId=${this.ipcKeyId})`,
          lastHmacError: 'Sidecar handshake challenge response failed',
        };
        throw new Error('ERR_AUTH_INVALID: [HANDSHAKE_CHALLENGE] Sidecar handshake challenge response failed');
      }

      const nowIso = new Date().toISOString();
      this.sidecarHealth = {
        status: this.emergencyStopActive ? 'STOPPED' : 'READY',
        pid: typeof hs.pid === 'number' ? hs.pid : proc.pid ?? null,
        authenticated: true,
        protocolVersion: '1.0',
        lastHandshakeAt: nowIso,
        emergencyStopped: this.emergencyStopActive,
        pythonVersion: typeof hs.pythonVersion === 'string' ? hs.pythonVersion : null,
        hmacKeyId: this.ipcKeyId,
        hmacVerificationOk: true,
        lastHmacError: null,
        hmacFailureStage: null,
        hmacMismatchDetail: null,
        lastHmacVerifiedAt: nowIso,
      };

      // Automatically load & sync persisted calibration & gesture settings on startup
      await this.callSidecar('gesture.configure', this.state.gestureConfig as unknown as Record<string, unknown>).catch(() => undefined);
      await this.callSidecar('vision.calibrate', {
        mirrored: this.state.visionCalibration.mirrored,
        maxHands: this.state.visionCalibration.maxHands,
        minDetectionConfidence: this.state.visionCalibration.minDetectionConfidence,
        minTrackingConfidence: this.state.visionCalibration.minTrackingConfidence,
        roiPadding: this.state.visionCalibration.roiPadding,
        neutralPalmSpan: this.state.visionCalibration.neutralPalmSpan,
        calibratedAt: this.state.visionCalibration.calibratedAt,
        calibrationSampleCount: this.state.visionCalibration.calibrationSampleCount,
        calibrationRejectedCount: this.state.visionCalibration.calibrationRejectedCount,
        calibrationVariance: this.state.visionCalibration.calibrationVariance,
        deviceId: this.state.visionCalibration.deviceId,
        deviceLabel: this.state.visionCalibration.deviceLabel,
        pointerSensitivity: this.state.visionCalibration.pointerSensitivity,
        targetMonitorId: this.state.visionCalibration.targetMonitorId,
        globalDesktopControl: this.state.visionCalibration.globalDesktopControl,
        stabilizationWindowFrames: this.state.visionCalibration.stabilizationWindowFrames,
      }).catch(() => undefined);

      this.appendAudit(
        'host',
        'ipc',
        'sidecar.handshake',
        `pid:${this.sidecarHealth.pid}`,
        'PERSONAL',
        'SUCCESS',
        { authenticated: true, hmacKeyId: this.ipcKeyId, pythonVersion: this.sidecarHealth.pythonVersion }
      );
      return 'READY';
    } catch (err) {
      if (this.sidecarProc === proc) {
        try {
          proc.kill('SIGTERM');
        } catch {
          // Ignore kill failures
        }
        this.sidecarProc = null;
      }
      if (spawnErrorCode === 'ENOENT') {
        return 'ENOENT';
      }
      this.sidecarHealth.status = 'DEGRADED';
      this.appendAudit(
        'host',
        'ipc',
        'sidecar.handshake',
        'python-sidecar',
        'PERSONAL',
        'FAILED',
        { reason: err instanceof Error ? err.message : 'Handshake error' }
      );
      return 'FAILED';
    }
  }

  public async startSidecar(): Promise<void> {
    if (this.sidecarProc) return;
    if (this.sidecarBootPromise) return this.sidecarBootPromise;

    this.sidecarBootPromise = (async () => {
      const cwdSidecar = path.resolve(process.cwd(), 'services/agent-core');
      const localSidecar = path.resolve(import.meta.dirname, '..', 'services/agent-core');
      const sidecarCwd = fs.existsSync(cwdSidecar) ? cwdSidecar : localSidecar;
      if (!fs.existsSync(sidecarCwd)) {
        this.sidecarHealth.status = 'UNREACHABLE';
        return;
      }

      const firstAttempt = await this.launchSidecarBinary('python3', sidecarCwd);
      if (firstAttempt === 'ENOENT') {
        const secondAttempt = await this.launchSidecarBinary('python', sidecarCwd);
        if (secondAttempt === 'ENOENT') {
          this.sidecarHealth.status = 'UNREACHABLE';
          this.appendAudit(
            'host',
            'ipc',
            'sidecar.unavailable',
            'python3',
            'PERSONAL',
            'FAILED',
            { reason: 'Python runtime binary not found in host container.' }
          );
        }
      }
    })();

    try {
      await this.sidecarBootPromise;
    } finally {
      this.sidecarBootPromise = null;
    }
  }

  public stopSidecar(): void {
    if (this.sidecarProc) {
      const oldProc = this.sidecarProc;
      this.sidecarProc = null;
      oldProc.kill('SIGTERM');
    }
    this.sidecarSeq = 0;
    this.sidecarWriteQueue = Promise.resolve();
    this.rejectPendingRpcs('ERR_SIDECAR_UNAVAILABLE: Sidecar stopped.');
  }

  public callSidecar(
    method: string,
    payload: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const run = (): Promise<Record<string, unknown>> => {
      if (!this.sidecarProc || !this.sidecarProc.stdin.writable) {
        return Promise.reject(new Error('ERR_SIDECAR_UNAVAILABLE'));
      }
      const id = crypto.randomUUID();
      this.sidecarSeq += 1;
      const seq = this.sidecarSeq;
      const normalizedPayload = normalizeIpcValue(payload) as Record<string, unknown>;
      const canonical = canonicalJson({ id, seq, method, payload: normalizedPayload });
      const tag = crypto.createHmac('sha256', this.ipcSecret).update(canonical).digest('hex');
      const frame = JSON.stringify({ id, seq, method, payload: normalizedPayload, hmac: tag });

      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pendingRpcs.delete(id);
          reject(new Error(`Sidecar RPC timeout for ${method}`));
        }, 4000);
        this.pendingRpcs.set(id, { resolve, reject, timer });
        this.sidecarProc?.stdin.write(`${frame}\n`);
      });
    };

    const next = this.sidecarWriteQueue.then(run, run);
    this.sidecarWriteQueue = next.catch(() => undefined);
    return next;
  }

  public async refreshSidecarHealth(): Promise<SidecarHealth> {
    if (this.sidecarBootPromise) {
      await this.sidecarBootPromise.catch(() => undefined);
    }
    if (!this.sidecarProc) {
      return this.sidecarHealth;
    }
    try {
      const res = await this.callSidecar('core.health', {});
      this.sidecarHealth = {
        ...this.sidecarHealth,
        status: res.emergencyStopped ? 'STOPPED' : 'READY',
        emergencyStopped: Boolean(res.emergencyStopped),
        pid: typeof res.pid === 'number' ? res.pid : this.sidecarHealth.pid,
      };
    } catch {
      this.sidecarHealth = {
        ...this.sidecarHealth,
        status: 'UNREACHABLE',
        authenticated: false,
      };
    }
    return this.sidecarHealth;
  }

  public async triggerEmergencyStop(
    source: 'ui' | 'hotkey' | 'tray' | 'remote',
    reason: string
  ): Promise<SystemStatus> {
    this.emergencyStopActive = true;
    this.emergencyStopReason = reason;
    this.state.globalControls = {
      ...this.state.globalControls,
      globalEmergencyStop: true,
    };
    this.cameraActive = false;
    this.cameraDeviceLabel = null;
    this.micActive = false;
    if (this.sidecarProc) {
      try {
        await this.callSidecar('core.emergency_stop', { reason });
        this.sidecarHealth.status = 'STOPPED';
        this.sidecarHealth.emergencyStopped = true;
      } catch {
        this.sidecarHealth.status = 'STOPPED';
      }
    }
    const haltedAt = new Date().toISOString();
    let cancelledJobs = 0;
    for (const job of this.state.terminalJobs) {
      if (job.status === 'RUNNING' || job.status === 'PENDING_APPROVAL') {
        job.status = 'CANCELLED';
        job.finishedAt = haltedAt;
        job.stderr = `${job.stderr}\n[EMERGENCY_STOP] Halted by operator.`.trim();
        cancelledJobs += 1;
      }
    }
    for (const scr of this.state.screenAnalyses) {
      if (scr.status === 'PENDING_CLOUD_CONSENT') {
        scr.status = 'DENIED';
        scr.answer = 'Cloud screen upload cancelled by Emergency Stop.';
      }
    }
    this.pendingCloudScreens.clear();
    let cancelledWorkflows = 0;
    for (const run of this.state.workflowRuns) {
      if (run.status === 'RUNNING' || run.status === 'PAUSED' || run.status === 'AWAITING_APPROVAL') {
        run.status = 'CANCELLED';
        run.finishedAt = haltedAt;
        for (const sl of run.stepLogs) {
          if (sl.status === 'PENDING' || sl.status === 'RUNNING' || sl.status === 'PAUSED' || sl.status === 'AWAITING_APPROVAL') {
            sl.status = 'CANCELLED';
            sl.finishedAt = haltedAt;
            sl.detail = 'Cancelled by Emergency Stop.';
          }
        }
        cancelledWorkflows += 1;
        this.wakeRunWaiter(run.id);
      }
    }
    this.state.remoteConfig = {
      ...this.state.remoteConfig,
      enabled: false,
    };
    this.remoteTunnelConnectedSince = null;
    this.remotePairingTickets.clear();
    this.remoteChallenges.clear();
    let revokedRemoteSessions = 0;
    for (const sess of this.state.remoteSessions) {
      if (sess.status === 'ACTIVE') {
        sess.status = 'REVOKED';
        sess.revokedAt = haltedAt;
        revokedRemoteSessions += 1;
      }
    }
    this.lastRemoteAuditChecks = this.computeLocalRemotePosture();
    for (const alert of this.state.companionAlerts) {
      if (alert.status === 'PENDING') {
        alert.status = 'DENIED';
      }
    }
    this.emitCompanionEvent('emergency.stop', {
      source,
      reason,
      revokedRemoteSessions,
    });
    if (
      cancelledJobs > 0 ||
      cancelledWorkflows > 0 ||
      this.state.screenAnalyses.length > 0 ||
      revokedRemoteSessions > 0 ||
      this.state.companionAlerts.length > 0
    ) {
      this.persistState();
    }
    this.appendAudit(
      source === 'remote' ? 'remote:device' : `user:${source}`,
      'security',
      'system.emergency_stop',
      'all-executors',
      'PERSONAL',
      'SUCCESS',
      {
        source,
        reason,
        cameraStopped: true,
        micStopped: true,
        cancelledTerminalJobs: cancelledJobs,
        cancelledWorkflowRuns: cancelledWorkflows,
        revokedRemoteSessions,
      }
    );
    return this.getStatus();
  }

  public async resetEmergencyStop(): Promise<SystemStatus> {
    this.emergencyStopActive = false;
    this.emergencyStopReason = null;
    this.state.globalControls = {
      ...this.state.globalControls,
      globalEmergencyStop: false,
    };
    if (this.sidecarProc) {
      try {
        await this.callSidecar('core.reset_emergency_stop', {});
        this.sidecarHealth.status = 'READY';
        this.sidecarHealth.emergencyStopped = false;
      } catch {
        this.sidecarHealth.status = 'DEGRADED';
      }
    }
    this.emitCompanionEvent('emergency.reset', { emergencyStopped: false });
    this.appendAudit(
      'user:ui',
      'security',
      'system.reset_emergency_stop',
      'all-executors',
      'PERSONAL',
      'SUCCESS',
      { reset: true }
    );
    return this.getStatus();
  }

  private expirePendingApprovals(): boolean {
    const nowMs = Date.now();
    let changed = false;
    for (const item of this.state.approvals) {
      if (item.status === 'PENDING' && nowMs > Date.parse(item.expiresAt)) {
        item.status = 'EXPIRED';
        item.decidedAt = new Date(nowMs).toISOString();
        const jobId = typeof item.payload.jobId === 'string' ? item.payload.jobId : null;
        if (jobId) {
          const job = this.state.terminalJobs.find((j) => j.id === jobId);
          if (job && job.status === 'PENDING_APPROVAL') {
            job.status = 'EXPIRED';
            job.finishedAt = item.decidedAt;
          }
        }
        const scrId = typeof item.payload.screenAnalysisId === 'string' ? item.payload.screenAnalysisId : null;
        if (scrId) {
          const scr = this.state.screenAnalyses.find((s) => s.id === scrId);
          if (scr && scr.status === 'PENDING_CLOUD_CONSENT') {
            scr.status = 'DENIED';
          }
          this.pendingCloudScreens.delete(item.id);
        }
        this.syncCompanionAlertStatus(item.id, 'EXPIRED');
        changed = true;
      }
    }
    if (changed) {
      this.persistState();
    }
    return changed;
  }

  public getStatus(): SystemStatus {
    this.expirePendingApprovals();
    const chain = verifyAuditChainRecords(this.state.auditLogs);
    const pendingCount = this.state.approvals.filter((a) => a.status === 'PENDING').length;
    return {
      phase: 12,
      runtimeEnvironment: 'web-host-bridge',
      cameraActive: this.cameraActive,
      cameraDeviceLabel: this.cameraDeviceLabel,
      micActive: this.micActive,
      aiActivity: this.emergencyStopActive ? 'PAUSED_EMERGENCY_STOP' : 'STANDBY',
      aiProviderMode: this.state.settings.cloudAiRequiresExplicitConsent
        ? 'CLOUD_CONSENT_REQUIRED'
        : 'LOCAL_ONLY',
      emergencyStopActive: this.emergencyStopActive,
      emergencyStopReason: this.emergencyStopReason,
      pendingApprovalsCount: pendingCount,
      sidecar: this.sidecarHealth,
      auditEntriesCount: this.state.auditLogs.length,
      auditChainValid: chain.valid,
    };
  }

  public async startCamera(input: unknown): Promise<SystemStatus> {
    if (this.emergencyStopActive) {
      this.appendAudit(
        'user:ui',
        'vision',
        'vision.start_camera',
        'local-webcam',
        'PERSONAL',
        'DENIED',
        { reason: 'ERR_EMERGENCY_STOP_ACTIVE' }
      );
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Emergency Stop must be reset before enabling camera.');
    }

    const req = CameraLifecycleRequestSchema.parse(input);
    const camPolicy = this.state.policies.find((p) => p.scope === 'vision.camera.start');
    if (camPolicy?.decision === 'DENY') {
      this.appendAudit(
        'user:ui',
        'vision',
        'vision.start_camera',
        req.deviceLabel,
        'PERSONAL',
        'DENIED',
        { reason: 'Denied by vision.camera.start policy' }
      );
      throw new Error('ERR_PERMISSION_DENIED: Camera activation is denied by security policy.');
    }

    if (this.sidecarProc) {
      await this.callSidecar('vision.start_camera', {
        deviceIndex: 0,
        deviceLabel: req.deviceLabel,
      });
    }

    this.cameraActive = true;
    this.cameraDeviceLabel = req.deviceLabel;
    this.appendAudit(
      'user:ui',
      'vision',
      'vision.start_camera',
      req.deviceLabel,
      'PERSONAL',
      'SUCCESS',
      { localOnlyProcessing: true, maxHands: req.maxHands }
    );
    return this.getStatus();
  }

  public async stopCamera(): Promise<SystemStatus> {
    const prevLabel = this.cameraDeviceLabel ?? 'local-webcam';
    if (this.sidecarProc) {
      try {
        await this.callSidecar('vision.stop_camera', {});
      } catch {
        // Ensure local flag still stops cleanly
      }
    }
    this.cameraActive = false;
    this.cameraDeviceLabel = null;
    this.appendAudit(
      'user:ui',
      'vision',
      'vision.stop_camera',
      prevLabel,
      'PERSONAL',
      'SUCCESS',
      { framesUploadedToCloud: 0 }
    );
    return this.getStatus();
  }

  public getVisionCalibration(): VisionCalibrationProfile {
    return this.state.visionCalibration;
  }

  public async updateVisionCalibration(input: unknown): Promise<VisionCalibrationProfile> {
    const raw = input as {
      calibration?: unknown;
      landmarks?: unknown;
      frames?: unknown;
      confidences?: unknown;
    };
    const nextProfile = VisionCalibrationProfileSchema.parse(raw.calibration ?? input);
    const hadSampleCapture =
      (Array.isArray(raw.frames) && raw.frames.length > 0) ||
      (Array.isArray(raw.landmarks) && raw.landmarks.length === 21);

    let calibrated: VisionCalibrationProfile = {
      ...nextProfile,
      calibratedAt: hadSampleCapture
        ? new Date().toISOString()
        : nextProfile.calibratedAt ?? this.state.visionCalibration.calibratedAt,
    };

    if (Array.isArray(raw.frames)) {
      if (raw.frames.length < 30) {
        throw new Error(
          `ERR_VALIDATION_FAILED: Insufficient calibration frames (${raw.frames.length}/30). Hold an open neutral palm steady facing the camera.`
        );
      }
      const validatedFrames = raw.frames.map((frame, fIdx) => {
        if (!Array.isArray(frame) || frame.length !== 21) {
          throw new Error(
            `ERR_VALIDATION_FAILED: Invalid landmark count at calibration sample ${fIdx + 1}. Keep your entire 21-landmark hand visible.`
          );
        }
        return frame.map((pt) => HandLandmarkSchema.parse(pt));
      });
      const validatedConfidences = Array.isArray(raw.confidences)
        ? raw.confidences.map((c) => Number(c))
        : undefined;

      if (this.sidecarProc) {
        const res = await this.callSidecar('vision.calibrate', {
          frames: validatedFrames,
          confidences: validatedConfidences,
          mirrored: calibrated.mirrored,
          maxHands: calibrated.maxHands,
          minDetectionConfidence: calibrated.minDetectionConfidence,
          minTrackingConfidence: calibrated.minTrackingConfidence,
          roiPadding: calibrated.roiPadding,
          deviceId: calibrated.deviceId,
          deviceLabel: calibrated.deviceLabel,
          pointerSensitivity: calibrated.pointerSensitivity,
          targetMonitorId: calibrated.targetMonitorId,
          globalDesktopControl: calibrated.globalDesktopControl,
          stabilizationWindowFrames: calibrated.stabilizationWindowFrames,
        });
        calibrated = VisionCalibrationProfileSchema.parse(res);
      } else {
        const sortedSpans = validatedFrames
          .map((pts) => Math.hypot(pts[9]!.x - pts[0]!.x, pts[9]!.y - pts[0]!.y))
          .sort((a, b) => a - b);
        const mid = Math.floor(sortedSpans.length / 2);
        const medianSpan =
          sortedSpans.length % 2 === 1
            ? sortedSpans[mid]!
            : (sortedSpans[mid - 1]! + sortedSpans[mid]!) / 2;
        calibrated.neutralPalmSpan = Number(Math.max(0.02, Math.min(0.8, medianSpan)).toFixed(4));
        calibrated.calibrationSampleCount = validatedFrames.length;
        calibrated.calibrationRejectedCount = 0;
        calibrated.calibratedAt = new Date().toISOString();
      }
    } else if (Array.isArray(raw.landmarks) && raw.landmarks.length === 21) {
      const validatedLandmarks = raw.landmarks.map((pt) => HandLandmarkSchema.parse(pt));
      if (this.sidecarProc) {
        const res = await this.callSidecar('vision.calibrate', {
          landmarks: validatedLandmarks,
          mirrored: calibrated.mirrored,
          maxHands: calibrated.maxHands,
          minDetectionConfidence: calibrated.minDetectionConfidence,
          minTrackingConfidence: calibrated.minTrackingConfidence,
          roiPadding: calibrated.roiPadding,
          deviceId: calibrated.deviceId,
          deviceLabel: calibrated.deviceLabel,
          pointerSensitivity: calibrated.pointerSensitivity,
          targetMonitorId: calibrated.targetMonitorId,
          globalDesktopControl: calibrated.globalDesktopControl,
          stabilizationWindowFrames: calibrated.stabilizationWindowFrames,
        });
        calibrated = VisionCalibrationProfileSchema.parse(res);
      }
    } else if (this.sidecarProc) {
      const res = await this.callSidecar('vision.calibrate', {
        mirrored: calibrated.mirrored,
        maxHands: calibrated.maxHands,
        minDetectionConfidence: calibrated.minDetectionConfidence,
        minTrackingConfidence: calibrated.minTrackingConfidence,
        roiPadding: calibrated.roiPadding,
        neutralPalmSpan: calibrated.neutralPalmSpan,
        calibratedAt: calibrated.calibratedAt,
        calibrationSampleCount: calibrated.calibrationSampleCount,
        calibrationRejectedCount: calibrated.calibrationRejectedCount,
        calibrationVariance: calibrated.calibrationVariance,
        deviceId: calibrated.deviceId,
        deviceLabel: calibrated.deviceLabel,
        pointerSensitivity: calibrated.pointerSensitivity,
        targetMonitorId: calibrated.targetMonitorId,
        globalDesktopControl: calibrated.globalDesktopControl,
        stabilizationWindowFrames: calibrated.stabilizationWindowFrames,
      });
      calibrated = VisionCalibrationProfileSchema.parse(res);
    }

    this.state.visionCalibration = calibrated;
    this.persistState();
    this.appendAudit(
      'user:ui',
      'vision',
      'vision.calibrate',
      calibrated.deviceLabel || 'calibration-profile',
      'PERSONAL',
      'SUCCESS',
      {
        deviceId: calibrated.deviceId,
        maxHands: calibrated.maxHands,
        minDetectionConfidence: calibrated.minDetectionConfidence,
        neutralPalmSpan: calibrated.neutralPalmSpan,
        sampleCount: calibrated.calibrationSampleCount,
        rejectedCount: calibrated.calibrationRejectedCount,
        globalDesktopControl: calibrated.globalDesktopControl,
      }
    );
    return this.state.visionCalibration;
  }

  public getGestureConfig(): GestureEngineConfig {
    return this.state.gestureConfig;
  }

  public async updateGestureConfig(input: unknown): Promise<GestureEngineConfig> {
    const parsed = GestureEngineConfigSchema.parse(input);
    this.state.gestureConfig = parsed;
    this.persistState();
    if (this.sidecarProc) {
      await this.callSidecar('gesture.configure', parsed);
    }
    this.appendAudit(
      'user:ui',
      'gesture',
      'gesture.config_updated',
      'gesture-engine',
      'PERSONAL',
      'SUCCESS',
      {
        enabled: parsed.enabled,
        emergencyPaused: parsed.emergencyPaused,
        confidenceThreshold: parsed.confidenceThreshold,
        debounceMs: parsed.debounceMs,
      }
    );
    return this.state.gestureConfig;
  }

  public listGestureProfiles(): GestureProfile[] {
    return this.state.gestureProfiles;
  }

  public addGestureProfile(input: unknown): GestureProfile {
    const parsed: GestureProfileInput = GestureProfileInputSchema.parse(input);
    const profile: GestureProfile = {
      ...parsed,
      id: `gest_${crypto.randomUUID().slice(0, 8)}`,
      updatedAt: new Date().toISOString(),
    };
    this.state.gestureProfiles.unshift(profile);
    this.persistState();
    this.appendAudit(
      'user:ui',
      'gesture',
      'gesture.profile_created',
      profile.gestureKey,
      'PERSONAL',
      'SUCCESS',
      { actionId: profile.actionId, gestureType: profile.gestureType }
    );
    return profile;
  }

  public updateGestureProfile(id: string, input: unknown): GestureProfile | null {
    const idx = this.state.gestureProfiles.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    const parsed = GestureProfileInputSchema.parse(input);
    const updated: GestureProfile = {
      ...parsed,
      id,
      updatedAt: new Date().toISOString(),
    };
    this.state.gestureProfiles[idx] = updated;
    this.persistState();
    this.appendAudit(
      'user:ui',
      'gesture',
      'gesture.profile_updated',
      updated.gestureKey,
      'PERSONAL',
      'SUCCESS',
      { enabled: updated.enabled, actionId: updated.actionId }
    );
    return updated;
  }

  public deleteGestureProfile(id: string): boolean {
    const target = this.state.gestureProfiles.find((p) => p.id === id);
    if (!target) return false;
    this.state.gestureProfiles = this.state.gestureProfiles.filter((p) => p.id !== id);
    this.persistState();
    this.appendAudit(
      'user:ui',
      'gesture',
      'gesture.profile_deleted',
      target.gestureKey,
      'PERSONAL',
      'SUCCESS',
      { id }
    );
    return true;
  }

  public async evaluateGestureFrame(
    hands: Array<Array<{ x: number; y: number; z: number }>>,
    timestampMs: number,
    trackingConfidence?: number
  ): Promise<Record<string, unknown>> {
    const customTemplates = this.state.gestureProfiles.filter(
      (p) => p.gestureType === 'CUSTOM' && p.enabled && p.customVector
    );
    const actionOverrides: Record<string, string> = {};
    for (const prof of this.state.gestureProfiles) {
      if (prof.enabled) {
        actionOverrides[prof.gestureKey] = prof.actionId;
      }
    }
    return this.callSidecar('gesture.evaluate', {
      hands,
      timestampMs,
      trackingConfidence: trackingConfidence ?? (hands.length > 0 ? 1.0 : 0.0),
      customTemplates,
      actionOverrides,
    });
  }

  public getSettings(): SettingsMap {
    return this.state.settings;
  }

  public updateSettings(input: unknown): SettingsMap {
    const parsed = SettingsMapSchema.parse(input);
    this.state.settings = parsed;
    this.persistState();
    this.appendAudit(
      'user:ui',
      'settings',
      'settings.updated',
      'host-settings',
      'PERSONAL',
      'SUCCESS',
      {
        localAiDefault: parsed.localAiDefault,
        cloudAiRequiresExplicitConsent: parsed.cloudAiRequiresExplicitConsent,
        cameraAutoStartBlocked: parsed.cameraAutoStartBlocked,
      }
    );
    return this.state.settings;
  }

  public listPolicies(): PermissionPolicy[] {
    return this.state.policies;
  }

  public addPolicy(input: unknown): PermissionPolicy {
    const parsed: PermissionPolicyInput = PermissionPolicyInputSchema.parse(input);
    const now = new Date().toISOString();
    const policy: PermissionPolicy = {
      ...parsed,
      id: `pol_${crypto.randomUUID().slice(0, 8)}`,
      createdAt: now,
      updatedAt: now,
    };
    this.state.policies.unshift(policy);
    this.persistState();
    this.appendAudit(
      'user:ui',
      'permissions',
      'policy.created',
      policy.scope,
      'PERSONAL',
      'SUCCESS',
      { decision: policy.decision, targetPattern: policy.targetPattern, maxDataClass: policy.maxDataClass }
    );
    return policy;
  }

  public deletePolicy(id: string): boolean {
    const target = this.state.policies.find((p) => p.id === id);
    if (!target) return false;
    this.state.policies = this.state.policies.filter((p) => p.id !== id);
    this.persistState();
    this.appendAudit(
      'user:ui',
      'permissions',
      'policy.deleted',
      target.scope,
      'PERSONAL',
      'SUCCESS',
      { policyId: id }
    );
    return true;
  }

  public queryAudit(filter?: { module?: string; outcome?: string }): AuditLogEntry[] {
    return [...this.state.auditLogs]
      .reverse()
      .filter((entry) => {
        if (filter?.module && filter.module !== 'all' && entry.module !== filter.module) {
          return false;
        }
        if (filter?.outcome && filter.outcome !== 'all' && entry.outcome !== filter.outcome) {
          return false;
        }
        return true;
      });
  }

  public verifyAuditChain() {
    const result = verifyAuditChainRecords(this.state.auditLogs);
    this.appendAudit(
      'user:ui',
      'security',
      'audit.verify_chain',
      'audit_logs',
      'PERSONAL',
      result.valid ? 'SUCCESS' : 'FAILED',
      result
    );
    return result;
  }

  private resolveDesktopScope(action: DesktopActionType): {
    scope: string;
    defaultDecision: PermissionDecision;
    dataClass: DataClassification;
    rationale: string;
  } {
    if (action === 'keyboard.type') {
      return {
        scope: 'desktop.keyboard.type',
        defaultDecision: 'ASK',
        dataClass: 'CONFIDENTIAL',
        rationale: 'Automated text typing into active window requires operator confirmation.',
      };
    }
    if (action === 'clipboard.read') {
      return {
        scope: 'desktop.clipboard.read',
        defaultDecision: 'ASK',
        dataClass: 'CONFIDENTIAL',
        rationale: 'Reading desktop clipboard contents requires operator confirmation.',
      };
    }
    if (action === 'clipboard.write') {
      return {
        scope: 'desktop.clipboard.write',
        defaultDecision: 'ALLOW',
        dataClass: 'PERSONAL',
        rationale: 'Clipboard write checked via DLP secret scanner.',
      };
    }
    if (action === 'app.launch') {
      return {
        scope: 'desktop.app.launch',
        defaultDecision: 'ALLOW',
        dataClass: 'PERSONAL',
        rationale: 'Allowlisted application launch.',
      };
    }
    if (action === 'keyboard.hotkey') {
      return {
        scope: 'desktop.keyboard.hotkey',
        defaultDecision: 'ALLOW',
        dataClass: 'PERSONAL',
        rationale: 'Keyboard shortcut dispatch.',
      };
    }
    return {
      scope: 'desktop.control',
      defaultDecision: 'ALLOW',
      dataClass: 'PERSONAL',
      rationale: 'Desktop pointer, window, or UIA action.',
    };
  }

  private evaluateDesktopPolicy(
    action: DesktopActionType,
    scope: string,
    target: string,
    defaultDecision: PermissionDecision
  ): PermissionDecision {
    const matching = this.state.policies.filter((p) => {
      const scopeMatch =
        p.scope === scope ||
        p.scope === `desktop.${action}` ||
        p.scope === action ||
        p.scope === 'desktop.*' ||
        (p.scope.endsWith('.*') && scope.startsWith(p.scope.slice(0, -1)));
      if (!scopeMatch) return false;
      return p.targetPattern === '*' || p.targetPattern.toLowerCase() === target.toLowerCase();
    });

    if (matching.some((p) => p.decision === 'DENY')) return 'DENY';
    if (matching.some((p) => p.decision === 'ASK')) return 'ASK';
    if (matching.some((p) => p.decision === 'ALLOW')) return 'ALLOW';
    return defaultDecision;
  }

  public async getDesktopState(): Promise<DesktopSnapshot> {
    const res = await this.callSidecar('desktop.status', {});
    return res as unknown as DesktopSnapshot;
  }

  public listAllowedApps(): AllowedApp[] {
    return this.state.allowedApps;
  }

  public addAllowedApp(input: unknown): AllowedApp {
    const parsed: AllowedAppInput = AllowedAppInputSchema.parse(input);
    const duplicate = this.state.allowedApps.find(
      (a) => a.executable.toLowerCase() === parsed.executable.toLowerCase()
    );
    if (duplicate) {
      throw new Error(`ERR_VALIDATION_FAILED: Executable '${parsed.executable}' is already in the allowlist.`);
    }
    const app: AllowedApp = {
      ...parsed,
      id: `app_${crypto.randomUUID().slice(0, 8)}`,
      addedAt: new Date().toISOString(),
    };
    this.state.allowedApps.unshift(app);
    this.persistState();
    this.appendAudit(
      'user:ui',
      'desktop',
      'desktop.allowlist_added',
      app.executable,
      'PERSONAL',
      'SUCCESS',
      { name: app.name, category: app.category }
    );
    return app;
  }

  public deleteAllowedApp(id: string): boolean {
    const target = this.state.allowedApps.find((a) => a.id === id);
    if (!target) return false;
    this.state.allowedApps = this.state.allowedApps.filter((a) => a.id !== id);
    this.persistState();
    this.appendAudit(
      'user:ui',
      'desktop',
      'desktop.allowlist_removed',
      target.executable,
      'PERSONAL',
      'SUCCESS',
      { id }
    );
    return true;
  }

  public listApprovals(): ApprovalRequest[] {
    this.expirePendingApprovals();
    return this.state.approvals;
  }

  public async executeDesktopAction(input: unknown): Promise<{
    status: 'EXECUTED' | 'PENDING_APPROVAL';
    approval: ApprovalRequest | null;
    snapshot: DesktopSnapshot | null;
  }> {
    const req = DesktopActionRequestSchema.parse(input);
    const target = String(
      req.params.executable ??
        req.params.hwnd ??
        req.params.elementId ??
        req.params.monitorId ??
        req.action
    );

    if (this.emergencyStopActive) {
      this.appendAudit(
        `user:${req.source}`,
        'desktop',
        req.action,
        target,
        'PERSONAL',
        'DENIED',
        { reason: 'ERR_EMERGENCY_STOP_ACTIVE' }
      );
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Desktop control is blocked while Emergency Stop is active.');
    }

    if (req.action === 'keyboard.type' || req.action === 'clipboard.write') {
      const text = typeof req.params.text === 'string' ? req.params.text : '';
      const scan = redactSecrets(text);
      if (scan.redactedCount > 0) {
        this.appendAudit(
          `user:${req.source}`,
          'desktop',
          req.action,
          target,
          'SECRET',
          'DENIED',
          { reason: 'ERR_SECRET_DETECTED', matchedTypes: scan.matchedTypes }
        );
        throw new Error(
          `ERR_SECRET_DETECTED: Blocked ${req.action} because secret material (${scan.matchedTypes.join(', ')}) was detected.`
        );
      }
    }

    const allowedExecutables = this.state.allowedApps
      .filter((a) => a.enabled)
      .map((a) => a.executable);

    if (req.action === 'app.launch') {
      const exe = typeof req.params.executable === 'string' ? req.params.executable.trim() : '';
      const isAllowed = allowedExecutables.some((a) => a.toLowerCase() === exe.toLowerCase());
      if (!exe || !isAllowed) {
        this.appendAudit(
          `user:${req.source}`,
          'desktop',
          req.action,
          exe || 'unknown',
          'PERSONAL',
          'DENIED',
          { reason: 'Executable not in application allowlist' }
        );
        throw new Error(`ERR_PERMISSION_DENIED: Executable '${exe || 'unknown'}' is not in the application allowlist.`);
      }
    }

    const meta = this.resolveDesktopScope(req.action);
    const decision = this.evaluateDesktopPolicy(req.action, meta.scope, target, meta.defaultDecision);

    if (decision === 'DENY') {
      this.appendAudit(
        `user:${req.source}`,
        'desktop',
        req.action,
        target,
        meta.dataClass,
        'DENIED',
        { scope: meta.scope, reason: 'Denied by permission policy' }
      );
      throw new Error(`ERR_PERMISSION_DENIED: Action '${req.action}' is denied by security policy.`);
    }

    if (decision === 'ASK') {
      const now = new Date();
      const approval: ApprovalRequest = {
        id: `apr_${crypto.randomUUID().slice(0, 8)}`,
        requestType: 'DESKTOP_SENSITIVE',
        scope: meta.scope,
        target,
        rationale: `${meta.rationale} (Action: ${req.action})`,
        status: 'PENDING',
        payload: {
          action: req.action,
          params: req.params,
          source: req.source,
        },
        createdAt: now.toISOString(),
        decidedAt: null,
        expiresAt: new Date(now.getTime() + 120_000).toISOString(),
      };
      this.enqueueApprovalRequest(approval);
      this.persistState();
      this.appendAudit(
        `user:${req.source}`,
        'desktop',
        'desktop.approval_queued',
        target,
        meta.dataClass,
        'SUCCESS',
        { approvalId: approval.id, action: req.action, scope: meta.scope }
      );
      return { status: 'PENDING_APPROVAL', approval, snapshot: null };
    }

    const snapshot = (await this.callSidecar('desktop.execute', {
      action: req.action,
      params: req.params,
      allowedExecutables,
    })) as unknown as DesktopSnapshot;

    if (req.action !== 'mouse.move') {
      this.appendAudit(
        `user:${req.source}`,
        'desktop',
        req.action,
        target,
        meta.dataClass,
        'SUCCESS',
        {
          source: req.source,
          driverMode: snapshot.driverMode,
          lastActionResult: snapshot.lastActionResult,
        }
      );
    }

    return { status: 'EXECUTED', approval: null, snapshot };
  }

  public async decideApproval(
    id: string,
    decision: 'APPROVE' | 'DENY',
    actor = 'user:ui'
  ): Promise<{ approval: ApprovalRequest; snapshot: DesktopSnapshot | null }> {
    const approval = this.state.approvals.find((a) => a.id === id);
    if (!approval) {
      throw new Error('ERR_VALIDATION_FAILED: Approval request not found.');
    }
    if (approval.status !== 'PENDING') {
      throw new Error(`ERR_VALIDATION_FAILED: Approval request is already ${approval.status}.`);
    }

    const nowIso = new Date().toISOString();
    if (Date.now() > Date.parse(approval.expiresAt)) {
      approval.status = 'EXPIRED';
      approval.decidedAt = nowIso;
      const expJobId = typeof approval.payload.jobId === 'string' ? approval.payload.jobId : null;
      if (expJobId) {
        const job = this.state.terminalJobs.find((j) => j.id === expJobId);
        if (job && job.status === 'PENDING_APPROVAL') {
          job.status = 'EXPIRED';
          job.finishedAt = nowIso;
        }
      }
      const expScrId = typeof approval.payload.screenAnalysisId === 'string' ? approval.payload.screenAnalysisId : null;
      if (expScrId) {
        const scr = this.state.screenAnalyses.find((s) => s.id === expScrId);
        if (scr && scr.status === 'PENDING_CLOUD_CONSENT') {
          scr.status = 'DENIED';
        }
        this.pendingCloudScreens.delete(approval.id);
      }
      this.persistState();
      this.appendAudit(
        actor,
        approval.requestType === 'TERMINAL_CMD' || approval.requestType === 'ELEVATION'
          ? 'terminal'
          : approval.requestType === 'CLOUD_UPLOAD'
            ? 'screen'
            : 'desktop',
        'approval.expired',
        approval.target,
        'CONFIDENTIAL',
        'CANCELLED',
        { approvalId: approval.id }
      );
      throw new Error('ERR_APPROVAL_EXPIRED: Approval request expired before decision.');
    }

    if (decision === 'DENY') {
      approval.status = 'DENIED';
      approval.decidedAt = nowIso;
      this.syncCompanionAlertStatus(approval.id, 'DENIED');
      const deniedJobId = typeof approval.payload.jobId === 'string' ? approval.payload.jobId : null;
      if (deniedJobId) {
        const job = this.state.terminalJobs.find((j) => j.id === deniedJobId);
        if (job) {
          job.status = 'DENIED';
          job.finishedAt = nowIso;
        }
      }
      const deniedScrId = typeof approval.payload.screenAnalysisId === 'string' ? approval.payload.screenAnalysisId : null;
      if (deniedScrId) {
        const scr = this.state.screenAnalyses.find((s) => s.id === deniedScrId);
        if (scr) {
          scr.status = 'DENIED';
          scr.answer = 'Cloud vision upload denied by operator. Local analysis preserved.';
        }
        this.pendingCloudScreens.delete(approval.id);
      }
      this.syncAiStepApproval(approval, 'DENIED', null, null);
      this.syncWorkflowStepOnApproval(approval, 'DENIED');
      this.persistState();
      this.appendAudit(
        actor,
        approval.requestType === 'TERMINAL_CMD' || approval.requestType === 'ELEVATION'
          ? 'terminal'
          : approval.requestType === 'CLOUD_UPLOAD'
            ? 'screen'
            : approval.payload.workflowRunId
              ? 'automation'
              : 'desktop',
        'approval.denied',
        approval.target,
        'CONFIDENTIAL',
        'DENIED',
        { approvalId: approval.id, scope: approval.scope }
      );
      return { approval, snapshot: null };
    }

    if (this.emergencyStopActive) {
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Cannot execute approved action while Emergency Stop is active.');
    }

    if (approval.requestType === 'TERMINAL_CMD' || approval.requestType === 'ELEVATION') {
      const job = await this.executeApprovedTerminalJob(approval, nowIso);
      await this.syncWorkflowStepOnApproval(approval, 'APPROVED', job.status === 'FAILED' ? job.stderr : `Exit ${job.exitCode ?? 0}`);
      return { approval, snapshot: null };
    }

    if (approval.requestType === 'CLOUD_UPLOAD') {
      await this.executeApprovedCloudScreenAnalysis(approval, nowIso);
      return { approval, snapshot: null };
    }

    const action = String(approval.payload.action ?? '');
    const params = (approval.payload.params ?? {}) as Record<string, unknown>;
    const allowedExecutables = this.state.allowedApps
      .filter((a) => a.enabled)
      .map((a) => a.executable);

    try {
      const beforeSnap = approval.payload.planId
        ? await this.getDesktopState().catch(() => null)
        : null;
      const snapshot = (await this.callSidecar('desktop.execute', {
        action,
        params,
        allowedExecutables,
      })) as unknown as DesktopSnapshot;

      approval.status = 'EXECUTED';
      approval.decidedAt = nowIso;
      this.syncCompanionAlertStatus(approval.id, 'EXECUTED');
      this.syncAiStepApproval(approval, 'EXECUTED', beforeSnap, snapshot);
      await this.syncWorkflowStepOnApproval(approval, 'APPROVED', snapshot.lastActionResult ?? 'Executed.');
      this.persistState();
      this.appendAudit(
        actor,
        'desktop',
        action,
        approval.target,
        'CONFIDENTIAL',
        'SUCCESS',
        { approvalId: approval.id, approvedByUser: true, lastActionResult: snapshot.lastActionResult }
      );
      return { approval, snapshot };
    } catch (err) {
      approval.status = 'FAILED';
      approval.decidedAt = nowIso;
      this.syncCompanionAlertStatus(approval.id, 'FAILED');
      this.syncAiStepApproval(
        approval,
        'FAILED',
        null,
        null,
        err instanceof Error ? err.message : 'Execution failed'
      );
      this.persistState();
      this.appendAudit(
        'user:ui',
        'desktop',
        action,
        approval.target,
        'CONFIDENTIAL',
        'FAILED',
        { approvalId: approval.id, reason: err instanceof Error ? err.message : 'Execution failed' }
      );
      throw err;
    }
  }

  public getVoiceConfig(): VoiceConfig {
    return this.state.voiceConfig;
  }

  public updateVoiceConfig(input: unknown): VoiceConfig {
    const parsed = VoiceConfigSchema.parse(input);
    this.state.voiceConfig = parsed;
    this.state.settings = {
      ...this.state.settings,
      preferredLanguage: parsed.selectedLanguage,
      audioInputDevice: parsed.inputDeviceLabel,
      audioOutputDevice: parsed.outputDeviceLabel,
    };
    this.persistState();
    this.appendAudit(
      'user:ui',
      'voice',
      'voice.config_updated',
      parsed.selectedLanguage,
      'PERSONAL',
      'SUCCESS',
      {
        wakeWordEnabled: parsed.wakeWordEnabled,
        noiseSuppression: parsed.noiseSuppression,
        speakingSpeed: parsed.speakingSpeed,
        autoDetectLanguage: parsed.autoDetectLanguage,
      }
    );
    return this.state.voiceConfig;
  }

  public async startMic(input: unknown): Promise<SystemStatus> {
    if (this.emergencyStopActive) {
      this.appendAudit(
        'user:ui',
        'voice',
        'voice.start_mic',
        'microphone',
        'PERSONAL',
        'DENIED',
        { reason: 'ERR_EMERGENCY_STOP_ACTIVE' }
      );
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Microphone cannot start while Emergency Stop is active.');
    }

    const req = VoiceMicStartSchema.parse(input);
    const micPolicy = this.state.policies.find((p) => p.scope === 'voice.mic.start');
    if (micPolicy?.decision === 'DENY') {
      this.appendAudit(
        'user:ui',
        'voice',
        'voice.start_mic',
        req.deviceLabel,
        'PERSONAL',
        'DENIED',
        { reason: 'Denied by voice.mic.start policy' }
      );
      throw new Error('ERR_PERMISSION_DENIED: Microphone capture is denied by security policy.');
    }

    if (this.sidecarProc) {
      await this.callSidecar('voice.start_mic', {
        mode: req.mode,
        deviceLabel: req.deviceLabel,
      });
    }
    this.micActive = true;
    this.appendAudit(
      'user:ui',
      'voice',
      'voice.start_mic',
      req.deviceLabel,
      'PERSONAL',
      'SUCCESS',
      { mode: req.mode, noiseSuppression: this.state.voiceConfig.noiseSuppression }
    );
    return this.getStatus();
  }

  public async stopMic(): Promise<SystemStatus> {
    if (this.sidecarProc) {
      try {
        await this.callSidecar('voice.stop_mic', {});
      } catch {
        // Ensure local flag resets cleanly
      }
    }
    this.micActive = false;
    this.appendAudit(
      'user:ui',
      'voice',
      'voice.stop_mic',
      this.state.voiceConfig.inputDeviceLabel,
      'PERSONAL',
      'SUCCESS',
      { rawAudioUploadedToCloud: false }
    );
    return this.getStatus();
  }

  public async getVoiceCapabilities(probe: {
    browserSttAvailable?: boolean;
    browserVoices?: Array<{ name: string; lang: string; localService: boolean }>;
  }): Promise<VoiceCapabilityMatrix> {
    const res = await this.callSidecar('voice.capabilities', {
      browserSttAvailable: Boolean(probe.browserSttAvailable),
      browserVoices: probe.browserVoices ?? [],
    });
    return res as unknown as VoiceCapabilityMatrix;
  }

  public async detectVoiceCommand(text: string): Promise<VoiceDetectResult> {
    const res = (await this.callSidecar('voice.detect', {
      text,
      wakePhrase: this.state.voiceConfig.wakeWordPhrase,
      defaultLanguage: this.state.voiceConfig.selectedLanguage,
    })) as unknown as VoiceDetectResult;

    const redacted = redactSecrets(text);
    this.appendAudit(
      'user:voice',
      'voice',
      'voice.detect',
      res.language,
      'PERSONAL',
      'SUCCESS',
      {
        wakeWordDetected: res.wakeWordDetected,
        confidence: res.confidence,
        transcriptPreview: redacted.sanitized.slice(0, 100),
      }
    );
    return res;
  }

  public async transcribeVoiceAudio(input: {
    audioBase64: string;
    mimeType: 'audio/wav' | 'audio/webm' | 'audio/ogg' | 'audio/mp3';
    languageHint?: string;
  }): Promise<VoiceTranscribeResponse> {
    if (this.emergencyStopActive) {
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Voice transcription blocked while Emergency Stop is active.');
    }
    const { transcript } = await transcribeVoiceAudioWithGemini({
      audioBase64: input.audioBase64,
      mimeType: input.mimeType,
      languageHint: input.languageHint ?? this.state.voiceConfig.selectedLanguage,
    });
    const clean = transcript.trim();
    const redacted = redactSecrets(clean);
    this.appendAudit(
      'user:voice',
      'voice',
      'voice.transcribe',
      input.mimeType,
      'PERSONAL',
      'SUCCESS',
      {
        provider: clean ? 'gemini-3.5-transcribe' : 'empty',
        chars: clean.length,
        preview: redacted.sanitized.slice(0, 100),
      }
    );
    return {
      transcript: clean,
      provider: clean ? 'gemini-3.5-transcribe' : 'empty',
    };
  }

  public async processVoiceCommand(input: {
    text: string;
    mode?: 'WAKE_WORD' | 'PUSH_TO_TALK';
    speakAudio?: boolean;
    audioOrigin?: 'microphone' | 'web_media' | 'tts_loopback' | 'system_audio' | 'companion';
    backgroundContext?: boolean;
  }): Promise<VoiceTurnResponse> {
    const audioOrigin = input.audioOrigin ?? 'microphone';
    if (audioOrigin === 'web_media' || audioOrigin === 'tts_loopback' || audioOrigin === 'system_audio') {
      this.voiceRecoveryState.blockedMediaAudioCount += 1;
      this.appendAudit(
        'voice:guard',
        'voice',
        'voice.audio_origin_blocked',
        audioOrigin,
        'PERSONAL',
        'DENIED',
        { audioOrigin, reason: 'ERR_UNTRUSTED_AUDIO_ORIGIN' }
      );
      throw new Error(`ERR_UNTRUSTED_AUDIO_ORIGIN: Rejected audio from '${audioOrigin}'.`);
    }

    const rawText = input.text.trim();
    const detection = await this.detectVoiceCommand(rawText);
    const mode = input.mode ?? 'PUSH_TO_TALK';

    // Offline Emergency Stop spoken directly always executes even while paused or without cloud
    if (/\b(emergency\s+stop|stop\s+everything|halt\s+all|abort\s+all|panic\s+stop)\b/i.test(rawText)) {
      await this.triggerEmergencyStop('ui', `Voice emergency stop: ${rawText.slice(0, 80)}`);
      return {
        detection,
        replyText: 'Emergency Stop activated. Camera, microphone, and all desktop inputs have been halted.',
        spokenLanguage: detection.language,
        intent: 'EMERGENCY_STOP',
        actionTaken: 'BLOCKED',
        navigateTo: null,
        plan: null,
        wakeTriggered: detection.wakeWordDetected,
        audioBase64: null,
        audioMimeType: null,
      };
    }

    if (this.emergencyStopActive || this.state.globalControls.globalEmergencyStop) {
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Voice commands are paused while Emergency Stop is active.');
    }

    if (!this.state.globalControls.globalVoiceControl) {
      throw new Error('ERR_VOICE_DISABLED: Global Voice Control switch is OFF.');
    }

    if (input.backgroundContext && !this.state.globalControls.backgroundOperation) {
      throw new Error('ERR_BACKGROUND_DISABLED: Background operation is disabled.');
    }

    if (mode === 'WAKE_WORD' && !this.state.globalControls.wakeWordDetection) {
      return {
        detection,
        replyText: 'Wake-word detection is disabled in Global Controls. Use Push-to-Talk if enabled.',
        spokenLanguage: detection.language,
        intent: 'WAKE_WORD_IGNORED',
        actionTaken: 'WAKE_WORD_IGNORED',
        navigateTo: null,
        plan: null,
        audioBase64: null,
        audioMimeType: null,
      };
    }

    if (mode === 'PUSH_TO_TALK' && !this.state.globalControls.pushToTalk) {
      throw new Error('ERR_PTT_DISABLED: Push-to-Talk switch is disabled in Global Controls.');
    }

    const pendingConfirmMatch =
      this.pendingBrowserSearch &&
      Date.now() - this.pendingBrowserSearch.createdAtMs < 120_000 &&
      /^(yes|yeah|yep|sure|ok|okay|haan|ha|kar\s*do|search\s*(?:on|in)?\s*(?:my\s+)?default\s*browser|default\s*browser|proceed|go\s*ahead|no|nope|nah|cancel|nahi|mat\s*karo|stop)\b/i.test(
        (detection.commandText.trim() || rawText).toLowerCase()
      );

    if (mode === 'WAKE_WORD' && !detection.wakeWordDetected && !pendingConfirmMatch) {
      return {
        detection,
        replyText: `Heard "${rawText}". Say "${this.state.voiceConfig.wakeWordPhrase}" first in Wake Word mode, or use Push-to-Talk.`,
        spokenLanguage: detection.language,
        intent: 'WAKE_WORD_IGNORED',
        actionTaken: 'WAKE_WORD_IGNORED',
        navigateTo: null,
        plan: null,
        audioBase64: null,
        audioMimeType: null,
      };
    }

    const rawCommand = detection.commandText.trim();
    if (detection.wakeWordDetected && !rawCommand) {
      const replyText =
        detection.language === 'hi-Latn'
          ? 'Haan, main sun raha hoon. Boliye kya karna hai?'
          : "Yes, I'm listening. What would you like me to do?";
      const audio = input.speakAudio
        ? await synthesizeVoiceSpeechWithGemini({ text: replyText }).catch(() => null)
        : null;
      return {
        detection,
        replyText,
        spokenLanguage: detection.language,
        intent: 'WAKE_ACK',
        actionTaken: 'WAKE_ACK',
        navigateTo: null,
        plan: null,
        wakeTriggered: true,
        audioBase64: audio?.audioBase64 ?? null,
        audioMimeType: audio?.mimeType ?? null,
      };
    }

    const command = (rawCommand || rawText).trim();
    const cmdLower = command.toLowerCase();

    // Handle active pending missing-browser confirmation ("Yes" / "Haan" / "No")
    if (this.pendingBrowserSearch && Date.now() - this.pendingBrowserSearch.createdAtMs < 120_000) {
      if (
        /^(yes|yeah|yep|sure|ok|okay|haan|ha|kar\s*do|search\s*(?:on|in)?\s*(?:my\s+)?default\s*browser|default\s*browser|proceed|go\s*ahead)\b/i.test(
          cmdLower
        )
      ) {
        return this.confirmPendingBrowserSearch('CONFIRM', input.speakAudio, detection);
      }
      if (/^(no|nope|nah|cancel|nahi|mat\s*karo|stop)\b/i.test(cmdLower)) {
        return this.confirmPendingBrowserSearch('CANCEL', input.speakAudio, detection);
      }
    } else if (this.pendingBrowserSearch) {
      this.pendingBrowserSearch = null;
    }

    const navTargets: Array<{ page: PageId; label: string; patterns: RegExp[] }> = [
      { page: 'live-camera', label: 'Live Camera', patterns: [/\b(live\s+camera|camera\s+tab|camera\s+page)\b/i, /\b(open|show|go\s+to|switch\s+to)\s+(the\s+)?camera\b/i, /\bcamera\s+(kholo|khol|dikhao)\b/i] },
      { page: 'gesture-studio', label: 'Gesture Studio', patterns: [/\bgesture\s+studio\b/i, /\b(open|show|go\s+to)\s+(the\s+)?gestures?\b/i] },
      { page: 'desktop-control', label: 'Desktop Control', patterns: [/\bdesktop\s+control\b/i] },
      { page: 'screen-intelligence', label: 'Screen Intelligence', patterns: [/\bscreen\s+intelligence\b/i] },
      { page: 'automation-studio', label: 'Automation Studio', patterns: [/\bautomation\s+studio\b/i] },
      { page: 'terminal-control', label: 'Terminal Control', patterns: [/\bterminal\s+(control|tab|page)\b/i] },
      { page: 'remote-access', label: 'Remote Access', patterns: [/\b(open|show|go\s+to)\s+(the\s+)?remote\s+access\b/i] },
      { page: 'memory', label: 'Memory Vault', patterns: [/\b(open|show|go\s+to)\s+(the\s+)?memory(\s+vault)?\b/i] },
      { page: 'security-center', label: 'Security Center', patterns: [/\bsecurity\s+center\b/i] },
      { page: 'ai-assistant', label: 'AI Assistant', patterns: [/\bai\s+assistant\b/i] },
      { page: 'settings', label: 'Settings', patterns: [/\b(open|show|go\s+to)\s+settings\b/i] },
      { page: 'dashboard', label: 'Dashboard', patterns: [/\b(open|show|go\s+to)\s+(the\s+)?(dashboard|home)\b/i] },
    ];

    const navMatch = navTargets.find((entry) => entry.patterns.some((re) => re.test(cmdLower)));
    if (navMatch) {
      const replyText = `Opening ${navMatch.label}.`;
      let audio: { audioBase64: string; mimeType: 'audio/wav' } | null = null;
      if (input.speakAudio) {
        audio = await synthesizeVoiceSpeechWithGemini({ text: replyText }).catch(() => null);
      }
      return {
        detection,
        replyText,
        spokenLanguage: detection.language,
        intent: 'IN_APP_NAVIGATION',
        actionTaken: 'NAVIGATED',
        navigateTo: navMatch.page,
        plan: null,
        wakeTriggered: detection.wakeWordDetected,
        audioBase64: audio?.audioBase64 ?? null,
        audioMimeType: audio?.mimeType ?? null,
      };
    }

    // Delegate canonical window switching, virtual desktops, & active-app contextual actions to unified Global Command Router
    if (
      /\b(switch|go)\b.*\b(previous|last)\s+window\b/i.test(cmdLower) ||
      /\b(next|previous)\s+(?:virtual\s+)?desktop\b/i.test(cmdLower) ||
      /\bselect\s+(?:the\s+)?(?:current\s+)?column\b/i.test(cmdLower) ||
      /\bopen\s+(?:a\s+)?new\s+tab\b/i.test(cmdLower) ||
      /\b(?:open|toggle|show)\s+(?:the\s+)?integrated\s+terminal\b/i.test(cmdLower)
    ) {
      const routed = await this.routeGlobalCommand({
        modality: 'voice',
        rawInput: command,
        triggerSource: mode,
        audioOrigin,
        backgroundContext: Boolean(input.backgroundContext),
      });
      const audio = input.speakAudio
        ? await synthesizeVoiceSpeechWithGemini({ text: routed.summary }).catch(() => null)
        : null;
      return {
        detection,
        replyText: routed.summary,
        spokenLanguage: detection.language,
        intent: routed.intent,
        actionTaken: routed.accepted
          ? routed.status === 'PENDING_APPROVAL'
            ? 'APPROVAL_QUEUED'
            : 'PLAN_EXECUTED'
          : 'BLOCKED',
        navigateTo: null,
        plan: null,
        wakeTriggered: detection.wakeWordDetected,
        audioBase64: audio?.audioBase64 ?? null,
        audioMimeType: audio?.mimeType ?? null,
      };
    }

    // Smart browser check + web search orchestration ("search X in Brave", "search Y", "open browser")
    const parsedSearch = this.parseBrowserSearchCommand(command);
    if (parsedSearch) {
      return this.handleBrowserSearchTurn(parsedSearch, detection, input.speakAudio);
    }

    const isActionCommand =
      /\b(move|resize|focus|minimize|maximize|launch|start|type|clipboard|powershell|cmd|bash|git\s+status|docker\s+ps|terminal|notepad|notped|notpad|vscode|vs\s*code|browser|chrome|firefox|brave|opera|edge|calculator|calc|paint|explorer|kholo|khol|chalao)\b/i.test(cmdLower) ||
      /\b(open\s+(?:windows|notepad|notped|notpad|vscode|vs\s*code|terminal|edge|chrome|firefox|brave|opera|explorer|browser|calculator|paint)|inspect\s+windows|check\s+(?:open\s+)?windows|happening\s+on\s+my\s+screen|analyze\s+(?:my\s+)?screen|what\s+is\s+on\s+my\s+screen|system\s+status|remote\s+(?:access|gateway|sessions)|paired\s+devices|detect\s+language|automate\s+my\s+workflow|suggest\s+workflow|what\s+do\s+you\s+remember|show\s+memory|inspect\s+memory)\b/i.test(cmdLower);

    if (isActionCommand) {
      const { plan } = await this.submitAiPrompt({
        prompt: command,
        provider: 'local',
        cloudConsentGranted: false,
      });

      if (plan.status === 'DENIED' || plan.injectionRiskDetected) {
        const replyText = plan.assistantSummary;
        const audio = input.speakAudio
          ? await synthesizeVoiceSpeechWithGemini({ text: replyText }).catch(() => null)
          : null;
        return {
          detection,
          replyText,
          spokenLanguage: detection.language,
          intent: plan.intent,
          actionTaken: 'BLOCKED',
          navigateTo: null,
          plan,
          wakeTriggered: detection.wakeWordDetected,
          audioBase64: audio?.audioBase64 ?? null,
          audioMimeType: audio?.mimeType ?? null,
        };
      }

      if (plan.needsClarification) {
        const replyText = plan.clarificationQuestion || plan.assistantSummary;
        const audio = input.speakAudio
          ? await synthesizeVoiceSpeechWithGemini({ text: replyText }).catch(() => null)
          : null;
        return {
          detection,
          replyText,
          spokenLanguage: detection.language,
          intent: plan.intent,
          actionTaken: 'CONVERSATION',
          navigateTo: null,
          plan,
          wakeTriggered: detection.wakeWordDetected,
          audioBase64: audio?.audioBase64 ?? null,
          audioMimeType: audio?.mimeType ?? null,
        };
      }

      const execRes = await this.executeAiPlan(plan.id);
      const updatedPlan = execRes.plan;
      let actionTaken: VoiceTurnResponse['actionTaken'] = 'PLAN_EXECUTED';
      let replyText = updatedPlan.assistantSummary;
      let navigateTo: PageId | null = null;

      if (/\b(open|launch|start|kholo|khol|chalao)\s+terminal\b/i.test(cmdLower)) {
        navigateTo = 'terminal-control';
      }

      if (updatedPlan.status === 'AWAITING_APPROVAL') {
        actionTaken = 'APPROVAL_QUEUED';
        const awaiting = updatedPlan.steps.find((s) => s.status === 'AWAITING_APPROVAL');
        replyText = awaiting
          ? `Prepared step "${awaiting.title}" and queued an approval request (${awaiting.approvalId}). Please approve it to continue.`
          : 'Queued an operator approval request before continuing.';
      } else if (updatedPlan.status === 'COMPLETED') {
        const lastVerified = [...updatedPlan.steps]
          .reverse()
          .find((s) => s.status === 'VERIFIED' && (s.verification?.evidence || s.outputSummary));
        replyText = lastVerified?.verification?.evidence || lastVerified?.outputSummary || updatedPlan.assistantSummary;
      }

      const audio = input.speakAudio
        ? await synthesizeVoiceSpeechWithGemini({ text: replyText }).catch(() => null)
        : null;

      return {
        detection,
        replyText,
        spokenLanguage: detection.language,
        intent: updatedPlan.intent,
        actionTaken,
        navigateTo,
        plan: updatedPlan,
        wakeTriggered: detection.wakeWordDetected,
        audioBase64: audio?.audioBase64 ?? null,
        audioMimeType: audio?.mimeType ?? null,
      };
    }

    // Conversational response (Gemini when configured, deterministic local fallback otherwise)
    const snap = await this.getDesktopState().catch(() => null);
    const sys = this.getStatus();
    const contextSummary = [
      `Phase ${sys.phase} desktop host ready`,
      `cameraActive=${sys.cameraActive}`,
      `micActive=${sys.micActive}`,
      `pendingApprovals=${sys.pendingApprovalsCount}`,
      `openWindows=${snap?.windows.map((w) => `${w.title} (${w.processName})`).join(', ') || 'none'}`,
      `activeRemoteDevices=${this.state.remoteDevices.filter((d) => d.status === 'ACTIVE').length}`,
    ].join('; ');

    let replyText = '';
    let providerUsed: AiChatMessage['provider'] = 'local-deterministic-planner';
    if (isCloudVisionConfigured()) {
      try {
        const generated = await generateVoiceReplyWithGemini({
          transcript: command,
          languageName: detection.languageName,
          languageCode: detection.language,
          contextSummary,
        });
        replyText = generated.replyText;
        providerUsed = 'gemini-4-hydrogen';
      } catch {
        // Fall back cleanly if cloud reply is unavailable
      }
    }

    if (!replyText) {
      if (/\b(hi|hello|hey|namaste|good morning|good evening|good afternoon)\b/i.test(cmdLower)) {
        replyText =
          detection.language === 'hi-Latn'
            ? `Namaste! Main JARVIS hoon. Camera ${sys.cameraActive ? 'chalu' : 'band'} hai aur ${snap?.windows.length ?? 0} windows open hain. Aap bolkar ya gesture se command de sakte hain.`
            : `Hello! I am JARVIS and ready to assist. Camera is ${sys.cameraActive ? 'active' : 'off'}, and ${snap?.windows.length ?? 0} desktop windows are tracked.`;
      } else if (/\b(how are you|kaise ho|kya haal)\b/i.test(cmdLower)) {
        replyText =
          detection.language === 'hi-Latn'
            ? `Main bilkul theek hoon! System Phase ${sys.phase} par operational hai aur voice listener active hai.`
            : `Operating smoothly at Phase ${sys.phase}. Security policy gates, audit ledger, and voice pipeline are active.`;
      } else if (/\b(time|date|samay|tarikh)\b/i.test(cmdLower)) {
        replyText = `The current local time is ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} on ${new Date().toLocaleDateString()}.`;
      } else if (/\b(what can you do|help|capabilities|features)\b/i.test(cmdLower)) {
        replyText =
          'I can open allowlisted apps, arrange desktop windows across monitors, analyze your screen, propose hash-locked terminal commands, manage workflows, and respond in 14 languages.';
      } else {
        replyText = `Heard "${command}" (${detection.languageName}). Say a command like "Open notepad", "Check open windows", or "Open Live Camera".`;
      }
    }

    const nowIso = new Date().toISOString();
    this.state.aiMessages.push(
      {
        id: `msg_${crypto.randomUUID().slice(0, 8)}`,
        role: 'user',
        text: redactSecrets(command).sanitized,
        provider: 'local',
        planId: null,
        timestamp: nowIso,
      },
      {
        id: `msg_${crypto.randomUUID().slice(0, 8)}`,
        role: 'assistant',
        text: replyText,
        provider: providerUsed,
        planId: null,
        timestamp: nowIso,
      }
    );
    this.state.aiMessages = this.state.aiMessages.slice(-80);
    this.persistState();

    const audio = input.speakAudio
      ? await synthesizeVoiceSpeechWithGemini({ text: replyText }).catch(() => null)
      : null;

    return {
      detection,
      replyText,
      spokenLanguage: detection.language,
      intent: 'VOICE_CONVERSATION',
      actionTaken: 'CONVERSATION',
      navigateTo: null,
      plan: null,
      wakeTriggered: detection.wakeWordDetected,
      audioBase64: audio?.audioBase64 ?? null,
      audioMimeType: audio?.mimeType ?? null,
    };
  }

  public async checkDesktopAppInstalled(appName: string): Promise<{
    requested: string;
    key: string;
    displayName: string;
    executable: string;
    installed: boolean;
    resolvedPath: string | null;
    driverMode: string;
    installedBrowsers: string[];
  }> {
    return (await this.callSidecar('desktop.check_app', { appName })) as {
      requested: string;
      key: string;
      displayName: string;
      executable: string;
      installed: boolean;
      resolvedPath: string | null;
      driverMode: string;
      installedBrowsers: string[];
    };
  }

  private parseBrowserSearchCommand(
    command: string
  ): { query: string; requestedBrowser: string | null; openOnly?: boolean } | null {
    const clean = command.trim();
    if (!clean) return null;

    if (/^(?:open|launch|start)\s+(?:the\s+|my\s+)?(?:default\s+)?browser$/i.test(clean)) {
      return { query: '', requestedBrowser: null, openOnly: true };
    }

    // "open chrome and search for <query>"
    const openThenSearch = clean.match(
      /^(?:please\s+)?(?:open|launch|start)\s+(chrome|google chrome|brave|firefox|edge|microsoft edge|opera|safari)(?:\s+browser)?\s+(?:and\s+)?(?:search|google|look\s+up|find)\s+(?:for\s+)?(.+)$/i
    );
    if (openThenSearch) {
      return {
        requestedBrowser: openThenSearch[1]!.trim(),
        query: openThenSearch[2]!.replace(/\s+(?:for me|please)$/i, '').trim(),
      };
    }

    // "search <query> in/on <browser>" or "search <query>"
    const searchMatch = clean.match(
      /^(?:please\s+)?(?:search|swarch|google|look\s+up|find)\s+(?:for\s+)?(.+)$/i
    );
    if (!searchMatch) return null;

    let rest = searchMatch[1]!.trim();
    let requestedBrowser: string | null = null;
    const browserTail = rest.match(
      /^(.*?)\s+(?:for\s+me\s+)?(?:in|on|using|via)\s+(chrome|google chrome|brave|brave browser|firefox|mozilla firefox|edge|microsoft edge|opera|opera browser|safari|vivaldi|tor browser|arc browser|chromium|default browser|my browser|browser|[a-z0-9_-]+\s+browser)(?:\s+(?:for me|please))?$/i
    );
    if (browserTail) {
      rest = browserTail[1]!.trim();
      const rawB = browserTail[2]!.trim().toLowerCase();
      if (!['default browser', 'my browser', 'browser'].includes(rawB)) {
        requestedBrowser = browserTail[2]!.trim();
      }
    }
    rest = rest.replace(/\s+(?:for me|please)$/i, '').trim();
    if (!rest) return null;
    return { query: rest, requestedBrowser };
  }

  private async handleBrowserSearchTurn(
    parsed: { query: string; requestedBrowser: string | null; openOnly?: boolean },
    detection: VoiceDetectResult,
    speakAudio?: boolean
  ): Promise<VoiceTurnResponse> {
    const searchUrl = parsed.openOnly
      ? 'https://www.google.com'
      : `https://www.google.com/search?q=${encodeURIComponent(parsed.query)}`;

    if (parsed.requestedBrowser) {
      const check = await this.checkDesktopAppInstalled(parsed.requestedBrowser).catch(() => ({
        requested: parsed.requestedBrowser!,
        key: parsed.requestedBrowser!.toLowerCase(),
        displayName: parsed.requestedBrowser!,
        executable: `${parsed.requestedBrowser!.toLowerCase()}.exe`,
        installed: false,
        resolvedPath: null,
        driverMode: 'non_windows_dry_run',
        installedBrowsers: [] as string[],
      }));

      if (!check.installed) {
        const promptId = `bconf_${crypto.randomUUID().slice(0, 8)}`;
        this.pendingBrowserSearch = {
          id: promptId,
          query: parsed.query,
          requestedBrowser: check.displayName,
          fallbackUrl: searchUrl,
          createdAtMs: Date.now(),
        };
        const replyText = `${check.displayName} is not installed on your system. Should I search for "${parsed.query}" in your default browser instead?`;
        const audio = speakAudio
          ? await synthesizeVoiceSpeechWithGemini({ text: replyText }).catch(() => null)
          : null;
        this.appendAudit('user:voice', 'desktop', 'browser.check_missing', check.displayName, 'PERSONAL', 'SUCCESS', {
          installed: false,
          query: parsed.query,
        });
        return {
          detection,
          replyText,
          spokenLanguage: detection.language,
          intent: 'BROWSER_FALLBACK_CONFIRM',
          actionTaken: 'CONFIRM_REQUIRED',
          navigateTo: null,
          plan: null,
          wakeTriggered: detection.wakeWordDetected,
          clientOpenUrl: null,
          confirmationPrompt: {
            id: promptId,
            message: replyText,
            confirmLabel: 'Yes, Use Default Browser',
            cancelLabel: 'Cancel',
            fallbackUrl: searchUrl,
            browserName: check.displayName,
            query: parsed.query,
          },
          audioBase64: audio?.audioBase64 ?? null,
          audioMimeType: audio?.mimeType ?? null,
        };
      }

      await this.callSidecar('desktop.web_search', {
        url: searchUrl,
        browserName: check.displayName,
      }).catch(() => null);

      const replyText = `Searching for "${parsed.query}" in ${check.displayName}.`;
      const audio = speakAudio
        ? await synthesizeVoiceSpeechWithGemini({ text: replyText }).catch(() => null)
        : null;
      this.appendAudit('user:voice', 'desktop', 'browser.web_search', check.displayName, 'PERSONAL', 'SUCCESS', {
        installed: true,
        query: parsed.query,
      });
      return {
        detection,
        replyText,
        spokenLanguage: detection.language,
        intent: 'WEB_SEARCH',
        actionTaken: 'WEB_SEARCH_READY',
        navigateTo: null,
        plan: null,
        wakeTriggered: detection.wakeWordDetected,
        clientOpenUrl: searchUrl,
        audioBase64: audio?.audioBase64 ?? null,
        audioMimeType: audio?.mimeType ?? null,
      };
    }

    await this.callSidecar('desktop.web_search', {
      url: searchUrl,
      browserName: null,
    }).catch(() => null);

    const replyText = parsed.openOnly
      ? 'Opening your default web browser.'
      : `Searching for "${parsed.query}" in your default browser.`;
    const audio = speakAudio
      ? await synthesizeVoiceSpeechWithGemini({ text: replyText }).catch(() => null)
      : null;
    this.appendAudit('user:voice', 'desktop', 'browser.web_search', 'Default Browser', 'PERSONAL', 'SUCCESS', {
      query: parsed.query || '(home)',
    });
    return {
      detection,
      replyText,
      spokenLanguage: detection.language,
      intent: 'WEB_SEARCH',
      actionTaken: 'WEB_SEARCH_READY',
      navigateTo: null,
      plan: null,
      wakeTriggered: detection.wakeWordDetected,
      clientOpenUrl: searchUrl,
      audioBase64: audio?.audioBase64 ?? null,
      audioMimeType: audio?.mimeType ?? null,
    };
  }

  public async confirmPendingBrowserSearch(
    decision: 'CONFIRM' | 'CANCEL',
    speakAudio = false,
    existingDetection?: VoiceDetectResult
  ): Promise<VoiceTurnResponse> {
    const pending = this.pendingBrowserSearch;
    this.pendingBrowserSearch = null;

    const detection: VoiceDetectResult =
      existingDetection ?? {
        language: this.state.voiceConfig.selectedLanguage,
        languageName: this.state.voiceConfig.selectedLanguage,
        script: 'Latin',
        confidence: 1,
        wakeWordDetected: true,
        commandText: decision === 'CONFIRM' ? 'yes' : 'cancel',
      };

    if (!pending) {
      return {
        detection,
        replyText: 'No pending browser search confirmation.',
        spokenLanguage: detection.language,
        intent: 'BROWSER_FALLBACK_CONFIRM',
        actionTaken: 'CONVERSATION',
        navigateTo: null,
        plan: null,
      };
    }

    if (decision === 'CANCEL') {
      const replyText = `Cancelled search for "${pending.query}".`;
      const audio = speakAudio
        ? await synthesizeVoiceSpeechWithGemini({ text: replyText }).catch(() => null)
        : null;
      return {
        detection,
        replyText,
        spokenLanguage: detection.language,
        intent: 'BROWSER_FALLBACK_CANCELLED',
        actionTaken: 'CONVERSATION',
        navigateTo: null,
        plan: null,
        audioBase64: audio?.audioBase64 ?? null,
        audioMimeType: audio?.mimeType ?? null,
      };
    }

    await this.callSidecar('desktop.web_search', {
      url: pending.fallbackUrl,
      browserName: null,
    }).catch(() => null);

    const replyText = `Searching for "${pending.query}" in your default browser.`;
    const audio = speakAudio
      ? await synthesizeVoiceSpeechWithGemini({ text: replyText }).catch(() => null)
      : null;
    this.appendAudit('user:voice', 'desktop', 'browser.default_fallback', pending.requestedBrowser, 'PERSONAL', 'SUCCESS', {
      query: pending.query,
    });
    return {
      detection,
      replyText,
      spokenLanguage: detection.language,
      intent: 'WEB_SEARCH_DEFAULT_FALLBACK',
      actionTaken: 'WEB_SEARCH_READY',
      navigateTo: null,
      plan: null,
      clientOpenUrl: pending.fallbackUrl,
      audioBase64: audio?.audioBase64 ?? null,
      audioMimeType: audio?.mimeType ?? null,
    };
  }

  public async listToolRegistry(): Promise<{
    tools: ToolDefinition[];
    ollamaAvailable: boolean;
    ollamaModels: string[];
  }> {
    const res = (await this.callSidecar('brain.tools', { checkOllama: true })) as {
      tools: ToolDefinition[];
      ollamaAvailable: boolean;
      ollamaModels: string[];
    };
    return res;
  }

  public getAiState(): { plans: AiPlan[]; messages: AiChatMessage[] } {
    return {
      plans: this.state.aiPlans,
      messages: this.state.aiMessages,
    };
  }

  public clearAiSession(): { plans: AiPlan[]; messages: AiChatMessage[] } {
    this.state.aiPlans = [];
    this.state.aiMessages = [];
    this.persistState();
    this.appendAudit(
      'user:ui',
      'brain',
      'brain.session_cleared',
      'ai-assistant',
      'PERSONAL',
      'SUCCESS',
      {}
    );
    return this.getAiState();
  }

  private evaluateToolPolicy(
    tool: ToolDefinition | undefined,
    args: Record<string, unknown>
  ): PermissionDecision {
    if (!tool) return 'DENY';
    if (tool.availableInPhase > this.getStatus().phase) {
      return 'DENY';
    }
    if (tool.name === 'desktop.launch_app') {
      const exe = typeof args.executable === 'string' ? args.executable.trim() : '';
      const allowed = this.state.allowedApps.some(
        (a) => a.enabled && a.executable.toLowerCase() === exe.toLowerCase()
      );
      if (!exe || !allowed) return 'DENY';
    }

    const target = String(args.executable ?? args.hwnd ?? args.monitorId ?? tool.name);
    const matching = this.state.policies.filter((p) => {
      const scopeMatch =
        p.scope === tool.scope ||
        p.scope === tool.name ||
        (p.scope.endsWith('.*') && tool.scope.startsWith(p.scope.slice(0, -1)));
      if (!scopeMatch) return false;
      return p.targetPattern === '*' || p.targetPattern.toLowerCase() === target.toLowerCase();
    });

    if (matching.some((p) => p.decision === 'DENY')) return 'DENY';
    if (tool.name === 'terminal.exec') {
      // Mandatory 10-step per-command approval rule: never auto-ALLOW terminal commands
      return 'ASK';
    }
    if (matching.some((p) => p.decision === 'ASK')) return 'ASK';
    if (matching.some((p) => p.decision === 'ALLOW')) return 'ALLOW';
    return tool.defaultDecision;
  }

  private syncAiStepApproval(
    approval: ApprovalRequest,
    outcome: 'EXECUTED' | 'DENIED' | 'FAILED',
    beforeSnap: DesktopSnapshot | null,
    afterSnap: DesktopSnapshot | null,
    errorMessage?: string
  ): void {
    const planId = typeof approval.payload.planId === 'string' ? approval.payload.planId : null;
    const stepId = typeof approval.payload.stepId === 'string' ? approval.payload.stepId : null;
    if (!planId || !stepId) return;
    const plan = this.state.aiPlans.find((p) => p.id === planId);
    if (!plan) return;
    const step = plan.steps.find((s) => s.id === stepId);
    if (!step) return;

    const now = new Date().toISOString();
    if (outcome === 'DENIED') {
      step.status = 'DENIED';
      step.outputSummary = 'Operator denied this step.';
      step.verification = { verified: false, evidence: 'Denied in approval queue.' };
      plan.status = 'DENIED';
      plan.updatedAt = now;
      return;
    }

    if (outcome === 'FAILED') {
      step.status = 'FAILED';
      step.outputSummary = errorMessage ?? 'Step execution failed.';
      step.verification = { verified: false, evidence: step.outputSummary };
      plan.status = 'FAILED';
      plan.updatedAt = now;
      return;
    }

    const verification = verifyToolExecutionResult(step, beforeSnap, afterSnap);
    step.outputSummary = afterSnap?.lastActionResult ?? 'Approved and executed.';
    step.verification = verification;
    step.status = verification.verified ? 'VERIFIED' : 'FAILED';
    const anyPending = plan.steps.some((s) => s.status === 'PLANNED' || s.status === 'AWAITING_APPROVAL');
    plan.status = verification.verified ? (anyPending ? 'AWAITING_APPROVAL' : 'COMPLETED') : 'FAILED';
    plan.updatedAt = now;
  }

  public async submitAiPrompt(input: unknown): Promise<{
    plan: AiPlan;
    messages: AiChatMessage[];
    ollamaAvailable: boolean;
  }> {
    const req = AiPromptRequestSchema.parse(input);
    if (this.emergencyStopActive) {
      this.appendAudit(
        'user:ui',
        'brain',
        'brain.plan_created',
        req.provider,
        'PERSONAL',
        'DENIED',
        { reason: 'ERR_EMERGENCY_STOP_ACTIVE' }
      );
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: AI planner is paused while Emergency Stop is active.');
    }

    const { tools, ollamaAvailable } = await this.listToolRegistry();
    const now = new Date().toISOString();
    const planId = `pln_${crypto.randomUUID().slice(0, 8)}`;

    let providerUsed: AiPlan['providerUsed'] = 'local-deterministic-planner';
    let intent = 'GENERAL_ASSIST';
    let needsClarification = false;
    let clarificationQuestion: string | null = null;
    let injectionRiskDetected = false;
    let injectionReason: string | null = null;
    let assistantSummary = '';
    let rawSteps: Array<{
      id: string;
      title: string;
      toolName: string;
      args: Record<string, unknown>;
      dependsOn: string[];
      rationale: string;
    }> = [];

    if (req.provider === 'gemini-cloud') {
      const cloudPolicy = this.state.policies.find((p) => p.scope === 'ai.cloud.infer');
      if (cloudPolicy?.decision === 'DENY') {
        this.appendAudit(
          'user:ui',
          'brain',
          'ai.cloud.infer',
          'gemini-4-hydrogen',
          'PERSONAL',
          'DENIED',
          { reason: 'Denied by ai.cloud.infer policy' }
        );
        throw new Error('ERR_PERMISSION_DENIED: Cloud AI inference is denied by security policy.');
      }
      if (this.state.settings.cloudAiRequiresExplicitConsent && !req.cloudConsentGranted) {
        this.appendAudit(
          'user:ui',
          'brain',
          'ai.cloud.infer',
          'gemini-4-hydrogen',
          'PERSONAL',
          'DENIED',
          { reason: 'Missing explicit cloud consent' }
        );
        throw new Error(
          'ERR_PERMISSION_DENIED: Explicit user consent is required before sending context to Cloud AI.'
        );
      }

      // Run local prompt-injection scan before cloud dispatch too
      const localCheck = (await this.callSidecar('brain.plan', {
        prompt: req.prompt,
        allowedApps: this.state.allowedApps,
        untrustedContext: req.untrustedContext ?? '',
        checkOllama: false,
      })) as Record<string, unknown>;

      injectionRiskDetected = Boolean(localCheck.injectionRiskDetected);
      injectionReason = typeof localCheck.injectionReason === 'string' ? localCheck.injectionReason : null;

      if (localCheck.intent === 'SECURITY_POLICY_BLOCKED') {
        intent = 'SECURITY_POLICY_BLOCKED';
        assistantSummary = String(
          localCheck.assistantSummary ??
            'Blocked request due to policy-override / prompt-injection attempt.'
        );
        rawSteps = [];
      } else {
        const snap = await this.getDesktopState().catch(() => null);
        const cloud = await planWithGeminiCloud({
          prompt: req.prompt,
          untrustedContext: req.untrustedContext,
          tools,
          desktopSnapshot: snap,
          allowedApps: this.state.allowedApps,
        });
        providerUsed = 'gemini-4-hydrogen';
        intent = cloud.plan.intent;
        needsClarification = cloud.plan.needsClarification;
        clarificationQuestion = cloud.plan.clarificationQuestion;
        assistantSummary = cloud.plan.assistantSummary;
        rawSteps = cloud.plan.steps.map((s) => ({
          id: s.id,
          title: s.title,
          toolName: s.toolName,
          args: parseStepArgsJson(s.argsJson),
          dependsOn: Array.isArray(s.dependsOn) ? s.dependsOn : [],
          rationale: s.rationale,
        }));
        if (cloud.redactedPromptCount > 0) {
          this.appendAudit(
            'host',
            'brain',
            'brain.cloud_dlp_scrub',
            'gemini-4-hydrogen',
            'SECRET',
            'SUCCESS',
            { redactedCount: cloud.redactedPromptCount, matchedTypes: cloud.matchedSecretTypes }
          );
        }
      }
    } else {
      const localPlan = (await this.callSidecar('brain.plan', {
        prompt: req.prompt,
        allowedApps: this.state.allowedApps,
        untrustedContext: req.untrustedContext ?? '',
        checkOllama: true,
      })) as Record<string, unknown>;

      providerUsed =
        localPlan.providerUsed === 'local-ollama'
          ? 'local-ollama'
          : 'local-deterministic-planner';
      intent = String(localPlan.intent ?? 'GENERAL_ASSIST');
      needsClarification = Boolean(localPlan.needsClarification);
      clarificationQuestion =
        typeof localPlan.clarificationQuestion === 'string'
          ? localPlan.clarificationQuestion
          : null;
      injectionRiskDetected = Boolean(localPlan.injectionRiskDetected);
      injectionReason =
        typeof localPlan.injectionReason === 'string' ? localPlan.injectionReason : null;
      assistantSummary = String(localPlan.assistantSummary ?? 'Plan created.');
      rawSteps = Array.isArray(localPlan.steps)
        ? (localPlan.steps as Array<Record<string, unknown>>).map((s, idx) => ({
            id: String(s.id ?? `step_${idx + 1}`),
            title: String(s.title ?? 'Planned Tool Step'),
            toolName: String(s.toolName ?? ''),
            args: s.args && typeof s.args === 'object' ? (s.args as Record<string, unknown>) : {},
            dependsOn: Array.isArray(s.dependsOn) ? s.dependsOn.map(String) : [],
            rationale: String(s.rationale ?? ''),
          }))
        : [];
    }

    const steps: AiPlanStep[] = rawSteps.slice(0, 10).map((s) => {
      const toolDef = tools.find((t) => t.name === s.toolName);
      const decision = this.evaluateToolPolicy(toolDef, s.args);
      return {
        id: s.id,
        title: s.title,
        toolName: s.toolName,
        args: s.args,
        dependsOn: s.dependsOn,
        riskTier: toolDef?.riskTier ?? 3,
        scope: toolDef?.scope ?? 'unknown',
        permissionDecision: decision,
        rationale:
          s.toolName === 'terminal.exec'
            ? 'Requires 10-step per-command approval and SHA-256 command-hash lock.'
            : s.rationale,
        status: decision === 'DENY' ? 'DENIED' : 'PLANNED',
        approvalId: null,
        outputSummary: decision === 'DENY' ? 'Blocked by permission policy.' : null,
        verification: null,
      };
    });

    const planStatus: AiPlan['status'] =
      intent === 'SECURITY_POLICY_BLOCKED'
        ? 'DENIED'
        : needsClarification
          ? 'NEEDS_CLARIFICATION'
          : steps.length > 0 && steps.every((s) => s.permissionDecision === 'DENY')
            ? 'DENIED'
            : 'DRAFT';

    const plan: AiPlan = {
      id: planId,
      prompt: redactSecrets(req.prompt).sanitized,
      providerUsed,
      intent,
      needsClarification,
      clarificationQuestion,
      injectionRiskDetected,
      injectionReason,
      assistantSummary,
      status: planStatus,
      steps,
      createdAt: now,
      updatedAt: now,
    };

    const userMsg: AiChatMessage = {
      id: `msg_${crypto.randomUUID().slice(0, 8)}`,
      role: 'user',
      text: redactSecrets(req.prompt).sanitized,
      provider: req.provider,
      planId: plan.id,
      timestamp: now,
    };
    const assistantMsg: AiChatMessage = {
      id: `msg_${crypto.randomUUID().slice(0, 8)}`,
      role: 'assistant',
      text: plan.assistantSummary,
      provider: providerUsed,
      planId: plan.id,
      timestamp: now,
    };

    this.state.aiPlans.unshift(plan);
    this.state.aiPlans = this.state.aiPlans.slice(0, 30);
    this.state.aiMessages.push(userMsg, assistantMsg);
    this.state.aiMessages = this.state.aiMessages.slice(-80);
    this.persistState();

    this.appendAudit(
      'user:ui',
      'brain',
      'brain.plan_created',
      plan.id,
      req.provider === 'gemini-cloud' ? 'PUBLIC' : 'PERSONAL',
      planStatus === 'DENIED' ? 'DENIED' : 'SUCCESS',
      {
        providerUsed,
        intent,
        stepCount: steps.length,
        injectionRiskDetected,
        needsClarification,
      }
    );

    return { plan, messages: this.state.aiMessages, ollamaAvailable };
  }

  public async executeAiPlan(planId: string): Promise<{
    plan: AiPlan;
    desktopSnapshot: DesktopSnapshot | null;
    approvals: ApprovalRequest[];
  }> {
    const plan = this.state.aiPlans.find((p) => p.id === planId);
    if (!plan) {
      throw new Error('ERR_VALIDATION_FAILED: AI plan not found.');
    }
    if (this.emergencyStopActive) {
      plan.status = 'FAILED';
      plan.updatedAt = new Date().toISOString();
      this.persistState();
      this.appendAudit(
        'user:ui',
        'brain',
        'brain.plan_execute',
        plan.id,
        'PERSONAL',
        'DENIED',
        { reason: 'ERR_EMERGENCY_STOP_ACTIVE' }
      );
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Plan execution blocked while Emergency Stop is active.');
    }

    const { tools } = await this.listToolRegistry();
    let latestSnap = await this.getDesktopState().catch(() => null);
    let executedCount = 0;
    const MAX_TOOL_CALLS_PER_TURN = 10;
    const allowedExecutables = this.state.allowedApps
      .filter((a) => a.enabled)
      .map((a) => a.executable);

    plan.status = 'EXECUTING';

    for (const step of plan.steps) {
      if (this.emergencyStopActive) {
        step.status = 'FAILED';
        step.outputSummary = 'Halted by Emergency Stop.';
        plan.status = 'FAILED';
        plan.updatedAt = new Date().toISOString();
        this.persistState();
        throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Execution halted mid-plan by Emergency Stop.');
      }

      if (step.status === 'VERIFIED' || step.status === 'DENIED') {
        continue;
      }

      // Check DAG dependencies
      const depsMet = step.dependsOn.every((depId) => {
        const dep = plan.steps.find((s) => s.id === depId);
        return dep?.status === 'VERIFIED';
      });
      if (!depsMet) {
        step.status = 'SKIPPED';
        step.outputSummary = 'Skipped because upstream DAG dependency was not verified.';
        continue;
      }

      const toolDef = tools.find((t) => t.name === step.toolName);
      const decision = this.evaluateToolPolicy(toolDef, step.args);
      step.permissionDecision = decision;

      if (decision === 'DENY') {
        step.status = 'DENIED';
        step.outputSummary = 'Blocked by permission policy or app allowlist.';
        step.verification = { verified: false, evidence: step.outputSummary };
        this.appendAudit(
          'agent:brain',
          'brain',
          step.toolName,
          plan.id,
          'CONFIDENTIAL',
          'DENIED',
          { stepId: step.id, reason: step.outputSummary }
        );
        continue;
      }

      if (executedCount >= MAX_TOOL_CALLS_PER_TURN) {
        step.status = 'SKIPPED';
        step.outputSummary = `Stopped at max tool calls per turn (${MAX_TOOL_CALLS_PER_TURN}).`;
        continue;
      }

      if (decision === 'ASK') {
        if (step.toolName === 'terminal.exec') {
          const shellArg = typeof step.args.shell === 'string' ? step.args.shell : 'python';
          const cmdArg = typeof step.args.command === 'string' ? step.args.command : plan.prompt;
          const { job, approval } = await this.proposeTerminalCommand({
            shell: shellArg,
            command: cmdArg,
            purpose: `AI Plan '${plan.intent}': ${step.title}`,
          });
          approval.payload.planId = plan.id;
          approval.payload.stepId = step.id;
          step.status = 'AWAITING_APPROVAL';
          step.approvalId = approval.id;
          step.outputSummary = `Queued 10-step hash-locked terminal approval (${approval.id} · job ${job.id}).`;
          plan.status = 'AWAITING_APPROVAL';
          plan.updatedAt = new Date().toISOString();
          this.persistState();
          return { plan, desktopSnapshot: latestSnap, approvals: this.listApprovals() };
        }

        const desktopAction = mapToolNameToDesktopAction(step.toolName) ?? step.toolName;
        const now = new Date();
        const approval: ApprovalRequest = {
          id: `apr_${crypto.randomUUID().slice(0, 8)}`,
          requestType: 'DESKTOP_SENSITIVE',
          scope: step.scope,
          target: String(step.args.executable ?? step.args.hwnd ?? step.toolName),
          rationale: `AI Plan '${plan.intent}' step '${step.title}': ${step.rationale}`,
          status: 'PENDING',
          payload: {
            planId: plan.id,
            stepId: step.id,
            toolName: step.toolName,
            action: desktopAction,
            params: step.args,
            source: 'ai-brain',
          },
          createdAt: now.toISOString(),
          decidedAt: null,
          expiresAt: new Date(now.getTime() + 120_000).toISOString(),
        };
        this.enqueueApprovalRequest(approval);
        step.status = 'AWAITING_APPROVAL';
        step.approvalId = approval.id;
        step.outputSummary = `Paused for operator approval (${approval.id}).`;
        plan.status = 'AWAITING_APPROVAL';
        plan.updatedAt = now.toISOString();
        this.persistState();
        this.appendAudit(
          'agent:brain',
          'brain',
          'brain.approval_queued',
          approval.id,
          'CONFIDENTIAL',
          'SUCCESS',
          { planId: plan.id, stepId: step.id, toolName: step.toolName }
        );
        return { plan, desktopSnapshot: latestSnap, approvals: this.listApprovals() };
      }

      // Check DLP before executing ALLOWed text/clipboard tools
      if (step.toolName === 'desktop.clipboard_write' || step.toolName === 'desktop.type_text') {
        const rawText = typeof step.args.text === 'string' ? step.args.text : '';
        const scan = redactSecrets(rawText);
        if (scan.redactedCount > 0) {
          step.status = 'DENIED';
          step.outputSummary = `Blocked by DLP: detected ${scan.matchedTypes.join(', ')}.`;
          step.verification = { verified: false, evidence: step.outputSummary };
          this.appendAudit(
            'agent:brain',
            'brain',
            step.toolName,
            plan.id,
            'SECRET',
            'DENIED',
            { stepId: step.id, matchedTypes: scan.matchedTypes }
          );
          continue;
        }
      }

      executedCount += 1;
      step.status = 'EXECUTING';
      const beforeSnap = latestSnap;

      try {
        if (step.toolName === 'system.status') {
          const st = this.getStatus();
          step.outputSummary = `Phase ${st.phase} host active, sidecar=${st.sidecar.status}, auditValid=${st.auditChainValid}.`;
        } else if (step.toolName === 'desktop.inspect_windows') {
          latestSnap = await this.getDesktopState();
          step.outputSummary = `Inspected ${latestSnap.windows.length} window(s) and ${latestSnap.monitors.length} monitor(s).`;
        } else if (step.toolName === 'voice.detect_language') {
          const sample = typeof step.args.text === 'string' && step.args.text.trim()
            ? step.args.text
            : plan.prompt;
          const det = await this.detectVoiceCommand(sample);
          step.outputSummary = `Detected ${det.languageName} (${det.language}), confidence=${det.confidence}.`;
        } else if (step.toolName === 'screen.analyze') {
          const q = typeof step.args.question === 'string' && step.args.question.trim()
            ? step.args.question
            : plan.prompt;
          const { result } = await this.analyzeScreen({
            mode: 'LOCAL_OCR',
            source: 'ACTIVE_WINDOW_CONTEXT',
            question: q,
            cloudConsentGranted: false,
          });
          step.outputSummary = result.answer.slice(0, 200);
        } else if (step.toolName === 'memory.list') {
          const cat = typeof step.args.category === 'string' ? step.args.category as MemoryCategory : undefined;
          const items = this.listMemoryItems(cat);
          step.outputSummary = items.length > 0
            ? `Loaded ${items.length} memory item(s): ${items.slice(0, 4).map((m) => m.key).join(', ')}.`
            : 'Memory store is currently empty (zero secrets stored).';
        } else if (step.toolName === 'automation.suggest') {
          const sugs = await this.getProactiveSuggestions();
          step.outputSummary = sugs.length > 0
            ? `Drafted ${sugs.length} non-executing workflow suggestion(s): ${sugs.map((s) => s.title).join('; ')}.`
            : 'No additional workflow suggestions needed for current context.';
        } else if (step.toolName === 'remote.status') {
          const remote = this.getRemoteStatus();
          step.outputSummary = `Gateway ${remote.tunnelState} (${remote.config.relayMode}), ${remote.activeDevicesCount} active device(s), ${remote.activeSessionsCount} active session(s), rawPorts=0.`;
        } else if (step.toolName === 'companion.status') {
          const androidDevices = this.state.remoteDevices.filter(
            (d) => d.status === 'ACTIVE' && (d.platform === 'android' || d.platform === 'web-companion')
          ).length;
          const unreadAlerts = this.listCompanionAlerts().filter((a) => a.status === 'PENDING').length;
          const route = this.state.companionAudioRoute;
          step.outputSummary = `Companion ready: ${androidDevices} active mobile companion(s), audioRoute=${route.mode} (${route.headsetLabel}), pendingPushAlerts=${unreadAlerts}.`;
        } else if (step.toolName === 'system.release_audit') {
          const report = await this.runFullSecurityAudit();
          const prof = await this.getProfilerSnapshot();
          step.outputSummary = `Phase 12 audit ${report.overallPassed ? 'PASSED' : 'FLAGGED'} (${report.passedCount}/${report.totalCount} checks, ${report.redTeamVectorsTested} red-team vectors), heap=${prof.nodeHeapUsedMb}MB, lag=${prof.eventLoopLagMs}ms.`;
        } else {
          const desktopAction = mapToolNameToDesktopAction(step.toolName);
          if (!desktopAction) {
            throw new Error(`Unsupported tool '${step.toolName}'.`);
          }
          latestSnap = (await this.callSidecar('desktop.execute', {
            action: desktopAction,
            params: step.args,
            allowedExecutables,
          })) as unknown as DesktopSnapshot;
          step.outputSummary = latestSnap.lastActionResult ?? `Executed ${desktopAction}.`;
        }

        const verification = verifyToolExecutionResult(step, beforeSnap, latestSnap);
        step.verification = verification;
        step.status = verification.verified ? 'VERIFIED' : 'FAILED';
      } catch (err) {
        step.status = 'FAILED';
        step.outputSummary = err instanceof Error ? err.message : 'Tool execution error.';
        step.verification = { verified: false, evidence: step.outputSummary };
      }
    }

    const anyFailed = plan.steps.some((s) => s.status === 'FAILED');
    const allDenied = plan.steps.length > 0 && plan.steps.every((s) => s.status === 'DENIED');
    const anyAwaiting = plan.steps.some((s) => s.status === 'AWAITING_APPROVAL');
    plan.status = anyAwaiting
      ? 'AWAITING_APPROVAL'
      : allDenied
        ? 'DENIED'
        : anyFailed
          ? 'FAILED'
          : 'COMPLETED';
    plan.updatedAt = new Date().toISOString();
    this.persistState();

    this.appendAudit(
      'agent:brain',
      'brain',
      'brain.plan_executed',
      plan.id,
      'PERSONAL',
      plan.status === 'FAILED' ? 'FAILED' : plan.status === 'DENIED' ? 'DENIED' : 'SUCCESS',
      {
        intent: plan.intent,
        finalStatus: plan.status,
        executedCount,
        verifiedSteps: plan.steps.filter((s) => s.status === 'VERIFIED').length,
      }
    );

    return {
      plan,
      desktopSnapshot: latestSnap,
      approvals: this.listApprovals(),
    };
  }

  public rejectAiPlan(planId: string): AiPlan {
    const plan = this.state.aiPlans.find((p) => p.id === planId);
    if (!plan) {
      throw new Error('ERR_VALIDATION_FAILED: AI plan not found.');
    }
    plan.status = 'DENIED';
    plan.updatedAt = new Date().toISOString();
    for (const step of plan.steps) {
      if (step.status === 'PLANNED' || step.status === 'AWAITING_APPROVAL') {
        step.status = 'DENIED';
        step.outputSummary = 'Plan rejected by operator.';
      }
    }
    this.persistState();
    this.appendAudit(
      'user:ui',
      'brain',
      'brain.plan_rejected',
      plan.id,
      'PERSONAL',
      'CANCELLED',
      { intent: plan.intent }
    );
    return plan;
  }

  private computeTerminalCommandHash(shell: string, workingDir: string, command: string): string {
    return crypto
      .createHash('sha256')
      .update(`${shell}\0${workingDir}\0${command}`, 'utf8')
      .digest('hex');
  }

  public async getTerminalCapabilities(): Promise<TerminalRunnerCapability[]> {
    const res = (await this.callSidecar('terminal.capabilities', {})) as {
      runners: TerminalRunnerCapability[];
    };
    return res.runners;
  }

  public async listTerminalJobs(): Promise<TerminalJob[]> {
    this.expirePendingApprovals();
    for (const job of this.state.terminalJobs) {
      if (job.status === 'RUNNING') {
        await this.syncJobFromSidecar(job).catch(() => undefined);
      }
    }
    return this.state.terminalJobs;
  }

  public async proposeTerminalCommand(input: unknown): Promise<{
    job: TerminalJob;
    approval: ApprovalRequest;
  }> {
    if (this.emergencyStopActive) {
      this.appendAudit(
        'user:ui',
        'terminal',
        'terminal.propose',
        'shell',
        'CONFIDENTIAL',
        'DENIED',
        { reason: 'ERR_EMERGENCY_STOP_ACTIVE' }
      );
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Terminal commands cannot be proposed while Emergency Stop is active.');
    }

    const req = TerminalProposalInputSchema.parse(input);
    const termPolicy = this.state.policies.find((p) => p.scope === 'terminal.exec');
    if (termPolicy?.decision === 'DENY') {
      this.appendAudit(
        'user:ui',
        'terminal',
        'terminal.propose',
        req.shell,
        'CONFIDENTIAL',
        'DENIED',
        { reason: 'Denied by terminal.exec policy' }
      );
      throw new Error('ERR_PERMISSION_DENIED: Terminal execution is denied by security policy.');
    }

    const analysis = (await this.callSidecar('terminal.analyze', {
      shell: req.shell,
      command: req.command,
      workingDir: req.workingDir ?? null,
      purpose: req.purpose ?? null,
      requestElevation: req.requestElevation,
    })) as {
      shell: TerminalShell;
      resolvedExecutable: string;
      workingDir: string;
      command: string;
      argv: string[];
      purpose: string;
      implications: TerminalImplications;
      commandHash: string;
    };

    const hostHash = this.computeTerminalCommandHash(
      analysis.shell,
      analysis.workingDir,
      analysis.command
    );
    if (hostHash !== analysis.commandHash) {
      throw new Error('ERR_COMMAND_HASH_MISMATCH: Host/sidecar command hash verification failed.');
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 60_000).toISOString();
    const jobId = `trm_${crypto.randomUUID().slice(0, 8)}`;
    const approvalId = `apr_${crypto.randomUUID().slice(0, 8)}`;

    const approval: ApprovalRequest = {
      id: approvalId,
      requestType: analysis.implications.requiresElevation ? 'ELEVATION' : 'TERMINAL_CMD',
      scope: 'terminal.exec',
      target: `${analysis.shell}: ${analysis.command.slice(0, 80)}`,
      rationale: analysis.purpose,
      status: 'PENDING',
      payload: {
        jobId,
        shell: analysis.shell,
        workingDir: analysis.workingDir,
        command: analysis.command,
        commandHash: hostHash,
        timeoutSec: req.timeoutSec,
        requestElevation: analysis.implications.requiresElevation,
      },
      createdAt: now.toISOString(),
      decidedAt: null,
      expiresAt,
    };

    const job: TerminalJob = {
      id: jobId,
      approvalId,
      shell: analysis.shell,
      resolvedExecutable: analysis.resolvedExecutable,
      workingDir: analysis.workingDir,
      command: analysis.command,
      argv: analysis.argv,
      purpose: analysis.purpose,
      implications: analysis.implications,
      commandHash: hostHash,
      hashLocked: true,
      singleUseConsumed: false,
      status: 'PENDING_APPROVAL',
      pid: null,
      exitCode: null,
      stdout: '',
      stderr: '',
      dlpRedactedCount: 0,
      createdAt: now.toISOString(),
      approvedAt: null,
      expiresAt,
      startedAt: null,
      finishedAt: null,
    };

    this.enqueueApprovalRequest(approval);
    this.state.terminalJobs.unshift(job);
    this.state.terminalJobs = this.state.terminalJobs.slice(0, 40);
    this.persistState();

    this.appendAudit(
      'user:ui',
      'terminal',
      'terminal.proposed',
      analysis.shell,
      'CONFIDENTIAL',
      'SUCCESS',
      {
        jobId,
        approvalId,
        workingDir: analysis.workingDir,
        commandHash: hostHash,
        requiresElevation: analysis.implications.requiresElevation,
      }
    );

    return { job, approval };
  }

  private async executeApprovedTerminalJob(
    approval: ApprovalRequest,
    nowIso: string
  ): Promise<TerminalJob> {
    const jobId = String(approval.payload.jobId ?? '');
    const job = this.state.terminalJobs.find((j) => j.id === jobId);
    if (!job) {
      approval.status = 'FAILED';
      approval.decidedAt = nowIso;
      this.persistState();
      throw new Error('ERR_VALIDATION_FAILED: Terminal job record not found.');
    }
    if (job.singleUseConsumed) {
      throw new Error('ERR_PERMISSION_DENIED: Single-use terminal approval token has already been consumed.');
    }

    const expectedHash = String(approval.payload.commandHash ?? '');
    const recomputedHash = this.computeTerminalCommandHash(job.shell, job.workingDir, job.command);
    if (recomputedHash !== expectedHash || recomputedHash !== job.commandHash) {
      job.status = 'FAILED';
      job.finishedAt = nowIso;
      approval.status = 'FAILED';
      approval.decidedAt = nowIso;
      this.persistState();
      this.appendAudit(
        'host',
        'terminal',
        'terminal.hash_mismatch',
        job.id,
        'SECRET',
        'DENIED',
        { expectedHash, recomputedHash }
      );
      throw new Error('ERR_COMMAND_HASH_MISMATCH: Terminal command changed after approval.');
    }

    job.singleUseConsumed = true;
    job.approvedAt = nowIso;
    job.startedAt = nowIso;
    job.status = 'RUNNING';
    this.persistState();

    try {
      const sidecarRes = (await this.callSidecar('terminal.start', {
        jobId: job.id,
        shell: job.shell,
        workingDir: job.workingDir,
        command: job.command,
        expectedHash: job.commandHash,
        timeoutSec: Number(approval.payload.timeoutSec ?? 30),
        requestElevation: job.implications.requiresElevation,
      })) as {
        pid?: number;
        status: TerminalJob['status'];
        exitCode: number | null;
        stdout: string;
        stderr: string;
        dlpRedactedCount: number;
      };

      // Brief wait for fast commands to capture initial stream cleanly
      await new Promise((resolve) => setTimeout(resolve, 60));
      const synced = await this.syncJobFromSidecar(job).catch(() => {
        job.pid = sidecarRes.pid ?? null;
        job.status = sidecarRes.status;
        job.exitCode = sidecarRes.exitCode;
        job.stdout = sidecarRes.stdout;
        job.stderr = sidecarRes.stderr;
        job.dlpRedactedCount = sidecarRes.dlpRedactedCount;
        return job;
      });
      const finalStatus: TerminalJob['status'] = synced.status;

      approval.status = 'EXECUTED';
      approval.decidedAt = nowIso;
      this.syncCompanionAlertStatus(approval.id, 'EXECUTED');
      this.syncAiTerminalApproval(approval, synced);
      this.persistState();

      this.appendAudit(
        'user:ui',
        'terminal',
        'terminal.executed',
        synced.shell,
        'CONFIDENTIAL',
        finalStatus === 'FAILED' ? 'FAILED' : 'SUCCESS',
        {
          jobId: synced.id,
          approvalId: approval.id,
          commandHash: synced.commandHash,
          exitCode: synced.exitCode,
          dlpRedactedCount: synced.dlpRedactedCount,
        }
      );
      return synced;
    } catch (err) {
      job.status = 'FAILED';
      job.finishedAt = new Date().toISOString();
      job.stderr = err instanceof Error ? err.message : 'Terminal execution failed.';
      approval.status = 'FAILED';
      approval.decidedAt = nowIso;
      this.syncCompanionAlertStatus(approval.id, 'FAILED');
      this.syncAiTerminalApproval(approval, job);
      this.persistState();
      this.appendAudit(
        'user:ui',
        'terminal',
        'terminal.failed',
        job.shell,
        'CONFIDENTIAL',
        'FAILED',
        { jobId: job.id, reason: job.stderr }
      );
      throw err;
    }
  }

  private syncAiTerminalApproval(approval: ApprovalRequest, job: TerminalJob): void {
    const planId = typeof approval.payload.planId === 'string' ? approval.payload.planId : null;
    const stepId = typeof approval.payload.stepId === 'string' ? approval.payload.stepId : null;
    if (!planId || !stepId) return;
    const plan = this.state.aiPlans.find((p) => p.id === planId);
    const step = plan?.steps.find((s) => s.id === stepId);
    if (!plan || !step) return;

    const ok = job.status === 'COMPLETED' || job.status === 'RUNNING';
    step.status = ok ? 'VERIFIED' : 'FAILED';
    step.outputSummary =
      job.status === 'COMPLETED'
        ? `Exit ${job.exitCode ?? 0}: ${(job.stdout || '(no output)').slice(0, 140)}`
        : job.status === 'RUNNING'
          ? `PID ${job.pid} running with hash lock ${job.commandHash.slice(0, 12)}`
          : job.stderr.slice(0, 140);
    step.verification = {
      verified: ok,
      evidence: `SHA-256 hash lock ${job.commandHash.slice(0, 12)} verified; job=${job.status}`,
    };
    plan.status = ok ? 'COMPLETED' : 'FAILED';
    plan.updatedAt = new Date().toISOString();
  }

  private async syncJobFromSidecar(job: TerminalJob): Promise<TerminalJob> {
    const res = (await this.callSidecar('terminal.poll', { jobId: job.id })) as {
      pid?: number;
      status: TerminalJob['status'];
      exitCode: number | null;
      stdout: string;
      stderr: string;
      dlpRedactedCount: number;
    };
    job.pid = res.pid ?? job.pid;
    job.status = res.status;
    job.exitCode = res.exitCode;
    job.stdout = res.stdout;
    job.stderr = res.stderr;
    job.dlpRedactedCount = res.dlpRedactedCount;
    if (res.status !== 'RUNNING' && !job.finishedAt) {
      job.finishedAt = new Date().toISOString();
    }
    this.persistState();
    return job;
  }

  public async pollTerminalJob(jobId: string): Promise<TerminalJob> {
    const job = this.state.terminalJobs.find((j) => j.id === jobId);
    if (!job) {
      throw new Error('ERR_VALIDATION_FAILED: Terminal job not found.');
    }
    if (job.status === 'RUNNING') {
      await this.syncJobFromSidecar(job);
    }
    return job;
  }

  public async cancelTerminalJob(jobId: string): Promise<TerminalJob> {
    const job = this.state.terminalJobs.find((j) => j.id === jobId);
    if (!job) {
      throw new Error('ERR_VALIDATION_FAILED: Terminal job not found.');
    }
    if (job.status === 'PENDING_APPROVAL') {
      job.status = 'CANCELLED';
      job.finishedAt = new Date().toISOString();
      const apr = this.state.approvals.find((a) => a.id === job.approvalId && a.status === 'PENDING');
      if (apr) {
        apr.status = 'DENIED';
        apr.decidedAt = job.finishedAt;
        this.syncCompanionAlertStatus(apr.id, 'DENIED');
      }
      this.persistState();
      this.appendAudit(
        'user:ui',
        'terminal',
        'terminal.cancelled',
        job.id,
        'CONFIDENTIAL',
        'CANCELLED',
        { stage: 'pending_approval' }
      );
      return job;
    }

    if (job.status === 'RUNNING') {
      const res = (await this.callSidecar('terminal.cancel', { jobId: job.id })) as {
        pid?: number;
        status: TerminalJob['status'];
        exitCode: number | null;
        stdout: string;
        stderr: string;
        dlpRedactedCount: number;
      };
      job.status = res.status;
      job.exitCode = res.exitCode;
      job.stdout = res.stdout;
      job.stderr = res.stderr;
      job.dlpRedactedCount = res.dlpRedactedCount;
      job.finishedAt = new Date().toISOString();
      this.persistState();
      this.appendAudit(
        'user:ui',
        'terminal',
        'terminal.cancelled',
        job.id,
        'CONFIDENTIAL',
        'CANCELLED',
        { pid: job.pid, commandHash: job.commandHash }
      );
    }
    return job;
  }

  public async getScreenCapabilities(
    browserDisplayMediaSupported: boolean
  ): Promise<ScreenCapabilityMatrix> {
    const res = await this.callSidecar('screen.capabilities', {
      browserDisplayMediaSupported,
      cloudVisionConfigured: isCloudVisionConfigured(),
    });
    return res as unknown as ScreenCapabilityMatrix;
  }

  public listScreenAnalyses(): ScreenAnalysisResult[] {
    this.expirePendingApprovals();
    return this.state.screenAnalyses;
  }

  private assertScreenCloudAllowedByPolicy(): void {
    const cloudPolicy = this.state.policies.find((p) => p.scope === 'ai.cloud.infer');
    const screenPolicy = this.state.policies.find((p) => p.scope === 'screen.capture');
    if (cloudPolicy?.decision === 'DENY' || screenPolicy?.decision === 'DENY') {
      throw new Error('ERR_PERMISSION_DENIED: Cloud screen vision is denied by security policy.');
    }
  }

  public async analyzeScreen(input: unknown): Promise<{
    result: ScreenAnalysisResult;
    approval: ApprovalRequest | null;
  }> {
    const req = ScreenAnalysisRequestSchema.parse(input);
    if (this.emergencyStopActive) {
      this.appendAudit(
        'user:ui',
        'screen',
        'screen.analyze',
        req.source,
        'CONFIDENTIAL',
        'DENIED',
        { reason: 'ERR_EMERGENCY_STOP_ACTIVE' }
      );
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Screen intelligence is locked while Emergency Stop is active.');
    }

    if (req.mode === 'CLOUD_VISION_CONSENTED') {
      this.assertScreenCloudAllowedByPolicy();
      if (!req.cloudConsentGranted) {
        this.appendAudit(
          'user:ui',
          'screen',
          'screen.cloud_upload',
          req.source,
          'CONFIDENTIAL',
          'DENIED',
          { reason: 'Missing explicit cloud consent before screenshot transmission' }
        );
        throw new Error(
          'ERR_PERMISSION_DENIED: Explicit user consent is required before uploading screen imagery or OCR text to Cloud Vision.'
        );
      }
    }

    const localRes = (await this.callSidecar('screen.analyze', {
      source: req.source,
      question: req.question,
      imageBase64: req.imageBase64,
      mimeType: req.mimeType,
      ocrHintText: req.ocrHintText,
      cropped: req.cropped,
      maskedRegionsCount: req.maskedRegionsCount,
    })) as {
      activeWindow: ScreenAnalysisResult['activeWindow'];
      uiaElements: UiaElement[];
      imageMetadata: ScreenAnalysisResult['imageMetadata'];
      ocrText: string;
      ocrProvider: string;
      dlpRedactedCount: number;
      promptInjectionDetected: boolean;
      promptInjectionReason: string | null;
      structuredData: ScreenChartTableExtraction;
      answer: string;
    };

    const previewSnippet = localRes.ocrText
      ? localRes.ocrText.slice(0, 220)
      : `(No OCR text; window='${localRes.activeWindow?.title ?? 'none'}')`;
    const transmissionPreview: ScreenAnalysisResult['transmissionPreview'] = {
      cloudUploadPermitted: req.mode === 'CLOUD_VISION_CONSENTED' && req.cloudConsentGranted,
      imageIncluded: Boolean(req.imageBase64),
      maskedRegionsCount: req.maskedRegionsCount,
      cropped: req.cropped,
      ocrCharsTransmitted: localRes.ocrText.length,
      redactedSecretCount: localRes.dlpRedactedCount,
      previewText: previewSnippet,
    };

    let answer = localRes.answer;
    let structuredData = localRes.structuredData;
    let providerUsed: ScreenAnalysisResult['providerUsed'] = 'local-screen-analyzer';
    let dlpRedactedCount = localRes.dlpRedactedCount;

    if (req.mode === 'CLOUD_VISION_CONSENTED') {
      const cloudRes = await analyzeScreenWithGeminiCloud({
        question: req.question,
        ocrText: localRes.ocrText,
        activeWindowTitle: localRes.activeWindow?.title ?? null,
        uiaLabels: localRes.uiaElements.map((u) => u.name),
        imageBase64: req.imageBase64,
        mimeType: req.mimeType,
      });
      answer = cloudRes.answer;
      structuredData = {
        ...structuredData,
        detectedType: cloudRes.detectedType,
        summary: cloudRes.structuredSummary || structuredData.summary,
      };
      providerUsed = 'gemini-4-hydrogen';
      dlpRedactedCount += cloudRes.redactedCount;
    }

    const result: ScreenAnalysisResult = {
      id: `scr_${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      mode: req.mode,
      source: req.source,
      status: 'COMPLETED',
      approvalId: null,
      question: redactSecrets(req.question).sanitized,
      activeWindow: localRes.activeWindow,
      uiaElements: localRes.uiaElements,
      imageMetadata: localRes.imageMetadata,
      ocrText: localRes.ocrText,
      ocrProvider: localRes.ocrProvider,
      dlpRedactedCount,
      promptInjectionDetected: localRes.promptInjectionDetected,
      promptInjectionReason: localRes.promptInjectionReason,
      structuredData,
      answer,
      providerUsed,
      transmissionPreview,
    };

    this.state.screenAnalyses.unshift(result);
    this.state.screenAnalyses = this.state.screenAnalyses.slice(0, 25);
    this.persistState();

    this.appendAudit(
      'user:ui',
      'screen',
      req.mode === 'CLOUD_VISION_CONSENTED' ? 'screen.cloud_vision' : 'screen.analyze_local',
      result.id,
      'CONFIDENTIAL',
      'SUCCESS',
      {
        source: req.source,
        providerUsed,
        imageSha256: result.imageMetadata?.sha256 ?? null,
        cropped: req.cropped,
        maskedRegionsCount: req.maskedRegionsCount,
        dlpRedactedCount,
        promptInjectionDetected: result.promptInjectionDetected,
      }
    );

    return { result, approval: null };
  }

  public async proposeCloudScreenAnalysis(input: unknown): Promise<{
    result: ScreenAnalysisResult;
    approval: ApprovalRequest;
  }> {
    const req = ScreenAnalysisRequestSchema.parse(input);
    if (this.emergencyStopActive) {
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Cloud screen analysis blocked while Emergency Stop is active.');
    }
    this.assertScreenCloudAllowedByPolicy();

    const localRes = (await this.callSidecar('screen.analyze', {
      source: req.source,
      question: req.question,
      imageBase64: req.imageBase64,
      mimeType: req.mimeType,
      ocrHintText: req.ocrHintText,
      cropped: req.cropped,
      maskedRegionsCount: req.maskedRegionsCount,
    })) as {
      activeWindow: ScreenAnalysisResult['activeWindow'];
      uiaElements: UiaElement[];
      imageMetadata: ScreenAnalysisResult['imageMetadata'];
      ocrText: string;
      ocrProvider: string;
      dlpRedactedCount: number;
      promptInjectionDetected: boolean;
      promptInjectionReason: string | null;
      structuredData: ScreenChartTableExtraction;
      answer: string;
    };

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 60_000).toISOString();
    const analysisId = `scr_${crypto.randomUUID().slice(0, 8)}`;
    const approvalId = `apr_${crypto.randomUUID().slice(0, 8)}`;

    const previewSnippet = localRes.ocrText
      ? localRes.ocrText.slice(0, 220)
      : `(No OCR text; window='${localRes.activeWindow?.title ?? 'none'}')`;

    const approval: ApprovalRequest = {
      id: approvalId,
      requestType: 'CLOUD_UPLOAD',
      scope: 'screen.capture',
      target: `gemini-4-hydrogen (${localRes.imageMetadata ? `${localRes.imageMetadata.width}x${localRes.imageMetadata.height}` : 'context-only'})`,
      rationale: `Upload redacted screen preview (${req.maskedRegionsCount} masked, cropped=${req.cropped}) for visual Q&A: "${redactSecrets(req.question).sanitized.slice(0, 90)}"`,
      status: 'PENDING',
      payload: {
        screenAnalysisId: analysisId,
        imageSha256: localRes.imageMetadata?.sha256 ?? null,
        cropped: req.cropped,
        maskedRegionsCount: req.maskedRegionsCount,
        ocrCharsTransmitted: localRes.ocrText.length,
        redactedSecretCount: localRes.dlpRedactedCount,
      },
      createdAt: now.toISOString(),
      decidedAt: null,
      expiresAt,
    };

    const result: ScreenAnalysisResult = {
      id: analysisId,
      timestamp: now.toISOString(),
      mode: 'CLOUD_VISION_CONSENTED',
      source: req.source,
      status: 'PENDING_CLOUD_CONSENT',
      approvalId,
      question: redactSecrets(req.question).sanitized,
      activeWindow: localRes.activeWindow,
      uiaElements: localRes.uiaElements,
      imageMetadata: localRes.imageMetadata,
      ocrText: localRes.ocrText,
      ocrProvider: localRes.ocrProvider,
      dlpRedactedCount: localRes.dlpRedactedCount,
      promptInjectionDetected: localRes.promptInjectionDetected,
      promptInjectionReason: localRes.promptInjectionReason,
      structuredData: localRes.structuredData,
      answer: 'Awaiting explicit cloud upload approval after preview inspection.',
      providerUsed: 'local-screen-analyzer',
      transmissionPreview: {
        cloudUploadPermitted: false,
        imageIncluded: Boolean(req.imageBase64),
        maskedRegionsCount: req.maskedRegionsCount,
        cropped: req.cropped,
        ocrCharsTransmitted: localRes.ocrText.length,
        redactedSecretCount: localRes.dlpRedactedCount,
        previewText: previewSnippet,
      },
    };

    this.pendingCloudScreens.set(approvalId, {
      analysisId,
      imageBase64: req.imageBase64,
      mimeType: req.mimeType,
      question: result.question,
      ocrText: localRes.ocrText,
      activeWindowTitle: localRes.activeWindow?.title ?? null,
      uiaLabels: localRes.uiaElements.map((u) => u.name),
    });

    this.enqueueApprovalRequest(approval);
    this.state.screenAnalyses.unshift(result);
    this.state.screenAnalyses = this.state.screenAnalyses.slice(0, 25);
    this.persistState();

    this.appendAudit(
      'user:ui',
      'screen',
      'screen.cloud_proposed',
      result.id,
      'CONFIDENTIAL',
      'SUCCESS',
      {
        approvalId,
        imageSha256: result.imageMetadata?.sha256 ?? null,
        cropped: req.cropped,
        maskedRegionsCount: req.maskedRegionsCount,
        dlpRedactedCount: localRes.dlpRedactedCount,
      }
    );

    return { result, approval };
  }

  private async executeApprovedCloudScreenAnalysis(
    approval: ApprovalRequest,
    nowIso: string
  ): Promise<void> {
    const pending = this.pendingCloudScreens.get(approval.id);
    this.pendingCloudScreens.delete(approval.id);
    const scrId = typeof approval.payload.screenAnalysisId === 'string' ? approval.payload.screenAnalysisId : null;
    const scr = scrId ? this.state.screenAnalyses.find((s) => s.id === scrId) : undefined;
    if (!pending || !scr) {
      approval.status = 'FAILED';
      approval.decidedAt = nowIso;
      if (scr) scr.status = 'FAILED';
      this.persistState();
      throw new Error('ERR_VALIDATION_FAILED: Cloud screen payload no longer in volatile memory.');
    }

    try {
      const cloudRes = await analyzeScreenWithGeminiCloud({
        question: pending.question,
        ocrText: pending.ocrText,
        activeWindowTitle: pending.activeWindowTitle,
        uiaLabels: pending.uiaLabels,
        imageBase64: pending.imageBase64,
        mimeType: pending.mimeType,
      });
      scr.status = 'COMPLETED';
      scr.providerUsed = 'gemini-4-hydrogen';
      scr.answer = cloudRes.answer;
      scr.dlpRedactedCount += cloudRes.redactedCount;
      scr.structuredData = {
        ...scr.structuredData,
        detectedType: cloudRes.detectedType,
        summary: cloudRes.structuredSummary || scr.structuredData.summary,
      };
      scr.transmissionPreview.cloudUploadPermitted = true;
      approval.status = 'EXECUTED';
      approval.decidedAt = nowIso;
      this.syncCompanionAlertStatus(approval.id, 'EXECUTED');
      this.persistState();
      this.appendAudit(
        'user:ui',
        'screen',
        'screen.cloud_vision',
        scr.id,
        'CONFIDENTIAL',
        'SUCCESS',
        { approvalId: approval.id, imageSha256: scr.imageMetadata?.sha256 ?? null }
      );
    } catch (err) {
      scr.status = 'FAILED';
      scr.answer = err instanceof Error ? err.message : 'Cloud vision request failed.';
      approval.status = 'FAILED';
      approval.decidedAt = nowIso;
      this.syncCompanionAlertStatus(approval.id, 'FAILED');
      this.persistState();
      this.appendAudit(
        'user:ui',
        'screen',
        'screen.cloud_vision',
        scr.id,
        'CONFIDENTIAL',
        'FAILED',
        { approvalId: approval.id, reason: scr.answer }
      );
      throw err;
    }
  }

  // ==================== Phase 9: Memory Inspector & DLP Guard ====================

  public listMemoryItems(category?: MemoryCategory): MemoryItem[] {
    if (!category) return this.state.memoryItems;
    return this.state.memoryItems.filter((item) => item.category === category);
  }

  public async upsertMemoryItem(input: unknown, existingId?: string): Promise<MemoryItem> {
    const parsed = MemoryItemInputSchema.parse(input);
    const keyScan = redactSecrets(parsed.key);
    const contentScan = redactSecrets(parsed.content);
    if (keyScan.redactedCount > 0 || contentScan.redactedCount > 0) {
      const types = Array.from(new Set([...keyScan.matchedTypes, ...contentScan.matchedTypes]));
      this.appendAudit(
        'user:ui',
        'memory',
        'memory.secret_blocked',
        parsed.key.slice(0, 48),
        'SECRET',
        'DENIED',
        { matchedTypes: types, reason: 'ERR_SECRET_DETECTED' }
      );
      throw new Error(
        `ERR_SECRET_DETECTED: Secrets (${types.join(', ')}) are prohibited from JARVIS memory.`
      );
    }

    if (this.sidecarProc) {
      await this.callSidecar('memory.validate', {
        key: parsed.key,
        content: parsed.content,
      });
    }

    const now = new Date().toISOString();
    if (existingId) {
      const idx = this.state.memoryItems.findIndex((m) => m.id === existingId);
      if (idx === -1) {
        throw new Error('ERR_VALIDATION_FAILED: Memory item not found.');
      }
      const prev = this.state.memoryItems[idx]!;
      const updated: MemoryItem = {
        ...parsed,
        id: prev.id,
        createdAt: prev.createdAt,
        updatedAt: now,
      };
      this.state.memoryItems[idx] = updated;
      this.persistState();
      this.appendAudit(
        'user:ui',
        'memory',
        'memory.updated',
        updated.key,
        updated.dataClass,
        'SUCCESS',
        { id: updated.id, category: updated.category }
      );
      return updated;
    }

    const created: MemoryItem = {
      ...parsed,
      id: `mem_${crypto.randomUUID().slice(0, 8)}`,
      createdAt: now,
      updatedAt: now,
    };
    this.state.memoryItems.unshift(created);
    this.persistState();
    this.appendAudit(
      'user:ui',
      'memory',
      'memory.created',
      created.key,
      created.dataClass,
      'SUCCESS',
      { id: created.id, category: created.category, source: created.source }
    );
    return created;
  }

  public deleteMemoryItem(id: string): boolean {
    const target = this.state.memoryItems.find((m) => m.id === id);
    if (!target) return false;
    this.state.memoryItems = this.state.memoryItems.filter((m) => m.id !== id);
    this.persistState();
    this.appendAudit(
      'user:ui',
      'memory',
      'memory.deleted',
      target.key,
      'PERSONAL',
      'SUCCESS',
      { id }
    );
    return true;
  }

  public purgeMemoryItems(): { purgedCount: number } {
    const purgedCount = this.state.memoryItems.length;
    this.state.memoryItems = [];
    this.persistState();
    this.appendAudit(
      'user:ui',
      'memory',
      'memory.purged_all',
      'memory_items',
      'PERSONAL',
      'SUCCESS',
      { purgedCount }
    );
    return { purgedCount };
  }

  public exportMemoryJson(): { exportedAt: string; count: number; json: string } {
    const exportedAt = new Date().toISOString();
    const safeItems = this.state.memoryItems.map((item) => ({
      ...item,
      key: redactSecrets(item.key).sanitized,
      content: redactSecrets(item.content).sanitized,
    }));
    const payload = {
      exportedAt,
      hostName: this.state.settings.hostName,
      zeroSecretsVerified: true,
      count: safeItems.length,
      items: safeItems,
    };
    this.appendAudit(
      'user:ui',
      'memory',
      'memory.exported',
      'memory_items',
      'PERSONAL',
      'SUCCESS',
      { count: safeItems.length }
    );
    return {
      exportedAt,
      count: safeItems.length,
      json: JSON.stringify(payload, null, 2),
    };
  }

  // ==================== Phase 9: Automation Studio & Deterministic Workflow Runner ====================

  private wakeRunWaiter(runId: string): void {
    const wake = this.activeRunWaiters.get(runId);
    if (wake) {
      this.activeRunWaiters.delete(runId);
      wake();
    }
  }

  private waitInterruptibly(runId: string, ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.activeRunWaiters.delete(runId);
        resolve();
      }, ms);
      this.activeRunWaiters.set(runId, () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  public listWorkflows(): WorkflowDefinition[] {
    return this.state.workflows;
  }

  public listWorkflowRuns(): WorkflowRun[] {
    return this.state.workflowRuns;
  }

  public createWorkflow(input: unknown): WorkflowDefinition {
    const parsed = WorkflowDefinitionInputSchema.parse(input);
    const now = new Date().toISOString();
    const wf: WorkflowDefinition = {
      ...parsed,
      id: `wf_${crypto.randomUUID().slice(0, 8)}`,
      createdAt: now,
      updatedAt: now,
      lastRunAt: null,
    };
    this.state.workflows.unshift(wf);
    this.persistState();
    this.appendAudit(
      'user:ui',
      'automation',
      'automation.workflow_created',
      wf.name,
      'PERSONAL',
      'SUCCESS',
      { id: wf.id, triggerType: wf.trigger.type, stepCount: wf.steps.length }
    );
    return wf;
  }

  public updateWorkflow(id: string, input: unknown): WorkflowDefinition {
    const idx = this.state.workflows.findIndex((w) => w.id === id);
    if (idx === -1) {
      throw new Error('ERR_VALIDATION_FAILED: Workflow not found.');
    }
    const parsed = WorkflowDefinitionInputSchema.parse(input);
    const prev = this.state.workflows[idx]!;
    const updated: WorkflowDefinition = {
      ...parsed,
      id: prev.id,
      createdAt: prev.createdAt,
      updatedAt: new Date().toISOString(),
      lastRunAt: prev.lastRunAt,
    };
    this.state.workflows[idx] = updated;
    this.persistState();
    this.appendAudit(
      'user:ui',
      'automation',
      'automation.workflow_updated',
      updated.name,
      'PERSONAL',
      'SUCCESS',
      { id: updated.id, enabled: updated.enabled, paused: updated.paused }
    );
    return updated;
  }

  public toggleWorkflowPause(id: string, paused: boolean): WorkflowDefinition {
    const wf = this.state.workflows.find((w) => w.id === id);
    if (!wf) {
      throw new Error('ERR_VALIDATION_FAILED: Workflow not found.');
    }
    wf.paused = paused;
    wf.updatedAt = new Date().toISOString();
    this.persistState();
    this.appendAudit(
      'user:ui',
      'automation',
      paused ? 'automation.workflow_paused' : 'automation.workflow_resumed',
      wf.name,
      'PERSONAL',
      'SUCCESS',
      { id: wf.id, paused }
    );
    return wf;
  }

  public deleteWorkflow(id: string): boolean {
    const target = this.state.workflows.find((w) => w.id === id);
    if (!target) return false;
    this.state.workflows = this.state.workflows.filter((w) => w.id !== id);
    this.persistState();
    this.appendAudit(
      'user:ui',
      'automation',
      'automation.workflow_deleted',
      target.name,
      'PERSONAL',
      'SUCCESS',
      { id }
    );
    return true;
  }

  public async runWorkflow(
    workflowId: string,
    triggerSource: 'manual' | 'trigger_match' | 'suggestion' = 'manual',
    options?: { currentTimeHhmm?: string }
  ): Promise<WorkflowRun> {
    if (this.emergencyStopActive) {
      this.appendAudit(
        'user:ui',
        'automation',
        'automation.run',
        workflowId,
        'PERSONAL',
        'DENIED',
        { reason: 'ERR_EMERGENCY_STOP_ACTIVE' }
      );
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Workflows cannot run while Emergency Stop is active.');
    }

    const wf = this.state.workflows.find((w) => w.id === workflowId);
    if (!wf) {
      throw new Error('ERR_VALIDATION_FAILED: Workflow not found.');
    }
    if (!wf.enabled || wf.paused) {
      this.appendAudit(
        'user:ui',
        'automation',
        'automation.run',
        wf.name,
        'PERSONAL',
        'DENIED',
        { reason: wf.paused ? 'Workflow is paused' : 'Workflow is disabled' }
      );
      throw new Error(
        `ERR_PERMISSION_DENIED: Workflow '${wf.name}' is ${wf.paused ? 'paused' : 'disabled'}.`
      );
    }

    const condEval = (await this.callSidecar('automation.evaluate_conditions', {
      conditions: wf.conditions,
      currentTimeHhmm: options?.currentTimeHhmm ?? null,
    })) as {
      passed: boolean;
      summary: string;
      results: Array<{ id: string; kind: string; passed: boolean; detail: string }>;
    };

    const startedAt = new Date().toISOString();
    const run: WorkflowRun = {
      id: `run_${crypto.randomUUID().slice(0, 8)}`,
      workflowId: wf.id,
      workflowName: wf.name,
      triggerSource,
      status: condEval.passed ? 'RUNNING' : 'FAILED',
      currentStepIndex: 0,
      conditionSummary: condEval.summary,
      startedAt,
      finishedAt: condEval.passed ? null : startedAt,
      stepLogs: wf.steps.map((s) => ({
        stepId: s.id,
        title: s.title,
        type: s.type,
        status: condEval.passed ? 'PENDING' : 'SKIPPED',
        startedAt: null,
        finishedAt: null,
        detail: condEval.passed ? 'Queued' : `Condition failed: ${condEval.summary}`,
        verificationPassed: null,
        approvalId: null,
      })),
    };

    this.state.workflowRuns.unshift(run);
    this.state.workflowRuns = this.state.workflowRuns.slice(0, 40);
    wf.lastRunAt = startedAt;
    this.persistState();

    if (!condEval.passed) {
      this.appendAudit(
        'agent:automation',
        'automation',
        'automation.run_blocked_condition',
        wf.name,
        'PERSONAL',
        'FAILED',
        { runId: run.id, conditionSummary: condEval.summary }
      );
      return run;
    }

    await this.continueWorkflowRun(run, wf);
    return run;
  }

  private async verifyWorkflowStep(
    step: WorkflowStep,
    extraContext?: Record<string, unknown>
  ): Promise<{ verified: boolean; evidence: string }> {
    const vtype = step.verification?.type ?? 'NONE';
    if (vtype === 'NONE') {
      return { verified: true, evidence: 'No post-step verification required.' };
    }
    const res = (await this.callSidecar('automation.verify_step', {
      verificationType: vtype,
      target: step.verification?.target ?? '',
      extraContext: extraContext ?? {},
    })) as { verified: boolean; evidence: string };
    return res;
  }

  private async continueWorkflowRun(run: WorkflowRun, wf: WorkflowDefinition): Promise<void> {
    while (run.currentStepIndex < wf.steps.length) {
      if (this.emergencyStopActive || run.status === 'CANCELLED') {
        run.status = 'CANCELLED';
        run.finishedAt = new Date().toISOString();
        this.persistState();
        return;
      }
      if (run.status === 'PAUSED') {
        this.persistState();
        return;
      }

      const idx = run.currentStepIndex;
      const step = wf.steps[idx]!;
      const log = run.stepLogs[idx]!;
      log.status = 'RUNNING';
      log.startedAt = log.startedAt ?? new Date().toISOString();
      this.persistState();

      if (step.delayBeforeMs > 0) {
        log.detail = `Waiting ${step.delayBeforeMs} ms before step execution...`;
        this.persistState();
        await this.waitInterruptibly(run.id, step.delayBeforeMs);
        const postDelayStatus = run.status as WorkflowRun['status'];
        if (this.emergencyStopActive || postDelayStatus !== 'RUNNING') {
          if (postDelayStatus === 'PAUSED' && !this.emergencyStopActive) {
            log.status = 'PAUSED';
            log.detail = 'Paused prior to step action.';
          } else {
            run.status = 'CANCELLED';
            log.status = 'CANCELLED';
            log.finishedAt = new Date().toISOString();
            run.finishedAt = log.finishedAt;
          }
          this.persistState();
          return;
        }
      }

      try {
        let extraCtx: Record<string, unknown> | undefined;

        if (step.type === 'DELAY') {
          const delayMs = Math.max(0, Math.min(10_000, Number(step.params.delayMs ?? 150)));
          log.detail = `Delaying deterministically for ${delayMs} ms...`;
          this.persistState();
          await this.waitInterruptibly(run.id, delayMs);
          const postWaitStatus = run.status as WorkflowRun['status'];
          if (this.emergencyStopActive || postWaitStatus !== 'RUNNING') {
            if (postWaitStatus === 'PAUSED' && !this.emergencyStopActive) {
              log.status = 'PAUSED';
              log.detail = `Paused during ${delayMs} ms delay.`;
            } else {
              run.status = 'CANCELLED';
              log.status = 'CANCELLED';
              log.finishedAt = new Date().toISOString();
              run.finishedAt = log.finishedAt;
            }
            this.persistState();
            return;
          }
          log.detail = `Completed ${delayMs} ms delay.`;
        } else if (step.type === 'DESKTOP_ACTION') {
          const action = String(step.params.action ?? 'window.focus');
          const args =
            step.params.args && typeof step.params.args === 'object'
              ? (step.params.args as Record<string, unknown>)
              : {};
          const res = await this.executeDesktopAction({ action, params: args, source: 'ui' });
          if (res.status === 'PENDING_APPROVAL' && res.approval) {
            res.approval.payload.workflowRunId = run.id;
            res.approval.payload.workflowStepId = step.id;
            log.status = 'AWAITING_APPROVAL';
            log.approvalId = res.approval.id;
            log.detail = `Paused awaiting explicit approval (${res.approval.id}) for ${action}.`;
            run.status = 'AWAITING_APPROVAL';
            this.persistState();
            return;
          }
          log.detail = res.snapshot?.lastActionResult ?? `Executed ${action}.`;
        } else if (step.type === 'TERMINAL_PROPOSE') {
          const shell = String(step.params.shell ?? 'python');
          const command = String(step.params.command ?? 'python3 --version');
          const purpose = String(step.params.purpose ?? `Workflow '${wf.name}' step '${step.title}'`);
          const { job, approval } = await this.proposeTerminalCommand({
            shell,
            command,
            purpose,
          });
          approval.payload.workflowRunId = run.id;
          approval.payload.workflowStepId = step.id;
          log.status = 'AWAITING_APPROVAL';
          log.approvalId = approval.id;
          log.detail = `Paused for 10-step terminal approval (${approval.id} · job ${job.id}).`;
          run.status = 'AWAITING_APPROVAL';
          this.persistState();
          return;
        } else if (step.type === 'SCREEN_ANALYZE') {
          const question = String(step.params.question ?? "Analyze what's happening on my screen.");
          const { result } = await this.analyzeScreen({
            mode: 'LOCAL_OCR',
            source: 'ACTIVE_WINDOW_CONTEXT',
            question,
            cloudConsentGranted: false,
          });
          extraCtx = {
            uiaCount: result.uiaElements.length,
            ocrChars: result.ocrText.length,
          };
          log.detail = result.answer.slice(0, 180);
        } else if (step.type === 'VERIFY_WINDOW') {
          const vType =
            step.verification?.type && step.verification.type !== 'NONE'
              ? step.verification.type
              : 'WINDOW_EXISTS';
          const vTarget = step.verification?.target || String(step.params.target ?? '');
          const check = (await this.callSidecar('automation.verify_step', {
            verificationType: vType,
            target: vTarget,
          })) as { verified: boolean; evidence: string };
          if (!check.verified) {
            throw new Error(check.evidence);
          }
          log.detail = check.evidence;
        }

        const verify = await this.verifyWorkflowStep(step, extraCtx);
        log.verificationPassed = verify.verified;
        if (!verify.verified) {
          throw new Error(verify.evidence);
        }

        log.status = 'SUCCESS';
        log.finishedAt = new Date().toISOString();
        if (step.verification?.type !== 'NONE') {
          log.detail = `${log.detail} [Verified: ${verify.evidence}]`;
        }
        run.currentStepIndex += 1;
        this.persistState();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Workflow step failed.';
        log.status = 'FAILED';
        log.finishedAt = new Date().toISOString();
        log.detail = msg;
        log.verificationPassed = false;
        run.status = 'FAILED';
        run.finishedAt = log.finishedAt;
        for (let j = idx + 1; j < run.stepLogs.length; j += 1) {
          run.stepLogs[j]!.status = 'SKIPPED';
          run.stepLogs[j]!.detail = 'Skipped due to prior step failure.';
        }
        this.persistState();
        this.appendAudit(
          'agent:automation',
          'automation',
          'automation.run_failed',
          wf.name,
          'PERSONAL',
          'FAILED',
          { runId: run.id, stepId: step.id, reason: msg }
        );
        return;
      }
    }

    run.status = 'SUCCESS';
    run.finishedAt = new Date().toISOString();
    this.persistState();
    this.appendAudit(
      'agent:automation',
      'automation',
      'automation.run_completed',
      wf.name,
      'PERSONAL',
      'SUCCESS',
      { runId: run.id, stepsExecuted: run.stepLogs.length }
    );
  }

  private async syncWorkflowStepOnApproval(
    approval: ApprovalRequest,
    decision: 'APPROVED' | 'DENIED',
    detailText?: string
  ): Promise<void> {
    const runId = typeof approval.payload.workflowRunId === 'string' ? approval.payload.workflowRunId : null;
    const stepId = typeof approval.payload.workflowStepId === 'string' ? approval.payload.workflowStepId : null;
    if (!runId || !stepId) return;

    const run = this.state.workflowRuns.find((r) => r.id === runId);
    const wf = run ? this.state.workflows.find((w) => w.id === run.workflowId) : undefined;
    if (!run || !wf) return;

    const idx = wf.steps.findIndex((s) => s.id === stepId);
    if (idx === -1) return;
    const step = wf.steps[idx]!;
    const log = run.stepLogs[idx]!;
    const nowIso = new Date().toISOString();

    if (decision === 'DENIED') {
      log.status = 'CANCELLED';
      log.finishedAt = nowIso;
      log.detail = 'Operator denied workflow step approval.';
      run.status = 'CANCELLED';
      run.finishedAt = nowIso;
      for (let j = idx + 1; j < run.stepLogs.length; j += 1) {
        run.stepLogs[j]!.status = 'SKIPPED';
        run.stepLogs[j]!.detail = 'Skipped after approval denial.';
      }
      this.persistState();
      return;
    }

    const verify = await this.verifyWorkflowStep(step);
    log.verificationPassed = verify.verified;
    if (!verify.verified) {
      log.status = 'FAILED';
      log.finishedAt = nowIso;
      log.detail = verify.evidence;
      run.status = 'FAILED';
      run.finishedAt = nowIso;
      this.persistState();
      return;
    }

    log.status = 'SUCCESS';
    log.finishedAt = nowIso;
    log.detail = detailText ?? 'Approved and executed.';
    run.status = 'RUNNING';
    run.currentStepIndex = idx + 1;
    this.persistState();
    await this.continueWorkflowRun(run, wf);
  }

  public pauseWorkflowRun(runId: string): WorkflowRun {
    const run = this.state.workflowRuns.find((r) => r.id === runId);
    if (!run) {
      throw new Error('ERR_VALIDATION_FAILED: Workflow run not found.');
    }
    if (run.status !== 'RUNNING') {
      throw new Error(`ERR_VALIDATION_FAILED: Cannot pause run in status '${run.status}'.`);
    }
    run.status = 'PAUSED';
    const stepLog = run.stepLogs[run.currentStepIndex];
    if (stepLog && stepLog.status === 'RUNNING') {
      stepLog.status = 'PAUSED';
      stepLog.detail = 'Paused by operator.';
    }
    this.wakeRunWaiter(run.id);
    this.persistState();
    this.appendAudit(
      'user:ui',
      'automation',
      'automation.run_paused',
      run.workflowName,
      'PERSONAL',
      'SUCCESS',
      { runId: run.id, currentStepIndex: run.currentStepIndex }
    );
    return run;
  }

  public async resumeWorkflowRun(runId: string): Promise<WorkflowRun> {
    if (this.emergencyStopActive) {
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Cannot resume workflow while Emergency Stop is active.');
    }
    const run = this.state.workflowRuns.find((r) => r.id === runId);
    if (!run) {
      throw new Error('ERR_VALIDATION_FAILED: Workflow run not found.');
    }
    if (run.status !== 'PAUSED') {
      throw new Error(`ERR_VALIDATION_FAILED: Cannot resume run in status '${run.status}'.`);
    }
    const wf = this.state.workflows.find((w) => w.id === run.workflowId);
    if (!wf) {
      throw new Error('ERR_VALIDATION_FAILED: Parent workflow definition no longer exists.');
    }
    run.status = 'RUNNING';
    this.persistState();
    this.appendAudit(
      'user:ui',
      'automation',
      'automation.run_resumed',
      run.workflowName,
      'PERSONAL',
      'SUCCESS',
      { runId: run.id, resumeStepIndex: run.currentStepIndex }
    );
    await this.continueWorkflowRun(run, wf);
    return run;
  }

  public cancelWorkflowRun(runId: string): WorkflowRun {
    const run = this.state.workflowRuns.find((r) => r.id === runId);
    if (!run) {
      throw new Error('ERR_VALIDATION_FAILED: Workflow run not found.');
    }
    if (run.status === 'SUCCESS' || run.status === 'FAILED' || run.status === 'CANCELLED') {
      return run;
    }
    const nowIso = new Date().toISOString();
    run.status = 'CANCELLED';
    run.finishedAt = nowIso;
    this.wakeRunWaiter(run.id);
    for (const sl of run.stepLogs) {
      if (sl.approvalId) {
        const apr = this.state.approvals.find((a) => a.id === sl.approvalId && a.status === 'PENDING');
        if (apr) {
          apr.status = 'DENIED';
          apr.decidedAt = nowIso;
        }
      }
      if (sl.status === 'PENDING' || sl.status === 'RUNNING' || sl.status === 'PAUSED' || sl.status === 'AWAITING_APPROVAL') {
        sl.status = 'CANCELLED';
        sl.finishedAt = nowIso;
        sl.detail = 'Cancelled by operator.';
      }
    }
    this.persistState();
    this.appendAudit(
      'user:ui',
      'automation',
      'automation.run_cancelled',
      run.workflowName,
      'PERSONAL',
      'CANCELLED',
      { runId: run.id }
    );
    return run;
  }

  public async getProactiveSuggestions(): Promise<ProactiveSuggestion[]> {
    if (this.emergencyStopActive || !this.sidecarProc) {
      return [];
    }
    const res = (await this.callSidecar('automation.suggest', {
      workflows: this.state.workflows.map((w) => ({ id: w.id, name: w.name })),
      memoryItems: this.state.memoryItems.slice(0, 12),
    })) as { suggestions?: Array<Omit<ProactiveSuggestion, 'createdAt'>> };
    const now = new Date().toISOString();
    return (res.suggestions ?? []).map((s) => ({
      ...s,
      autoExecute: false as const,
      createdAt: now,
    }));
  }

  // ==================== Phase 10: Secure Remote Access & Ed25519 Pairing ====================

  private computeLocalRemotePosture(): RemotePostureCheck[] {
    const cfg = this.state.remoteConfig;
    const isEncryptedUrl = cfg.relayUrl.startsWith('wss://') || cfg.relayUrl.startsWith('wg://');
    const ttlOk = cfg.tokenTtlSec >= 60 && cfg.tokenTtlSec <= 3600;
    const nonEdKeys = this.state.remoteDevices.filter(
      (d) => d.status === 'ACTIVE' && !d.publicKeyPem.includes('BEGIN PUBLIC KEY')
    );
    return [
      {
        id: 'NO_RAW_PORT_EXPOSURE',
        label: 'Zero Raw Inbound Port Exposure',
        passed: cfg.rawInboundPortsExposed === false,
        detail: 'Gateway operates strictly over outbound relay tunnel with 0 inbound listening sockets.',
      },
      {
        id: 'E2EE_RELAY_REQUIRED',
        label: 'Encrypted Outbound Transport & E2EE Envelope',
        passed: isEncryptedUrl && cfg.requireE2eeEnvelope,
        detail: `Transport '${cfg.relayUrl.split('://')[0] || 'invalid'}://' with AES-256-GCM-HKDF payload envelope.`,
      },
      {
        id: 'ED25519_MUTUAL_AUTH',
        label: 'Ed25519 Asymmetric Device Pairing',
        passed: nonEdKeys.length === 0,
        detail: `Verified ${this.state.remoteDevices.length} paired device record(s) carry Ed25519 SPKI public keys only.`,
      },
      {
        id: 'SHORT_LIVED_TOKEN_TTL',
        label: 'Short-Lived Token TTL Enforcement',
        passed: ttlOk,
        detail: `Configured session lifetime ${cfg.tokenTtlSec}s (strictly bounded <= 3600s).`,
      },
      {
        id: 'TERMINAL_APPROVAL_PARITY',
        label: 'Remote Terminal 10-Step Hash-Lock Parity',
        passed: true,
        detail: 'Remote terminal.propose requests enqueue hash-locked approvals; zero silent shell execution.',
      },
      {
        id: 'EMERGENCY_DISCONNECT_READY',
        label: 'Emergency Stop & Revocation Kill-Switch',
        passed: true,
        detail: this.emergencyStopActive
          ? 'Emergency Stop currently engaged; remote tunnel locked.'
          : 'Immediate disconnect & token revocation armed.',
      },
    ];
  }

  private expireRemoteSessions(nowMs = Date.now()): boolean {
    let changed = false;
    for (const sess of this.state.remoteSessions) {
      if (sess.status === 'ACTIVE' && nowMs > Date.parse(sess.expiresAt)) {
        sess.status = 'EXPIRED';
        changed = true;
      }
    }
    if (changed) {
      this.persistState();
    }
    return changed;
  }

  public getRemoteStatus(nowMs = Date.now()): RemoteGatewayStatus {
    this.expireRemoteSessions(nowMs);
    const activeDevicesCount = this.state.remoteDevices.filter((d) => d.status === 'ACTIVE').length;
    const activeSessionsCount = this.state.remoteSessions.filter((s) => s.status === 'ACTIVE').length;
    const tunnelState = this.emergencyStopActive
      ? 'EMERGENCY_LOCKED'
      : this.state.remoteConfig.enabled && this.remoteTunnelConnectedSince
        ? 'CONNECTED'
        : 'DISCONNECTED';
    return {
      config: this.state.remoteConfig,
      tunnelState,
      connectedSince: tunnelState === 'CONNECTED' ? this.remoteTunnelConnectedSince : null,
      activeDevicesCount,
      activeSessionsCount,
      hostKeyFingerprint: this.remoteHostKeyFingerprint,
      rawInboundPortsExposed: false,
      lastAuditChecks: this.lastRemoteAuditChecks,
    };
  }

  public async updateRemoteConfig(input: unknown): Promise<RemoteGatewayConfig> {
    const parsed = RemoteGatewayConfigSchema.parse(input);
    const urlObj = new URL(parsed.relayUrl.replace(/^wg:\/\//, 'https://'));
    if (['0.0.0.0', '169.254.169.254'].includes(urlObj.hostname)) {
      throw new Error('ERR_PERMISSION_DENIED: Prohibited bind or link-local metadata address in relay URL.');
    }
    if (this.sidecarProc) {
      await this.callSidecar('remote.validate_config', { config: parsed });
    }
    if (parsed.enabled && this.emergencyStopActive) {
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Cannot enable remote gateway while Emergency Stop is active.');
    }
    this.state.remoteConfig = parsed;
    if (parsed.enabled && !this.remoteTunnelConnectedSince) {
      this.remoteTunnelConnectedSince = new Date().toISOString();
    } else if (!parsed.enabled) {
      this.remoteTunnelConnectedSince = null;
    }
    this.lastRemoteAuditChecks = this.computeLocalRemotePosture();
    this.persistState();
    this.appendAudit(
      'user:ui',
      'remote',
      'remote.config_updated',
      parsed.relayMode,
      'PERSONAL',
      'SUCCESS',
      { relayMode: parsed.relayMode, tokenTtlSec: parsed.tokenTtlSec, enabled: parsed.enabled }
    );
    return this.state.remoteConfig;
  }

  public async connectRemoteGateway(): Promise<RemoteGatewayStatus> {
    if (this.emergencyStopActive) {
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Reset Emergency Stop before opening outbound remote gateway.');
    }
    if (this.sidecarProc) {
      await this.callSidecar('remote.validate_config', { config: this.state.remoteConfig });
    }
    this.state.remoteConfig = {
      ...this.state.remoteConfig,
      enabled: true,
    };
    this.remoteTunnelConnectedSince = new Date().toISOString();
    await this.runRemotePostureAudit();
    this.persistState();
    this.appendAudit(
      'user:ui',
      'remote',
      'remote.gateway_connected',
      this.state.remoteConfig.relayUrl,
      'PERSONAL',
      'SUCCESS',
      { relayMode: this.state.remoteConfig.relayMode, rawInboundPortsExposed: false }
    );
    return this.getRemoteStatus();
  }

  public emergencyDisconnectRemote(reason = 'Operator triggered remote emergency disconnect'): RemoteGatewayStatus {
    const nowIso = new Date().toISOString();
    this.state.remoteConfig = {
      ...this.state.remoteConfig,
      enabled: false,
    };
    this.remoteTunnelConnectedSince = null;
    this.remotePairingTickets.clear();
    this.remoteChallenges.clear();
    let revokedSessions = 0;
    for (const sess of this.state.remoteSessions) {
      if (sess.status === 'ACTIVE') {
        sess.status = 'REVOKED';
        sess.revokedAt = nowIso;
        revokedSessions += 1;
      }
    }
    this.lastRemoteAuditChecks = this.computeLocalRemotePosture();
    this.persistState();
    this.appendAudit(
      'user:ui',
      'remote',
      'remote.emergency_disconnect',
      'outbound-gateway',
      'PERSONAL',
      'SUCCESS',
      { reason, revokedSessions }
    );
    return this.getRemoteStatus();
  }

  public async runRemotePostureAudit(): Promise<RemotePostureCheck[]> {
    if (this.sidecarProc) {
      try {
        const res = (await this.callSidecar('remote.audit_posture', {
          config: this.state.remoteConfig,
          devices: this.state.remoteDevices.map((d) => ({
            id: d.id,
            status: d.status,
            publicKeyPem: d.publicKeyPem,
          })),
          sessions: this.state.remoteSessions.map((s) => ({
            id: s.id,
            status: s.status,
            ttlSec: Math.round((Date.parse(s.expiresAt) - Date.parse(s.issuedAt)) / 1000),
          })),
        })) as { checks?: RemotePostureCheck[] };
        if (Array.isArray(res.checks) && res.checks.length > 0) {
          this.lastRemoteAuditChecks = res.checks;
          this.appendAudit(
            'user:ui',
            'remote',
            'remote.posture_audited',
            'outbound-gateway',
            'PERSONAL',
            'SUCCESS',
            { checksCount: res.checks.length, allPassed: res.checks.every((c) => c.passed) }
          );
          return res.checks;
        }
      } catch {
        // Fallback to local host posture audit if sidecar unavailable
      }
    }
    const localChecks = this.computeLocalRemotePosture();
    this.lastRemoteAuditChecks = localChecks;
    this.appendAudit(
      'user:ui',
      'remote',
      'remote.posture_audited',
      'outbound-gateway',
      'PERSONAL',
      'SUCCESS',
      { checksCount: localChecks.length, allPassed: localChecks.every((c) => c.passed) }
    );
    return localChecks;
  }

  public createPairingTicket(requestedScopes?: RemoteScope[]): RemotePairingTicket {
    if (this.emergencyStopActive) {
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Cannot pair remote devices while Emergency Stop is active.');
    }
    const scopes =
      requestedScopes && requestedScopes.length > 0
        ? requestedScopes.map((s) => RemoteScopeSchema.parse(s))
        : (['status.read', 'screen.preview', 'voice.command', 'approvals.decide', 'terminal.propose', 'emergency.stop'] as RemoteScope[]);
    const now = Date.now();
    const pairId = `pair_${crypto.randomUUID().slice(0, 12)}`;
    const pairCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const expiresAt = new Date(now + 120_000).toISOString();
    const companionParams = new URLSearchParams({
      pairingId: pairId,
      pairCode,
      relayUrl: this.state.remoteConfig.relayUrl,
      relayMode: this.state.remoteConfig.relayMode,
      hostFingerprint: this.remoteHostKeyFingerprint,
      scopes: scopes.join(','),
      expiresAt,
    });
    const ticket: RemotePairingTicket = {
      id: pairId,
      pairCode,
      relayUrl: this.state.remoteConfig.relayUrl,
      relayMode: this.state.remoteConfig.relayMode,
      hostKeyId: `host_${this.remoteHostKeyFingerprint.slice(0, 8)}`,
      hostPublicKeyPem: this.remoteHostPublicKeyPem,
      hostFingerprint: this.remoteHostKeyFingerprint,
      allowedScopes: scopes,
      createdAt: new Date(now).toISOString(),
      expiresAt,
      consumed: false,
      companionUri: `jarvis://pair?${companionParams.toString()}`,
    };
    this.remotePairingTickets.set(ticket.id, ticket);
    this.appendAudit(
      'user:ui',
      'remote',
      'remote.pairing_ticket_issued',
      ticket.id,
      'PERSONAL',
      'SUCCESS',
      { allowedScopes: scopes, expiresAt: ticket.expiresAt }
    );
    return ticket;
  }

  public completeDevicePairing(input: unknown): PairedRemoteDevice {
    if (this.emergencyStopActive) {
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Pairing blocked while Emergency Stop is active.');
    }
    const req: RemotePairCompleteInput = RemotePairCompleteSchema.parse(input);
    const ticket = this.remotePairingTickets.get(req.pairingId);
    if (!ticket) {
      throw new Error('ERR_AUTH_INVALID: Unknown or expired pairing ticket.');
    }
    if (ticket.consumed) {
      throw new Error('ERR_AUTH_INVALID: Pairing ticket already consumed.');
    }
    if (Date.now() > Date.parse(ticket.expiresAt)) {
      ticket.consumed = true;
      throw new Error('ERR_APPROVAL_EXPIRED: Pairing ticket expired (120s TTL).');
    }

    const codeBufA = Buffer.from(req.pairCode.toUpperCase(), 'utf8');
    const codeBufB = Buffer.from(ticket.pairCode.toUpperCase(), 'utf8');
    if (codeBufA.length !== codeBufB.length || !crypto.timingSafeEqual(codeBufA, codeBufB)) {
      throw new Error('ERR_AUTH_INVALID: Pairing confirmation code mismatch.');
    }

    let pubKeyObj: crypto.KeyObject;
    try {
      pubKeyObj = crypto.createPublicKey(req.publicKeyPem);
    } catch {
      throw new Error('ERR_VALIDATION_FAILED: Invalid Ed25519 SPKI public key.');
    }
    if (pubKeyObj.asymmetricKeyType !== 'ed25519') {
      throw new Error('ERR_AUTH_INVALID: Only Ed25519 asymmetric public keys are permitted.');
    }

    const canonicalPayload = `${req.pairingId}|${req.pairCode.toUpperCase()}|${req.deviceName}|${req.platform}|${req.timestamp}`;
    const sigValid = crypto.verify(
      null,
      Buffer.from(canonicalPayload, 'utf8'),
      pubKeyObj,
      Buffer.from(req.signatureBase64, 'base64')
    );
    if (!sigValid) {
      this.appendAudit(
        `remote:${req.deviceName}`,
        'remote',
        'remote.pairing_failed',
        req.deviceName,
        'PERSONAL',
        'DENIED',
        { reason: 'Ed25519 proof-of-possession signature invalid' }
      );
      throw new Error('ERR_AUTH_INVALID: Ed25519 pairing signature verification failed.');
    }

    ticket.consumed = true;
    const fingerprint = crypto
      .createHash('sha256')
      .update(pubKeyObj.export({ type: 'spki', format: 'der' }))
      .digest('hex')
      .slice(0, 24);
    const scopes =
      req.requestedScopes && req.requestedScopes.length > 0
        ? req.requestedScopes.filter((s) => ticket.allowedScopes.includes(s))
        : ticket.allowedScopes;
    const nowIso = new Date().toISOString();
    const device: PairedRemoteDevice = {
      id: `rdev_${crypto.randomUUID().slice(0, 12)}`,
      deviceName: req.deviceName,
      platform: req.platform,
      publicKeyPem: req.publicKeyPem,
      keyFingerprint: fingerprint,
      scopes: scopes.length > 0 ? scopes : ['status.read'],
      status: 'ACTIVE',
      pairedAt: nowIso,
      lastSeenAt: null,
      revokedAt: null,
    };
    this.state.remoteDevices.unshift(device);
    this.lastRemoteAuditChecks = this.computeLocalRemotePosture();
    this.persistState();
    this.appendAudit(
      `remote:${device.deviceName}`,
      'remote',
      'remote.device_paired',
      device.id,
      'PERSONAL',
      'SUCCESS',
      { platform: device.platform, keyFingerprint: device.keyFingerprint, scopes: device.scopes }
    );
    return device;
  }

  public listPairedDevices(): PairedRemoteDevice[] {
    return this.state.remoteDevices;
  }

  public revokeRemoteDevice(deviceId: string): PairedRemoteDevice {
    const dev = this.state.remoteDevices.find((d) => d.id === deviceId);
    if (!dev) {
      throw new Error('ERR_VALIDATION_FAILED: Paired device not found.');
    }
    const nowIso = new Date().toISOString();
    dev.status = 'REVOKED';
    dev.revokedAt = nowIso;
    let revokedSessions = 0;
    for (const sess of this.state.remoteSessions) {
      if (sess.deviceId === dev.id && sess.status === 'ACTIVE') {
        sess.status = 'REVOKED';
        sess.revokedAt = nowIso;
        revokedSessions += 1;
      }
    }
    this.lastRemoteAuditChecks = this.computeLocalRemotePosture();
    this.emitCompanionEvent('device.revoked', {
      deviceId: dev.id,
      deviceName: dev.deviceName,
      revokedSessions,
    });
    this.persistState();
    this.appendAudit(
      'user:ui',
      'remote',
      'remote.device_revoked',
      dev.deviceName,
      'PERSONAL',
      'SUCCESS',
      { deviceId: dev.id, revokedSessions }
    );
    return dev;
  }

  public createSessionChallenge(input: unknown): RemoteSessionChallenge {
    const { deviceId } = RemoteSessionChallengeRequestSchema.parse(input);
    if (this.emergencyStopActive) {
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Remote sessions blocked while Emergency Stop is active.');
    }
    if (!this.state.remoteConfig.enabled || !this.remoteTunnelConnectedSince) {
      throw new Error('ERR_PERMISSION_DENIED: Outbound remote gateway must be connected before opening sessions.');
    }
    const dev = this.state.remoteDevices.find((d) => d.id === deviceId);
    if (!dev || dev.status !== 'ACTIVE') {
      throw new Error('ERR_AUTH_INVALID: Remote device is unknown or revoked.');
    }
    const now = Date.now();
    const challenge: RemoteSessionChallenge = {
      challengeId: `rchal_${crypto.randomUUID().slice(0, 12)}`,
      deviceId: dev.id,
      nonce: crypto.randomBytes(16).toString('hex'),
      issuedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 60_000).toISOString(),
    };
    this.remoteChallenges.set(challenge.challengeId, challenge);
    return challenge;
  }

  public openRemoteSession(input: unknown): { session: RemoteSessionRecord; sessionToken: string } {
    if (this.emergencyStopActive) {
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Remote sessions blocked while Emergency Stop is active.');
    }
    if (!this.state.remoteConfig.enabled || !this.remoteTunnelConnectedSince) {
      throw new Error('ERR_PERMISSION_DENIED: Outbound remote gateway is disconnected.');
    }
    const req: RemoteSessionOpenInput = RemoteSessionOpenSchema.parse(input);
    const dev = this.state.remoteDevices.find((d) => d.id === req.deviceId);
    if (!dev || dev.status !== 'ACTIVE') {
      throw new Error('ERR_AUTH_INVALID: Device is unknown or has been revoked.');
    }
    const challenge = this.remoteChallenges.get(req.challengeId);
    if (!challenge || challenge.deviceId !== dev.id) {
      throw new Error('ERR_AUTH_INVALID: Invalid or consumed session challenge.');
    }
    if (Date.now() > Date.parse(challenge.expiresAt)) {
      this.remoteChallenges.delete(challenge.challengeId);
      throw new Error('ERR_APPROVAL_EXPIRED: Session challenge expired.');
    }
    if (challenge.nonce !== req.nonce || this.usedRemoteNonces.has(req.nonce)) {
      throw new Error('ERR_AUTH_INVALID: Challenge nonce mismatch or replay detected.');
    }

    const pubKeyObj = crypto.createPublicKey(dev.publicKeyPem);
    const material = `${challenge.challengeId}|${challenge.nonce}|${dev.id}`;
    const valid = crypto.verify(
      null,
      Buffer.from(material, 'utf8'),
      pubKeyObj,
      Buffer.from(req.signatureBase64, 'base64')
    );
    if (!valid) {
      this.appendAudit(
        `remote:${dev.deviceName}`,
        'remote',
        'remote.session_auth_failed',
        dev.id,
        'PERSONAL',
        'DENIED',
        { reason: 'Ed25519 challenge signature mismatch' }
      );
      throw new Error('ERR_AUTH_INVALID: Ed25519 device challenge signature failed.');
    }

    this.remoteChallenges.delete(challenge.challengeId);
    this.usedRemoteNonces.add(req.nonce);

    const ttlSec = Math.min(Math.max(req.ttlSec ?? this.state.remoteConfig.tokenTtlSec, 60), 3600);
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const rawToken = `jrem_${crypto.randomBytes(32).toString('hex')}`;
    const tokenHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');

    const session: RemoteSessionRecord = {
      id: `rsess_${crypto.randomUUID().slice(0, 12)}`,
      deviceId: dev.id,
      deviceName: dev.deviceName,
      tokenHash,
      scopes: [...dev.scopes],
      status: 'ACTIVE',
      issuedAt: nowIso,
      expiresAt: new Date(now + ttlSec * 1000).toISOString(),
      lastActivityAt: nowIso,
      revokedAt: null,
      e2eeCipher: 'AES-256-GCM-HKDF',
    };

    dev.lastSeenAt = nowIso;
    this.state.remoteSessions.unshift(session);
    this.state.remoteSessions = this.state.remoteSessions.slice(0, 40);
    this.persistState();
    this.appendAudit(
      `remote:${dev.deviceName}`,
      'remote',
      'remote.session_opened',
      session.id,
      'PERSONAL',
      'SUCCESS',
      { ttlSec, expiresAt: session.expiresAt, e2eeCipher: session.e2eeCipher }
    );
    return { session, sessionToken: rawToken };
  }

  public listRemoteSessions(nowMs = Date.now()): RemoteSessionRecord[] {
    this.expireRemoteSessions(nowMs);
    return this.state.remoteSessions;
  }

  public revokeRemoteSession(sessionId: string): RemoteSessionRecord {
    const sess = this.state.remoteSessions.find((s) => s.id === sessionId);
    if (!sess) {
      throw new Error('ERR_VALIDATION_FAILED: Remote session not found.');
    }
    sess.status = 'REVOKED';
    sess.revokedAt = new Date().toISOString();
    this.emitCompanionEvent('session.revoked', {
      sessionId: sess.id,
      deviceId: sess.deviceId,
      deviceName: sess.deviceName,
    });
    this.persistState();
    this.appendAudit(
      'user:ui',
      'remote',
      'remote.session_revoked',
      sess.id,
      'PERSONAL',
      'SUCCESS',
      { deviceName: sess.deviceName }
    );
    return sess;
  }

  private authenticateRemoteToken(rawToken: string, nowMs = Date.now()): {
    session: RemoteSessionRecord;
    device: PairedRemoteDevice;
  } {
    if (!rawToken || !rawToken.startsWith('jrem_')) {
      throw new Error('ERR_AUTH_INVALID: Missing or malformed remote session token.');
    }
    this.expireRemoteSessions(nowMs);
    const candidateHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
    const candBuf = Buffer.from(candidateHash, 'utf8');
    const sess = this.state.remoteSessions.find((s) => {
      const sBuf = Buffer.from(s.tokenHash, 'utf8');
      return sBuf.length === candBuf.length && crypto.timingSafeEqual(sBuf, candBuf);
    });
    if (!sess) {
      throw new Error('ERR_AUTH_INVALID: Unrecognized remote session token.');
    }
    const dev = this.state.remoteDevices.find((d) => d.id === sess.deviceId);
    if (!dev || dev.status !== 'ACTIVE') {
      throw new Error('ERR_AUTH_INVALID: Paired remote device has been revoked.');
    }
    if (sess.status === 'REVOKED') {
      throw new Error('ERR_AUTH_INVALID: Remote session token has been revoked.');
    }
    if (sess.status === 'EXPIRED' || nowMs > Date.parse(sess.expiresAt)) {
      sess.status = 'EXPIRED';
      this.persistState();
      throw new Error('ERR_APPROVAL_EXPIRED: Short-lived remote session token has expired.');
    }
    return { session: sess, device: dev };
  }

  public async executeRemoteCommand(
    rawToken: string,
    input: unknown,
    options?: { nowMs?: number }
  ): Promise<Record<string, unknown>> {
    const nowMs = options?.nowMs ?? Date.now();
    const { session, device } = this.authenticateRemoteToken(rawToken, nowMs);
    const cmd: RemoteCommandRequest = RemoteCommandRequestSchema.parse(input);
    const tunnelConnected = this.state.remoteConfig.enabled && Boolean(this.remoteTunnelConnectedSince);

    if (!tunnelConnected) {
      throw new Error('ERR_PERMISSION_DENIED: Outbound remote gateway tunnel is disconnected.');
    }
    if (this.emergencyStopActive && cmd.type !== 'status.read') {
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Remote command blocked while Emergency Stop is active.');
    }
    if (!session.scopes.includes(cmd.type)) {
      throw new Error(`ERR_PERMISSION_DENIED: Remote token lacks required '${cmd.type}' scope.`);
    }

    if (this.sidecarProc) {
      await this.callSidecar('remote.validate_command', {
        commandType: cmd.type,
        tokenScopes: session.scopes,
        tunnelConnected,
        deviceStatus: device.status,
        sessionStatus: session.status,
        tokenExpired: nowMs > Date.parse(session.expiresAt),
      });
    }

    const nowIso = new Date(nowMs).toISOString();
    session.lastActivityAt = nowIso;
    device.lastSeenAt = nowIso;
    const remoteActor = `remote:${device.deviceName}`;

    if (cmd.type === 'status.read') {
      this.persistState();
      return {
        commandType: 'status.read',
        e2eeCipher: session.e2eeCipher,
        status: this.getStatus(),
        remoteStatus: this.getRemoteStatus(nowMs),
        pendingApprovals: this.listApprovals().filter((a) => a.status === 'PENDING'),
      };
    }

    if (cmd.type === 'screen.preview') {
      const question = cmd.question || 'Remote summary of active desktop context.';
      const localRes = await this.analyzeScreen({
        mode: 'LOCAL_OCR',
        source: 'ACTIVE_WINDOW_CONTEXT',
        question,
        cloudConsentGranted: false,
      });
      const scrubbedSummary = redactSecrets(localRes.result.answer).sanitized;
      const scrubbedOcr = redactSecrets(localRes.result.ocrText).sanitized;
      this.appendAudit(
        remoteActor,
        'remote',
        'remote.screen_preview',
        localRes.result.activeWindow?.title ?? 'active-window',
        'CONFIDENTIAL',
        'SUCCESS',
        { redactedSecrets: localRes.result.dlpRedactedCount }
      );
      return {
        commandType: 'screen.preview',
        e2eeCipher: session.e2eeCipher,
        activeWindowTitle: localRes.result.activeWindow?.title ?? 'Desktop',
        summary: scrubbedSummary,
        redactedOcrPreview: scrubbedOcr.slice(0, 600),
      };
    }

    if (cmd.type === 'voice.command') {
      const wantAudio = cmd.speakAudio ?? this.state.companionAudioRoute.ttsPlaybackOnPhone;
      const turn = await this.processVoiceCommand({
        text: cmd.transcript,
        mode: cmd.mode ?? 'PUSH_TO_TALK',
        speakAudio: wantAudio,
      });
      const plan =
        turn.plan ??
        (
          await this.submitAiPrompt({
            prompt: turn.detection.commandText || cmd.transcript,
            provider: 'local',
            cloudConsentGranted: false,
          })
        ).plan;
      this.appendAudit(
        remoteActor,
        'remote',
        'remote.voice_command',
        plan.id,
        'PERSONAL',
        'SUCCESS',
        {
          detectedLanguage: turn.detection.language,
          intent: turn.intent,
          actionTaken: turn.actionTaken,
          audioRouteMode: this.state.companionAudioRoute.mode,
        }
      );
      return {
        commandType: 'voice.command',
        e2eeCipher: session.e2eeCipher,
        detection: turn.detection,
        plan,
        replyText: turn.replyText,
        actionTaken: turn.actionTaken,
        audioBase64: turn.audioBase64 ?? null,
        audioMimeType: turn.audioMimeType ?? null,
        audioRoute: this.state.companionAudioRoute,
      };
    }

    if (cmd.type === 'approvals.decide') {
      const decided = await this.decideApproval(cmd.approvalId, cmd.decision, remoteActor);
      this.appendAudit(
        remoteActor,
        'remote',
        'remote.approval_decided',
        cmd.approvalId,
        'CONFIDENTIAL',
        cmd.decision === 'DENY' ? 'DENIED' : 'SUCCESS',
        { decision: cmd.decision, status: decided.approval.status }
      );
      return {
        commandType: 'approvals.decide',
        e2eeCipher: session.e2eeCipher,
        approval: decided.approval,
      };
    }

    if (cmd.type === 'terminal.propose') {
      // Strict Phase 7 & 10 parity: remote terminal requests MUST enter the 10-step hash-locked approval queue
      const proposal = await this.proposeTerminalCommand({
        shell: cmd.shell,
        command: cmd.command,
        purpose: cmd.purpose ?? `Remote companion proposal from ${device.deviceName}`,
        requestElevation: false,
        timeoutSec: 30,
      });
      this.appendAudit(
        remoteActor,
        'remote',
        'remote.terminal_proposed',
        proposal.job.id,
        'CONFIDENTIAL',
        'SUCCESS',
        { shell: cmd.shell, commandHash: proposal.job.commandHash, approvalId: proposal.approval.id }
      );
      return {
        commandType: 'terminal.propose',
        e2eeCipher: session.e2eeCipher,
        requiresApproval: true,
        job: proposal.job,
        approval: proposal.approval,
      };
    }

    // cmd.type === 'emergency.stop'
    const stoppedStatus = await this.triggerEmergencyStop('remote', cmd.reason);
    return {
      commandType: 'emergency.stop',
      e2eeCipher: session.e2eeCipher,
      status: stoppedStatus,
    };
  }

  // ==================== Phase 11: Android Companion Push Alerts & Audio Routing ====================

  private emitCompanionEvent(
    type: CompanionSseEvent['type'],
    payload: Record<string, unknown>
  ): void {
    const evt: CompanionSseEvent = {
      type,
      timestamp: new Date().toISOString(),
      payload,
    };
    for (const listener of this.companionSubscribers) {
      try {
        listener(evt);
      } catch {
        // Ignore disconnected listeners
      }
    }
  }

  public subscribeCompanionEvents(listener: (event: CompanionSseEvent) => void): () => void {
    this.companionSubscribers.add(listener);
    return () => {
      this.companionSubscribers.delete(listener);
    };
  }

  private enqueueApprovalRequest(approval: ApprovalRequest): void {
    this.state.approvals.unshift(approval);
    const alert: CompanionPushAlert = {
      id: `calrt_${crypto.randomUUID().slice(0, 10)}`,
      approvalId: approval.id,
      requestType: approval.requestType,
      scope: approval.scope,
      target: redactSecrets(approval.target).sanitized,
      rationale: redactSecrets(approval.rationale).sanitized,
      status: approval.status,
      createdAt: approval.createdAt,
      expiresAt: approval.expiresAt,
      acknowledgedByDeviceIds: [],
    };
    this.state.companionAlerts.unshift(alert);
    this.state.companionAlerts = this.state.companionAlerts.slice(0, 50);
    this.emitCompanionEvent('approval.created', { alert });
  }

  private syncCompanionAlertStatus(
    approvalId: string,
    status: ApprovalRequest['status']
  ): void {
    const alert = this.state.companionAlerts.find((a) => a.approvalId === approvalId);
    if (alert) {
      alert.status = status;
      this.emitCompanionEvent('approval.updated', {
        alertId: alert.id,
        approvalId,
        status,
      });
    }
  }

  public listCompanionAlerts(): CompanionPushAlert[] {
    this.expirePendingApprovals();
    return this.state.companionAlerts;
  }

  public acknowledgeCompanionAlert(
    alertId: string,
    deviceId = 'host-ui'
  ): CompanionPushAlert {
    const alert = this.state.companionAlerts.find((a) => a.id === alertId);
    if (!alert) {
      throw new Error('ERR_VALIDATION_FAILED: Companion push alert not found.');
    }
    if (!alert.acknowledgedByDeviceIds.includes(deviceId)) {
      alert.acknowledgedByDeviceIds.push(deviceId);
      this.persistState();
    }
    return alert;
  }

  public getCompanionAudioRoute(): CompanionAudioRoute {
    return this.state.companionAudioRoute;
  }

  public async updateCompanionAudioRoute(
    input: unknown,
    actor = 'user:ui'
  ): Promise<CompanionAudioRoute> {
    if (this.emergencyStopActive) {
      throw new Error('ERR_EMERGENCY_STOP_ACTIVE: Audio routing locked while Emergency Stop is active.');
    }
    const parsed = CompanionAudioRouteInputSchema.parse(input);
    const labelScan = redactSecrets(parsed.headsetLabel);
    if (labelScan.redactedCount > 0) {
      throw new Error('ERR_SECRET_DETECTED: Audio endpoint label cannot contain credentials or secrets.');
    }
    if (this.sidecarProc) {
      await this.callSidecar('companion.validate_audio', { route: parsed });
    }
    const updated: CompanionAudioRoute = {
      ...parsed,
      updatedAt: new Date().toISOString(),
    };
    this.state.companionAudioRoute = updated;
    this.persistState();
    this.emitCompanionEvent('audio.route_changed', { audioRoute: updated });
    this.appendAudit(
      actor,
      'remote',
      'companion.audio_route_updated',
      updated.headsetLabel,
      'PERSONAL',
      'SUCCESS',
      {
        mode: updated.mode,
        micRelayEnabled: updated.micRelayEnabled,
        ttsPlaybackOnPhone: updated.ttsPlaybackOnPhone,
      }
    );
    return updated;
  }

  public authenticateCompanionBearer(
    rawToken: string,
    requiredScope?: RemoteScope
  ): { session: RemoteSessionRecord; device: PairedRemoteDevice } {
    const res = this.authenticateRemoteToken(rawToken);
    if (!this.state.remoteConfig.enabled || !this.remoteTunnelConnectedSince) {
      throw new Error('ERR_PERMISSION_DENIED: Outbound remote gateway tunnel is disconnected.');
    }
    if (requiredScope && !res.session.scopes.includes(requiredScope)) {
      throw new Error(`ERR_PERMISSION_DENIED: Companion token lacks '${requiredScope}' scope.`);
    }
    return res;
  }

  // ==================== Phase 12: Profiler, Red-Team Security Audit, Backup & Release Readiness ====================

  public async getProfilerSnapshot(): Promise<ProfilerSnapshot> {
    const mem = process.memoryUsage();
    const lagStart = performance.now();
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 10);
    });
    const eventLoopLagMs = Number(Math.max(0, performance.now() - lagStart - 10).toFixed(2));

    let pythonRssMb: number | null = null;
    let pythonPid: number | null = this.sidecarHealth.pid;
    let sidecarLatencyMs = 0;

    if (this.sidecarProc) {
      const rpcStart = performance.now();
      try {
        const res = await this.callSidecar('system.profile', {});
        sidecarLatencyMs = Number((performance.now() - rpcStart).toFixed(2));
        pythonRssMb =
          typeof res.pythonRssMb === 'number'
            ? res.pythonRssMb
            : typeof res.rssMb === 'number'
              ? res.rssMb
              : null;
        pythonPid =
          typeof res.pythonPid === 'number'
            ? res.pythonPid
            : typeof res.pid === 'number'
              ? res.pid
              : this.sidecarHealth.pid;
      } catch {
        sidecarLatencyMs = Number((performance.now() - rpcStart).toFixed(2));
      }
    }

    return {
      collectedAt: new Date().toISOString(),
      nodeHeapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(2)),
      nodeHeapTotalMb: Number((mem.heapTotal / (1024 * 1024)).toFixed(2)),
      nodeRssMb: Number((mem.rss / (1024 * 1024)).toFixed(2)),
      pythonRssMb,
      pythonPid,
      sidecarLatencyMs,
      eventLoopLagMs,
      uptimeSec: Math.round(process.uptime()),
      auditEntriesCount: this.state.auditLogs.length,
      workflowsCount: this.state.workflows.length,
      memoryItemsCount: this.state.memoryItems.length,
    };
  }

  public async runFullSecurityAudit(): Promise<SecurityAuditReport> {
    const checks: SecurityAuditCheck[] = [];
    let redTeamVectorsTested = 0;

    // 1. Host DLP scrubber verification across standard secret patterns
    const sampleSecrets = [
      'AIzaSyD-ExampleKeyValue1234567890ABCDEF',
      'sk-demoOpenAiKeyValue1234567890ABCD',
      'ghp_DemoGitHubToken1234567890ABCDEFGH',
      '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqh\n-----END PRIVATE KEY-----',
      'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.demo',
    ];
    let dlpPassed = true;
    for (const sample of sampleSecrets) {
      redTeamVectorsTested += 1;
      const scanned = redactSecrets(sample);
      if (scanned.redactedCount < 1 || scanned.sanitized === sample) {
        dlpPassed = false;
      }
    }
    checks.push({
      id: 'host_dlp_scrubber',
      category: 'OWASP',
      title: 'Host DLP secret scrubber across API keys, PEM blocks & Bearer tokens',
      passed: dlpPassed,
      severity: 'HIGH',
      detail: dlpPassed
        ? `All ${sampleSecrets.length} credential patterns scrubbed prior to persistence & memory writes.`
        : 'One or more secret patterns bypassed Host DLP redaction.',
    });

    // 2. Hash-chained audit log integrity
    const chain = verifyAuditChainRecords(this.state.auditLogs);
    checks.push({
      id: 'audit_chain_integrity',
      category: 'OWASP',
      title: 'SHA-256 tamper-evident audit ledger continuity',
      passed: chain.valid,
      severity: 'HIGH',
      detail: chain.valid
        ? `Verified continuous hash chain across ${chain.checkedRows} persisted audit entries.`
        : `Hash chain break detected at sequence #${chain.brokenAtSeq}.`,
    });

    // 3. Remote gateway zero-open-ports & Emergency Stop lockdown check
    const remote = this.getRemoteStatus();
    const zeroPorts = remote.rawInboundPortsExposed === false && remote.config.rawInboundPortsExposed === false;
    checks.push({
      id: 'zero_inbound_ports',
      category: 'CRYPTO_TRANSPORT',
      title: 'Outbound-only relay topology & zero raw inbound listening ports',
      passed: zeroPorts,
      severity: 'HIGH',
      detail: zeroPorts
        ? `Verified rawInboundPortsExposed=false (${remote.config.relayMode}, cipher AES-256-GCM-HKDF).`
        : 'Inbound port posture violated.',
    });

    // 4. Dependency & .env.example literal secret hygiene scan
    let nodeDepsCount = 0;
    const pkgPath = path.resolve(process.cwd(), 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        nodeDepsCount =
          Object.keys(pkg.dependencies ?? {}).length + Object.keys(pkg.devDependencies ?? {}).length;
      } catch {
        nodeDepsCount = 0;
      }
    }
    const lockfilePresent =
      fs.existsSync(path.resolve(process.cwd(), 'bun.lock')) ||
      fs.existsSync(path.resolve(process.cwd(), 'package-lock.json'));
    let envExampleLeaks = 0;
    const envExamplePath = path.resolve(process.cwd(), '.env.example');
    if (fs.existsSync(envExamplePath)) {
      const envExampleRaw = fs.readFileSync(envExamplePath, 'utf8');
      envExampleLeaks = redactSecrets(envExampleRaw).redactedCount;
    }
    checks.push({
      id: 'dependency_supply_chain',
      category: 'DEPENDENCY',
      title: 'Lockfile presence & zero literal secrets in .env.example',
      passed: lockfilePresent && envExampleLeaks === 0,
      severity: 'MEDIUM',
      detail: `Lockfile=${lockfilePresent ? 'present' : 'missing'}, packages=${nodeDepsCount}, envExampleLeaks=${envExampleLeaks}.`,
    });

    // 5. Python sidecar red-team adversarial suite
    if (this.sidecarProc) {
      try {
        const res = await this.callSidecar('security.redteam_audit', {});
        const sidecarChecks = Array.isArray(res.checks) ? (res.checks as SecurityAuditCheck[]) : [];
        redTeamVectorsTested +=
          typeof res.vectorsTested === 'number'
            ? res.vectorsTested
            : typeof res.redTeamVectorsTested === 'number'
              ? res.redTeamVectorsTested
              : sidecarChecks.length;
        for (const chk of sidecarChecks) {
          checks.push(chk);
        }
      } catch (err) {
        checks.push({
          id: 'sidecar_redteam_rpc',
          category: 'PROMPT_INJECTION',
          title: 'Python sidecar adversarial red-team test suite',
          passed: false,
          severity: 'HIGH',
          detail: err instanceof Error ? err.message : 'Sidecar red-team RPC unavailable.',
        });
      }
    } else {
      checks.push({
        id: 'sidecar_redteam_rpc',
        category: 'PROMPT_INJECTION',
        title: 'Python sidecar adversarial red-team test suite',
        passed: false,
        severity: 'MEDIUM',
        detail: 'Python sidecar unavailable during audit run.',
      });
    }

    const passedCount = checks.filter((c) => c.passed).length;
    const report: SecurityAuditReport = {
      id: `sec_${crypto.randomUUID().slice(0, 12)}`,
      runAt: new Date().toISOString(),
      overallPassed: checks.every((c) => c.passed),
      passedCount,
      totalCount: checks.length,
      redTeamVectorsTested,
      dependencySummary: {
        nodeDependenciesCount: nodeDepsCount,
        lockfilePresent,
        pythonStdlibFootprint: true,
        hardcodedSecretsDetected: envExampleLeaks,
      },
      checks,
    };

    this.lastSecurityAuditReport = report;
    this.appendAudit(
      'user:ui',
      'security',
      'security.full_audit_run',
      report.id,
      'PERSONAL',
      report.overallPassed ? 'SUCCESS' : 'FAILED',
      {
        passedCount: report.passedCount,
        totalCount: report.totalCount,
        redTeamVectorsTested: report.redTeamVectorsTested,
      }
    );

    return report;
  }

  public createStateBackupSnapshot(): {
    backupFile: string;
    bytes: number;
    sha256: string;
    createdAt: string;
  } {
    const createdAt = new Date().toISOString();
    const stamp = createdAt.replace(/[:.]/g, '-');
    const filename = `state-backup-${stamp}.json.bak`;
    const resolvedBackupPath = path.resolve(this.dataDir, filename);
    const dirWithSep = this.dataDir.endsWith(path.sep) ? this.dataDir : `${this.dataDir}${path.sep}`;
    if (!resolvedBackupPath.startsWith(dirWithSep)) {
      throw new Error('ERR_PATH_CONFINEMENT: Backup destination escapes host data directory.');
    }

    const serialized = JSON.stringify({ exportedAt: createdAt, version: '1.0.0', state: this.state }, null, 2);
    const scrubbed = redactSecrets(serialized).sanitized;
    fs.writeFileSync(resolvedBackupPath, scrubbed, 'utf8');
    const bytes = Buffer.byteLength(scrubbed, 'utf8');
    const sha256 = crypto.createHash('sha256').update(scrubbed, 'utf8').digest('hex');
    this.lastBackupFilename = filename;

    this.appendAudit(
      'user:ui',
      'security',
      'security.backup_created',
      filename,
      'CONFIDENTIAL',
      'SUCCESS',
      { bytes, sha256Prefix: sha256.slice(0, 16) }
    );

    return {
      backupFile: filename,
      bytes,
      sha256,
      createdAt,
    };
  }

  public getReleaseReadiness(): ReleaseReadinessChecklist {
    const rootDir = process.cwd();
    const pkgPath = path.resolve(rootDir, 'package.json');
    const tauriPath = path.resolve(rootDir, 'src-tauri/tauri.conf.json');
    const androidGradlePath = path.resolve(rootDir, 'apps/android-companion/app/build.gradle.kts');
    const deploymentDocPath = path.resolve(rootDir, 'docs/DEPLOYMENT.md');
    const manualDocPath = path.resolve(rootDir, 'docs/USER_MANUAL.md');
    const changelogPath = path.resolve(rootDir, 'CHANGELOG.md');

    let version = '0.0.0';
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
        version = pkg.version ?? '0.0.0';
      } catch {
        version = '0.0.0';
      }
    }

    let tauriConfigured = false;
    let nsisAndMsiTargetsReady = false;
    let updaterEd25519Configured = false;
    if (fs.existsSync(tauriPath)) {
      tauriConfigured = true;
      try {
        const tauri = JSON.parse(fs.readFileSync(tauriPath, 'utf8')) as {
          bundle?: { targets?: string | string[] };
          plugins?: { updater?: { active?: boolean; pubkey?: string } };
        };
        const targets = tauri.bundle?.targets;
        nsisAndMsiTargetsReady =
          Array.isArray(targets) && targets.includes('nsis') && targets.includes('msi');
        updaterEd25519Configured = Boolean(
          tauri.plugins?.updater?.active && typeof tauri.plugins.updater.pubkey === 'string'
        );
      } catch {
        nsisAndMsiTargetsReady = false;
      }
    }

    const chain = verifyAuditChainRecords(this.state.auditLogs);

    return {
      version,
      phase: 12,
      tauriConfigured,
      nsisAndMsiTargetsReady,
      updaterEd25519Configured,
      androidCompanionScaffoldReady: fs.existsSync(androidGradlePath),
      auditChainValid: chain.valid,
      securityAuditPassed: this.lastSecurityAuditReport?.overallPassed ?? null,
      lastBackupFile: this.lastBackupFilename,
      artifacts: [
        { name: 'Windows Tauri Manifest', path: 'src-tauri/tauri.conf.json', verified: tauriConfigured },
        { name: 'Android Companion Gradle', path: 'apps/android-companion/app/build.gradle.kts', verified: fs.existsSync(androidGradlePath) },
        { name: 'Deployment & Runbook', path: 'docs/DEPLOYMENT.md', verified: fs.existsSync(deploymentDocPath) },
        { name: 'Operator User Manual', path: 'docs/USER_MANUAL.md', verified: fs.existsSync(manualDocPath) },
        { name: 'Release Changelog', path: 'CHANGELOG.md', verified: fs.existsSync(changelogPath) },
      ],
    };
  }

  // ==================== Global System-Wide Control, Context & Router ====================

  public getGlobalControls(): GlobalControlSettings {
    return {
      ...this.state.globalControls,
      globalEmergencyStop: this.emergencyStopActive || this.state.globalControls.globalEmergencyStop,
    };
  }

  public async updateGlobalControls(input: unknown): Promise<GlobalControlSettings> {
    const partial = GlobalControlSettingsSchema.partial().parse(input);
    const next: GlobalControlSettings = {
      ...this.state.globalControls,
      ...partial,
    };
    this.state.globalControls = next;

    if (partial.globalEmergencyStop === true) {
      await this.triggerEmergencyStop('ui', 'Global Emergency Stop switch enabled');
    } else if (partial.globalEmergencyStop === false && this.emergencyStopActive) {
      await this.resetEmergencyStop();
    }

    if (partial.wakeWordDetection !== undefined) {
      this.state.voiceConfig = {
        ...this.state.voiceConfig,
        wakeWordEnabled: next.wakeWordDetection,
      };
    }

    if (partial.activeMicrophone !== undefined) {
      this.state.voiceConfig = {
        ...this.state.voiceConfig,
        inputDeviceLabel: next.activeMicrophone,
      };
      this.state.settings = {
        ...this.state.settings,
        audioInputDevice: next.activeMicrophone,
      };
      if (next.activeMicrophone.toLowerCase() === 'none' || !next.globalVoiceControl) {
        this.micActive = false;
        if (this.sidecarProc) {
          await this.callSidecar('voice.stop_mic', {}).catch(() => undefined);
        }
      }
    }

    if (partial.globalVoiceControl === false) {
      this.micActive = false;
      if (this.sidecarProc) {
        await this.callSidecar('voice.stop_mic', {}).catch(() => undefined);
      }
    }

    if (partial.activeCamera !== undefined) {
      if (next.activeCamera) {
        this.state.visionCalibration = {
          ...this.state.visionCalibration,
          deviceId: next.activeCamera,
        };
      }
      if (!next.activeCamera && this.cameraActive) {
        await this.stopCamera().catch(() => undefined);
      }
    }

    if (
      partial.globalGestureControl === false ||
      partial.activeCamera === null ||
      partial.activeCamera === ''
    ) {
      if (this.sidecarProc) {
        await this.callSidecar('desktop.execute', {
          action: 'mouse.up',
          params: { x: 0.5, y: 0.5, button: 'left' },
          allowedExecutables: [],
        }).catch(() => undefined);
        await this.callSidecar('vision.background_state', {
          globalGestureControl: next.globalGestureControl,
          activeCamera: next.activeCamera,
          backgroundOperation: next.backgroundOperation,
        }).catch(() => undefined);
      }
      if (partial.activeCamera === null || partial.activeCamera === '') {
        this.cameraActive = false;
      }
    } else if (this.sidecarProc) {
      await this.callSidecar('vision.background_state', {
        globalGestureControl: next.globalGestureControl,
        activeCamera: next.activeCamera,
        backgroundOperation: next.backgroundOperation,
      }).catch(() => undefined);
    }

    this.persistState();
    this.appendAudit(
      'user:ui',
      'security',
      'system.global_controls_updated',
      'global-controls',
      'PERSONAL',
      'SUCCESS',
      { ...next }
    );
    return this.getGlobalControls();
  }

  public setLifecyclePhase(phase: 'FOREGROUND' | 'BACKGROUND_TRAY'): BackgroundServiceSnapshot {
    if (this.lifecyclePhase !== 'STOPPED' && this.lifecyclePhase !== 'SHUTTING_DOWN') {
      this.lifecyclePhase = phase;
    }
    this.appendAudit(
      'user:ui',
      'security',
      'system.lifecycle_phase',
      this.lifecyclePhase,
      'PERSONAL',
      'SUCCESS',
      { lifecyclePhase: this.lifecyclePhase, backgroundOperation: this.state.globalControls.backgroundOperation }
    );
    return this.getBackgroundServicesSnapshot();
  }

  public async getActiveWindowContext(): Promise<ActiveWindowContext> {
    if (this.sidecarProc) {
      try {
        const raw = await this.callSidecar('desktop.active_context', {});
        return ActiveWindowContextSchema.parse(raw);
      } catch {
        // Fallback cleanly to current desktop snapshot below
      }
    }
    return {
      hwnd: '0x001A01',
      title: 'JARVIS Command Center',
      processName: 'jarvis.exe',
      appCategory: 'unknown',
      monitorId: 'mon_1',
      virtualDesktopId: 'vd_1',
      isElevated: false,
      isLockScreen: false,
      uiaAvailable: false,
      supportedContextualActions: ['window_switch_previous', 'desktop_next', 'desktop_previous'],
      capturedAt: new Date().toISOString(),
    };
  }

  public async setDesktopTestContext(input: {
    activeTitle?: string;
    activeProcess?: string;
    isLockScreen?: boolean;
    virtualDesktopId?: string;
  }): Promise<ActiveWindowContext> {
    const raw = await this.callSidecar('desktop.set_test_context', input);
    return ActiveWindowContextSchema.parse(raw);
  }

  public async reportVoiceDeviceEvent(input: unknown): Promise<BackgroundServiceSnapshot> {
    const evt = VoiceDeviceEventSchema.parse(input);
    const nowIso = new Date().toISOString();
    if (evt.eventType === 'DISCONNECTED' || evt.eventType === 'DEVICE_LOST') {
      this.voiceRecoveryState = {
        ...this.voiceRecoveryState,
        recoveryStatus: 'FALLBACK_ACTIVE',
        bluetoothDeviceActive: evt.fallbackDeviceLabel.toLowerCase().includes('bluetooth'),
        reconnectCount: this.voiceRecoveryState.reconnectCount + 1,
        lastDisconnectReason: `Audio device lost: ${evt.deviceLabel}`,
        lastRecoveredAt: nowIso,
      };
      this.state.globalControls = {
        ...this.state.globalControls,
        activeMicrophone: evt.fallbackDeviceLabel,
      };
      this.state.voiceConfig = {
        ...this.state.voiceConfig,
        inputDeviceLabel: evt.fallbackDeviceLabel,
      };
      this.micActive = !this.emergencyStopActive && this.state.globalControls.globalVoiceControl;
    } else {
      this.voiceRecoveryState = {
        ...this.voiceRecoveryState,
        recoveryStatus: 'READY',
        bluetoothDeviceActive: evt.isBluetooth || evt.deviceLabel.toLowerCase().includes('bluetooth'),
        reconnectCount: this.voiceRecoveryState.reconnectCount + 1,
        lastRecoveredAt: nowIso,
      };
      this.state.globalControls = {
        ...this.state.globalControls,
        activeMicrophone: evt.deviceLabel,
      };
      this.state.voiceConfig = {
        ...this.state.voiceConfig,
        inputDeviceLabel: evt.deviceLabel,
      };
      this.micActive = !this.emergencyStopActive && this.state.globalControls.globalVoiceControl;
    }

    if (this.sidecarProc) {
      await this.callSidecar('voice.device_event', evt).catch(() => undefined);
    }

    this.persistState();
    this.appendAudit(
      'user:voice',
      'voice',
      `voice.device_${evt.eventType.toLowerCase()}`,
      evt.deviceLabel,
      'PERSONAL',
      'SUCCESS',
      {
        eventType: evt.eventType,
        activeMicrophone: this.state.globalControls.activeMicrophone,
        reconnectCount: this.voiceRecoveryState.reconnectCount,
        recoveryStatus: this.voiceRecoveryState.recoveryStatus,
      }
    );
    return this.getBackgroundServicesSnapshot();
  }

  public async routeGlobalCommand(input: unknown): Promise<UnifiedCommandResult> {
    const req = UnifiedCommandRequestSchema.parse(input);
    const activeContext = await this.getActiveWindowContext();
    const controls = this.getGlobalControls();
    const bgRunning =
      !this.emergencyStopActive &&
      controls.backgroundOperation &&
      ((controls.globalGestureControl && Boolean(controls.activeCamera) && this.cameraActive) ||
        (controls.globalVoiceControl && this.micActive));

    const route = resolveCanonicalCommand(
      req,
      activeContext,
      controls,
      this.emergencyStopActive,
      this.state.voiceConfig.wakeWordPhrase
    );

    if (route.errorCode === 'ERR_UNTRUSTED_AUDIO_ORIGIN') {
      this.voiceRecoveryState.blockedMediaAudioCount += 1;
    }

    this.totalRoutedCommands += 1;
    const nowIso = new Date().toISOString();

    if (!route.accepted || !route.action) {
      this.lastRouteDecision = {
        modality: req.modality,
        intent: route.intent,
        accepted: false,
        reason: route.reason ?? route.summary,
        timestamp: nowIso,
      };
      this.appendAudit(
        `user:${req.modality}`,
        'desktop',
        'command.route_blocked',
        req.rawInput.slice(0, 80),
        'PERSONAL',
        'DENIED',
        {
          modality: req.modality,
          intent: route.intent,
          errorCode: route.errorCode,
          appCategory: activeContext.appCategory,
          processName: activeContext.processName,
        }
      );
      return buildBlockedUnifiedResult(req.modality, route, activeContext, bgRunning);
    }

    if (route.action === 'system.emergency_stop') {
      await this.triggerEmergencyStop(
        req.modality === 'text' ? 'ui' : 'hotkey',
        `Emergency Stop via ${req.modality}: ${req.rawInput.slice(0, 80)}`
      );
      this.lastRouteDecision = {
        modality: req.modality,
        intent: route.intent,
        accepted: true,
        reason: route.summary,
        timestamp: nowIso,
      };
      return {
        accepted: true,
        status: 'EXECUTED',
        modality: req.modality,
        intent: route.intent,
        action: 'system.emergency_stop',
        summary: route.summary,
        activeContext,
        snapshot: null,
        approval: null,
        requiresConfirmation: false,
        backgroundServicesRunning: false,
      };
    }

    try {
      const desktopSource =
        req.modality === 'gesture' ? 'gesture' : req.modality === 'voice' ? 'voice' : 'ui';
      const execResult = await this.executeDesktopAction({
        action: route.action,
        params: route.params,
        source: desktopSource,
      });

      this.lastRouteDecision = {
        modality: req.modality,
        intent: route.intent,
        accepted: true,
        reason: route.summary,
        timestamp: nowIso,
      };

      return {
        accepted: true,
        status: execResult.status,
        modality: req.modality,
        intent: route.intent,
        action: route.action,
        summary: route.summary,
        activeContext,
        snapshot: execResult.snapshot,
        approval: execResult.approval,
        requiresConfirmation: execResult.status === 'PENDING_APPROVAL',
        backgroundServicesRunning: bgRunning,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Routed execution failed.';
      const code = msg.startsWith('ERR_LOCK_SCREEN_ACTIVE')
        ? 'ERR_LOCK_SCREEN_ACTIVE'
        : msg.startsWith('ERR_EMERGENCY_STOP_ACTIVE')
          ? 'ERR_EMERGENCY_STOP_ACTIVE'
          : msg.startsWith('ERR_SECRET_DETECTED')
            ? 'ERR_SECRET_DETECTED'
            : 'ERR_PERMISSION_DENIED';
      this.lastRouteDecision = {
        modality: req.modality,
        intent: route.intent,
        accepted: false,
        reason: msg,
        timestamp: nowIso,
      };
      return {
        accepted: false,
        status: 'BLOCKED',
        modality: req.modality,
        intent: route.intent,
        action: route.action,
        summary: msg,
        activeContext,
        snapshot: null,
        approval: null,
        requiresConfirmation: false,
        errorCode: code,
        backgroundServicesRunning: bgRunning,
      };
    }
  }

  public getBackgroundServicesSnapshot(): BackgroundServiceSnapshot {
    const controls = this.getGlobalControls();
    const gestureRunning =
      this.lifecyclePhase !== 'STOPPED' &&
      !this.emergencyStopActive &&
      controls.globalGestureControl &&
      Boolean(controls.activeCamera) &&
      this.cameraActive;
    const voiceRunning =
      this.lifecyclePhase !== 'STOPPED' &&
      !this.emergencyStopActive &&
      controls.globalVoiceControl &&
      this.micActive;
    return {
      lifecyclePhase: this.lifecyclePhase,
      globalControls: controls,
      gestureService: {
        running: gestureRunning,
        cameraActive: this.cameraActive,
        deviceLabel: this.cameraDeviceLabel,
        calibrationPreserved: Boolean(this.state.visionCalibration.calibratedAt),
        framesProcessed: 0,
        pauseReason: this.emergencyStopActive
          ? 'EMERGENCY_STOP'
          : !controls.globalGestureControl
            ? 'GLOBAL_GESTURE_DISABLED'
            : !controls.activeCamera
              ? 'CAMERA_DISABLED'
              : null,
      },
      voiceService: {
        running: voiceRunning,
        micActive: this.micActive,
        mode: this.micActive
          ? controls.wakeWordDetection
            ? 'WAKE_WORD'
            : 'PUSH_TO_TALK'
          : 'OFF',
        deviceLabel: controls.activeMicrophone,
        bluetoothDeviceActive: this.voiceRecoveryState.bluetoothDeviceActive,
        recoveryStatus: this.voiceRecoveryState.recoveryStatus,
        reconnectCount: this.voiceRecoveryState.reconnectCount,
        lastDisconnectReason: this.voiceRecoveryState.lastDisconnectReason,
        lastRecoveredAt: this.voiceRecoveryState.lastRecoveredAt,
        blockedMediaAudioCount: this.voiceRecoveryState.blockedMediaAudioCount,
      },
      router: {
        totalRouted: this.totalRoutedCommands,
        lastDecision: this.lastRouteDecision,
      },
    };
  }

  public async shutdownHost(reason = 'Operator requested full JARVIS exit & hardware shutdown'): Promise<{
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
    this.lifecyclePhase = 'SHUTTING_DOWN';
    const stoppedAt = new Date().toISOString();

    if (this.sidecarProc) {
      await this.callSidecar('desktop.execute', {
        action: 'mouse.up',
        params: { x: 0.5, y: 0.5, button: 'left' },
        allowedExecutables: [],
      }).catch(() => undefined);
      await this.callSidecar('core.shutdown', { reason }).catch(() => undefined);
    }

    this.cameraActive = false;
    this.cameraDeviceLabel = null;
    this.micActive = false;

    let cancelledTerminalJobs = 0;
    for (const job of this.state.terminalJobs) {
      if (job.status === 'RUNNING' || job.status === 'PENDING_APPROVAL') {
        job.status = 'CANCELLED';
        job.finishedAt = stoppedAt;
        cancelledTerminalJobs += 1;
      }
    }

    let cancelledWorkflowRuns = 0;
    for (const run of this.state.workflowRuns) {
      if (run.status === 'RUNNING' || run.status === 'PAUSED' || run.status === 'AWAITING_APPROVAL') {
        run.status = 'CANCELLED';
        run.finishedAt = stoppedAt;
        cancelledWorkflowRuns += 1;
        this.wakeRunWaiter(run.id);
      }
    }

    this.state.remoteConfig = { ...this.state.remoteConfig, enabled: false };
    this.remoteTunnelConnectedSince = null;
    this.remotePairingTickets.clear();
    this.remoteChallenges.clear();
    let revokedRemoteSessions = 0;
    for (const sess of this.state.remoteSessions) {
      if (sess.status === 'ACTIVE') {
        sess.status = 'REVOKED';
        sess.revokedAt = stoppedAt;
        revokedRemoteSessions += 1;
      }
    }

    this.lifecyclePhase = 'STOPPED';
    this.appendAudit(
      'user:ui',
      'security',
      'system.full_shutdown',
      'jarvis-host',
      'PERSONAL',
      'SUCCESS',
      {
        reason,
        cameraStopped: true,
        micStopped: true,
        inputsReleased: true,
        revokedRemoteSessions,
        cancelledTerminalJobs,
        cancelledWorkflowRuns,
      }
    );
    this.persistState();

    return {
      shutdown: true,
      lifecyclePhase: this.lifecyclePhase,
      cameraActive: false,
      micActive: false,
      inputsReleased: true,
      revokedRemoteSessions,
      cancelledTerminalJobs,
      cancelledWorkflowRuns,
      calibrationSaved: Boolean(this.state.visionCalibration.calibratedAt),
    };
  }
}
