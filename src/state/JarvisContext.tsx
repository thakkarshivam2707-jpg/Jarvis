import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  AiChatMessage,
  AiPlan,
  AiPromptRequest,
  AllowedApp,
  AllowedAppInput,
  ApprovalRequest,
  AuditLogEntry,
  CameraLifecycleRequest,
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
  WorkflowDefinition,
  WorkflowDefinitionInput,
  WorkflowRun,
} from '../../packages/shared-contracts/src/index';
import { ipcClient } from '../services/ipcClient';
import {
  LocalVoicePipeline,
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

  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraTrackerRef = useRef<LocalHandTracker | null>(null);
  const gestureEngineRef = useRef<LocalGestureEngine>(new LocalGestureEngine());
  const cameraRafRef = useRef<number | null>(null);
  const lastGestureDispatchMsRef = useRef<number>(0);
  const lastWindowCycleIdxRef = useRef<number>(0);
  const lastTabSwitchMsRef = useRef<number>(0);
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
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [hudVisible, setHudVisible] = useState<boolean>(false);
  const [minimizedToTray, setMinimizedToTray] = useState<boolean>(false);
  const [windowMaximized, setWindowMaximized] = useState<boolean>(true);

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
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach local JARVIS host');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        await ipcClient.handshake();
        await refreshAll();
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

  const handleVoiceTurn = useCallback(
    async (
      text: string,
      opts: { mode?: 'WAKE_WORD' | 'PUSH_TO_TALK'; speakReply?: boolean } = {}
    ): Promise<VoiceDetectResult> => {
      setVoiceError(null);
      setVoiceTranscript(text);
      setVoiceProcessing(true);
      try {
        const hasBrowserVoices =
          typeof window !== 'undefined' &&
          'speechSynthesis' in window &&
          window.speechSynthesis.getVoices().length > 0;
        const shouldSpeak = opts.speakReply ?? true;
        const res = await ipcClient.respondToVoiceCommand({
          text,
          mode: opts.mode ?? activeVoiceModeRef.current,
          speakAudio: shouldSpeak && !hasBrowserVoices,
        });

        setVoiceDetection(res.detection);
        setVoiceReply(res.replyText);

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

        if (shouldSpeak && res.actionTaken !== 'WAKE_WORD_IGNORED' && res.replyText) {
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

        return res.detection;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to process voice command.';
        setVoiceError(msg);
        throw err;
      } finally {
        setVoiceProcessing(false);
      }
    },
    [voiceConfig]
  );

  const analyzeVoiceTranscript = useCallback(
    async (text: string, speakReply = true) => {
      return handleVoiceTurn(text, { mode: 'PUSH_TO_TALK', speakReply });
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
    const [nextRemoteStatus, nextDevices, nextSessions, nextStatus, nextApprovals, nextJobs, nextAudit] =
      await Promise.all([
        ipcClient.getRemoteStatus(),
        ipcClient.listRemoteDevices(),
        ipcClient.listRemoteSessions(),
        ipcClient.getStatus(),
        ipcClient.listApprovals(),
        ipcClient.listTerminalJobs().catch(() => []),
        ipcClient.queryAudit(),
      ]);
    setRemoteStatus(nextRemoteStatus);
    setRemoteDevices(nextDevices);
    setRemoteSessions(nextSessions);
    setStatus(nextStatus);
    setApprovals(nextApprovals);
    setTerminalJobs(nextJobs);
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
              setLastGestureFeedback(next ? 'Open Palm -> Gesture Dispatch Armed' : 'Open Palm -> Gesture Dispatch Disarmed');
              return next;
            });
          } else if (
            gestureArmedRef.current &&
            !emergencyStopRef.current &&
            (snap.state === 'ACTIVATED' || snap.state === 'EXECUTING') &&
            snap.mappedAction &&
            t0 - lastGestureDispatchMsRef.current >= 220
          ) {
            lastGestureDispatchMsRef.current = t0;
            const dState = desktopStateRef.current;
            const focusedHwnd =
              dState?.windows.find((w) => w.focused)?.hwnd ?? dState?.windows[0]?.hwnd;

            if (snap.mappedAction === 'mouse_move' && snap.cursor) {
              setLastGestureFeedback(`Index Point -> Air Mouse (${snap.cursor.x.toFixed(2)}, ${snap.cursor.y.toFixed(2)})`);
              void runDesktopAction({
                action: 'mouse.move',
                params: { x: snap.cursor.x, y: snap.cursor.y },
                source: 'gesture',
              }).catch(() => undefined);
            } else if (snap.mappedAction === 'left_click' && snap.state === 'ACTIVATED' && snap.cursor) {
              setLastGestureFeedback(`Pinch -> Left Click`);
              void runDesktopAction({
                action: 'mouse.click',
                params: { x: snap.cursor.x, y: snap.cursor.y },
                source: 'gesture',
              }).catch(() => undefined);
            } else if (snap.mappedAction === 'right_click' && snap.state === 'ACTIVATED' && snap.cursor) {
              setLastGestureFeedback(`Gesture -> Right Click`);
              void runDesktopAction({
                action: 'mouse.right_click',
                params: { x: snap.cursor.x, y: snap.cursor.y },
                source: 'gesture',
              }).catch(() => undefined);
            } else if (snap.mappedAction === 'double_click' && snap.state === 'ACTIVATED' && snap.cursor) {
              setLastGestureFeedback(`Double Pinch -> Double Click`);
              void runDesktopAction({
                action: 'mouse.double_click',
                params: { x: snap.cursor.x, y: snap.cursor.y },
                source: 'gesture',
              }).catch(() => undefined);
            } else if (snap.mappedAction === 'scroll' && snap.scrollDelta) {
              setLastGestureFeedback(`Two-Finger -> Scroll`);
              void runDesktopAction({
                action: 'mouse.scroll',
                params: { deltaX: snap.scrollDelta.dx, deltaY: snap.scrollDelta.dy },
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
