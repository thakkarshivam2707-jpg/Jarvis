import React from 'react';
import {
  Activity,
  Bot,
  Camera,
  Database,
  Eye,
  Hand,
  Maximize2,
  Minimize2,
  Minus,
  Monitor,
  OctagonAlert,
  Radio,
  RotateCcw,
  Settings,
  Shield,
  Terminal,
  Workflow,
} from 'lucide-react';
import { PAGE_MANIFEST, PageId } from '../../packages/shared-contracts/src/index';
import { useJarvis } from '../state/JarvisContext';
import { FloatingHud } from './FloatingHud';
import { SystemTrayMenu } from './SystemTrayMenu';
import { AirCursorOverlay } from './AirCursorOverlay';

const PAGE_ICONS: Record<PageId, React.ComponentType<{ className?: string }>> = {
  dashboard: Activity,
  'ai-assistant': Bot,
  'live-camera': Camera,
  'gesture-studio': Hand,
  'desktop-control': Monitor,
  'screen-intelligence': Eye,
  'automation-studio': Workflow,
  'terminal-control': Terminal,
  'remote-access': Radio,
  memory: Database,
  'security-center': Shield,
  settings: Settings,
};

function zoomScaleClass(zoom: number): string {
  if (zoom <= 0.8) return 'scale-75';
  if (zoom <= 0.92) return 'scale-90';
  if (zoom < 1) return 'scale-95';
  if (zoom === 1) return 'scale-100';
  if (zoom <= 1.08) return 'scale-105';
  if (zoom <= 1.2) return 'scale-110';
  return 'scale-125';
}

export function DesktopShell({ children }: { children: React.ReactNode }) {
  const {
    activePage,
    setActivePage,
    status,
    hudVisible,
    setHudVisible,
    minimizedToTray,
    setMinimizedToTray,
    windowMaximized,
    setWindowMaximized,
    triggerEmergencyStop,
    resetEmergencyStop,
    gestureControlArmed,
    cameraRunning,
    workspaceZoom,
  } = useJarvis();

  const currentManifest = PAGE_MANIFEST.find((p) => p.id === activePage) ?? PAGE_MANIFEST[0]!;
  const stopped = status?.emergencyStopActive ?? false;

  if (minimizedToTray) {
    return (
      <div className="min-h-screen bg-[#050811] text-slate-200 flex items-center justify-center p-6">
        <FloatingHud />
        <AirCursorOverlay />
        <div className="max-w-md w-full rounded-xl border border-cyan-400/20 bg-[#0B1221] p-6 space-y-4">
          <div className="flex items-center justify-between">
            <span className="font-[Outfit] text-lg font-semibold text-white">JARVIS Minimized to Tray</span>
            <SystemTrayMenu />
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            The desktop security host and Emergency Stop hotkey remain active in the background. Use the tray menu or restore button to reopen the Command Center.
          </p>
          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => setMinimizedToTray(false)}
              className="px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 transition-colors whitespace-nowrap"
            >
              Restore Window
            </button>
            <button
              type="button"
              onClick={() => setHudVisible((v) => !v)}
              className="px-4 py-2 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              {hudVisible ? 'Hide Floating HUD' : 'Show Floating HUD'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#050811] text-slate-100 flex items-center justify-center">
      <FloatingHud />
      <AirCursorOverlay />

      <div
        className={`flex flex-col bg-[#050811] transition-all duration-200 ${
          windowMaximized
            ? 'w-full h-screen'
            : 'w-[94vw] max-w-[1380px] h-[90vh] rounded-xl border border-cyan-400/20 shadow-2xl overflow-hidden'
        }`}
      >
        {/* Top Desktop Window & Command Header */}
        <header className="h-14 shrink-0 border-b border-white/10 bg-[#070C18] px-5 flex items-center justify-between gap-6">
          <div className="flex items-center gap-4 min-w-0">
            <span className="font-[Outfit] text-lg font-bold tracking-wide text-white whitespace-nowrap shrink-0">
              JARVIS
            </span>
            <span className="text-slate-600" aria-hidden="true">/</span>
            <span className="text-sm font-medium text-slate-200 truncate">{currentManifest.label}</span>
          </div>

          <div className="hidden xl:flex items-center gap-2.5 text-xs text-slate-400 whitespace-nowrap">
            <span className={status?.cameraActive || cameraRunning ? 'text-cyan-300 font-medium' : ''}>
              {status?.cameraActive || cameraRunning
                ? gestureControlArmed
                  ? 'Camera + Gestures: Armed'
                  : 'Camera: On (Local)'
                : 'Camera: Off'}
            </span>
            <span aria-hidden="true">·</span>
            <span className={status?.micActive ? 'text-cyan-300 font-medium' : ''}>
              {status?.micActive ? 'Mic: Listening' : 'Mic: Off'}
            </span>
            <span aria-hidden="true">·</span>
            <span className={stopped ? 'text-rose-300 font-medium' : 'text-cyan-300'}>
              {stopped ? 'AI: Emergency Stopped' : 'AI: Standby'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Approvals: {status?.pendingApprovalsCount ?? 0}</span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setHudVisible((v) => !v)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                hudVisible
                  ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                  : 'border-white/10 bg-[#0B1221] text-slate-300 hover:bg-[#101A2F]'
              }`}
            >
              Floating HUD
            </button>

            <SystemTrayMenu />

            {stopped ? (
              <button
                type="button"
                onClick={() => void resetEmergencyStop()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/45 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Resume
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void triggerEmergencyStop('ui', 'Header Emergency Stop pressed')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/45 text-xs font-semibold text-rose-100 hover:bg-rose-500/30 transition-colors whitespace-nowrap"
              >
                <OctagonAlert className="w-3.5 h-3.5" />
                Emergency Stop
              </button>
            )}

            {/* Desktop Window Controls */}
            <div className="hidden sm:flex items-center border-l border-white/10 pl-2.5 ml-1 gap-1">
              <button
                type="button"
                onClick={() => setMinimizedToTray(true)}
                aria-label="Minimize to tray"
                className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setWindowMaximized((m) => !m)}
                aria-label={windowMaximized ? 'Restore window size' : 'Maximize window'}
                className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                {windowMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </header>

        {/* Main Workspace Body */}
        <div className="flex flex-1 min-h-0">
          {/* Sidebar Navigation (12 Pages) */}
          <aside className="w-60 shrink-0 border-r border-white/10 bg-[#070C18] overflow-y-auto p-3 flex flex-col justify-between">
            <nav aria-label="Primary modules" className="space-y-1">
              {PAGE_MANIFEST.map((item) => {
                const Icon = PAGE_ICONS[item.id];
                const active = activePage === item.id;
                const phaseReady = item.enabledInPhase <= (status?.phase ?? 12);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActivePage(item.id)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-cyan-500/15 text-white border border-cyan-400/30'
                        : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-cyan-400' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {!phaseReady && (
                      <span className="font-mono text-[10px] text-slate-500 ml-2 shrink-0">
                        P{item.enabledInPhase}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="mt-4 pt-3 border-t border-white/8 px-2 text-[11px] text-slate-400 space-y-1">
              <div className="font-mono text-slate-300">Hotkey: Ctrl+Shift+Esc / X</div>
              <div>Phase 12 · Release v1.0.0</div>
            </div>
          </aside>

          {/* Viewport Content */}
          <main className="flex-1 overflow-auto p-6 md:p-8 bg-[#050811]">
            <div className={`origin-top transition-transform duration-150 ${zoomScaleClass(workspaceZoom)}`}>
              {children}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
