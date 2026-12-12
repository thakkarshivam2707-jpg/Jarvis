import {
  ActiveWindowContext,
  DesktopActionType,
  DesktopSnapshot,
  MonitorInfo,
} from '../../packages/shared-contracts/src/index';
import { ipcClient } from './ipcClient';

interface TauriInternalsLike {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

function getTauriInvoke(): TauriInternalsLike['invoke'] | null {
  if (typeof window === 'undefined') return null;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternalsLike })
    .__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function' ? internals.invoke : null;
}

export function isTauriNativeAvailable(): boolean {
  return getTauriInvoke() !== null;
}

export interface GlobalDesktopDispatchResult {
  status: 'EXECUTED' | 'PENDING_APPROVAL';
  driver: 'tauri_win32_sendinput' | 'sidecar_desktop';
  detail: string;
  snapshot: DesktopSnapshot | null;
}

const NATIVE_TAURI_ACTIONS = new Set<DesktopActionType>([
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
  'window.resize',
]);

export async function dispatchGlobalDesktopInput(
  action: DesktopActionType,
  params: Record<string, unknown>
): Promise<GlobalDesktopDispatchResult> {
  const invoke = getTauriInvoke();
  if (invoke && NATIVE_TAURI_ACTIONS.has(action)) {
    const res = await invoke<{ executed: boolean; driver: string; detail: string }>(
      'desktop_execute_native',
      {
        req: { action, params },
      }
    );
    if (res.executed) {
      return {
        status: 'EXECUTED',
        driver: 'tauri_win32_sendinput',
        detail: res.detail,
        snapshot: null,
      };
    }
  }

  const sidecarRes = await ipcClient.executeDesktopAction({
    action,
    params,
    source: 'gesture',
  });

  return {
    status: sidecarRes.status,
    driver: 'sidecar_desktop',
    detail:
      sidecarRes.snapshot?.lastActionResult ??
      (sidecarRes.status === 'PENDING_APPROVAL'
        ? `Approval required (${sidecarRes.approval?.id ?? 'pending'})`
        : `${action} dispatched`),
    snapshot: sidecarRes.snapshot,
  };
}

export async function releaseAllGlobalInputs(): Promise<void> {
  const invoke = getTauriInvoke();
  if (invoke) {
    await invoke('desktop_release_all_inputs').catch(() => undefined);
  }
  await ipcClient
    .executeDesktopAction({
      action: 'mouse.up',
      params: { x: 0.5, y: 0.5, button: 'left' },
      source: 'gesture',
    })
    .catch(() => undefined);
}

export async function fetchNativeMonitors(): Promise<MonitorInfo[] | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    return await invoke<MonitorInfo[]>('desktop_get_monitors');
  } catch {
    return null;
  }
}

export async function fetchNativeActiveContext(): Promise<ActiveWindowContext | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  try {
    const raw = await invoke<Omit<ActiveWindowContext, 'capturedAt'>>('desktop_get_active_context');
    return { ...raw, capturedAt: new Date().toISOString() };
  } catch {
    return null;
  }
}
