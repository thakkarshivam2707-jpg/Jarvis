import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  AiChatMessage,
  AiPlan,
  AiPromptRequest,
  AllowedApp,
  AllowedAppInput,
  ApprovalRequest,
  AuditLogEntry,
  BrowserConfirmationPrompt,
  CameraLifecycleRequest,
  CompanionAudioRoute,
  CompanionAudioRouteInput,
  CompanionPushAlert,
  DEFAULT_COMPANION_AUDIO_ROUTE,
  DEFAULT_GESTURE_CONFIG,
  DEFAULT_SETTINGS,
  DEFAULT_VISION_CALIBRATION,
  DEFAULT_VOICE_CONFIG,
  DesktopActionRequest,
  DesktopSnapshot,
  GestureEngineConfig,
  GestureEvaluationSnapshot,
  GestureProfile,
  GestureProfileInput,
  HandLandmark,
  MemoryItem,
  MemoryItemInput,
  PageId,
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
  TrackedHand,
  VisionCalibrationProfile,
  VoiceCapabilityMatrix,
  VoiceConfig,
  VoiceDetectResult,
  VoiceSpeakerProfile,
  WorkflowDefinition,
  WorkflowDefinitionInput,
  WorkflowRun,
} from '../../packages/shared-contracts/src/index';
import { ipcClient } from '../services/ipcClient';
import {
  LocalVoicePipeline,
  compareVoiceSignatures,
  enrollSpeakerVoice,
  openExternalSearchUrl,
  probeBrowserVoiceCapabilities,
} from '../voice/voiceController';
import { LocalGestureEngine } from '../gesture/gestureEngine';
import { LocalHandTracker } from '../vision/localHandTracker';
import { PAGE_MANIFEST } from '../../packages/shared-contracts/src/index';

export interface CameraDeviceOption {
  deviceId: string;
  label: string;
}

interface JarvisContextValue {
  activePage: PageId;
  setActivePage: (page: PageId) => void;
  status: SystemStatus | null;
  settings: SettingsMap;
  visionCalibration: VisionCalibrationProfile;
  gestureConfig: GestureEngineConfig;
  gestureProfiles: GestureProfile[];
  liveHands: TrackedHand[];
  setLiveHands: React.Dispatch<React.SetStateAction<TrackedHand[]>>;
  gestureSnapshot: GestureEvaluationSnapshot | null;
  setGestureSnapshot: React.Dispatch<React.SetStateAction<GestureEvaluationSnapshot | null>>;
  desktopState: DesktopSnapshot | null;
  allowedApps: AllowedApp[];
  approvals: ApprovalRequest[];
  gestureControlArmed: boolean;
  setGestureControlArmed: React.Dispatch<React.SetStateAction<boolean>>;
  voiceConfig: VoiceConfig;
  voiceCapabilities: VoiceCapabilityMatrix | null;
  voiceRms: number;
  voiceVadActive: boolean;
  voiceSpeaking: boolean;
  voiceProcessing: boolean;
  voiceTranscript: string;
  voiceReply: string | null;
  voiceDetection: VoiceDetectResult | null;
  voiceNotice: string | null;
  voiceError: string | null;
  cameraRunning: boolean;
  cameraStream: MediaStream | null;
  cameraDevices: CameraDeviceOption[];
  selectedCameraId: string;
  setSelectedCameraId: React.Dispatch<React.SetStateAction<string>>;
  cameraInitializing: boolean;
  cameraError: string | null;
  cameraFps: number;
  cameraInferenceMs: number;
  lastGestureFeedback: string | null;
  airCursorPos: { x: number; y: number } | null;
  workspaceZoom: number;
  setWorkspaceZoom: React.Dispatch<React.SetStateAction<number>>;
  lastVoiceMatchScore: number | null;
  voiceEnrolling: boolean;
  voiceEnrollProgress: number;
  pendingBrowserPrompt: BrowserConfirmationPrompt | null;
  lastSearchUrl: string | null;
  popoutHudOpen: boolean;
  openPopoutVoiceHud: () => Promise<boolean>;
  closePopoutVoiceHud: () => void;
  enrollMyVoice: () => Promise<VoiceSpeakerProfile>;
  clearVoiceProfile: () => Promise<void>;
  confirmBrowserFallback: (decision: 'CONFIRM' | 'CANCEL') => Promise<void>;
  policies: PermissionPolicy[];
  auditLogs: AuditLogEntry[];
  aiPlans: AiPlan[];
  aiMessages: AiChatMessage[];
  aiTools: ToolDefinition[];
  ollamaAvailable: boolean;
  ollamaModels: string[];
  terminalRunners: TerminalRunnerCapability[];
  terminalJobs: TerminalJob[];
  screenCapabilities: ScreenCapabilityMatrix | null;
  screenAnalyses: ScreenAnalysisResult[];
  memoryItems: MemoryItem[];
  workflows: WorkflowDefinition[];
  workflowRuns: WorkflowRun[];
  proactiveSuggestions: ProactiveSuggestion[];
  remoteStatus: RemoteGatewayStatus | null;
  remoteDevices: PairedRemoteDevice[];
  remoteSessions: RemoteSessionRecord[];
  companionAlerts: CompanionPushAlert[];
  companionAudioRoute: CompanionAudioRoute;
  companionSseConnected: boolean;
  mobileCompanionMode: boolean;
  setMobileCompanionMode: React.Dispatch<React.SetStateAction<boolean>>;
  loading: boolean;
  error: string | null;
  hudVisible: boolean;
  setHudVisible: React.Dispatch<React.SetStateAction<boolean>>;
  minimizedToTray: boolean;
  setMinimizedToTray: React.Dispatch<React.SetStateAction<boolean>>;
  windowMaximized: boolean;
  setWindowMaximized: React.Dispatch<React.SetStateAction<boolean>>;
  refreshAll: () => Promise<void>;
  triggerEmergencyStop: (source: 'ui' | 'hotkey' | 'tray', reason?: string) => Promise<void>;
  resetEmergencyStop: () => Promise<void>;
  saveSettings: (next: SettingsMap) => Promise<void>;
  createPolicy: (input: PermissionPolicyInput) => Promise<void>;
  removePolicy: (id: string) => Promise<void>;
  verifyChain: () => Promise<{ valid: boolean; checkedRows: number; brokenAtSeq: number | null }>;
  startCameraSession: (req: CameraLifecycleRequest) => Promise<void>;
  stopCameraSession: () => Promise<void>;
  refreshCameraDevices: () => Promise<void>;
  startLocalCamera: () => Promise<void>;
  stopLocalCamera: () => Promise<void>;
  reinitializeCameraTracker: (calibration: VisionCalibrationProfile) => Promise<void>;
  saveVisionCalibration: (
    profile: VisionCalibrationProfile,
    landmarks?: HandLandmark[]
  ) => Promise<VisionCalibrationProfile>;
  saveGestureConfig: (config: GestureEngineConfig) => Promise<void>;
  createGestureProfile: (input: GestureProfileInput) => Promise<void>;
  editGestureProfile: (id: string, input: GestureProfileInput) => Promise<void>;
  removeGestureProfile: (id: string) => Promise<void>;
  runDesktopAction: (req: DesktopActionRequest) => Promise<{
    status: 'EXECUTED' | 'PENDING_APPROVAL';
    approval: ApprovalRequest | null;
    snapshot: DesktopSnapshot | null;
  }>;
  decideApprovalRequest: (id: string, decision: 'APPROVE' | 'DENY') => Promise<void>;
  addAllowlistedApp: (input: AllowedAppInput) => Promise<void>;
  removeAllowlistedApp: (id: string) => Promise<void>;
  saveVoiceConfig: (config: VoiceConfig) => Promise<void>;
  refreshVoiceCapabilities: () => Promise<void>;
  startVoiceCapture: (mode: 'WAKE_WORD' | 'PUSH_TO_TALK') => Promise<boolean>;
  stopVoiceCapture: () => Promise<void>;
  analyzeVoiceTranscript: (text: string, speakReply?: boolean) => Promise<VoiceDetectResult>;
  speakText: (text: string, langCode?: string) => void;
  interruptSpeech: () => void;
  submitAiCommand: (req: AiPromptRequest) => Promise<AiPlan>;
  executePlan: (planId: string) => Promise<AiPlan>;
  rejectPlan: (planId: string) => Promise<void>;
  clearAiSession: () => Promise<void>;
  proposeTerminal: (input: TerminalProposalInput) => Promise<{ job: TerminalJob; approval: ApprovalRequest }>;
  pollTerminal: (jobId: string) => Promise<TerminalJob>;
  cancelTerminal: (jobId: string) => Promise<TerminalJob>;
  analyzeScreen: (req: Partial<ScreenAnalysisRequest>) => Promise<ScreenAnalysisResult>;
  proposeCloudScreen: (req: Partial<ScreenAnalysisRequest>) => Promise<{ result: ScreenAnalysisResult; approval: ApprovalRequest }>;
  saveMemoryItem: (input: MemoryItemInput, existingId?: string) => Promise<MemoryItem>;
  deleteMemoryItem: (id: string) => Promise<void>;
  purgeMemory: () => Promise<{ purgedCount: number }>;
  exportMemory: () => Promise<{ exportedAt: string; count: number; json: string }>;
  createWorkflow: (input: WorkflowDefinitionInput) => Promise<WorkflowDefinition>;
  updateWorkflow: (id: string, input: WorkflowDefinitionInput) => Promise<WorkflowDefinition>;
  toggleWorkflowPause: (id: string, paused: boolean) => Promise<WorkflowDefinition>;
  deleteWorkflow: (id: string) => Promise<void>;
  runWorkflow: (id: string, triggerSource?: 'manual' | 'trigger_match' | 'suggestion') => Promise<WorkflowRun>;
  pauseWorkflowRun: (id: string) => Promise<WorkflowRun>;
  resumeWorkflowRun: (id: string) => Promise<WorkflowRun>;
  cancelWorkflowRun: (id: string) => Promise<WorkflowRun>;
  refreshSuggestions: () => Promise<void>;
  saveRemoteConfig: (config: RemoteGatewayConfig) => Promise<RemoteGatewayConfig>;
  connectRemoteGateway: () => Promise<RemoteGatewayStatus>;
  disconnectRemoteGateway: (reason?: string) => Promise<RemoteGatewayStatus>;
  runRemotePostureAudit: () => Promise<RemotePostureCheck[]>;
  issuePairingTicket: (scopes?: RemoteScope[]) => Promise<RemotePairingTicket>;
  completeDevicePairing: (input: RemotePairCompleteInput) => Promise<PairedRemoteDevice>;
  revokeRemoteDevice: (id: string) => Promise<void>;
  revokeRemoteSession: (id: string) => Promise<void>;
  runRemoteGatewayCommand: (token: string, cmd: RemoteCommandRequest) => Promise<Record<string, unknown>>;
  refreshRemoteState: () => Promise<void>;
  acknowledgeCompanionAlert: (id: string, remoteToken?: string) => Promise<CompanionPushAlert>;
  saveCompanionAudioRoute: (input: CompanionAudioRouteInput, remoteToken?: string) => Promise<CompanionAudioRoute>;
  profilerSnapshot: ProfilerSnapshot | null;
  securityReport: SecurityAuditReport | null;
  releaseReadiness: ReleaseReadinessChecklist | null;
  refreshProfiler: () => Promise<ProfilerSnapshot>;
  runSecurityAudit: () => Promise<SecurityAuditReport>;
  createSystemBackup: () => Promise<{
    backupFile: string;
    bytes: number;
    sha256: string;
    createdAt: string;
  }>;
  refreshReleaseReadiness: () => Promise<ReleaseReadinessChecklist>;
}

const JarvisContext = createContext<JarvisContextValue | null>(null);

export function JarvisProvider({ children }: { children: React.ReactNode }) {
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [settings, setSettings] = useState<SettingsMap>(DEFAULT_SETTINGS);
  const [visionCalibration, setVisionCalibration] = useState<VisionCalibrationProfile>(
    DEFAULT_VISION_CALIBRATION
  );
  const [gestureConfig, setGestureConfig] = useState<GestureEngineConfig>(DEFAULT_GESTURE_CONFIG);
  const [gestureProfiles, setGestureProfiles] = useState<GestureProfile[]>([]);
  const [liveHands, setLiveHands] = useState<TrackedHand[]>([]);
  const [gestureSnapshot, setGestureSnapshot] = useState<GestureEvaluationSnapshot | null>(null);
  const [desktopState, setDesktopState] = useState<DesktopSnapshot | null>(null);
  const [allowedApps, setAllowedApps] = useState<AllowedApp[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [gestureControlArmed, setGestureControlArmed] = useState<boolean>(false);
  const [voiceConfig, setVoiceConfig] = useState<VoiceConfig>(DEFAULT_VOICE_CONFIG);
  const [voiceCapabilities, setVoiceCapabilities] = useState<VoiceCapabilityMatrix | null>(null);
  const [voiceRms, setVoiceRms] = useState<number>(0);
  const [voiceVadActive, setVoiceVadActive] = useState<boolean>(false);
  const [voiceSpeaking, setVoiceSpeaking] = useState<boolean>(false);
  const [voiceProcessing, setVoiceProcessing] = useState<boolean>(false);
  const [voiceTranscript, setVoiceTranscript] = useState<string>('');
  const [voiceReply, setVoiceReply] = useState<string | null>(null);
  const [voiceDetection, setVoiceDetection] = useState<VoiceDetectResult | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const voicePipelineRef = useRef<LocalVoicePipeline>(new LocalVoicePipeline());
  const activeVoiceModeRef = useRef<'WAKE_WORD' | 'PUSH_TO_TALK'>('PUSH_TO_TALK');
  const utteranceBusyRef = useRef<boolean>(false);

  const [cameraRunning, setCameraRunning] = useState<boolean>(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraDevices, setCameraDevices] = useState<CameraDeviceOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [cameraInitializing, setCameraInitializing] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraFps, setCameraFps] = useState<number>(0);
  const [cameraInferenceMs, setCameraInferenceMs] = useState<number>(0);
  const [lastGestureFeedback, setLastGestureFeedback] = useState<string | null>(null);
  const [airCursorPos, setAirCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [workspaceZoom, setWorkspaceZoom] = useState<number>(1);
  const [lastVoiceMatchScore, setLastVoiceMatchScore] = useState<number | null>(null);
  const [voiceEnrolling, setVoiceEnrolling] = useState<boolean>(false);
  const [voiceEnrollProgress, setVoiceEnrollProgress] = useState<number>(0);
  const [pendingBrowserPrompt, setPendingBrowserPrompt] =
    useState<BrowserConfirmationPrompt | null>(null);
  const [lastSearchUrl, setLastSearchUrl] = useState<string | null>(null);
  const [popoutHudOpen, setPopoutHudOpen] = useState<boolean>(false);
  const awakeUntilMsRef = useRef<number>(0);
  const pipWindowRef = useRef<Window | null>(null);
  const autoWakeAttemptedRef = useRef<boolean>(false);

  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraTrackerRef = useRef<LocalHandTracker | null>(null);
  const gestureEngineRef = useRef<LocalGestureEngine>(new LocalGestureEngine());
  const cameraRafRef = useRef<number | null>(null);
  const lastGestureDispatchMsRef = useRef<number>(0);
  const lastWindowCycleIdxRef = useRef<number>(0);
  const lastTabSwitchMsRef = useRef<number>(0);
  const lastAirCursorUpdateMsRef = useRef<number>(0);
  const [policies, setPolicies] = useState<PermissionPolicy[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [aiPlans, setAiPlans] = useState<AiPlan[]>([]);
  const [aiMessages, setAiMessages] = useState<AiChatMessage[]>([]);
  const [aiTools, setAiTools] = useState<ToolDefinition[]>([]);
  const [ollamaAvailable, setOllamaAvailable] = useState<boolean>(false);
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [terminalRunners, setTerminalRunners] = useState<TerminalRunnerCapability[]>([]);
  const [terminalJobs, setTerminalJobs] = useState<TerminalJob[]>([]);
  const [screenCapabilities, setScreenCapabilities] = useState<ScreenCapabilityMatrix | null>(null);
  const [screenAnalyses, setScreenAnalyses] = useState<ScreenAnalysisResult[]>([]);
  const [memoryItems, setMemoryItems] = useState<MemoryItem[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowDefinition[]>([]);
  const [workflowRuns, setWorkflowRuns] = useState<WorkflowRun[]>([]);
  const [proactiveSuggestions, setProactiveSuggestions] = useState<ProactiveSuggestion[]>([]);
  const [remoteStatus, setRemoteStatus] = useState<RemoteGatewayStatus | null>(null);
  const [remoteDevices, setRemoteDevices] = useState<PairedRemoteDevice[]>([]);
  const [remoteSessions, setRemoteSessions] = useState<RemoteSessionRecord[]>([]);
  const [companionAlerts, setCompanionAlerts] = useState<CompanionPushAlert[]>([]);
  const [companionAudioRoute, setCompanionAudioRoute] = useState<CompanionAudioRoute>(
    DEFAULT_COMPANION_AUDIO_ROUTE
  );
  const [companionSseConnected, setCompanionSseConnected] = useState<boolean>(false);
  const [mobileCompanionMode, setMobileCompanionMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('companion') === '1';
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [hudVisible, setHudVisible] = useState<boolean>(false);
  const [minimizedToTray, setMinimizedToTray] = useState<boolean>(false);
  const [windowMaximized, setWindowMaximized] = useState<boolean>(true);
  const [profilerSnapshot, setProfilerSnapshot] = useState<ProfilerSnapshot | null>(null);
  const [securityReport, setSecurityReport] = useState<SecurityAuditReport | null>(null);
  const [releaseReadiness, setReleaseReadiness] = useState<ReleaseReadinessChecklist | null>(null);

  const refreshVoiceCapabilities = useCallback(async () => {
    try {
      const probe = probeBrowserVoiceCapabilities();
      const matrix = await ipcClient.getVoiceCapabilities(probe);
      setVoiceCapabilities(matrix);
    } catch {
      // Ignore capability probe failures before handshake completes
    }
  }, []);

  const refreshAll = useCallback(async () => {
    try {
      const probe = probeBrowserVoiceCapabilities();
      const displaySupported =
        typeof navigator !== 'undefined' &&
        Boolean(navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices);
      const [
        nextStatus,
        nextSettings,
        nextCalibration,
        nextGestureConfig,
        nextGestureProfiles,
        nextDesktopState,
        nextAllowedApps,
        nextApprovals,
        nextVoiceConfig,
        nextVoiceCaps,
        nextPolicies,
        nextAudit,
        nextAiState,
        nextAiTools,
        nextTermCaps,
        nextTermJobs,
        nextScreenCaps,
        nextScreenAnalyses,
        nextMemory,
        nextWorkflows,
        nextWorkflowRuns,
        nextSuggestions,
        nextRemoteStatus,
        nextRemoteDevices,
        nextRemoteSessions,
        nextCompanionAlerts,
        nextCompanionAudioRoute,
        nextProfiler,
        nextReadiness,
      ] = await Promise.all([
        ipcClient.getStatus(),
        ipcClient.getSettings(),
        ipcClient.getVisionCalibration(),
        ipcClient.getGestureConfig(),
        ipcClient.listGestureProfiles(),
        ipcClient.getDesktopState().catch(() => null),
        ipcClient.listAllowedApps(),
        ipcClient.listApprovals(),
        ipcClient.getVoiceConfig(),
        ipcClient.getVoiceCapabilities(probe).catch(() => null),
        ipcClient.listPolicies(),
        ipcClient.queryAudit(),
        ipcClient.getAiState(),
        ipcClient.listAiTools().catch(() => null),
        ipcClient.getTerminalCapabilities().catch(() => null),
        ipcClient.listTerminalJobs().catch(() => []),
        ipcClient.getScreenCapabilities(displaySupported).catch(() => null),
        ipcClient.listScreenAnalyses().catch(() => []),
        ipcClient.listMemoryItems().catch(() => []),
        ipcClient.listWorkflows().catch(() => []),
        ipcClient.listWorkflowRuns().catch(() => []),
        ipcClient.getProactiveSuggestions().catch(() => []),
        ipcClient.getRemoteStatus().catch(() => null),
        ipcClient.listRemoteDevices().catch(() => []),
        ipcClient.listRemoteSessions().catch(() => []),
        ipcClient.listCompanionAlerts().catch(() => []),
        ipcClient.getCompanionAudioRoute().catch(() => DEFAULT_COMPANION_AUDIO_ROUTE),
        ipcClient.getProfilerSnapshot().catch(() => null),
        ipcClient.getReleaseReadiness().catch(() => null),
      ]);
      setStatus(nextStatus);
      setSettings(nextSettings);
      setVisionCalibration(nextCalibration);
      setGestureConfig(nextGestureConfig);
      setGestureProfiles(nextGestureProfiles);
      setDesktopState(nextDesktopState);
      setAllowedApps(nextAllowedApps);
      setApprovals(nextApprovals);
      setVoiceConfig(nextVoiceConfig);
      if (nextVoiceCaps) setVoiceCapabilities(nextVoiceCaps);
      setPolicies(nextPolicies);
      setAuditLogs(nextAudit);
      setAiPlans(nextAiState.plans);
      setAiMessages(nextAiState.messages);
      if (nextAiTools) {
        setAiTools(nextAiTools.tools);
        setOllamaAvailable(nextAiTools.ollamaAvailable);
        setOllamaModels(nextAiTools.ollamaModels);
      }
      if (nextTermCaps) {
        setTerminalRunners(nextTermCaps.runners);
      }
      setTerminalJobs(nextTermJobs);
      if (nextScreenCaps) {
        setScreenCapabilities(nextScreenCaps);
      }
      setScreenAnalyses(nextScreenAnalyses);
      setMemoryItems(nextMemory);
      setWorkflows(nextWorkflows);
      setWorkflowRuns(nextWorkflowRuns);
      setProactiveSuggestions(nextSuggestions);
      if (nextRemoteStatus) setRemoteStatus(nextRemoteStatus);
      setRemoteDevices(nextRemoteDevices);
      setRemoteSessions(nextRemoteSessions);
      setCompanionAlerts(nextCompanionAlerts);
      setCompanionAudioRoute(nextCompanionAudioRoute);
      if (nextProfiler) setProfilerSnapshot(nextProfiler);
      if (nextReadiness) setReleaseReadiness(nextReadiness);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach local JARVIS host');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let stopSse: (() => void) | null = null;
    void (async () => {
      try {
        await ipcClient.handshake();
        await refreshAll();
        stopSse = ipcClient.streamCompanionEvents(
          (evt) => {
            if (evt.type === 'connected') {
              setCompanionSseConnected(true);
              return;
            }
            if (evt.type === 'audio.route_changed') {
              void ipcClient
                .getCompanionAudioRoute()
                .then(setCompanionAudioRoute)
                .catch(() => undefined);
              return;
            }
            if (
              evt.type === 'approval.created' ||
              evt.type === 'approval.updated' ||
              evt.type === 'emergency.stop' ||
              evt.type === 'emergency.reset' ||
              evt.type === 'session.revoked' ||
              evt.type === 'device.revoked'
            ) {
              void Promise.all([
                ipcClient.getStatus().then(setStatus).catch(() => undefined),
                ipcClient.listApprovals().then(setApprovals).catch(() => undefined),
                ipcClient.listCompanionAlerts().then(setCompanionAlerts).catch(() => undefined),
                ipcClient.getRemoteStatus().then(setRemoteStatus).catch(() => undefined),
                ipcClient.listRemoteDevices().then(setRemoteDevices).catch(() => undefined),
                ipcClient.listRemoteSessions().then(setRemoteSessions).catch(() => undefined),
              ]);
            }
          },
          undefined,
          () => setCompanionSseConnected(false)
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Handshake failed');
        setLoading(false);
      }
    })();

    const onVoicesChanged = () => {
      void refreshVoiceCapabilities();
    };
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', onVoicesChanged);
    }

    const interval = setInterval(() => {
      void ipcClient.getStatus().then(setStatus).catch(() => undefined);
    }, 6000);
    return () => {
      stopSse?.();
      setCompanionSseConnected(false);
      clearInterval(interval);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.removeEventListener?.('voiceschanged', onVoicesChanged);
      }
      if (cameraRafRef.current !== null) {
        cancelAnimationFrame(cameraRafRef.current);
        cameraRafRef.current = null;
      }
      if (cameraStreamRef.current) {
        for (const t of cameraStreamRef.current.getTracks()) t.stop();
        cameraStreamRef.current = null;
      }
      cameraTrackerRef.current?.dispose();
      voicePipelineRef.current.stop();
      voicePipelineRef.current.stopSpeaking();
    };
  }, [refreshAll, refreshVoiceCapabilities]);

  const stopCameraHardwareLocally = useCallback(() => {
    if (cameraRafRef.current !== null) {
      cancelAnimationFrame(cameraRafRef.current);
      cameraRafRef.current = null;
    }
    if (cameraStreamRef.current) {
      for (const track of cameraStreamRef.current.getTracks()) {
        track.stop();
      }
      cameraStreamRef.current = null;
    }
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
    gestureEngineRef.current.reset();
    setCameraStream(null);
    setLiveHands([]);
    setGestureSnapshot(null);
    setCameraFps(0);
    setCameraInferenceMs(0);
    setCameraRunning(false);
    setAirCursorPos(null);
  }, []);

  const triggerEmergencyStop = useCallback(
    async (source: 'ui' | 'hotkey' | 'tray', reason = 'Operator engaged Emergency Stop') => {
      setGestureControlArmed(false);
      stopCameraHardwareLocally();
      voicePipelineRef.current.stop();
      voicePipelineRef.current.stopSpeaking();
      setVoiceSpeaking(false);
      setVoiceVadActive(false);
      setVoiceRms(0);
      const next = await ipcClient.triggerEmergencyStop(source, reason);
      setStatus(next);
      const [nextAudit, nextRuns, nextSugs, nextRemoteStatus, nextRemoteSessions] = await Promise.all([
        ipcClient.queryAudit(),
        ipcClient.listWorkflowRuns().catch(() => []),
        ipcClient.getProactiveSuggestions().catch(() => []),
        ipcClient.getRemoteStatus().catch(() => null),
        ipcClient.listRemoteSessions().catch(() => []),
      ]);
      setAuditLogs(nextAudit);
      setWorkflowRuns(nextRuns);
      setProactiveSuggestions(nextSugs);
      if (nextRemoteStatus) setRemoteStatus(nextRemoteStatus);
      setRemoteSessions(nextRemoteSessions);
    },
    [stopCameraHardwareLocally]
  );

  const resetEmergencyStop = useCallback(async () => {
    const next = await ipcClient.resetEmergencyStop();
    setStatus(next);
    const nextAudit = await ipcClient.queryAudit();
    setAuditLogs(nextAudit);
  }, []);

  const saveSettings = useCallback(async (next: SettingsMap) => {
    const saved = await ipcClient.updateSettings(next);
    setSettings(saved);
    const [nextStatus, nextAudit] = await Promise.all([
      ipcClient.getStatus(),
      ipcClient.queryAudit(),
    ]);
    setStatus(nextStatus);
    setAuditLogs(nextAudit);
  }, []);

  const createPolicy = useCallback(async (input: PermissionPolicyInput) => {
    await ipcClient.addPolicy(input);
    const [nextPolicies, nextAudit] = await Promise.all([
      ipcClient.listPolicies(),
      ipcClient.queryAudit(),
    ]);
    setPolicies(nextPolicies);
    setAuditLogs(nextAudit);
  }, []);

  const removePolicy = useCallback(async (id: string) => {
    await ipcClient.deletePolicy(id);
    const [nextPolicies, nextAudit] = await Promise.all([
      ipcClient.listPolicies(),
      ipcClient.queryAudit(),
    ]);
    setPolicies(nextPolicies);
    setAuditLogs(nextAudit);
  }, []);

  const verifyChain = useCallback(async () => {
    const result = await ipcClient.verifyAuditChain();
    const [nextStatus, nextAudit] = await Promise.all([
      ipcClient.getStatus(),
      ipcClient.queryAudit(),
    ]);
    setStatus(nextStatus);
    setAuditLogs(nextAudit);
    return result;
  }, []);

  const startCameraSession = useCallback(async (req: CameraLifecycleRequest) => {
    const nextStatus = await ipcClient.startCamera(req);
    setStatus(nextStatus);
    const nextAudit = await ipcClient.queryAudit();
    setAuditLogs(nextAudit);
  }, []);

  const stopCameraSession = useCallback(async () => {
    const nextStatus = await ipcClient.stopCamera();
    setStatus(nextStatus);
    const nextAudit = await ipcClient.queryAudit();
    setAuditLogs(nextAudit);
  }, []);

  const refreshCameraDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = list
        .filter((d) => d.kind === 'videoinput' && Boolean(d.deviceId))
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera Device ${idx + 1}`,
        }));
      setCameraDevices(videoInputs);
      setSelectedCameraId((prev) => {
        if (prev && videoInputs.some((d) => d.deviceId === prev)) return prev;
        return videoInputs[0]?.deviceId ?? '';
      });
    } catch {
      // Enumeration may remain empty until permission is granted
    }
  }, []);

  useEffect(() => {
    void refreshCameraDevices();
    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!mediaDevices?.addEventListener) return;
    const onDeviceChange = () => void refreshCameraDevices();
    mediaDevices.addEventListener('devicechange', onDeviceChange);
    return () => {
      mediaDevices.removeEventListener('devicechange', onDeviceChange);
    };
  }, [refreshCameraDevices]);

  const stopLocalCamera = useCallback(async () => {
    stopCameraHardwareLocally();
    setLastGestureFeedback(null);
    await stopCameraSession().catch(() => undefined);
  }, [stopCameraHardwareLocally, stopCameraSession]);

  // Keep refs synced so persistent camera RAF loop never uses stale closures across tab switches
  const visionCalRef = useRef(visionCalibration);
  visionCalRef.current = visionCalibration;
  const gestureConfigRef = useRef(gestureConfig);
  gestureConfigRef.current = gestureConfig;
  const gestureProfilesRef = useRef(gestureProfiles);
  gestureProfilesRef.current = gestureProfiles;
  const gestureArmedRef = useRef(gestureControlArmed);
  gestureArmedRef.current = gestureControlArmed;
  const desktopStateRef = useRef(desktopState);
  desktopStateRef.current = desktopState;
  const emergencyStopRef = useRef(Boolean(status?.emergencyStopActive));
  emergencyStopRef.current = Boolean(status?.emergencyStopActive);
  const activePageRef = useRef(activePage);
  activePageRef.current = activePage;

  useEffect(() => {
    if (status?.emergencyStopActive && cameraRunning) {
      void stopLocalCamera();
    }
  }, [status?.emergencyStopActive, cameraRunning, stopLocalCamera]);

  const reinitializeCameraTracker = useCallback(async (calibration: VisionCalibrationProfile) => {
    if (cameraTrackerRef.current) {
      await cameraTrackerRef.current.ensureInitialized(calibration);
    }
  }, []);

  const saveVisionCalibration = useCallback(
    async (profile: VisionCalibrationProfile, landmarks?: HandLandmark[]) => {
      const saved = await ipcClient.updateVisionCalibration(profile, landmarks);
      setVisionCalibration(saved);
      if (cameraTrackerRef.current && cameraRunning) {
        await cameraTrackerRef.current.ensureInitialized(saved).catch(() => undefined);
      }
      const nextAudit = await ipcClient.queryAudit();
      setAuditLogs(nextAudit);
      return saved;
    },
    [cameraRunning]
  );

  const saveGestureConfig = useCallback(async (config: GestureEngineConfig) => {
    const saved = await ipcClient.updateGestureConfig(config);
    setGestureConfig(saved);
    const nextAudit = await ipcClient.queryAudit();
    setAuditLogs(nextAudit);
  }, []);

  const createGestureProfile = useCallback(async (input: GestureProfileInput) => {
    await ipcClient.addGestureProfile(input);
    const [nextProfiles, nextAudit] = await Promise.all([
      ipcClient.listGestureProfiles(),
      ipcClient.queryAudit(),
    ]);
    setGestureProfiles(nextProfiles);
    setAuditLogs(nextAudit);
  }, []);

  const editGestureProfile = useCallback(async (id: string, input: GestureProfileInput) => {
    await ipcClient.updateGestureProfile(id, input);
    const [nextProfiles, nextAudit] = await Promise.all([
      ipcClient.listGestureProfiles(),
      ipcClient.queryAudit(),
    ]);
    setGestureProfiles(nextProfiles);
    setAuditLogs(nextAudit);
  }, []);

  const removeGestureProfile = useCallback(async (id: string) => {
    await ipcClient.deleteGestureProfile(id);
    const [nextProfiles, nextAudit] = await Promise.all([
      ipcClient.listGestureProfiles(),
      ipcClient.queryAudit(),
    ]);
    setGestureProfiles(nextProfiles);
    setAuditLogs(nextAudit);
  }, []);

  const runDesktopAction = useCallback(async (req: DesktopActionRequest) => {
    const res = await ipcClient.executeDesktopAction(req);
    if (res.snapshot) {
      setDesktopState(res.snapshot);
    }
    const [nextStatus, nextApprovals, nextAudit] = await Promise.all([
      ipcClient.getStatus(),
      ipcClient.listApprovals(),
      ipcClient.queryAudit(),
    ]);
    setStatus(nextStatus);
    setApprovals(nextApprovals);
    setAuditLogs(nextAudit);
    return res;
  }, []);

  const decideApprovalRequest = useCallback(async (id: string, decision: 'APPROVE' | 'DENY') => {
    const res = await ipcClient.decideApproval(id, decision);
    if (res.snapshot) {
      setDesktopState(res.snapshot);
    }
    const [nextStatus, nextApprovals, nextAudit, nextAiState, nextJobs, nextScreens, nextRuns] = await Promise.all([
      ipcClient.getStatus(),
      ipcClient.listApprovals(),
      ipcClient.queryAudit(),
      ipcClient.getAiState(),
      ipcClient.listTerminalJobs().catch(() => []),
      ipcClient.listScreenAnalyses().catch(() => []),
      ipcClient.listWorkflowRuns().catch(() => []),
    ]);
    setStatus(nextStatus);
    setApprovals(nextApprovals);
    setAuditLogs(nextAudit);
    setAiPlans(nextAiState.plans);
    setAiMessages(nextAiState.messages);
    setTerminalJobs(nextJobs);
    setScreenAnalyses(nextScreens);
    setWorkflowRuns(nextRuns);
  }, []);

  const addAllowlistedApp = useCallback(async (input: AllowedAppInput) => {
    await ipcClient.addAllowedApp(input);
    const [nextApps, nextAudit] = await Promise.all([
      ipcClient.listAllowedApps(),
      ipcClient.queryAudit(),
    ]);
    setAllowedApps(nextApps);
    setAuditLogs(nextAudit);
  }, []);

  const removeAllowlistedApp = useCallback(async (id: string) => {
    await ipcClient.deleteAllowedApp(id);
    const [nextApps, nextAudit] = await Promise.all([
      ipcClient.listAllowedApps(),
      ipcClient.queryAudit(),
    ]);
    setAllowedApps(nextApps);
    setAuditLogs(nextAudit);
  }, []);

  const saveVoiceConfig = useCallback(async (config: VoiceConfig) => {
    const saved = await ipcClient.updateVoiceConfig(config);
    setVoiceConfig(saved);
    const [nextSettings, nextAudit] = await Promise.all([
      ipcClient.getSettings(),
      ipcClient.queryAudit(),
    ]);
    setSettings(nextSettings);
    setAuditLogs(nextAudit);
  }, []);

  const interruptSpeech = useCallback(() => {
    voicePipelineRef.current.stopSpeaking();
    setVoiceSpeaking(false);
  }, []);

  const speakText = useCallback(
    (
      text: string,
      langCode?: string,
      audioFallback?: { audioBase64?: string | null; audioMimeType?: string | null }
    ) => {
      voicePipelineRef.current.speak(
        text,
        voiceConfig,
        langCode,
        setVoiceSpeaking,
        audioFallback
      );
    },
    [voiceConfig]
  );

  const lastFinalVoiceRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });

  const applyVoiceTurnResponse = useCallback(
    async (
      res: Awaited<ReturnType<typeof ipcClient.respondToVoiceCommand>>,
      speakReply: boolean
    ) => {
      setVoiceDetection(res.detection);
      setVoiceReply(res.replyText);
      setPendingBrowserPrompt(res.confirmationPrompt ?? null);
      if (res.clientOpenUrl) {
        setLastSearchUrl(res.clientOpenUrl);
        openExternalSearchUrl(res.clientOpenUrl);
      }

      if (
        res.detection.wakeWordDetected ||
        res.wakeTriggered ||
        res.actionTaken === 'WAKE_ACK' ||
        res.actionTaken === 'CONFIRM_REQUIRED'
      ) {
        awakeUntilMsRef.current = Date.now() + 22_000;
        if (voiceConfig.wakePopoutOnDetect) {
          setMinimizedToTray(false);
          setHudVisible(true);
          if (typeof window !== 'undefined') {
            try {
              window.focus();
            } catch {
              // ignore iframe focus block
            }
          }
          if (
            typeof document !== 'undefined' &&
            document.hidden &&
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted'
          ) {
            try {
              new Notification('JARVIS Awake', { body: res.replyText });
            } catch {
              // ignore
            }
          }
        }
      }

      if (res.navigateTo) {
        setActivePage(res.navigateTo);
      }

      const [nextStatus, nextAiState, nextApprovals, nextDesktop, nextAudit] = await Promise.all([
        ipcClient.getStatus().catch(() => null),
        ipcClient.getAiState().catch(() => null),
        ipcClient.listApprovals().catch(() => null),
        ipcClient.getDesktopState().catch(() => null),
        ipcClient.queryAudit().catch(() => null),
      ]);
      if (nextStatus) setStatus(nextStatus);
      if (nextAiState) {
        setAiPlans(nextAiState.plans);
        setAiMessages(nextAiState.messages);
      }
      if (nextApprovals) setApprovals(nextApprovals);
      if (nextDesktop) setDesktopState(nextDesktop);
      if (nextAudit) setAuditLogs(nextAudit);

      if (speakReply && res.actionTaken !== 'WAKE_WORD_IGNORED' && res.replyText) {
        voicePipelineRef.current.speak(
          res.replyText,
          voiceConfig,
          res.spokenLanguage,
          setVoiceSpeaking,
          {
            audioBase64: res.audioBase64,
            audioMimeType: res.audioMimeType,
          }
        );
      }
    },
    [voiceConfig]
  );

  const handleVoiceTurn = useCallback(
    async (
      text: string,
      opts: {
        mode?: 'WAKE_WORD' | 'PUSH_TO_TALK';
        speakReply?: boolean;
        skipSpeakerCheck?: boolean;
      } = {}
    ): Promise<VoiceDetectResult> => {
      setVoiceError(null);
      setVoiceTranscript(text);
      setVoiceProcessing(true);
      try {
        const now = Date.now();
        const isFollowUpWindow = now <= awakeUntilMsRef.current;
        const requestedMode = opts.mode ?? activeVoiceModeRef.current;

        // Enforce acoustic voiceprint verification in hands-free wake mode when enrolled
        if (
          requestedMode === 'WAKE_WORD' &&
          !opts.skipSpeakerCheck &&
          voiceConfig.requireSpeakerMatch &&
          voiceConfig.speakerProfile
        ) {
          const liveSig = voicePipelineRef.current.getRecentAcousticSignature();
          if (liveSig) {
            const matchScore = compareVoiceSignatures(liveSig, voiceConfig.speakerProfile);
            setLastVoiceMatchScore(matchScore);
            if (matchScore < voiceConfig.speakerProfile.similarityThreshold) {
              const msg = `Voiceprint mismatch (${Math.round(matchScore * 100)}% < ${Math.round(
                voiceConfig.speakerProfile.similarityThreshold * 100
              )}%). Ignoring speaker.`;
              setVoiceNotice(msg);
              return {
                language: voiceConfig.selectedLanguage,
                languageName: voiceConfig.selectedLanguage,
                script: 'Latin',
                confidence: matchScore,
                wakeWordDetected: false,
                commandText: text,
              };
            }
          }
        }

        const effectiveMode: 'WAKE_WORD' | 'PUSH_TO_TALK' =
          requestedMode === 'WAKE_WORD' && isFollowUpWindow ? 'PUSH_TO_TALK' : requestedMode;

        const hasBrowserVoices =
          typeof window !== 'undefined' &&
          'speechSynthesis' in window &&
          window.speechSynthesis.getVoices().length > 0;
        const shouldSpeak = opts.speakReply ?? true;
        const res = await ipcClient.respondToVoiceCommand({
          text,
          mode: effectiveMode,
          speakAudio: shouldSpeak && !hasBrowserVoices,
        });

        await applyVoiceTurnResponse(res, shouldSpeak);
        return res.detection;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to process voice command.';
        setVoiceError(msg);
        throw err;
      } finally {
        setVoiceProcessing(false);
      }
    },
    [applyVoiceTurnResponse, voiceConfig]
  );

  const confirmBrowserFallback = useCallback(
    async (decision: 'CONFIRM' | 'CANCEL') => {
      setVoiceProcessing(true);
      try {
        const res = await ipcClient.confirmVoiceBrowserFallback({ decision, speakAudio: false });
        await applyVoiceTurnResponse(res, true);
      } catch (err) {
        setVoiceError(err instanceof Error ? err.message : 'Confirmation failed.');
      } finally {
        setVoiceProcessing(false);
      }
    },
    [applyVoiceTurnResponse]
  );

  const analyzeVoiceTranscript = useCallback(
    async (text: string, speakReply = true) => {
      return handleVoiceTurn(text, { mode: 'PUSH_TO_TALK', speakReply, skipSpeakerCheck: true });
    },
    [handleVoiceTurn]
  );

  const stopVoiceCapture = useCallback(async () => {
    voicePipelineRef.current.stop();
    setVoiceVadActive(false);
    setVoiceRms(0);
    setVoiceNotice(null);
    const nextStatus = await ipcClient.stopMic().catch(() => null);
    if (nextStatus) setStatus(nextStatus);
    const nextAudit = await ipcClient.queryAudit().catch(() => null);
    if (nextAudit) setAuditLogs(nextAudit);
  }, []);

  const startVoiceCapture = useCallback(
    async (mode: 'WAKE_WORD' | 'PUSH_TO_TALK') => {
      setVoiceError(null);
      setVoiceNotice(null);
      if (status?.emergencyStopActive) {
        setVoiceError('Emergency Stop is active. Reset Emergency Stop before enabling the microphone.');
        return false;
      }
      activeVoiceModeRef.current = mode;
      if (voiceConfig.bargeInEnabled) {
        voicePipelineRef.current.stopSpeaking();
        setVoiceSpeaking(false);
      }
      if (
        typeof Notification !== 'undefined' &&
        Notification.permission === 'default' &&
        voiceConfig.wakePopoutOnDetect
      ) {
        void Notification.requestPermission().catch(() => undefined);
      }
      try {
        const deviceLabel = await voicePipelineRef.current.start(voiceConfig, mode, {
          onTelemetry: (rms, vad) => {
            setVoiceRms(rms);
            setVoiceVadActive(vad);
          },
          onTranscript: (text, isFinal) => {
            setVoiceTranscript(text);
            if (isFinal) {
              const now = Date.now();
              if (
                text === lastFinalVoiceRef.current.text &&
                now - lastFinalVoiceRef.current.at < 1500
              ) {
                return;
              }
              lastFinalVoiceRef.current = { text, at: now };
              void handleVoiceTurn(text, { mode, speakReply: true }).catch(() => undefined);
            }
          },
          onAudioUtterance: (wavBase64, mimeType) => {
            if (utteranceBusyRef.current) return;
            utteranceBusyRef.current = true;
            setVoiceNotice('Transcribing speech...');
            void ipcClient
              .transcribeVoiceAudio({
                audioBase64: wavBase64,
                mimeType,
                languageHint: voiceConfig.selectedLanguage,
              })
              .then(async (res) => {
                if (res.transcript.trim()) {
                  setVoiceNotice(null);
                  await handleVoiceTurn(res.transcript.trim(), { mode, speakReply: true });
                } else {
                  setVoiceNotice('Listening (VAD Audio Capture active)');
                }
              })
              .catch((err) => {
                setVoiceError(
                  err instanceof Error ? err.message : 'Unable to transcribe microphone audio.'
                );
              })
              .finally(() => {
                utteranceBusyRef.current = false;
              });
          },
          onBargeIn: () => {
            setVoiceSpeaking(false);
          },
          onError: (msg) => {
            setVoiceError(msg);
          },
          onStatusNotice: (notice) => {
            setVoiceNotice(notice);
          },
        });
        const nextStatus = await ipcClient.startMic({ mode, deviceLabel });
        setStatus(nextStatus);
        const nextAudit = await ipcClient.queryAudit().catch(() => null);
        if (nextAudit) setAuditLogs(nextAudit);
        return true;
      } catch (err) {
        voicePipelineRef.current.stop();
        setVoiceError(err instanceof Error ? err.message : 'Unable to start microphone.');
        return false;
      }
    },
    [handleVoiceTurn, status?.emergencyStopActive, voiceConfig]
  );

  const enrollMyVoice = useCallback(async () => {
    setVoiceError(null);
    setVoiceEnrolling(true);
    setVoiceEnrollProgress(0);
    const wasMicActive = Boolean(status?.micActive);
    if (wasMicActive) {
      await stopVoiceCapture();
    }
    const samplePhrase = `Hey ${voiceConfig.wakeWordPhrase || 'Jarvis'}, I am your operator`;
    try {
      const profile = await enrollSpeakerVoice({
        inputDeviceId: voiceConfig.inputDeviceId,
        samplePhrase,
        vadThreshold: voiceConfig.vadThreshold,
        durationMs: 3200,
        onProgress: (pct, rms) => {
          setVoiceEnrollProgress(pct);
          setVoiceRms(Number(rms.toFixed(4)));
          setVoiceVadActive(rms >= voiceConfig.vadThreshold);
        },
      });
      const updatedConfig: VoiceConfig = {
        ...voiceConfig,
        wakeWordEnabled: true,
        autoStartWakeListening: true,
        requireSpeakerMatch: true,
        speakerProfile: profile,
      };
      await saveVoiceConfig(updatedConfig);
      setVoiceNotice(
        `Voiceprint saved (${profile.pitchHz} Hz). Hands-free wake-word listening enabled automatically.`
      );
      await startVoiceCapture('WAKE_WORD').catch(() => undefined);
      return profile;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Voice enrollment failed.';
      setVoiceError(msg);
      throw err;
    } finally {
      setVoiceEnrolling(false);
      setVoiceEnrollProgress(0);
    }
  }, [saveVoiceConfig, startVoiceCapture, status?.micActive, stopVoiceCapture, voiceConfig]);

  const clearVoiceProfile = useCallback(async () => {
    await saveVoiceConfig({
      ...voiceConfig,
      requireSpeakerMatch: false,
      speakerProfile: null,
    });
    setLastVoiceMatchScore(null);
    setVoiceNotice('Stored voiceprint cleared.');
  }, [saveVoiceConfig, voiceConfig]);

  // Hands-free Auto-Start Wake Listening when voice profile or autoStartWakeListening is active
  useEffect(() => {
    if (loading || !status) return;
    if (
      status.emergencyStopActive ||
      status.micActive ||
      !voiceConfig.wakeWordEnabled ||
      !voiceConfig.autoStartWakeListening ||
      voiceEnrolling
    ) {
      return;
    }
    if (!autoWakeAttemptedRef.current) {
      autoWakeAttemptedRef.current = true;
      void startVoiceCapture('WAKE_WORD').then((ok) => {
        if (!ok) {
          setVoiceError(null);
          setVoiceNotice(
            'Click anywhere once to activate hands-free wake-word listening ("' +
              voiceConfig.wakeWordPhrase +
              '").'
          );
          const armOnGesture = () => {
            window.removeEventListener('pointerdown', armOnGesture);
            window.removeEventListener('keydown', armOnGesture);
            void startVoiceCapture('WAKE_WORD').catch(() => undefined);
          };
          window.addEventListener('pointerdown', armOnGesture, { once: true });
          window.addEventListener('keydown', armOnGesture, { once: true });
        }
      });
    }
  }, [loading, startVoiceCapture, status, voiceConfig, voiceEnrolling]);

  const closePopoutVoiceHud = useCallback(() => {
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      pipWindowRef.current.close();
    }
    pipWindowRef.current = null;
    setPopoutHudOpen(false);
  }, []);

  const openPopoutVoiceHud = useCallback(async () => {
    const docPip = (
      window as unknown as {
        documentPictureInPicture?: {
          requestWindow: (opts: { width: number; height: number }) => Promise<Window>;
        };
      }
    ).documentPictureInPicture;

    if (!docPip) {
      setHudVisible(true);
      setVoiceNotice(
        'Opened in-app Floating HUD (always-on-top browser Picture-in-Picture requires top-level Chromium/Edge or Windows Desktop host).'
      );
      return false;
    }

    try {
      if (pipWindowRef.current && !pipWindowRef.current.closed) {
        pipWindowRef.current.focus();
        setPopoutHudOpen(true);
        return true;
      }
      const pipWin = await docPip.requestWindow({ width: 380, height: 265 });
      pipWindowRef.current = pipWin;
      pipWin.document.title = 'JARVIS Voice HUD';
      pipWin.document.body.style.cssText =
        'margin:0;padding:12px;background:#050811;color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif;';
      pipWin.document.body.innerHTML = `<div id="jarvis-pip-root" style="display:flex;flex-direction:column;gap:8px;"></div>`;
      pipWin.addEventListener('pagehide', () => {
        pipWindowRef.current = null;
        setPopoutHudOpen(false);
      });
      setPopoutHudOpen(true);
      return true;
    } catch {
      setHudVisible(true);
      setVoiceNotice(
        'Opened in-app Floating HUD (pop-out Picture-in-Picture is blocked inside embedded preview iframes).'
      );
      return false;
    }
  }, []);

  // Keep OS-wide Document Picture-in-Picture Voice HUD synchronized live
  useEffect(() => {
    const pipWin = pipWindowRef.current;
    if (!popoutHudOpen || !pipWin || pipWin.closed) return;
    const root = pipWin.document.getElementById('jarvis-pip-root');
    if (!root) return;

    root.replaceChildren();
    const doc = pipWin.document;

    const header = doc.createElement('div');
    header.style.cssText =
      'display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid rgba(255,255,255,0.1);padding-bottom:6px;';
    const title = doc.createElement('strong');
    title.textContent = 'JARVIS VOICE HUD';
    title.style.cssText = 'font-size:12px;letter-spacing:0.06em;color:#67e8f9;';
    const badge = doc.createElement('span');
    badge.textContent = status?.emergencyStopActive
      ? 'STOPPED'
      : voiceProcessing
        ? 'Thinking'
        : status?.micActive
          ? voiceVadActive
            ? 'Speech Active'
            : 'Listening'
          : 'Mic Off';
    badge.style.cssText = 'font-size:11px;font-family:monospace;color:#a5f3fc;';
    header.append(title, badge);
    root.appendChild(header);

    const meterWrap = doc.createElement('div');
    meterWrap.style.cssText =
      'height:7px;background:#0b1221;border-radius:4px;overflow:hidden;border:1px solid rgba(255,255,255,0.1);';
    const meterFill = doc.createElement('div');
    meterFill.style.cssText = `height:100%;width:${Math.min(100, Math.round(voiceRms * 500))}%;background:${voiceVadActive ? '#22d3ee' : '#3b82f6'};transition:width 80ms;`;
    meterWrap.appendChild(meterFill);
    root.appendChild(meterWrap);

    if (voiceConfig.speakerProfile) {
      const sp = doc.createElement('div');
      sp.style.cssText = 'font-size:11px;color:#6ee7b7;font-family:monospace;';
      sp.textContent =
        lastVoiceMatchScore !== null
          ? `Voiceprint Verified (${Math.round(lastVoiceMatchScore * 100)}%)`
          : `Voiceprint Enrolled (${voiceConfig.speakerProfile.pitchHz} Hz)`;
      root.appendChild(sp);
    }

    const tx = doc.createElement('div');
    tx.style.cssText = 'font-size:11px;color:#cbd5e1;font-family:monospace;word-break:break-word;';
    tx.textContent = `Heard: ${voiceTranscript || `Say "${voiceConfig.wakeWordPhrase}"...`}`;
    root.appendChild(tx);

    if (voiceReply) {
      const rp = doc.createElement('div');
      rp.style.cssText =
        'font-size:11px;background:rgba(8,51,68,0.55);border:1px solid rgba(34,211,238,0.25);padding:6px 8px;border-radius:6px;color:#ecfeff;';
      rp.textContent = voiceReply;
      root.appendChild(rp);
    }

    if (pendingBrowserPrompt) {
      const confRow = doc.createElement('div');
      confRow.style.cssText = 'display:flex;gap:6px;';
      const yesBtn = doc.createElement('button');
      yesBtn.textContent = pendingBrowserPrompt.confirmLabel;
      yesBtn.style.cssText =
        'flex:1;padding:6px;border-radius:6px;border:1px solid rgba(34,211,238,0.45);background:rgba(6,182,212,0.25);color:#cffafe;font-size:11px;cursor:pointer;';
      yesBtn.onclick = () => void confirmBrowserFallback('CONFIRM');
      const noBtn = doc.createElement('button');
      noBtn.textContent = pendingBrowserPrompt.cancelLabel;
      noBtn.style.cssText =
        'padding:6px 10px;border-radius:6px;border:1px solid rgba(255,255,255,0.2);background:rgba(255,255,255,0.08);color:#e2e8f0;font-size:11px;cursor:pointer;';
      noBtn.onclick = () => void confirmBrowserFallback('CANCEL');
      confRow.append(yesBtn, noBtn);
      root.appendChild(confRow);
    }

    if (lastSearchUrl) {
      const link = doc.createElement('a');
      link.href = lastSearchUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Open Search Result in Browser';
      link.style.cssText = 'font-size:11px;color:#22d3ee;text-decoration:underline;';
      root.appendChild(link);
    }

    const controls = doc.createElement('div');
    controls.style.cssText = 'display:flex;gap:6px;margin-top:4px;';
    const micBtn = doc.createElement('button');
    micBtn.textContent = status?.micActive ? 'Stop Mic' : 'Start Wake Mic';
    micBtn.style.cssText =
      'flex:1;padding:6px;border-radius:6px;border:1px solid rgba(34,211,238,0.4);background:rgba(6,182,212,0.2);color:#cffafe;font-size:11px;cursor:pointer;';
    micBtn.onclick = () =>
      void (status?.micActive ? stopVoiceCapture() : startVoiceCapture('WAKE_WORD'));

    const stopBtn = doc.createElement('button');
    stopBtn.textContent = status?.emergencyStopActive ? 'Resume' : 'E-Stop';
    stopBtn.style.cssText =
      'padding:6px 10px;border-radius:6px;border:1px solid rgba(244,63,94,0.45);background:rgba(244,63,94,0.2);color:#ffe4e6;font-size:11px;cursor:pointer;';
    stopBtn.onclick = () =>
      void (status?.emergencyStopActive
        ? resetEmergencyStop()
        : triggerEmergencyStop('ui', 'E-Stop from Voice Popout HUD'));

    controls.append(micBtn, stopBtn);
    root.appendChild(controls);
  }, [
    confirmBrowserFallback,
    lastSearchUrl,
    lastVoiceMatchScore,
    pendingBrowserPrompt,
    popoutHudOpen,
    resetEmergencyStop,
    startVoiceCapture,
    status?.emergencyStopActive,
    status?.micActive,
    stopVoiceCapture,
    triggerEmergencyStop,
    voiceConfig.speakerProfile,
    voiceConfig.wakeWordPhrase,
    voiceProcessing,
    voiceReply,
    voiceRms,
    voiceTranscript,
    voiceVadActive,
  ]);

  const submitAiCommand = useCallback(async (req: AiPromptRequest) => {
    const res = await ipcClient.submitAiPrompt(req);
    setOllamaAvailable(res.ollamaAvailable);
    const [nextAiState, nextAudit] = await Promise.all([
      ipcClient.getAiState(),
      ipcClient.queryAudit(),
    ]);
    setAiPlans(nextAiState.plans);
    setAiMessages(nextAiState.messages);
    setAuditLogs(nextAudit);
    return res.plan;
  }, []);

  const executePlan = useCallback(async (planId: string) => {
    const res = await ipcClient.executeAiPlan(planId);
    if (res.desktopSnapshot) {
      setDesktopState(res.desktopSnapshot);
    }
    setApprovals(res.approvals);
    const [nextStatus, nextAiState, nextAudit] = await Promise.all([
      ipcClient.getStatus(),
      ipcClient.getAiState(),
      ipcClient.queryAudit(),
    ]);
    setStatus(nextStatus);
    setAiPlans(nextAiState.plans);
    setAiMessages(nextAiState.messages);
    setAuditLogs(nextAudit);
    return res.plan;
  }, []);

  const rejectPlan = useCallback(async (planId: string) => {
    await ipcClient.rejectAiPlan(planId);
    const [nextAiState, nextAudit] = await Promise.all([
      ipcClient.getAiState(),
      ipcClient.queryAudit(),
    ]);
    setAiPlans(nextAiState.plans);
    setAiMessages(nextAiState.messages);
    setAuditLogs(nextAudit);
  }, []);

  const clearAiSession = useCallback(async () => {
    const next = await ipcClient.clearAiSession();
    setAiPlans(next.plans);
    setAiMessages(next.messages);
    const nextAudit = await ipcClient.queryAudit();
    setAuditLogs(nextAudit);
  }, []);

  const proposeTerminal = useCallback(async (input: TerminalProposalInput) => {
    const res = await ipcClient.proposeTerminalCommand(input);
    const [nextStatus, nextApprovals, nextJobs, nextAudit] = await Promise.all([
      ipcClient.getStatus(),
      ipcClient.listApprovals(),
      ipcClient.listTerminalJobs(),
      ipcClient.queryAudit(),
    ]);
    setStatus(nextStatus);
    setApprovals(nextApprovals);
    setTerminalJobs(nextJobs);
    setAuditLogs(nextAudit);
    return res;
  }, []);

  const pollTerminal = useCallback(async (jobId: string) => {
    const updated = await ipcClient.pollTerminalJob(jobId);
    setTerminalJobs((prev) => prev.map((j) => (j.id === jobId ? updated : j)));
    return updated;
  }, []);

  const cancelTerminal = useCallback(async (jobId: string) => {
    const updated = await ipcClient.cancelTerminalJob(jobId);
    const [nextStatus, nextApprovals, nextJobs, nextAudit] = await Promise.all([
      ipcClient.getStatus(),
      ipcClient.listApprovals(),
      ipcClient.listTerminalJobs(),
      ipcClient.queryAudit(),
    ]);
    setStatus(nextStatus);
    setApprovals(nextApprovals);
    setTerminalJobs(nextJobs);
    setAuditLogs(nextAudit);
    return updated;
  }, []);

  const analyzeScreen = useCallback(async (req: Partial<ScreenAnalysisRequest>) => {
    const res = await ipcClient.analyzeScreen(req);
    const [nextStatus, nextAnalyses, nextAudit] = await Promise.all([
      ipcClient.getStatus(),
      ipcClient.listScreenAnalyses(),
      ipcClient.queryAudit(),
    ]);
    setStatus(nextStatus);
    setScreenAnalyses(nextAnalyses);
    setAuditLogs(nextAudit);
    return res.result;
  }, []);

  const proposeCloudScreen = useCallback(async (req: Partial<ScreenAnalysisRequest>) => {
    const res = await ipcClient.proposeCloudScreenAnalysis(req);
    const [nextStatus, nextApprovals, nextAnalyses, nextAudit] = await Promise.all([
      ipcClient.getStatus(),
      ipcClient.listApprovals(),
      ipcClient.listScreenAnalyses(),
      ipcClient.queryAudit(),
    ]);
    setStatus(nextStatus);
    setApprovals(nextApprovals);
    setScreenAnalyses(nextAnalyses);
    setAuditLogs(nextAudit);
    return res;
  }, []);

  const saveMemoryItem = useCallback(async (input: MemoryItemInput, existingId?: string) => {
    const item = existingId
      ? await ipcClient.updateMemoryItem(existingId, input)
      : await ipcClient.createMemoryItem(input);
    const [nextMemory, nextSugs, nextAudit] = await Promise.all([
      ipcClient.listMemoryItems(),
      ipcClient.getProactiveSuggestions().catch(() => []),
      ipcClient.queryAudit(),
    ]);
    setMemoryItems(nextMemory);
    setProactiveSuggestions(nextSugs);
    setAuditLogs(nextAudit);
    return item;
  }, []);

  const deleteMemoryItem = useCallback(async (id: string) => {
    await ipcClient.deleteMemoryItem(id);
    const [nextMemory, nextSugs, nextAudit] = await Promise.all([
      ipcClient.listMemoryItems(),
      ipcClient.getProactiveSuggestions().catch(() => []),
      ipcClient.queryAudit(),
    ]);
    setMemoryItems(nextMemory);
    setProactiveSuggestions(nextSugs);
    setAuditLogs(nextAudit);
  }, []);

  const purgeMemory = useCallback(async () => {
    const res = await ipcClient.purgeMemoryItems();
    const [nextMemory, nextSugs, nextAudit] = await Promise.all([
      ipcClient.listMemoryItems(),
      ipcClient.getProactiveSuggestions().catch(() => []),
      ipcClient.queryAudit(),
    ]);
    setMemoryItems(nextMemory);
    setProactiveSuggestions(nextSugs);
    setAuditLogs(nextAudit);
    return res;
  }, []);

  const exportMemory = useCallback(async () => {
    const res = await ipcClient.exportMemoryJson();
    const nextAudit = await ipcClient.queryAudit();
    setAuditLogs(nextAudit);
    return res;
  }, []);

  const refreshSuggestions = useCallback(async () => {
    const nextSugs = await ipcClient.getProactiveSuggestions().catch(() => []);
    setProactiveSuggestions(nextSugs);
  }, []);

  const createWorkflow = useCallback(async (input: WorkflowDefinitionInput) => {
    const wf = await ipcClient.createWorkflow(input);
    const [nextWfs, nextSugs, nextAudit] = await Promise.all([
      ipcClient.listWorkflows(),
      ipcClient.getProactiveSuggestions().catch(() => []),
      ipcClient.queryAudit(),
    ]);
    setWorkflows(nextWfs);
    setProactiveSuggestions(nextSugs);
    setAuditLogs(nextAudit);
    return wf;
  }, []);

  const updateWorkflow = useCallback(async (id: string, input: WorkflowDefinitionInput) => {
    const wf = await ipcClient.updateWorkflow(id, input);
    const [nextWfs, nextAudit] = await Promise.all([
      ipcClient.listWorkflows(),
      ipcClient.queryAudit(),
    ]);
    setWorkflows(nextWfs);
    setAuditLogs(nextAudit);
    return wf;
  }, []);

  const toggleWorkflowPause = useCallback(async (id: string, paused: boolean) => {
    const wf = await ipcClient.toggleWorkflowPause(id, paused);
    const [nextWfs, nextAudit] = await Promise.all([
      ipcClient.listWorkflows(),
      ipcClient.queryAudit(),
    ]);
    setWorkflows(nextWfs);
    setAuditLogs(nextAudit);
    return wf;
  }, []);

  const deleteWorkflow = useCallback(async (id: string) => {
    await ipcClient.deleteWorkflow(id);
    const [nextWfs, nextSugs, nextAudit] = await Promise.all([
      ipcClient.listWorkflows(),
      ipcClient.getProactiveSuggestions().catch(() => []),
      ipcClient.queryAudit(),
    ]);
    setWorkflows(nextWfs);
    setProactiveSuggestions(nextSugs);
    setAuditLogs(nextAudit);
  }, []);

  const runWorkflow = useCallback(
    async (id: string, triggerSource: 'manual' | 'trigger_match' | 'suggestion' = 'manual') => {
      const run = await ipcClient.runWorkflow(id, triggerSource);
      const [nextStatus, nextWfs, nextRuns, nextApprovals, nextDesktop, nextAudit] = await Promise.all([
        ipcClient.getStatus(),
        ipcClient.listWorkflows(),
        ipcClient.listWorkflowRuns(),
        ipcClient.listApprovals(),
        ipcClient.getDesktopState().catch(() => null),
        ipcClient.queryAudit(),
      ]);
      setStatus(nextStatus);
      setWorkflows(nextWfs);
      setWorkflowRuns(nextRuns);
      setApprovals(nextApprovals);
      if (nextDesktop) setDesktopState(nextDesktop);
      setAuditLogs(nextAudit);
      return run;
    },
    []
  );

  const pauseWorkflowRun = useCallback(async (id: string) => {
    const run = await ipcClient.pauseWorkflowRun(id);
    const [nextRuns, nextAudit] = await Promise.all([
      ipcClient.listWorkflowRuns(),
      ipcClient.queryAudit(),
    ]);
    setWorkflowRuns(nextRuns);
    setAuditLogs(nextAudit);
    return run;
  }, []);

  const resumeWorkflowRun = useCallback(async (id: string) => {
    const run = await ipcClient.resumeWorkflowRun(id);
    const [nextStatus, nextRuns, nextApprovals, nextAudit] = await Promise.all([
      ipcClient.getStatus(),
      ipcClient.listWorkflowRuns(),
      ipcClient.listApprovals(),
      ipcClient.queryAudit(),
    ]);
    setStatus(nextStatus);
    setWorkflowRuns(nextRuns);
    setApprovals(nextApprovals);
    setAuditLogs(nextAudit);
    return run;
  }, []);

  const cancelWorkflowRun = useCallback(async (id: string) => {
    const run = await ipcClient.cancelWorkflowRun(id);
    const [nextStatus, nextRuns, nextApprovals, nextAudit] = await Promise.all([
      ipcClient.getStatus(),
      ipcClient.listWorkflowRuns(),
      ipcClient.listApprovals(),
      ipcClient.queryAudit(),
    ]);
    setStatus(nextStatus);
    setWorkflowRuns(nextRuns);
    setApprovals(nextApprovals);
    setAuditLogs(nextAudit);
    return run;
  }, []);

  const refreshRemoteState = useCallback(async () => {
    const [
      nextRemoteStatus,
      nextDevices,
      nextSessions,
      nextStatus,
      nextApprovals,
      nextJobs,
      nextAlerts,
      nextAudioRoute,
      nextAudit,
    ] = await Promise.all([
      ipcClient.getRemoteStatus(),
      ipcClient.listRemoteDevices(),
      ipcClient.listRemoteSessions(),
      ipcClient.getStatus(),
      ipcClient.listApprovals(),
      ipcClient.listTerminalJobs().catch(() => []),
      ipcClient.listCompanionAlerts().catch(() => []),
      ipcClient.getCompanionAudioRoute().catch(() => DEFAULT_COMPANION_AUDIO_ROUTE),
      ipcClient.queryAudit(),
    ]);
    setRemoteStatus(nextRemoteStatus);
    setRemoteDevices(nextDevices);
    setRemoteSessions(nextSessions);
    setStatus(nextStatus);
    setApprovals(nextApprovals);
    setTerminalJobs(nextJobs);
    setCompanionAlerts(nextAlerts);
    setCompanionAudioRoute(nextAudioRoute);
    setAuditLogs(nextAudit);
  }, []);

  const saveRemoteConfig = useCallback(
    async (config: RemoteGatewayConfig) => {
      const saved = await ipcClient.updateRemoteConfig(config);
      await refreshRemoteState();
      return saved;
    },
    [refreshRemoteState]
  );

  const connectRemoteGateway = useCallback(async () => {
    const res = await ipcClient.connectRemoteGateway();
    await refreshRemoteState();
    return res;
  }, [refreshRemoteState]);

  const disconnectRemoteGateway = useCallback(
    async (reason?: string) => {
      const res = await ipcClient.disconnectRemoteGateway(reason);
      await refreshRemoteState();
      return res;
    },
    [refreshRemoteState]
  );

  const runRemotePostureAudit = useCallback(async () => {
    const checks = await ipcClient.runRemotePostureAudit();
    await refreshRemoteState();
    return checks;
  }, [refreshRemoteState]);

  const issuePairingTicket = useCallback(async (scopes?: RemoteScope[]) => {
    const ticket = await ipcClient.createPairingTicket(scopes);
    const nextAudit = await ipcClient.queryAudit();
    setAuditLogs(nextAudit);
    return ticket;
  }, []);

  const completeDevicePairing = useCallback(
    async (input: RemotePairCompleteInput) => {
      const dev = await ipcClient.completeDevicePairing(input);
      await refreshRemoteState();
      return dev;
    },
    [refreshRemoteState]
  );

  const revokeRemoteDevice = useCallback(
    async (id: string) => {
      await ipcClient.revokeRemoteDevice(id);
      await refreshRemoteState();
    },
    [refreshRemoteState]
  );

  const revokeRemoteSession = useCallback(
    async (id: string) => {
      await ipcClient.revokeRemoteSession(id);
      await refreshRemoteState();
    },
    [refreshRemoteState]
  );

  const runRemoteGatewayCommand = useCallback(
    async (token: string, cmd: RemoteCommandRequest) => {
      const res = await ipcClient.executeRemoteGatewayCommand(token, cmd);
      await refreshRemoteState();
      return res;
    },
    [refreshRemoteState]
  );

  const acknowledgeCompanionAlert = useCallback(
    async (id: string, remoteToken?: string) => {
      const updated = await ipcClient.acknowledgeCompanionAlert(id, remoteToken);
      await refreshRemoteState();
      return updated;
    },
    [refreshRemoteState]
  );

  const saveCompanionAudioRoute = useCallback(
    async (input: CompanionAudioRouteInput, remoteToken?: string) => {
      const updated = await ipcClient.updateCompanionAudioRoute(input, remoteToken);
      setCompanionAudioRoute(updated);
      await refreshRemoteState();
      return updated;
    },
    [refreshRemoteState]
  );

  const refreshProfiler = useCallback(async () => {
    const snap = await ipcClient.getProfilerSnapshot();
    setProfilerSnapshot(snap);
    return snap;
  }, []);

  const refreshReleaseReadiness = useCallback(async () => {
    const checklist = await ipcClient.getReleaseReadiness();
    setReleaseReadiness(checklist);
    return checklist;
  }, []);

  const runSecurityAudit = useCallback(async () => {
    const report = await ipcClient.runFullSecurityAudit();
    setSecurityReport(report);
    const [nextAudit, nextReadiness] = await Promise.all([
      ipcClient.queryAudit(),
      ipcClient.getReleaseReadiness(),
    ]);
    setAuditLogs(nextAudit);
    setReleaseReadiness(nextReadiness);
    return report;
  }, []);

  const createSystemBackup = useCallback(async () => {
    const res = await ipcClient.createStateBackup();
    const [nextAudit, nextReadiness] = await Promise.all([
      ipcClient.queryAudit(),
      ipcClient.getReleaseReadiness(),
    ]);
    setAuditLogs(nextAudit);
    setReleaseReadiness(nextReadiness);
    return res;
  }, []);

  // Poll active running terminal jobs periodically for live stdout/stderr streaming
  useEffect(() => {
    const hasRunning = terminalJobs.some((j) => j.status === 'RUNNING');
    if (!hasRunning) return;
    const timer = setInterval(() => {
      void ipcClient
        .listTerminalJobs()
        .then((nextJobs) => {
          setTerminalJobs(nextJobs);
          if (!nextJobs.some((j) => j.status === 'RUNNING')) {
            void ipcClient.queryAudit().then(setAuditLogs).catch(() => undefined);
          }
        })
        .catch(() => undefined);
    }, 350);
    return () => clearInterval(timer);
  }, [terminalJobs]);

  // Global Emergency Stop keyboard shortcut (Ctrl+Shift+Esc or Ctrl+Shift+X)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && (e.key === 'Escape' || e.key.toLowerCase() === 'x')) {
        e.preventDefault();
        void triggerEmergencyStop('hotkey', `Emergency hotkey (${e.key}) pressed`);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerEmergencyStop]);

  const startLocalCamera = useCallback(async () => {
    setCameraError(null);
    if (emergencyStopRef.current) {
      setCameraError('Emergency Stop is active. Reset Emergency Stop before enabling the camera.');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Browser camera API is unavailable in this environment.');
      return;
    }

    setCameraInitializing(true);
    try {
      const hasRealDeviceId =
        Boolean(selectedCameraId) &&
        selectedCameraId !== 'default' &&
        !selectedCameraId.startsWith('cam-');

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: hasRealDeviceId
            ? { deviceId: { exact: selectedCameraId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (primaryErr) {
        const errName = primaryErr instanceof Error ? primaryErr.name : '';
        if (errName === 'OverconstrainedError' || errName === 'NotFoundError' || errName === 'AbortError') {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw primaryErr;
        }
      }

      if (cameraStreamRef.current) {
        for (const t of cameraStreamRef.current.getTracks()) t.stop();
      }
      cameraStreamRef.current = stream;
      setCameraStream(stream);

      const track = stream.getVideoTracks()[0];
      const activeSettings = track?.getSettings?.();
      const resolvedDeviceId = activeSettings?.deviceId || (hasRealDeviceId ? selectedCameraId : 'default');
      const deviceLabel = track?.label || 'Local Webcam';

      if (activeSettings?.deviceId) {
        setSelectedCameraId(activeSettings.deviceId);
      }

      await refreshCameraDevices();

      const bgVideo = cameraVideoRef.current;
      if (bgVideo) {
        bgVideo.srcObject = stream;
        await bgVideo.play().catch(() => undefined);
      }

      try {
        await startCameraSession({
          deviceId: resolvedDeviceId,
          deviceLabel,
          maxHands: visionCalRef.current.maxHands,
        });
      } catch (hostErr) {
        const msg = hostErr instanceof Error ? hostErr.message : 'Host rejected camera session.';
        setCameraError(msg);
        for (const t of stream.getTracks()) t.stop();
        cameraStreamRef.current = null;
        setCameraStream(null);
        if (bgVideo) bgVideo.srcObject = null;
        return;
      }

      if (!cameraTrackerRef.current) {
        cameraTrackerRef.current = new LocalHandTracker();
      }
      let trackerReady = true;
      try {
        await cameraTrackerRef.current.ensureInitialized(visionCalRef.current);
      } catch {
        trackerReady = false;
        setCameraError(
          'Local camera is active, but the WASM HandLandmarker model failed to load in this browser context.'
        );
      }

      setCameraRunning(true);
      setGestureControlArmed(true);
      setLastGestureFeedback('Camera active — Gestures Armed (Air Cursor, Scroll, Pinch, Zoom)');
      if (!trackerReady) {
        return;
      }

      let frameCount = 0;
      let lastFpsStamp = performance.now();
      let lastVideoTime = -1;

      const loop = () => {
        const video = cameraVideoRef.current;
        const tracker = cameraTrackerRef.current;
        if (!video || !tracker || !cameraStreamRef.current) return;

        if (video.currentTime !== lastVideoTime && video.readyState >= 2) {
          lastVideoTime = video.currentTime;
          const t0 = performance.now();
          const hands = tracker.detectFrame(video, t0);
          const dt = performance.now() - t0;

          setLiveHands(hands);
          const snap = gestureEngineRef.current.evaluate(
            hands,
            t0,
            gestureConfigRef.current,
            gestureProfilesRef.current,
            emergencyStopRef.current
          );
          setGestureSnapshot(snap);

          const mirrored = visionCalRef.current.mirrored;
          const visualCursor = snap.cursor
            ? {
                x: Number((mirrored ? 1 - snap.cursor.x : snap.cursor.x).toFixed(4)),
                y: snap.cursor.y,
              }
            : null;

          if (
            gestureArmedRef.current &&
            !emergencyStopRef.current &&
            !snap.pausedByClutch &&
            visualCursor &&
            (snap.state === 'ACTIVATED' || snap.state === 'EXECUTING')
          ) {
            if (t0 - lastAirCursorUpdateMsRef.current >= 24) {
              lastAirCursorUpdateMsRef.current = t0;
              setAirCursorPos(visualCursor);
            }
          } else if (hands.length === 0 || snap.pausedByClutch || !gestureArmedRef.current) {
            if (t0 - lastAirCursorUpdateMsRef.current >= 90) {
              lastAirCursorUpdateMsRef.current = t0;
              setAirCursorPos(null);
            }
          }

          // Smooth immediate UI DOM execution (60fps scroll & two-hand zoom) independent of host IPC throttle
          if (
            gestureArmedRef.current &&
            !emergencyStopRef.current &&
            !snap.pausedByClutch &&
            (snap.state === 'ACTIVATED' || snap.state === 'EXECUTING')
          ) {
            if (
              snap.mappedAction === 'scroll' &&
              snap.scrollDelta &&
              Math.abs(snap.scrollDelta.dy) >= 0.0012
            ) {
              const pxDelta = Math.round(snap.scrollDelta.dy * 2200);
              const mainEl = document.querySelector('main');
              if (mainEl) {
                mainEl.scrollBy({ top: pxDelta, behavior: 'auto' });
              }
              window.scrollBy({ top: pxDelta, behavior: 'auto' });
              setLastGestureFeedback(`Two-Finger Scroll (${pxDelta > 0 ? 'Down' : 'Up'})`);
            } else if (snap.mappedAction === 'zoom_resize' && snap.zoomDelta !== null) {
              const delta = snap.zoomDelta;
              setWorkspaceZoom((prev) => {
                const next = Number(Math.min(1.45, Math.max(0.75, prev + delta * 1.8)).toFixed(2));
                setLastGestureFeedback(`Two-Hand Zoom -> ${Math.round(next * 100)}%`);
                return next;
              });
            }
          }

          // Handle Open Palm toggle_gesture_control when camera is running
          if (
            !emergencyStopRef.current &&
            snap.state === 'ACTIVATED' &&
            snap.mappedAction === 'toggle_gesture_control' &&
            t0 - lastGestureDispatchMsRef.current >= 450
          ) {
            lastGestureDispatchMsRef.current = t0;
            setGestureControlArmed((prev) => {
              const next = !prev;
              setLastGestureFeedback(
                next ? 'Open Palm -> Gesture Dispatch Armed' : 'Open Palm -> Gesture Dispatch Disarmed'
              );
              return next;
            });
          } else if (
            gestureArmedRef.current &&
            !emergencyStopRef.current &&
            (snap.state === 'ACTIVATED' || snap.state === 'EXECUTING') &&
            snap.mappedAction &&
            t0 - lastGestureDispatchMsRef.current >= 180
          ) {
            lastGestureDispatchMsRef.current = t0;
            const dState = desktopStateRef.current;
            const focusedHwnd =
              dState?.windows.find((w) => w.focused)?.hwnd ?? dState?.windows[0]?.hwnd;
            const hostCursor = visualCursor ?? snap.cursor;

            if (snap.mappedAction === 'mouse_move' && hostCursor) {
              setLastGestureFeedback(`Index Point -> Air Mouse (${hostCursor.x.toFixed(2)}, ${hostCursor.y.toFixed(2)})`);
              void runDesktopAction({
                action: 'mouse.move',
                params: { x: hostCursor.x, y: hostCursor.y },
                source: 'gesture',
              }).catch(() => undefined);
            } else if (snap.mappedAction === 'left_click' && snap.state === 'ACTIVATED' && hostCursor) {
              setLastGestureFeedback(`Pinch -> Left Click`);
              const px = Math.round(hostCursor.x * window.innerWidth);
              const py = Math.round(hostCursor.y * window.innerHeight);
              const target = document.elementFromPoint(px, py) as HTMLElement | null;
              if (target) {
                target.focus?.();
                target.click?.();
              }
              void runDesktopAction({
                action: 'mouse.click',
                params: { x: hostCursor.x, y: hostCursor.y },
                source: 'gesture',
              }).catch(() => undefined);
            } else if (snap.mappedAction === 'right_click' && snap.state === 'ACTIVATED' && hostCursor) {
              setLastGestureFeedback(`Gesture -> Right Click`);
              void runDesktopAction({
                action: 'mouse.right_click',
                params: { x: hostCursor.x, y: hostCursor.y },
                source: 'gesture',
              }).catch(() => undefined);
            } else if (snap.mappedAction === 'double_click' && snap.state === 'ACTIVATED' && hostCursor) {
              setLastGestureFeedback(`Double Pinch -> Double Click`);
              const px = Math.round(hostCursor.x * window.innerWidth);
              const py = Math.round(hostCursor.y * window.innerHeight);
              const target = document.elementFromPoint(px, py) as HTMLElement | null;
              if (target) {
                target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
              }
              void runDesktopAction({
                action: 'mouse.double_click',
                params: { x: hostCursor.x, y: hostCursor.y },
                source: 'gesture',
              }).catch(() => undefined);
            } else if (snap.mappedAction === 'scroll' && snap.scrollDelta) {
              void runDesktopAction({
                action: 'mouse.scroll',
                params: { deltaX: snap.scrollDelta.dx, deltaY: snap.scrollDelta.dy },
                source: 'gesture',
              }).catch(() => undefined);
            } else if (snap.mappedAction === 'zoom_resize' && snap.zoomDelta !== null && focusedHwnd) {
              const targetWin = dState?.windows.find((w) => w.hwnd === focusedHwnd);
              const factor = Math.max(0.8, Math.min(1.25, 1 + snap.zoomDelta * 1.5));
              void runDesktopAction({
                action: 'window.resize',
                params: {
                  hwnd: focusedHwnd,
                  width: Math.round((targetWin?.width ?? 1200) * factor),
                  height: Math.round((targetWin?.height ?? 800) * factor),
                },
                source: 'gesture',
              }).catch(() => undefined);
            } else if (snap.mappedAction === 'minimize_window' && snap.state === 'ACTIVATED' && focusedHwnd) {
              setLastGestureFeedback(`Gesture -> Minimize Window`);
              void runDesktopAction({
                action: 'window.minimize',
                params: { hwnd: focusedHwnd },
                source: 'gesture',
              }).catch(() => undefined);
            } else if (snap.mappedAction === 'maximize_window' && snap.state === 'ACTIVATED' && focusedHwnd) {
              setLastGestureFeedback(`Gesture -> Maximize Window`);
              void runDesktopAction({
                action: 'window.maximize',
                params: { hwnd: focusedHwnd },
                source: 'gesture',
              }).catch(() => undefined);
            } else if (snap.mappedAction === 'window_switch' && snap.state === 'ACTIVATED' && dState?.windows.length) {
              const idx = (lastWindowCycleIdxRef.current + 1) % dState.windows.length;
              lastWindowCycleIdxRef.current = idx;
              const nextWin = dState.windows[idx];
              if (nextWin) {
                setLastGestureFeedback(`Gesture -> Focus ${nextWin.title}`);
                void runDesktopAction({
                  action: 'window.focus',
                  params: { hwnd: nextWin.hwnd },
                  source: 'gesture',
                }).catch(() => undefined);
              }
            } else if (snap.mappedAction === 'tab_nav' && snap.state === 'ACTIVATED' && t0 - lastTabSwitchMsRef.current >= 900) {
              lastTabSwitchMsRef.current = t0;
              const currentIdx = PAGE_MANIFEST.findIndex((p) => p.id === activePageRef.current);
              const nextPage = PAGE_MANIFEST[(currentIdx + 1) % PAGE_MANIFEST.length];
              if (nextPage) {
                setLastGestureFeedback(`Gesture -> Switch Tab (${nextPage.label})`);
                setActivePage(nextPage.id);
              }
            }
          }

          setCameraInferenceMs(Number(dt.toFixed(1)));
          frameCount += 1;
          if (t0 - lastFpsStamp >= 1000) {
            setCameraFps(frameCount);
            frameCount = 0;
            lastFpsStamp = t0;
          }
        }
        cameraRafRef.current = requestAnimationFrame(loop);
      };
      cameraRafRef.current = requestAnimationFrame(loop);
    } catch (err) {
      if (cameraStreamRef.current) {
        for (const t of cameraStreamRef.current.getTracks()) t.stop();
        cameraStreamRef.current = null;
      }
      setCameraStream(null);
      setCameraRunning(false);
      const rawMsg = err instanceof Error ? err.message : '';
      const errName = err instanceof Error ? err.name : '';
      if (errName === 'NotAllowedError' || /permission denied|not allowed/i.test(rawMsg)) {
        setCameraError(
          'Camera permission was denied by the browser or preview frame. Allow camera access in browser site settings and try again.'
        );
      } else {
        setCameraError(
          rawMsg || 'Unable to access webcam. Verify camera hardware and permissions.'
        );
      }
    } finally {
      setCameraInitializing(false);
    }
  }, [refreshCameraDevices, runDesktopAction, selectedCameraId, startCameraSession]);

  return (
    <JarvisContext.Provider
      value={{
        activePage,
        setActivePage,
        status,
        settings,
        visionCalibration,
        gestureConfig,
        gestureProfiles,
        liveHands,
        setLiveHands,
        gestureSnapshot,
        setGestureSnapshot,
        desktopState,
        allowedApps,
        approvals,
        gestureControlArmed,
        setGestureControlArmed,
        voiceConfig,
        voiceCapabilities,
        voiceRms,
        voiceVadActive,
        voiceSpeaking,
        voiceProcessing,
        voiceTranscript,
        voiceReply,
        voiceDetection,
        voiceNotice,
        voiceError,
        cameraRunning,
        cameraStream,
        cameraDevices,
        selectedCameraId,
        setSelectedCameraId,
        cameraInitializing,
        cameraError,
        cameraFps,
        cameraInferenceMs,
        lastGestureFeedback,
        airCursorPos,
        workspaceZoom,
        setWorkspaceZoom,
        lastVoiceMatchScore,
        voiceEnrolling,
        voiceEnrollProgress,
        pendingBrowserPrompt,
        lastSearchUrl,
        popoutHudOpen,
        openPopoutVoiceHud,
        closePopoutVoiceHud,
        enrollMyVoice,
        clearVoiceProfile,
        confirmBrowserFallback,
        policies,
        auditLogs,
        aiPlans,
        aiMessages,
        aiTools,
        ollamaAvailable,
        ollamaModels,
        terminalRunners,
        terminalJobs,
        screenCapabilities,
        screenAnalyses,
        memoryItems,
        workflows,
        workflowRuns,
        proactiveSuggestions,
        remoteStatus,
        remoteDevices,
        remoteSessions,
        companionAlerts,
        companionAudioRoute,
        companionSseConnected,
        mobileCompanionMode,
        setMobileCompanionMode,
        loading,
        error,
        hudVisible,
        setHudVisible,
        minimizedToTray,
        setMinimizedToTray,
        windowMaximized,
        setWindowMaximized,
        refreshAll,
        triggerEmergencyStop,
        resetEmergencyStop,
        saveSettings,
        createPolicy,
        removePolicy,
        verifyChain,
        startCameraSession,
        stopCameraSession,
        refreshCameraDevices,
        startLocalCamera,
        stopLocalCamera,
        reinitializeCameraTracker,
        saveVisionCalibration,
        saveGestureConfig,
        createGestureProfile,
        editGestureProfile,
        removeGestureProfile,
        runDesktopAction,
        decideApprovalRequest,
        addAllowlistedApp,
        removeAllowlistedApp,
        saveVoiceConfig,
        refreshVoiceCapabilities,
        startVoiceCapture,
        stopVoiceCapture,
        analyzeVoiceTranscript,
        speakText,
        interruptSpeech,
        submitAiCommand,
        executePlan,
        rejectPlan,
        clearAiSession,
        proposeTerminal,
        pollTerminal,
        cancelTerminal,
        analyzeScreen,
        proposeCloudScreen,
        saveMemoryItem,
        deleteMemoryItem,
        purgeMemory,
        exportMemory,
        createWorkflow,
        updateWorkflow,
        toggleWorkflowPause,
        deleteWorkflow,
        runWorkflow,
        pauseWorkflowRun,
        resumeWorkflowRun,
        cancelWorkflowRun,
        refreshSuggestions,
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
        acknowledgeCompanionAlert,
        saveCompanionAudioRoute,
        profilerSnapshot,
        securityReport,
        releaseReadiness,
        refreshProfiler,
        runSecurityAudit,
        createSystemBackup,
        refreshReleaseReadiness,
      }}
    >
      {/* Persistent offscreen video decoder keeps MediaPipe tracking & gestures live across all navigation tabs */}
      <video
        ref={cameraVideoRef}
        playsInline
        muted
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 w-2 h-2 opacity-0 pointer-events-none"
      />
      {children}
    </JarvisContext.Provider>
  );
}

export function useJarvis(): JarvisContextValue {
  const ctx = useContext(JarvisContext);
  if (!ctx) {
    throw new Error('useJarvis must be used inside JarvisProvider');
  }
  return ctx;
}
