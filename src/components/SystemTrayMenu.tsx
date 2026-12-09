import { useState } from 'react';
import { AppWindow, Layers, OctagonAlert, RotateCcw, Shield, TerminalSquare } from 'lucide-react';
import { useJarvis } from '../state/JarvisContext';

export function SystemTrayMenu() {
  const {
    status,
    hudVisible,
    setHudVisible,
    minimizedToTray,
    setMinimizedToTray,
    triggerEmergencyStop,
    resetEmergencyStop,
    setActivePage,
  } = useJarvis();
  const [open, setOpen] = useState(false);

  const stopped = status?.emergencyStopActive ?? false;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/10 bg-[#0B1221] hover:bg-[#101A2F] text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
      >
        <Layers className="w-3.5 h-3.5 text-cyan-400" />
        System Tray
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-64 rounded-xl border border-cyan-400/20 bg-[#0B1221]/95 backdrop-blur-xl shadow-2xl p-2 z-50 space-y-1"
        >
          <div className="px-3 py-2 border-b border-white/8 text-xs text-slate-400">
            <div className="font-medium text-slate-200">JARVIS Host Tray</div>
            <div className="font-mono mt-0.5 text-[11px] text-slate-400">
              {status?.sidecar.authenticated
                ? `Sidecar PID ${status.sidecar.pid} · Verified`
                : 'Sidecar Offline'}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setMinimizedToTray(!minimizedToTray);
              setOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-slate-200 hover:bg-white/5 text-left transition-colors"
          >
            <AppWindow className="w-3.5 h-3.5 text-cyan-400" />
            {minimizedToTray ? 'Restore Command Center' : 'Minimize to System Tray'}
          </button>

          <button
            type="button"
            onClick={() => {
              setHudVisible(!hudVisible);
              setOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-slate-200 hover:bg-white/5 text-left transition-colors"
          >
            <TerminalSquare className="w-3.5 h-3.5 text-blue-400" />
            {hudVisible ? 'Hide Floating Assistant' : 'Show Floating Assistant'}
          </button>

          <button
            type="button"
            onClick={() => {
              setMinimizedToTray(false);
              setActivePage('security-center');
              setOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-slate-200 hover:bg-white/5 text-left transition-colors"
          >
            <Shield className="w-3.5 h-3.5 text-violet-400" />
            Open Security Center
          </button>

          <div className="border-t border-white/8 pt-1 mt-1">
            {stopped ? (
              <button
                type="button"
                onClick={() => {
                  void resetEmergencyStop();
                  setOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-cyan-300 hover:bg-cyan-500/10 text-left transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Resume Operations
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  void triggerEmergencyStop('tray', 'Emergency Stop triggered from System Tray');
                  setOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-rose-300 hover:bg-rose-500/10 text-left transition-colors"
              >
                <OctagonAlert className="w-3.5 h-3.5" />
                Trigger Emergency Stop
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
