import type {
  ActiveWindowContext,
  AudioOrigin,
  CommandModality,
  DesktopActionType,
  GlobalControlSettings,
  UnifiedCommandRequest,
  UnifiedCommandResult,
} from '../packages/shared-contracts/src/index.ts';

export interface ResolvedCanonicalRoute {
  accepted: boolean;
  intent: string;
  action: DesktopActionType | 'system.emergency_stop' | 'ui.navigate' | null;
  params: Record<string, unknown>;
  summary: string;
  requiresConfirmation: boolean;
  errorCode?: string;
  reason?: string;
}

const EMERGENCY_STOP_RE = /\b(emergency\s+stop|stop\s+everything|halt\s+all|abort\s+all|panic\s+stop)\b/i;
const DESTRUCTIVE_RE = /\b(delete|remove|format|shutdown|restart|reboot|kill|terminate|drop\s+table|rm\s+-rf|rmdir|wipe)\b/i;
const UNTRUSTED_AUDIO_ORIGINS = new Set<AudioOrigin>(['web_media', 'tts_loopback', 'system_audio']);

function stripWakePrefix(raw: string, wakePhrase = 'jarvis'): { stripped: string; hadWakeWord: boolean } {
  const trimmed = raw.trim();
  const escaped = wakePhrase.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') || 'jarvis';
  const re = new RegExp(`^(?:hey\\s+|ok\\s+|hi\\s+)?${escaped}[\\s,.:;!?-]+`, 'i');
  if (re.test(trimmed)) {
    return { stripped: trimmed.replace(re, '').trim(), hadWakeWord: true };
  }
  if (new RegExp(`^(?:hey\\s+|ok\\s+|hi\\s+)?${escaped}$`, 'i').test(trimmed)) {
    return { stripped: '', hadWakeWord: true };
  }
  return { stripped: trimmed, hadWakeWord: false };
}

export function resolveCanonicalCommand(
  req: UnifiedCommandRequest,
  context: ActiveWindowContext,
  controls: GlobalControlSettings,
  systemEmergencyStopped: boolean,
  wakePhrase = 'jarvis'
): ResolvedCanonicalRoute {
  const raw = req.rawInput.trim();
  const { stripped } =
    req.modality === 'voice' ? stripWakePrefix(raw, wakePhrase) : { stripped: raw };
  const text = stripped || raw;
  const low = text.toLowerCase();
  const upper = text.toUpperCase();

  // 1. Offline Emergency Stop always executes immediately regardless of active controls
  if (EMERGENCY_STOP_RE.test(text) || upper === 'EMERGENCY_STOP') {
    return {
      accepted: true,
      intent: 'EMERGENCY_STOP',
      action: 'system.emergency_stop',
      params: { source: req.modality, reason: text },
      summary: 'Emergency Stop activated across all voice, gesture, and desktop drivers.',
      requiresConfirmation: false,
    };
  }

  // 2. Emergency Stop gate
  if (systemEmergencyStopped || controls.globalEmergencyStop) {
    return {
      accepted: false,
      intent: 'BLOCKED',
      action: null,
      params: {},
      summary: 'Command blocked because Emergency Stop is active.',
      requiresConfirmation: false,
      errorCode: 'ERR_EMERGENCY_STOP_ACTIVE',
      reason: 'Emergency Stop is currently active.',
    };
  }

  // 3. Windows Lock Screen gate
  if (context.isLockScreen) {
    return {
      accepted: false,
      intent: 'BLOCKED',
      action: null,
      params: {},
      summary: 'Desktop interaction is disabled while Windows Lock Screen is active.',
      requiresConfirmation: false,
      errorCode: 'ERR_LOCK_SCREEN_ACTIVE',
      reason: 'Windows lock screen detected.',
    };
  }

  // 4. Background operation switch
  if (req.backgroundContext && !controls.backgroundOperation) {
    return {
      accepted: false,
      intent: 'BLOCKED',
      action: null,
      params: {},
      summary: 'Background operation is disabled in Global Control Settings.',
      requiresConfirmation: false,
      errorCode: 'ERR_BACKGROUND_DISABLED',
      reason: 'backgroundOperation switch is OFF.',
    };
  }

  // 5. Modality-specific control switches + untrusted audio-origin check
  if (req.modality === 'voice') {
    if (UNTRUSTED_AUDIO_ORIGINS.has(req.audioOrigin)) {
      return {
        accepted: false,
        intent: 'BLOCKED',
        action: null,
        params: {},
        summary: `Rejected audio from untrusted origin '${req.audioOrigin}'.`,
        requiresConfirmation: false,
        errorCode: 'ERR_UNTRUSTED_AUDIO_ORIGIN',
        reason: `Audio origin '${req.audioOrigin}' cannot trigger desktop commands.`,
      };
    }
    if (!controls.globalVoiceControl) {
      return {
        accepted: false,
        intent: 'BLOCKED',
        action: null,
        params: {},
        summary: 'Global Voice Control switch is OFF.',
        requiresConfirmation: false,
        errorCode: 'ERR_VOICE_DISABLED',
        reason: 'globalVoiceControl switch is OFF.',
      };
    }
    if (req.triggerSource === 'WAKE_WORD' && !controls.wakeWordDetection) {
      return {
        accepted: false,
        intent: 'BLOCKED',
        action: null,
        params: {},
        summary: 'Wake-word detection switch is OFF (Push-to-Talk remains available if enabled).',
        requiresConfirmation: false,
        errorCode: 'ERR_WAKE_WORD_DISABLED',
        reason: 'wakeWordDetection switch is OFF.',
      };
    }
    if (req.triggerSource === 'PUSH_TO_TALK' && !controls.pushToTalk) {
      return {
        accepted: false,
        intent: 'BLOCKED',
        action: null,
        params: {},
        summary: 'Push-to-Talk switch is OFF.',
        requiresConfirmation: false,
        errorCode: 'ERR_PTT_DISABLED',
        reason: 'pushToTalk switch is OFF.',
      };
    }
  }

  if (req.modality === 'gesture') {
    if (!controls.globalGestureControl || !controls.activeCamera) {
      return {
        accepted: false,
        intent: 'BLOCKED',
        action: null,
        params: {},
        summary: 'Global Gesture Control or Active Camera switch is OFF.',
        requiresConfirmation: false,
        errorCode: 'ERR_GESTURE_DISABLED',
        reason: 'globalGestureControl or activeCamera switch is OFF.',
      };
    }
  }

  // 6. Destructive actions must never auto-execute from background voice or unconfirmed input
  if (DESTRUCTIVE_RE.test(text) && !req.confirmed) {
    return {
      accepted: false,
      intent: 'CONFIRMATION_REQUIRED',
      action: null,
      params: {},
      summary: 'Destructive command requires explicit foreground user confirmation.',
      requiresConfirmation: true,
      errorCode: 'ERR_CONFIRMATION_REQUIRED',
      reason: 'Background/unconfirmed destructive execution is blocked by security policy.',
    };
  }

  // 7. Canonical intents shared seamlessly across Voice, Gesture, and Text
  if (
    upper === 'SWIPE_LEFT' ||
    upper === 'WINDOW_SWITCH_PREVIOUS' ||
    upper === 'ALT_TAB' ||
    /\b(switch|go)\b.*\b(previous|last)\s+window\b/i.test(low) ||
    /\balt\s*tab\b/i.test(low)
  ) {
    return {
      accepted: true,
      intent: 'WINDOW_SWITCH_PREVIOUS',
      action: 'keyboard.hotkey',
      params: { keys: ['Alt', 'Tab'] },
      summary: 'Switched to previous active window (Alt+Tab).',
      requiresConfirmation: false,
    };
  }

  if (
    upper === 'SWIPE_RIGHT' ||
    upper === 'VIRTUAL_DESKTOP_NEXT' ||
    /\bnext\s+(?:virtual\s+)?desktop\b/i.test(low)
  ) {
    return {
      accepted: true,
      intent: 'VIRTUAL_DESKTOP_NEXT',
      action: 'keyboard.hotkey',
      params: { keys: ['Win', 'Ctrl', 'Right'] },
      summary: 'Switched to next Windows virtual desktop.',
      requiresConfirmation: false,
    };
  }

  if (
    upper === 'VIRTUAL_DESKTOP_PREVIOUS' ||
    /\bprevious\s+(?:virtual\s+)?desktop\b/i.test(low)
  ) {
    return {
      accepted: true,
      intent: 'VIRTUAL_DESKTOP_PREVIOUS',
      action: 'keyboard.hotkey',
      params: { keys: ['Win', 'Ctrl', 'Left'] },
      summary: 'Switched to previous Windows virtual desktop.',
      requiresConfirmation: false,
    };
  }

  // Active-window contextual commands
  if (/\bselect\s+(?:the\s+)?(?:current\s+)?column\b/i.test(low)) {
    if (context.appCategory !== 'spreadsheet') {
      return {
        accepted: false,
        intent: 'CONTEXT_SELECT_COLUMN',
        action: null,
        params: {},
        summary: `'select current column' requires an active spreadsheet window (active: ${context.processName} / ${context.appCategory}).`,
        requiresConfirmation: false,
        errorCode: 'ERR_CONTEXT_UNSUPPORTED',
        reason: `Unsupported appCategory '${context.appCategory}' for spreadsheet column selection.`,
      };
    }
    return {
      accepted: true,
      intent: 'CONTEXT_SELECT_COLUMN',
      action: 'keyboard.hotkey',
      params: { keys: ['Ctrl', 'Space'] },
      summary: `Selected current column in ${context.title}.`,
      requiresConfirmation: false,
    };
  }

  if (/\bopen\s+(?:a\s+)?new\s+tab\b|^new\s+tab$/i.test(low)) {
    if (context.appCategory !== 'browser' && context.appCategory !== 'terminal' && context.appCategory !== 'explorer') {
      return {
        accepted: false,
        intent: 'CONTEXT_OPEN_NEW_TAB',
        action: null,
        params: {},
        summary: `'open a new tab' is not supported in ${context.processName} (${context.appCategory}).`,
        requiresConfirmation: false,
        errorCode: 'ERR_CONTEXT_UNSUPPORTED',
        reason: `Unsupported appCategory '${context.appCategory}' for new tab.`,
      };
    }
    return {
      accepted: true,
      intent: 'CONTEXT_OPEN_NEW_TAB',
      action: 'keyboard.hotkey',
      params: { keys: ['Ctrl', 'T'] },
      summary: `Opened new tab in ${context.processName}.`,
      requiresConfirmation: false,
    };
  }

  if (/\b(?:open|toggle|show)\s+(?:the\s+)?integrated\s+terminal\b/i.test(low)) {
    if (context.appCategory !== 'editor') {
      return {
        accepted: false,
        intent: 'CONTEXT_OPEN_INTEGRATED_TERMINAL',
        action: null,
        params: {},
        summary: `'open integrated terminal' requires a code editor window (active: ${context.processName}).`,
        requiresConfirmation: false,
        errorCode: 'ERR_CONTEXT_UNSUPPORTED',
        reason: `Unsupported appCategory '${context.appCategory}' for integrated terminal.`,
      };
    }
    return {
      accepted: true,
      intent: 'CONTEXT_OPEN_INTEGRATED_TERMINAL',
      action: 'keyboard.hotkey',
      params: { keys: ['Ctrl', 'Grave'] },
      summary: `Toggled integrated terminal in ${context.processName}.`,
      requiresConfirmation: false,
    };
  }

  // Canonical pointer / gesture events
  if (upper === 'MOUSE_MOVE') {
    return {
      accepted: true,
      intent: 'POINTER_MOVE',
      action: 'mouse.move',
      params: {
        x: typeof req.params.x === 'number' ? req.params.x : 0.5,
        y: typeof req.params.y === 'number' ? req.params.y : 0.5,
        monitorId: typeof req.params.monitorId === 'string' ? req.params.monitorId : 'primary',
      },
      summary: 'Moved system pointer.',
      requiresConfirmation: false,
    };
  }

  if (upper === 'PINCH_CLICK' || upper === 'LEFT_CLICK' || upper === 'PINCH') {
    return {
      accepted: true,
      intent: 'POINTER_CLICK',
      action: 'mouse.click',
      params: {
        x: typeof req.params.x === 'number' ? req.params.x : 0.5,
        y: typeof req.params.y === 'number' ? req.params.y : 0.5,
        button: 'left',
        monitorId: typeof req.params.monitorId === 'string' ? req.params.monitorId : 'primary',
      },
      summary: 'Clicked system pointer.',
      requiresConfirmation: false,
    };
  }

  if (upper === 'DOUBLE_PINCH' || upper === 'DOUBLE_CLICK') {
    return {
      accepted: true,
      intent: 'POINTER_DOUBLE_CLICK',
      action: 'mouse.double_click',
      params: {
        x: typeof req.params.x === 'number' ? req.params.x : 0.5,
        y: typeof req.params.y === 'number' ? req.params.y : 0.5,
        monitorId: typeof req.params.monitorId === 'string' ? req.params.monitorId : 'primary',
      },
      summary: 'Double-clicked system pointer.',
      requiresConfirmation: false,
    };
  }

  if (upper === 'MIDDLE_PINCH' || upper === 'RIGHT_CLICK') {
    return {
      accepted: true,
      intent: 'POINTER_RIGHT_CLICK',
      action: 'mouse.right_click',
      params: {
        x: typeof req.params.x === 'number' ? req.params.x : 0.5,
        y: typeof req.params.y === 'number' ? req.params.y : 0.5,
        button: 'right',
        monitorId: typeof req.params.monitorId === 'string' ? req.params.monitorId : 'primary',
      },
      summary: 'Right-clicked system pointer.',
      requiresConfirmation: false,
    };
  }

  if (upper === 'TWO_FINGER_MOVE' || upper === 'SCROLL') {
    return {
      accepted: true,
      intent: 'POINTER_SCROLL',
      action: 'mouse.scroll',
      params: {
        deltaY: typeof req.params.deltaY === 'number' ? req.params.deltaY : -240,
        deltaX: typeof req.params.deltaX === 'number' ? req.params.deltaX : 0,
      },
      summary: 'Scrolled active foreground window.',
      requiresConfirmation: false,
    };
  }

  if (upper === 'DRAG_START' || upper === 'MOUSE_DOWN') {
    return {
      accepted: true,
      intent: 'POINTER_DRAG_START',
      action: 'mouse.down',
      params: {
        x: typeof req.params.x === 'number' ? req.params.x : 0.5,
        y: typeof req.params.y === 'number' ? req.params.y : 0.5,
        button: 'left',
        monitorId: typeof req.params.monitorId === 'string' ? req.params.monitorId : 'primary',
      },
      summary: 'Started pointer drag.',
      requiresConfirmation: false,
    };
  }

  if (upper === 'DRAG_END' || upper === 'MOUSE_UP') {
    return {
      accepted: true,
      intent: 'POINTER_DRAG_END',
      action: 'mouse.up',
      params: {
        x: typeof req.params.x === 'number' ? req.params.x : 0.5,
        y: typeof req.params.y === 'number' ? req.params.y : 0.5,
        button: 'left',
        monitorId: typeof req.params.monitorId === 'string' ? req.params.monitorId : 'primary',
      },
      summary: 'Released pointer drag.',
      requiresConfirmation: false,
    };
  }

  if (upper === 'DRAG_DROP') {
    return {
      accepted: true,
      intent: 'POINTER_DRAG_DROP',
      action: 'mouse.drag_drop',
      params: req.params,
      summary: 'Executed pointer drag-and-drop.',
      requiresConfirmation: false,
    };
  }

  // Canonical app launch across Voice, Gesture, Text
  if (/^(?:open|launch|start)\s+(?:vs\s*code|visual\s+studio\s+code)$/i.test(low)) {
    return {
      accepted: true,
      intent: 'APP_LAUNCH',
      action: 'app.launch',
      params: { executable: 'code.exe' },
      summary: 'Launched Visual Studio Code.',
      requiresConfirmation: false,
    };
  }

  if (/^(?:open|launch|start)\s+(?:notepad|notped|notpad)$/i.test(low)) {
    return {
      accepted: true,
      intent: 'APP_LAUNCH',
      action: 'app.launch',
      params: { executable: 'notepad.exe' },
      summary: 'Launched Notepad.',
      requiresConfirmation: false,
    };
  }

  if (/^(?:open|launch|start)\s+(?:windows\s+)?terminal$/i.test(low)) {
    return {
      accepted: true,
      intent: 'APP_LAUNCH',
      action: 'app.launch',
      params: { executable: 'wt.exe' },
      summary: 'Launched Windows Terminal.',
      requiresConfirmation: false,
    };
  }

  if (/^(?:open|launch|start)\s+(?:file\s+)?explorer$/i.test(low)) {
    return {
      accepted: true,
      intent: 'APP_LAUNCH',
      action: 'app.launch',
      params: { executable: 'explorer.exe' },
      summary: 'Launched File Explorer.',
      requiresConfirmation: false,
    };
  }

  if (/^(?:open|launch|start)\s+(?:google\s+)?chrome$/i.test(low)) {
    return {
      accepted: true,
      intent: 'APP_LAUNCH',
      action: 'app.launch',
      params: { executable: 'chrome.exe' },
      summary: 'Launched Google Chrome.',
      requiresConfirmation: false,
    };
  }

  if (/^(?:open|launch|start)\s+(?:microsoft\s+)?edge$/i.test(low)) {
    return {
      accepted: true,
      intent: 'APP_LAUNCH',
      action: 'app.launch',
      params: { executable: 'msedge.exe' },
      summary: 'Launched Microsoft Edge.',
      requiresConfirmation: false,
    };
  }

  if (
    req.action === 'keyboard.hotkey' ||
    req.action === 'keyboard.type' ||
    req.action === 'mouse.click' ||
    req.action === 'mouse.scroll' ||
    req.action === 'mouse.drag_drop'
  ) {
    return {
      accepted: true,
      intent: `DIRECT_${req.action.toUpperCase()}`,
      action: req.action,
      params: req.params,
      summary: `Executed ${req.action} via canonical command router.`,
      requiresConfirmation: false,
    };
  }

  return {
    accepted: false,
    intent: 'UNRESOLVED',
    action: null,
    params: {},
    summary: `No canonical command matched '${text}'.`,
    requiresConfirmation: false,
    errorCode: 'ERR_INTENT_UNRESOLVED',
    reason: `Unrecognized command for modality '${req.modality}'.`,
  };
}

export function buildBlockedUnifiedResult(
  modality: CommandModality,
  route: ResolvedCanonicalRoute,
  context: ActiveWindowContext,
  backgroundServicesRunning: boolean
): UnifiedCommandResult {
  return {
    accepted: false,
    status: 'BLOCKED',
    modality,
    intent: route.intent,
    action: route.action,
    summary: route.summary,
    activeContext: context,
    snapshot: null,
    approval: null,
    requiresConfirmation: route.requiresConfirmation,
    errorCode: route.errorCode,
    backgroundServicesRunning,
  };
}
