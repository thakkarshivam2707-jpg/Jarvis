import { z } from 'zod';

export const DataClassificationSchema = z.enum([
  'PUBLIC',
  'PERSONAL',
  'CONFIDENTIAL',
  'SECRET',
]);
export type DataClassification = z.infer<typeof DataClassificationSchema>;

export const PermissionDecisionSchema = z.enum(['ALLOW', 'ASK', 'DENY']);
export type PermissionDecision = z.infer<typeof PermissionDecisionSchema>;

export const PageIdSchema = z.enum([
  'dashboard',
  'ai-assistant',
  'live-camera',
  'gesture-studio',
  'desktop-control',
  'screen-intelligence',
  'automation-studio',
  'terminal-control',
  'remote-access',
  'memory',
  'security-center',
  'settings',
]);
export type PageId = z.infer<typeof PageIdSchema>;

export interface PageManifestItem {
  id: PageId;
  label: string;
  section: 'Command' | 'Perception' | 'Execution' | 'Governance';
  enabledInPhase: number;
  summary: string;
  phaseDeliverables: string[];
}

export const PAGE_MANIFEST: readonly PageManifestItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    section: 'Command',
    enabledInPhase: 1,
    summary: 'Host security status, sidecar handshake state, pending approvals, and live audit stream.',
    phaseDeliverables: ['Sidecar HMAC health', 'Emergency Stop control', 'Live audit telemetry'],
  },
  {
    id: 'ai-assistant',
    label: 'AI Assistant',
    section: 'Command',
    enabledInPhase: 6,
    summary: 'Intent recognition, multi-step DAG task planning, and consent-gated model orchestration.',
    phaseDeliverables: ['Local Ollama / llama.cpp provider', 'Consent-gated Cloud AI', 'Task verification engine'],
  },
  {
    id: 'live-camera',
    label: 'Live Camera',
    section: 'Perception',
    enabledInPhase: 2,
    summary: 'Local-only webcam pipeline with 21-landmark hand tracking and calibration.',
    phaseDeliverables: ['Explicit camera toggle', 'MediaPipe 21-landmark extraction', 'Local RAM-only frame buffer'],
  },
  {
    id: 'gesture-studio',
    label: 'Gesture Studio',
    section: 'Perception',
    enabledInPhase: 3,
    summary: '7-state gesture FSM (IDLE to RELEASED), temporal validation, cooldowns, and conflict-free mappings.',
    phaseDeliverables: ['7-state stabilized FSM', 'Hold-pinch drag & right click', '11-stage pipeline diagnostics'],
  },
  {
    id: 'desktop-control',
    label: 'Desktop Control',
    section: 'Execution',
    enabledInPhase: 4,
    summary: 'Permission-checked mouse, keyboard, multi-monitor window placement, UIA, and clipboard tools.',
    phaseDeliverables: ['Win32 SendInput driver', 'Multi-monitor layout control', 'Allowlisted app launcher'],
  },
  {
    id: 'screen-intelligence',
    label: 'Screen Intelligence',
    section: 'Perception',
    enabledInPhase: 8,
    summary: 'On-demand local screenshot capture, OCR, UI element inspection, and visual Q&A.',
    phaseDeliverables: ['Local OCR & active-window tree', 'Chart & table parser', 'Explicit cloud-vision consent gate'],
  },
  {
    id: 'automation-studio',
    label: 'Automation Studio',
    section: 'Execution',
    enabledInPhase: 9,
    summary: 'Reusable trigger-condition-action workflows with verification steps and execution history.',
    phaseDeliverables: ['Workflow graph builder', 'Pause & cancellation controls', 'Execution audit history'],
  },
  {
    id: 'terminal-control',
    label: 'Terminal Control',
    section: 'Execution',
    enabledInPhase: 7,
    summary: 'PowerShell, CMD, Git, Docker, and SSH execution with mandatory per-command approval.',
    phaseDeliverables: ['10-step command preview', 'SHA-256 command-hash lock', 'Just-in-time Windows UAC'],
  },
  {
    id: 'remote-access',
    label: 'Remote Access',
    section: 'Governance',
    enabledInPhase: 10,
    summary: 'Outbound encrypted gateway, Ed25519 device pairing, short-lived tokens, and revocation.',
    phaseDeliverables: ['Trusted device pairing', 'Remote approval parity', 'One-click session revocation'],
  },
  {
    id: 'memory',
    label: 'Memory',
    section: 'Governance',
    enabledInPhase: 9,
    summary: 'Inspectable, exportable, and deletable user preferences and project context (no secrets).',
    phaseDeliverables: ['Categorized memory browser', 'JSON export & purge', 'Automated DLP secret exclusion'],
  },
  {
    id: 'security-center',
    label: 'Security Center',
    section: 'Governance',
    enabledInPhase: 1,
    summary: 'Hash-chained audit ledger, permission policy matrix, data classification, and DLP verifier.',
    phaseDeliverables: ['Tamper-evident audit chain', 'Permission Policy Engine v1', 'DLP redaction scanner'],
  },
  {
    id: 'settings',
    label: 'Settings',
    section: 'Governance',
    enabledInPhase: 1,
    summary: 'Persistent host preferences, audio/headset defaults, AI consent flags, and HUD behavior.',
    phaseDeliverables: ['Encrypted local persistence', 'Local-first AI defaults', 'HUD & tray preferences'],
  },
];

export const ErrorCodeSchema = z.enum([
  'ERR_AUTH_INVALID',
  'ERR_PERMISSION_DENIED',
  'ERR_APPROVAL_EXPIRED',
  'ERR_COMMAND_HASH_MISMATCH',
  'ERR_EMERGENCY_STOP_ACTIVE',
  'ERR_SECRET_DETECTED',
  'ERR_SIDECAR_UNAVAILABLE',
  'ERR_VALIDATION_FAILED',
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const SidecarHealthSchema = z.object({
  status: z.enum(['READY', 'DEGRADED', 'STOPPED', 'UNREACHABLE']),
  pid: z.number().int().nullable(),
  authenticated: z.boolean(),
  protocolVersion: z.string(),
  lastHandshakeAt: z.string().nullable(),
  emergencyStopped: z.boolean(),
  pythonVersion: z.string().nullable(),
  hmacKeyId: z.string().nullable().optional().default(null),
  hmacVerificationOk: z.boolean().optional().default(false),
  lastHmacError: z.string().nullable().optional().default(null),
  hmacFailureStage: z.string().nullable().optional().default(null),
  hmacMismatchDetail: z.string().nullable().optional().default(null),
  lastHmacVerifiedAt: z.string().nullable().optional().default(null),
});
export type SidecarHealth = z.infer<typeof SidecarHealthSchema>;

export const HandLandmarkSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
});
export type HandLandmark = z.infer<typeof HandLandmarkSchema>;

export const FingerExtensionSchema = z.object({
  thumb: z.number().min(0).max(1),
  index: z.number().min(0).max(1),
  middle: z.number().min(0).max(1),
  ring: z.number().min(0).max(1),
  pinky: z.number().min(0).max(1),
});
export type FingerExtension = z.infer<typeof FingerExtensionSchema>;

export const HandOrientationSchema = z.object({
  headingDeg: z.number(),
  palmSpan: z.number().nonnegative(),
  facingCamera: z.boolean(),
  fingerExtension: FingerExtensionSchema,
});
export type HandOrientation = z.infer<typeof HandOrientationSchema>;

export const TrackedHandSchema = z.object({
  handIndex: z.number().int().min(0).max(1),
  handedness: z.enum(['Left', 'Right', 'Unknown']),
  confidence: z.number().min(0).max(1),
  landmarks: z.array(HandLandmarkSchema).length(21),
  orientation: HandOrientationSchema,
});
export type TrackedHand = z.infer<typeof TrackedHandSchema>;

export const VisionCalibrationProfileSchema = z.object({
  mirrored: z.boolean(),
  maxHands: z.union([z.literal(1), z.literal(2)]),
  minDetectionConfidence: z.number().min(0.3).max(0.95),
  minTrackingConfidence: z.number().min(0.3).max(0.95),
  neutralPalmSpan: z.number().min(0.02).max(0.8),
  roiPadding: z.number().min(0).max(0.25),
  calibratedAt: z.string().nullable(),
  deviceId: z.string().max(160).optional().default('default'),
  deviceLabel: z.string().max(160).optional().default('Local Webcam'),
  pointerSensitivity: z.number().min(0.4).max(3.0).optional().default(1.25),
  targetMonitorId: z.string().max(64).optional().default('primary'),
  globalDesktopControl: z.boolean().optional().default(true),
  stabilizationWindowFrames: z.number().int().min(1).max(12).optional().default(3),
  calibrationSampleCount: z.number().int().nonnegative().optional().default(0),
  calibrationRejectedCount: z.number().int().nonnegative().optional().default(0),
  calibrationVariance: z.number().nonnegative().optional().default(0),
});
export type VisionCalibrationProfile = z.infer<typeof VisionCalibrationProfileSchema>;

export const DEFAULT_VISION_CALIBRATION: VisionCalibrationProfile = {
  mirrored: true,
  maxHands: 2,
  minDetectionConfidence: 0.6,
  minTrackingConfidence: 0.55,
  neutralPalmSpan: 0.18,
  roiPadding: 0.06,
  calibratedAt: null,
  deviceId: 'default',
  deviceLabel: 'Local Webcam',
  pointerSensitivity: 1.25,
  targetMonitorId: 'primary',
  globalDesktopControl: true,
  stabilizationWindowFrames: 3,
  calibrationSampleCount: 0,
  calibrationRejectedCount: 0,
  calibrationVariance: 0,
};

export const CameraLifecycleRequestSchema = z.object({
  deviceId: z.string().trim().min(1).max(128).default('default'),
  deviceLabel: z.string().trim().min(1).max(128).default('Local Webcam'),
  maxHands: z.union([z.literal(1), z.literal(2)]).default(2),
});
export type CameraLifecycleRequest = z.infer<typeof CameraLifecycleRequestSchema>;

export const GestureStateSchema = z.enum([
  'IDLE',
  'DETECTED',
  'RECOGNIZING',
  'ACTIVATED',
  'EXECUTING',
  'COOLDOWN',
  'RELEASED',
]);
export type GestureState = z.infer<typeof GestureStateSchema>;

export const GestureTypeSchema = z.enum(['STATIC', 'DYNAMIC', 'CUSTOM']);
export type GestureType = z.infer<typeof GestureTypeSchema>;

export const GestureActionIdSchema = z.enum([
  'toggle_gesture_control',
  'pause_gesture_control',
  'mouse_move',
  'left_click',
  'right_click',
  'double_click',
  'drag_drop',
  'scroll',
  'window_switch',
  'tab_nav',
  'zoom_resize',
  'minimize_window',
  'maximize_window',
]);
export type GestureActionId = z.infer<typeof GestureActionIdSchema>;

export const CustomFingerVectorSchema = z.object({
  thumb: z.number().min(0).max(1),
  index: z.number().min(0).max(1),
  middle: z.number().min(0).max(1),
  ring: z.number().min(0).max(1),
  pinky: z.number().min(0).max(1),
});
export type CustomFingerVector = z.infer<typeof CustomFingerVectorSchema>;

export const GestureProfileInputSchema = z.object({
  name: z.string().trim().min(2).max(60),
  gestureKey: z.string().trim().min(2).max(60).regex(/^[A-Z0-9_]+$/),
  gestureType: GestureTypeSchema,
  actionId: GestureActionIdSchema,
  confidenceThreshold: z.number().min(0.4).max(0.98),
  debounceMs: z.number().int().min(40).max(1500),
  cooldownMs: z.number().int().min(0).max(3000),
  enabled: z.boolean(),
  customVector: CustomFingerVectorSchema.nullable().default(null),
});
export type GestureProfileInput = z.infer<typeof GestureProfileInputSchema>;

export const GestureProfileSchema = GestureProfileInputSchema.extend({
  id: z.string(),
  updatedAt: z.string(),
});
export type GestureProfile = z.infer<typeof GestureProfileSchema>;

export const GestureEngineConfigSchema = z.object({
  enabled: z.boolean(),
  emergencyPaused: z.boolean(),
  confidenceThreshold: z.number().min(0.4).max(0.98),
  debounceMs: z.number().int().min(40).max(1500),
  cooldownMs: z.number().int().min(0).max(3000),
  pinchThresholdRatio: z.number().min(0.12).max(0.65),
  cursorSmoothingBeta: z.number().min(0.01).max(1),
  stabilizationWindowFrames: z.number().int().min(1).max(12).optional().default(3),
  handLossGraceMs: z.number().int().min(0).max(500).optional().default(140),
  dragHoldMs: z.number().int().min(120).max(1200).optional().default(280),
});
export type GestureEngineConfig = z.infer<typeof GestureEngineConfigSchema>;

export const DEFAULT_GESTURE_CONFIG: GestureEngineConfig = {
  enabled: true,
  emergencyPaused: false,
  confidenceThreshold: 0.72,
  debounceMs: 140,
  cooldownMs: 350,
  pinchThresholdRatio: 0.34,
  cursorSmoothingBeta: 0.25,
  stabilizationWindowFrames: 3,
  handLossGraceMs: 140,
  dragHoldMs: 280,
};

export type ActionExecutionStatus = 'IDLE' | 'AUTHORIZED' | 'EXECUTED' | 'REJECTED';

export interface GestureEvaluationSnapshot {
  state: GestureState;
  detectedGesture: string | null;
  activeGesture: string | null;
  mappedAction: GestureActionId | null;
  confidence: number;
  trackingConfidence?: number;
  gestureConfidence?: number;
  activationSeq?: number;
  dragActive?: boolean;
  shouldReleaseHeldInput?: boolean;
  actionExecutionStatus?: ActionExecutionStatus;
  rejectionReason?: string | null;
  consecutiveValidFrames?: number;
  pausedByClutch: boolean;
  cursor: { x: number; y: number } | null;
  scrollDelta: { dx: number; dy: number } | null;
  zoomDelta: number | null;
  debounceProgress: number;
  cooldownRemainingMs: number;
  timestampMs: number;
}

export type PipelineStageName =
  | 'CAMERA_CAPTURE'
  | 'HAND_DETECTION'
  | 'LANDMARK_EXTRACTION'
  | 'LANDMARK_NORMALIZATION'
  | 'FINGER_EXTENSION'
  | 'GESTURE_CLASSIFICATION'
  | 'STATE_MACHINE'
  | 'ACTION_MAPPING'
  | 'AUTHORIZATION'
  | 'WINDOWS_EXECUTION'
  | 'EXECUTION_VERIFICATION';

export interface PipelineDiagnosticEntry {
  id: string;
  timestamp: string;
  stage: PipelineStageName;
  handId: string;
  trackingConfidence: number;
  landmarkValidity: boolean;
  recognizedGesture: string | null;
  gestureConfidence: number;
  fsmState: GestureState;
  actionRequested: string | null;
  decision: 'ACCEPTED' | 'REJECTED' | 'INFO';
  rejectionReason: string | null;
  executionResult: string | null;
}

export const MonitorInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  scaleFactor: z.number().positive(),
  isPrimary: z.boolean(),
});
export type MonitorInfo = z.infer<typeof MonitorInfoSchema>;

export const WindowInfoSchema = z.object({
  hwnd: z.string(),
  title: z.string(),
  processName: z.string(),
  monitorId: z.string(),
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  state: z.enum(['normal', 'minimized', 'maximized']),
  focused: z.boolean(),
});
export type WindowInfo = z.infer<typeof WindowInfoSchema>;

export const UiaElementSchema = z.object({
  elementId: z.string(),
  name: z.string(),
  controlType: z.string(),
  automationId: z.string(),
  isEnabled: z.boolean(),
});
export type UiaElement = z.infer<typeof UiaElementSchema>;

export const AllowedAppInputSchema = z.object({
  name: z.string().trim().min(2).max(60),
  executable: z.string().trim().min(3).max(120).regex(/^[a-zA-Z0-9._-]+$/),
  category: z.enum(['editor', 'browser', 'utility', 'terminal']),
  enabled: z.boolean().default(true),
});
export type AllowedAppInput = z.infer<typeof AllowedAppInputSchema>;

export const AllowedAppSchema = AllowedAppInputSchema.extend({
  id: z.string(),
  addedAt: z.string(),
});
export type AllowedApp = z.infer<typeof AllowedAppSchema>;

export const DesktopActionTypeSchema = z.enum([
  'mouse.move',
  'mouse.down',
  'mouse.up',
  'mouse.click',
  'mouse.double_click',
  'mouse.right_click',
  'mouse.drag_drop',
  'mouse.scroll',
  'keyboard.hotkey',
  'keyboard.type',
  'window.focus',
  'window.minimize',
  'window.maximize',
  'window.move_to_monitor',
  'window.resize',
  'app.launch',
  'clipboard.read',
  'clipboard.write',
  'uia.invoke',
]);
export type DesktopActionType = z.infer<typeof DesktopActionTypeSchema>;

export const DesktopActionRequestSchema = z.object({
  action: DesktopActionTypeSchema,
  params: z.record(z.string(), z.unknown()).default({}),
  source: z.enum(['ui', 'gesture', 'voice']).default('ui'),
});
export type DesktopActionRequest = z.infer<typeof DesktopActionRequestSchema>;

export const ApprovalRequestSchema = z.object({
  id: z.string(),
  requestType: z.enum(['TERMINAL_CMD', 'DESKTOP_SENSITIVE', 'CLOUD_UPLOAD', 'ELEVATION']),
  scope: z.string(),
  target: z.string(),
  rationale: z.string(),
  status: z.enum(['PENDING', 'APPROVED', 'DENIED', 'EXPIRED', 'EXECUTED', 'FAILED']),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
  expiresAt: z.string(),
});
export type ApprovalRequest = z.infer<typeof ApprovalRequestSchema>;

export interface DesktopSnapshot {
  driverMode: 'win32_native' | 'non_windows_dry_run';
  platform: string;
  monitors: MonitorInfo[];
  windows: WindowInfo[];
  uiaElements: UiaElement[];
  clipboardPreview: string;
  lastActionResult: string | null;
}

export const VoiceLanguageCodeSchema = z.enum([
  'en-US',
  'hi-IN',
  'hi-Latn',
  'gu-IN',
  'mr-IN',
  'pa-IN',
  'ta-IN',
  'te-IN',
  'bn-IN',
  'es-ES',
  'fr-FR',
  'de-DE',
  'ar-SA',
  'ja-JP',
]);
export type VoiceLanguageCode = z.infer<typeof VoiceLanguageCodeSchema>;

export const VoiceSpeakerProfileSchema = z.object({
  ownerLabel: z.string().trim().min(1).max(80).default('Primary User'),
  enrolledAt: z.string(),
  samplePhrase: z.string().trim().min(1).max(160),
  pitchHz: z.number().min(50).max(500),
  spectralCentroidHz: z.number().min(100).max(8000),
  bandProfile: z.array(z.number().min(0).max(1)).min(4).max(16),
  similarityThreshold: z.number().min(0.45).max(0.95).default(0.72),
});
export type VoiceSpeakerProfile = z.infer<typeof VoiceSpeakerProfileSchema>;

export const VoiceConfigSchema = z.object({
  wakeWordEnabled: z.boolean(),
  wakeWordPhrase: z.string().trim().min(2).max(40),
  pushToTalkOnly: z.boolean(),
  noiseSuppression: z.boolean(),
  echoCancellation: z.boolean(),
  autoGainControl: z.boolean(),
  vadThreshold: z.number().min(0.004).max(0.25),
  autoDetectLanguage: z.boolean(),
  selectedLanguage: VoiceLanguageCodeSchema,
  speakingSpeed: z.number().min(0.6).max(1.8),
  preferredVoiceName: z.string().max(160),
  bargeInEnabled: z.boolean(),
  inputDeviceId: z.string().max(160),
  inputDeviceLabel: z.string().max(160),
  outputDeviceId: z.string().max(160),
  outputDeviceLabel: z.string().max(160),
  autoStartWakeListening: z.boolean().default(true),
  requireSpeakerMatch: z.boolean().default(false),
  speakerProfile: VoiceSpeakerProfileSchema.nullable().default(null),
  wakePopoutOnDetect: z.boolean().default(true),
  floatingHudVoiceOnly: z.boolean().default(false),
});
export type VoiceConfig = z.infer<typeof VoiceConfigSchema>;

export const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  wakeWordEnabled: true,
  wakeWordPhrase: 'jarvis',
  pushToTalkOnly: false,
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
  vadThreshold: 0.014,
  autoDetectLanguage: true,
  selectedLanguage: 'en-US',
  speakingSpeed: 1.0,
  preferredVoiceName: '',
  bargeInEnabled: true,
  inputDeviceId: 'default',
  inputDeviceLabel: 'System Default Microphone',
  outputDeviceId: 'default',
  outputDeviceLabel: 'System Default Output',
  autoStartWakeListening: true,
  requireSpeakerMatch: false,
  speakerProfile: null,
  wakePopoutOnDetect: true,
  floatingHudVoiceOnly: false,
};

export interface LanguageCapability {
  code: VoiceLanguageCode;
  name: string;
  nativeName: string;
  script: string;
  sttSupported: boolean;
  sttProvider: string;
  ttsSupported: boolean;
  ttsProvider: string;
  wakeWordSupported: boolean;
  notes: string;
}

export interface VoiceProbePayload {
  browserSttAvailable: boolean;
  browserVoices: Array<{ name: string; lang: string; localService: boolean }>;
}

export interface VoiceDetectResult {
  language: VoiceLanguageCode;
  languageName: string;
  script: string;
  confidence: number;
  wakeWordDetected: boolean;
  commandText: string;
}

export interface VoiceTranscribeResponse {
  transcript: string;
  provider: 'gemini-3.5-transcribe' | 'empty';
}

export interface BrowserConfirmationPrompt {
  id: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  fallbackUrl: string;
  browserName: string;
  query: string;
}

export interface VoiceTurnResponse {
  detection: VoiceDetectResult;
  replyText: string;
  spokenLanguage: string;
  intent: string;
  actionTaken:
    | 'CONVERSATION'
    | 'NAVIGATED'
    | 'PLAN_EXECUTED'
    | 'APPROVAL_QUEUED'
    | 'BLOCKED'
    | 'WAKE_WORD_IGNORED'
    | 'WAKE_ACK'
    | 'CONFIRM_REQUIRED'
    | 'WEB_SEARCH_READY';
  navigateTo: PageId | null;
  plan: AiPlan | null;
  audioBase64?: string | null;
  audioMimeType?: string | null;
  wakeTriggered?: boolean;
  clientOpenUrl?: string | null;
  confirmationPrompt?: BrowserConfirmationPrompt | null;
}

export interface VoiceCapabilityMatrix {
  engines: {
    fasterWhisperInstalled: boolean;
    piperInstalled: boolean;
    sapi5Available: boolean;
    browserSttAvailable: boolean;
    browserVoiceCount: number;
  };
  languages: LanguageCapability[];
}

export const VoiceMicStartSchema = z.object({
  mode: z.enum(['WAKE_WORD', 'PUSH_TO_TALK']).default('PUSH_TO_TALK'),
  deviceLabel: z.string().trim().min(1).max(160).default('System Default Microphone'),
});
export type VoiceMicStartRequest = z.infer<typeof VoiceMicStartSchema>;

export const AiProviderIdSchema = z.enum(['local', 'gemini-cloud']);
export type AiProviderId = z.infer<typeof AiProviderIdSchema>;

export interface ToolDefinition {
  name: string;
  description: string;
  scope: string;
  riskTier: 0 | 1 | 2 | 3;
  defaultDecision: PermissionDecision;
  availableInPhase: number;
  parameters: Record<string, string>;
}

export const AiPlanStepStatusSchema = z.enum([
  'PLANNED',
  'AWAITING_APPROVAL',
  'EXECUTING',
  'VERIFIED',
  'DENIED',
  'FAILED',
  'SKIPPED',
]);
export type AiPlanStepStatus = z.infer<typeof AiPlanStepStatusSchema>;

export interface AiPlanStep {
  id: string;
  title: string;
  toolName: string;
  args: Record<string, unknown>;
  dependsOn: string[];
  riskTier: 0 | 1 | 2 | 3;
  scope: string;
  permissionDecision: PermissionDecision;
  rationale: string;
  status: AiPlanStepStatus;
  approvalId: string | null;
  outputSummary: string | null;
  verification: {
    verified: boolean;
    evidence: string;
  } | null;
}

export interface AiPlan {
  id: string;
  prompt: string;
  providerUsed: 'local-ollama' | 'local-deterministic-planner' | 'gemini-4-hydrogen';
  intent: string;
  needsClarification: boolean;
  clarificationQuestion: string | null;
  injectionRiskDetected: boolean;
  injectionReason: string | null;
  assistantSummary: string;
  status: 'DRAFT' | 'NEEDS_CLARIFICATION' | 'EXECUTING' | 'AWAITING_APPROVAL' | 'COMPLETED' | 'DENIED' | 'FAILED';
  steps: AiPlanStep[];
  createdAt: string;
  updatedAt: string;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  provider: string;
  planId: string | null;
  timestamp: string;
}

export const AiPromptRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(4000),
  provider: AiProviderIdSchema.default('local'),
  cloudConsentGranted: z.boolean().default(false),
  untrustedContext: z.string().max(4000).optional(),
});
export type AiPromptRequest = z.infer<typeof AiPromptRequestSchema>;

export const TerminalShellSchema = z.enum([
  'powershell',
  'cmd',
  'python',
  'node',
  'git',
  'docker',
  'ssh',
  'bash',
]);
export type TerminalShell = z.infer<typeof TerminalShellSchema>;

export const TerminalProposalInputSchema = z.object({
  shell: TerminalShellSchema,
  command: z.string().trim().min(1).max(2000),
  workingDir: z.string().trim().max(260).optional(),
  purpose: z.string().trim().min(3).max(240).optional(),
  requestElevation: z.boolean().default(false),
  timeoutSec: z.number().int().min(1).max(120).default(30),
});
export type TerminalProposalInput = z.infer<typeof TerminalProposalInputSchema>;

export const TerminalJobStatusSchema = z.enum([
  'PENDING_APPROVAL',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'DENIED',
  'EXPIRED',
]);
export type TerminalJobStatus = z.infer<typeof TerminalJobStatusSchema>;

export interface TerminalImplications {
  filesystem: string;
  network: string;
  privilege: string;
  destructiveWarning: string | null;
  requiresElevation: boolean;
}

export interface TerminalJob {
  id: string;
  approvalId: string | null;
  shell: TerminalShell;
  resolvedExecutable: string;
  workingDir: string;
  command: string;
  argv: string[];
  purpose: string;
  implications: TerminalImplications;
  commandHash: string;
  hashLocked: boolean;
  singleUseConsumed: boolean;
  status: TerminalJobStatus;
  pid: number | null;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  dlpRedactedCount: number;
  createdAt: string;
  approvedAt: string | null;
  expiresAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface TerminalRunnerCapability {
  shell: TerminalShell;
  executable: string;
  available: boolean;
  resolvedPath: string | null;
  supportsElevation: boolean;
}

export const ScreenAnalysisModeSchema = z.enum(['LOCAL_OCR', 'CLOUD_VISION_CONSENTED']);
export type ScreenAnalysisMode = z.infer<typeof ScreenAnalysisModeSchema>;

export const ScreenCaptureSourceSchema = z.enum([
  'BROWSER_DISPLAY',
  'LOCAL_UPLOAD',
  'NATIVE_DESKTOP',
  'ACTIVE_WINDOW_CONTEXT',
]);
export type ScreenCaptureSource = z.infer<typeof ScreenCaptureSourceSchema>;

export const ScreenMaskRegionSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().min(0.01).max(1),
  height: z.number().min(0.01).max(1),
});
export type ScreenMaskRegion = z.infer<typeof ScreenMaskRegionSchema>;

export const ScreenAnalysisRequestSchema = z.object({
  mode: ScreenAnalysisModeSchema.default('LOCAL_OCR'),
  source: ScreenCaptureSourceSchema.default('ACTIVE_WINDOW_CONTEXT'),
  question: z.string().trim().min(1).max(1000).default("Analyze what's happening on my screen."),
  imageBase64: z.string().max(3_500_000).optional(),
  mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).default('image/png'),
  ocrHintText: z.string().max(16000).optional(),
  maskedRegionsCount: z.number().int().min(0).max(32).default(0),
  cropped: z.boolean().default(false),
  cloudConsentGranted: z.boolean().default(false),
});
export type ScreenAnalysisRequest = z.infer<typeof ScreenAnalysisRequestSchema>;

export interface ScreenCapabilityMatrix {
  drivers: {
    mssInstalled: boolean;
    dxcamInstalled: boolean;
    pillowInstalled: boolean;
    tesseractBinaryInstalled: boolean;
    pytesseractInstalled: boolean;
    uiautomationInstalled: boolean;
    browserDisplayMediaSupported: boolean;
    cloudVisionModel: string;
    cloudVisionConfigured: boolean;
  };
  platform: string;
  notes: string[];
}

export interface ScreenChartTableExtraction {
  detectedType: 'NONE' | 'TABLE' | 'CHART' | 'CODE_TERMINAL' | 'DOCUMENT';
  headers: string[];
  rows: string[][];
  numericSeries: Array<{ label: string; value: number }>;
  summary: string;
}

export interface ScreenAnalysisResult {
  id: string;
  timestamp: string;
  mode: ScreenAnalysisMode;
  source: ScreenCaptureSource;
  status: 'COMPLETED' | 'PENDING_CLOUD_CONSENT' | 'DENIED' | 'FAILED';
  approvalId: string | null;
  question: string;
  activeWindow: {
    hwnd: string;
    title: string;
    processName: string;
    monitorId: string;
    bounds: { x: number; y: number; width: number; height: number };
  } | null;
  uiaElements: UiaElement[];
  imageMetadata: {
    width: number;
    height: number;
    mimeType: string;
    sha256: string;
    byteLength: number;
    cropped: boolean;
    maskedRegionsCount: number;
  } | null;
  ocrText: string;
  ocrProvider: string;
  dlpRedactedCount: number;
  promptInjectionDetected: boolean;
  promptInjectionReason: string | null;
  structuredData: ScreenChartTableExtraction;
  answer: string;
  providerUsed: 'local-screen-analyzer' | 'gemini-4-hydrogen';
  transmissionPreview: {
    cloudUploadPermitted: boolean;
    imageIncluded: boolean;
    maskedRegionsCount: number;
    cropped: boolean;
    ocrCharsTransmitted: number;
    redactedSecretCount: number;
    previewText: string;
  };
}

export const MemoryCategorySchema = z.enum([
  'preference',
  'frequent_app',
  'project_context',
  'instruction',
]);
export type MemoryCategory = z.infer<typeof MemoryCategorySchema>;

export const MemorySourceSchema = z.enum(['explicit_user', 'inferred_approved']);
export type MemorySource = z.infer<typeof MemorySourceSchema>;

export const MemoryItemInputSchema = z.object({
  category: MemoryCategorySchema,
  key: z.string().trim().min(2).max(80),
  content: z.string().trim().min(2).max(2000),
  source: MemorySourceSchema.default('explicit_user'),
  confidence: z.number().min(0).max(1).default(1),
  dataClass: z.enum(['PUBLIC', 'PERSONAL', 'CONFIDENTIAL']).default('PERSONAL'),
});
export type MemoryItemInput = z.infer<typeof MemoryItemInputSchema>;

export interface MemoryItem extends MemoryItemInput {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export const WorkflowTriggerTypeSchema = z.enum([
  'MANUAL',
  'APP_OPENED',
  'WINDOW_FOCUSED',
  'SCHEDULE_DAILY',
  'SCREEN_CONTEXT',
]);
export type WorkflowTriggerType = z.infer<typeof WorkflowTriggerTypeSchema>;

export const WorkflowConditionKindSchema = z.enum([
  'EMERGENCY_STOP_CLEAR',
  'APP_RUNNING',
  'WINDOW_PRESENT',
  'TIME_AFTER',
]);
export type WorkflowConditionKind = z.infer<typeof WorkflowConditionKindSchema>;

export const WorkflowConditionSchema = z.object({
  id: z.string().trim().min(1).max(64),
  kind: WorkflowConditionKindSchema,
  value: z.string().trim().max(160).default(''),
});
export type WorkflowCondition = z.infer<typeof WorkflowConditionSchema>;

export const WorkflowStepTypeSchema = z.enum([
  'DESKTOP_ACTION',
  'DELAY',
  'SCREEN_ANALYZE',
  'TERMINAL_PROPOSE',
  'VERIFY_WINDOW',
]);
export type WorkflowStepType = z.infer<typeof WorkflowStepTypeSchema>;

export const WorkflowVerificationTypeSchema = z.enum([
  'NONE',
  'WINDOW_EXISTS',
  'WINDOW_FOCUSED',
  'SCREEN_NON_EMPTY',
]);
export type WorkflowVerificationType = z.infer<typeof WorkflowVerificationTypeSchema>;

export const WorkflowStepSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(2).max(120),
  type: WorkflowStepTypeSchema,
  params: z.record(z.string(), z.unknown()).default({}),
  delayBeforeMs: z.number().int().min(0).max(10000).default(0),
  verification: z
    .object({
      type: WorkflowVerificationTypeSchema.default('NONE'),
      target: z.string().trim().max(160).default(''),
    })
    .default({ type: 'NONE', target: '' }),
});
export type WorkflowStep = z.infer<typeof WorkflowStepSchema>;

export const WorkflowDefinitionInputSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(400).default(''),
  enabled: z.boolean().default(true),
  paused: z.boolean().default(false),
  trigger: z.object({
    type: WorkflowTriggerTypeSchema,
    target: z.string().trim().max(160).default(''),
  }),
  conditions: z.array(WorkflowConditionSchema).max(10).default([]),
  steps: z.array(WorkflowStepSchema).min(1).max(15),
});
export type WorkflowDefinitionInput = z.infer<typeof WorkflowDefinitionInputSchema>;

export interface WorkflowDefinition extends WorkflowDefinitionInput {
  id: string;
  createdAt: string;
  updatedAt: string;
  lastRunAt: string | null;
}

export type WorkflowStepRunStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'PAUSED'
  | 'AWAITING_APPROVAL'
  | 'SUCCESS'
  | 'FAILED'
  | 'CANCELLED'
  | 'SKIPPED';

export interface WorkflowStepExecutionLog {
  stepId: string;
  title: string;
  type: WorkflowStep['type'];
  status: WorkflowStepRunStatus;
  startedAt: string | null;
  finishedAt: string | null;
  detail: string;
  verificationPassed: boolean | null;
  approvalId: string | null;
}

export type WorkflowRunStatus =
  | 'RUNNING'
  | 'PAUSED'
  | 'AWAITING_APPROVAL'
  | 'SUCCESS'
  | 'FAILED'
  | 'CANCELLED';

export interface WorkflowRun {
  id: string;
  workflowId: string;
  workflowName: string;
  triggerSource: 'manual' | 'trigger_match' | 'suggestion';
  status: WorkflowRunStatus;
  currentStepIndex: number;
  conditionSummary: string;
  startedAt: string;
  finishedAt: string | null;
  stepLogs: WorkflowStepExecutionLog[];
}

export interface ProactiveSuggestion {
  id: string;
  title: string;
  rationale: string;
  sourceContext: string;
  autoExecute: false;
  draftWorkflow: WorkflowDefinitionInput;
  createdAt: string;
}

export const RemoteScopeSchema = z.enum([
  'status.read',
  'screen.preview',
  'voice.command',
  'approvals.decide',
  'terminal.propose',
  'emergency.stop',
]);
export type RemoteScope = z.infer<typeof RemoteScopeSchema>;

export const RemoteRelayModeSchema = z.enum(['WSS_E2EE_RELAY', 'WIREGUARD_TUNNEL']);
export type RemoteRelayMode = z.infer<typeof RemoteRelayModeSchema>;

export const RemoteDevicePlatformSchema = z.enum([
  'android',
  'ios',
  'web-companion',
  'desktop-cli',
]);
export type RemoteDevicePlatform = z.infer<typeof RemoteDevicePlatformSchema>;

export const RemoteGatewayConfigSchema = z.object({
  enabled: z.boolean(),
  relayMode: RemoteRelayModeSchema,
  relayUrl: z
    .string()
    .trim()
    .min(6)
    .max(200)
    .refine(
      (val) => val.startsWith('wss://') || val.startsWith('wg://'),
      'Relay URL must use encrypted wss:// or wg:// transport (raw unencrypted ports prohibited).'
    ),
  tokenTtlSec: z.number().int().min(60).max(3600).default(900),
  requireE2eeEnvelope: z.boolean().default(true),
  rawInboundPortsExposed: z.literal(false).default(false),
});
export type RemoteGatewayConfig = z.infer<typeof RemoteGatewayConfigSchema>;

export const DEFAULT_REMOTE_GATEWAY_CONFIG: RemoteGatewayConfig = {
  enabled: false,
  relayMode: 'WSS_E2EE_RELAY',
  relayUrl: 'wss://relay.jarvis.local/v1/outbound-tunnel',
  tokenTtlSec: 900,
  requireE2eeEnvelope: true,
  rawInboundPortsExposed: false,
};

export interface RemotePairingTicket {
  id: string;
  pairCode: string;
  relayUrl: string;
  relayMode: RemoteRelayMode;
  hostKeyId: string;
  hostPublicKeyPem: string;
  hostFingerprint: string;
  allowedScopes: RemoteScope[];
  createdAt: string;
  expiresAt: string;
  consumed: boolean;
  companionUri: string;
}

export const RemotePairCompleteSchema = z.object({
  pairingId: z.string().trim().min(4).max(80),
  pairCode: z.string().trim().min(4).max(32),
  deviceName: z.string().trim().min(2).max(60),
  platform: RemoteDevicePlatformSchema,
  publicKeyPem: z.string().trim().min(40).max(2000),
  signatureBase64: z.string().trim().min(16).max(512),
  timestamp: z.string().trim().min(10).max(64),
  requestedScopes: z.array(RemoteScopeSchema).min(1).max(6).optional(),
});
export type RemotePairCompleteInput = z.infer<typeof RemotePairCompleteSchema>;

export interface PairedRemoteDevice {
  id: string;
  deviceName: string;
  platform: RemoteDevicePlatform;
  publicKeyPem: string;
  keyFingerprint: string;
  scopes: RemoteScope[];
  status: 'ACTIVE' | 'REVOKED';
  pairedAt: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
}

export const RemoteSessionChallengeRequestSchema = z.object({
  deviceId: z.string().trim().min(4).max(80),
});

export interface RemoteSessionChallenge {
  challengeId: string;
  deviceId: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
}

export const RemoteSessionOpenSchema = z.object({
  deviceId: z.string().trim().min(4).max(80),
  challengeId: z.string().trim().min(4).max(80),
  nonce: z.string().trim().min(8).max(128),
  signatureBase64: z.string().trim().min(16).max(512),
  ttlSec: z.number().int().min(60).max(3600).optional(),
});
export type RemoteSessionOpenInput = z.infer<typeof RemoteSessionOpenSchema>;

export interface RemoteSessionRecord {
  id: string;
  deviceId: string;
  deviceName: string;
  tokenHash: string;
  scopes: RemoteScope[];
  status: 'ACTIVE' | 'REVOKED' | 'EXPIRED';
  issuedAt: string;
  expiresAt: string;
  lastActivityAt: string;
  revokedAt: string | null;
  e2eeCipher: 'AES-256-GCM-HKDF';
}

export const RemoteCommandRequestSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('status.read') }),
  z.object({
    type: z.literal('screen.preview'),
    question: z.string().trim().max(400).optional(),
  }),
  z.object({
    type: z.literal('voice.command'),
    transcript: z.string().trim().min(1).max(1000),
    speakAudio: z.boolean().optional(),
    mode: z.enum(['WAKE_WORD', 'PUSH_TO_TALK']).optional(),
  }),
  z.object({
    type: z.literal('approvals.decide'),
    approvalId: z.string().trim().min(4).max(80),
    decision: z.enum(['APPROVE', 'DENY']),
  }),
  z.object({
    type: z.literal('terminal.propose'),
    shell: z.enum(['powershell', 'cmd', 'python', 'node', 'git', 'docker', 'ssh', 'bash']),
    command: z.string().trim().min(1).max(2000),
    purpose: z.string().trim().min(3).max(240).optional(),
  }),
  z.object({
    type: z.literal('emergency.stop'),
    reason: z.string().trim().min(1).max(160).default('Triggered from paired remote device'),
  }),
]);
export type RemoteCommandRequest = z.infer<typeof RemoteCommandRequestSchema>;

export interface RemotePostureCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface RemoteGatewayStatus {
  config: RemoteGatewayConfig;
  tunnelState: 'DISCONNECTED' | 'CONNECTED' | 'EMERGENCY_LOCKED';
  connectedSince: string | null;
  activeDevicesCount: number;
  activeSessionsCount: number;
  hostKeyFingerprint: string;
  rawInboundPortsExposed: false;
  lastAuditChecks: RemotePostureCheck[];
}

export const CompanionAudioRouteModeSchema = z.enum([
  'HOST_DEFAULT',
  'PHONE_SPEAKER',
  'PHONE_EARPIECE',
  'BLUETOOTH_HEADSET',
]);
export type CompanionAudioRouteMode = z.infer<typeof CompanionAudioRouteModeSchema>;

export const CompanionAudioRouteInputSchema = z.object({
  mode: CompanionAudioRouteModeSchema,
  headsetLabel: z.string().trim().max(80).default('Phone Audio Endpoint'),
  deviceId: z.string().trim().max(80).nullable().default(null),
  micRelayEnabled: z.boolean().default(true),
  ttsPlaybackOnPhone: z.boolean().default(true),
});
export type CompanionAudioRouteInput = z.infer<typeof CompanionAudioRouteInputSchema>;

export interface CompanionAudioRoute extends CompanionAudioRouteInput {
  updatedAt: string;
}

export const DEFAULT_COMPANION_AUDIO_ROUTE: CompanionAudioRoute = {
  mode: 'HOST_DEFAULT',
  headsetLabel: 'Host Default Audio',
  deviceId: null,
  micRelayEnabled: false,
  ttsPlaybackOnPhone: false,
  updatedAt: new Date(0).toISOString(),
};

export interface CompanionPushAlert {
  id: string;
  approvalId: string;
  requestType: ApprovalRequest['requestType'];
  scope: string;
  target: string;
  rationale: string;
  status: ApprovalRequest['status'];
  createdAt: string;
  expiresAt: string;
  acknowledgedByDeviceIds: string[];
}

export interface CompanionSseEvent {
  type:
    | 'connected'
    | 'approval.created'
    | 'approval.updated'
    | 'emergency.stop'
    | 'emergency.reset'
    | 'session.revoked'
    | 'device.revoked'
    | 'audio.route_changed';
  timestamp: string;
  payload: Record<string, unknown>;
}

export const SystemStatusSchema = z.object({
  phase: z.number().int().min(1),
  runtimeEnvironment: z.enum(['windows-tauri-host', 'web-host-bridge']),
  cameraActive: z.boolean(),
  cameraDeviceLabel: z.string().nullable(),
  micActive: z.boolean(),
  aiActivity: z.enum(['STANDBY', 'PAUSED_EMERGENCY_STOP']),
  aiProviderMode: z.enum(['LOCAL_ONLY', 'CLOUD_CONSENT_REQUIRED']),
  emergencyStopActive: z.boolean(),
  emergencyStopReason: z.string().nullable(),
  pendingApprovalsCount: z.number().int().nonnegative(),
  sidecar: SidecarHealthSchema,
  auditEntriesCount: z.number().int().nonnegative(),
  auditChainValid: z.boolean(),
});
export type SystemStatus = z.infer<typeof SystemStatusSchema>;

export interface ProfilerSnapshot {
  collectedAt: string;
  nodeHeapUsedMb: number;
  nodeHeapTotalMb: number;
  nodeRssMb: number;
  pythonRssMb: number | null;
  pythonPid: number | null;
  sidecarLatencyMs: number;
  eventLoopLagMs: number;
  uptimeSec: number;
  auditEntriesCount: number;
  workflowsCount: number;
  memoryItemsCount: number;
}

export interface SecurityAuditCheck {
  id: string;
  category: 'OWASP' | 'PROMPT_INJECTION' | 'PERMISSION_BOUNDARY' | 'DEPENDENCY' | 'CRYPTO_TRANSPORT';
  title: string;
  passed: boolean;
  severity: 'HIGH' | 'MEDIUM' | 'INFO';
  detail: string;
}

export interface SecurityAuditReport {
  id: string;
  runAt: string;
  overallPassed: boolean;
  passedCount: number;
  totalCount: number;
  redTeamVectorsTested: number;
  dependencySummary: {
    nodeDependenciesCount: number;
    lockfilePresent: boolean;
    pythonStdlibFootprint: boolean;
    hardcodedSecretsDetected: number;
  };
  checks: SecurityAuditCheck[];
}

export interface ReleaseReadinessChecklist {
  version: string;
  phase: number;
  tauriConfigured: boolean;
  nsisAndMsiTargetsReady: boolean;
  updaterEd25519Configured: boolean;
  androidCompanionScaffoldReady: boolean;
  auditChainValid: boolean;
  securityAuditPassed: boolean | null;
  lastBackupFile: string | null;
  artifacts: Array<{
    name: string;
    path: string;
    verified: boolean;
  }>;
}

export const PermissionPolicyInputSchema = z.object({
  scope: z.string().trim().min(3).max(80).regex(/^[a-z0-9._-]+$/),
  targetPattern: z.string().trim().min(1).max(160),
  decision: PermissionDecisionSchema,
  maxDataClass: z.enum(['PUBLIC', 'PERSONAL', 'CONFIDENTIAL']),
});
export type PermissionPolicyInput = z.infer<typeof PermissionPolicyInputSchema>;

export const PermissionPolicySchema = PermissionPolicyInputSchema.extend({
  id: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PermissionPolicy = z.infer<typeof PermissionPolicySchema>;

export const AuditLogEntrySchema = z.object({
  seq: z.number().int().positive(),
  id: z.string(),
  timestamp: z.string(),
  actor: z.string(),
  module: z.string(),
  action: z.string(),
  target: z.string().nullable(),
  dataClass: DataClassificationSchema,
  outcome: z.enum(['SUCCESS', 'DENIED', 'FAILED', 'CANCELLED']),
  detailsRedacted: z.record(z.string(), z.unknown()),
  prevHash: z.string(),
  entryHash: z.string(),
});
export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;

export const SettingsMapSchema = z.object({
  hostName: z.string().trim().min(1).max(64),
  localAiDefault: z.boolean(),
  cloudAiRequiresExplicitConsent: z.boolean(),
  cameraAutoStartBlocked: z.boolean(),
  emergencyStopHotkey: z.string().trim().min(3).max(40),
  hudOpacity: z.number().min(0.6).max(1),
  minimizeToTrayOnClose: z.boolean(),
  preferredLanguage: z.string().trim().min(2).max(32),
  audioInputDevice: z.string().trim().min(1).max(80),
  audioOutputDevice: z.string().trim().min(1).max(80),
});
export type SettingsMap = z.infer<typeof SettingsMapSchema>;

export const DEFAULT_SETTINGS: SettingsMap = {
  hostName: 'JARVIS-WIN-HOST',
  localAiDefault: true,
  cloudAiRequiresExplicitConsent: true,
  cameraAutoStartBlocked: true,
  emergencyStopHotkey: 'Ctrl+Shift+Esc',
  hudOpacity: 0.94,
  minimizeToTrayOnClose: true,
  preferredLanguage: 'en-US',
  audioInputDevice: 'System Default (Manual Enable Only)',
  audioOutputDevice: 'System Default',
};

const SECRET_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: 'GOOGLE_API_KEY', regex: /AIza[0-9A-Za-z_-]{20,}/g },
  { name: 'OPENAI_STYLE_KEY', regex: /\bsk-[A-Za-z0-9_-]{16,}/g },
  { name: 'GITHUB_TOKEN', regex: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g },
  { name: 'PRIVATE_KEY_BLOCK', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  { name: 'BEARER_TOKEN', regex: /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi },
  { name: 'ASSIGNMENT_SECRET', regex: /\b(password|passwd|secret|api_key|apikey|token)\s*[:=]\s*["']?([^\s"']{6,})["']?/gi },
];

export function redactSecrets(input: string): { sanitized: string; redactedCount: number; matchedTypes: string[] } {
  let sanitized = input;
  let redactedCount = 0;
  const matchedTypes = new Set<string>();

  for (const { name, regex } of SECRET_PATTERNS) {
    regex.lastIndex = 0;
    sanitized = sanitized.replace(regex, (match) => {
      redactedCount += 1;
      matchedTypes.add(name);
      if (name === 'ASSIGNMENT_SECRET') {
        const prefix = match.split(/[:=]/)[0] ?? 'secret';
        return `${prefix}=[REDACTED_SECRET]`;
      }
      return `[REDACTED:${name}]`;
    });
  }

  return {
    sanitized,
    redactedCount,
    matchedTypes: Array.from(matchedTypes),
  };
}

export const GlobalControlSettingsSchema = z.object({
  globalVoiceControl: z.boolean().default(true),
  globalGestureControl: z.boolean().default(true),
  wakeWordDetection: z.boolean().default(true),
  pushToTalk: z.boolean().default(true),
  backgroundOperation: z.boolean().default(true),
  activeMicrophone: z.string().trim().min(1).max(120).default('System Default'),
  activeCamera: z.string().trim().max(120).nullable().default('default'),
  globalEmergencyStop: z.boolean().default(false),
});
export type GlobalControlSettings = z.infer<typeof GlobalControlSettingsSchema>;

export const DEFAULT_GLOBAL_CONTROL_SETTINGS: GlobalControlSettings = {
  globalVoiceControl: true,
  globalGestureControl: true,
  wakeWordDetection: true,
  pushToTalk: true,
  backgroundOperation: true,
  activeMicrophone: 'System Default',
  activeCamera: 'default',
  globalEmergencyStop: false,
};

export const AppCategorySchema = z.enum([
  'browser',
  'spreadsheet',
  'editor',
  'terminal',
  'explorer',
  'desktop',
  'unknown',
]);
export type AppCategory = z.infer<typeof AppCategorySchema>;

export const ActiveWindowContextSchema = z.object({
  hwnd: z.string(),
  title: z.string(),
  processName: z.string(),
  appCategory: AppCategorySchema,
  monitorId: z.string(),
  virtualDesktopId: z.string(),
  isElevated: z.boolean(),
  isLockScreen: z.boolean(),
  uiaAvailable: z.boolean(),
  supportedContextualActions: z.array(z.string()),
  capturedAt: z.string(),
});
export type ActiveWindowContext = z.infer<typeof ActiveWindowContextSchema>;

export const CommandModalitySchema = z.enum(['voice', 'gesture', 'text']);
export type CommandModality = z.infer<typeof CommandModalitySchema>;

export const AudioOriginSchema = z.enum([
  'microphone',
  'web_media',
  'tts_loopback',
  'system_audio',
  'unknown',
]);
export type AudioOrigin = z.infer<typeof AudioOriginSchema>;

export const VoiceDeviceEventSchema = z.object({
  eventType: z.enum(['DISCONNECTED', 'RECONNECTED', 'SWITCHED', 'BLUETOOTH_READY', 'DEVICE_LOST']),
  deviceId: z.string().max(160).default('default'),
  deviceLabel: z.string().max(160).default('System Default Microphone'),
  isBluetooth: z.boolean().default(false),
  fallbackDeviceLabel: z.string().max(160).default('System Default Microphone'),
});
export type VoiceDeviceEvent = z.infer<typeof VoiceDeviceEventSchema>;

export const UnifiedCommandRequestSchema = z.object({
  modality: CommandModalitySchema,
  rawInput: z.string().max(2000),
  triggerSource: z
    .enum(['DIRECT', 'WAKE_WORD', 'PUSH_TO_TALK', 'GESTURE', 'TEXT'])
    .default('DIRECT'),
  audioOrigin: AudioOriginSchema.default('microphone'),
  action: DesktopActionTypeSchema.optional(),
  params: z.record(z.string(), z.unknown()).default({}),
  backgroundContext: z.boolean().default(false),
  confirmed: z.boolean().default(false),
});
export type UnifiedCommandRequest = z.infer<typeof UnifiedCommandRequestSchema>;

export interface UnifiedCommandResult {
  accepted: boolean;
  status: 'EXECUTED' | 'PENDING_APPROVAL' | 'BLOCKED';
  modality: CommandModality;
  intent: string;
  action: DesktopActionType | 'system.emergency_stop' | 'ui.navigate' | null;
  summary: string;
  activeContext: ActiveWindowContext;
  snapshot: DesktopSnapshot | null;
  approval: ApprovalRequest | null;
  requiresConfirmation: boolean;
  errorCode?: string;
  backgroundServicesRunning: boolean;
}

export interface BackgroundServiceSnapshot {
  lifecyclePhase: 'FOREGROUND' | 'BACKGROUND_TRAY' | 'SHUTTING_DOWN' | 'STOPPED';
  globalControls: GlobalControlSettings;
  gestureService: {
    running: boolean;
    cameraActive: boolean;
    deviceLabel: string | null;
    calibrationPreserved: boolean;
    framesProcessed: number;
    pauseReason: string | null;
  };
  voiceService: {
    running: boolean;
    micActive: boolean;
    mode: 'OFF' | 'WAKE_WORD' | 'PUSH_TO_TALK';
    deviceLabel: string;
    bluetoothDeviceActive: boolean;
    recoveryStatus: 'IDLE' | 'READY' | 'DISCONNECTED' | 'RECOVERING' | 'FALLBACK_ACTIVE' | 'BLOCKED';
    reconnectCount: number;
    lastDisconnectReason: string | null;
    lastRecoveredAt: string | null;
    blockedMediaAudioCount: number;
  };
  router: {
    totalRouted: number;
    lastDecision: {
      modality: CommandModality;
      intent: string;
      accepted: boolean;
      reason: string;
      timestamp: string;
    } | null;
  };
}

export * from './ipcCanonical.ts';

