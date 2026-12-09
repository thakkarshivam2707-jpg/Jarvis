import React from 'react';
import { useJarvis } from '../state/JarvisContext';

export function AirCursorOverlay() {
  const {
    cameraRunning,
    gestureControlArmed,
    airCursorPos,
    gestureSnapshot,
    workspaceZoom,
    setWorkspaceZoom,
  } = useJarvis();

  const isPinching =
    gestureSnapshot?.activeGesture === 'PINCH' || gestureSnapshot?.activeGesture === 'DOUBLE_PINCH';
  const showCursor = cameraRunning && gestureControlArmed && airCursorPos !== null;

  if (!showCursor && workspaceZoom === 1) {
    return null;
  }

  const leftPx = airCursorPos ? `${(airCursorPos.x * 100).toFixed(2)}%` : '50%';
  const topPx = airCursorPos ? `${(airCursorPos.y * 100).toFixed(2)}%` : '50%';

  return (
    <>
      {showCursor && (
        <div
          aria-hidden="true"
          style={{
            left: leftPx,
            top: topPx,
            transform: 'translate(-50%, -50%)',
          }}
          className="fixed z-[90] pointer-events-none select-none transition-transform duration-75"
        >
          <div
            className={`w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all ${
              isPinching
                ? 'scale-75 border-emerald-400 bg-emerald-400/25 shadow-[0_0_16px_rgba(52,211,153,0.7)]'
                : 'border-cyan-400 bg-cyan-400/15 shadow-[0_0_14px_rgba(34,211,238,0.5)]'
            }`}
          >
            <div
              className={`w-1.5 h-1.5 rounded-full ${
                isPinching ? 'bg-emerald-300' : 'bg-cyan-300'
              }`}
            />
          </div>
          {gestureSnapshot?.mappedAction && (
            <div className="mt-1 px-1.5 py-0.5 rounded bg-[#070C18]/90 border border-cyan-400/35 text-[10px] font-mono text-cyan-200 whitespace-nowrap text-center">
              {gestureSnapshot.mappedAction}
            </div>
          )}
        </div>
      )}

      {workspaceZoom !== 1 && (
        <div className="fixed bottom-4 right-4 z-[85] flex items-center gap-2 px-3 py-1.5 rounded-lg border border-cyan-400/35 bg-[#070C18]/95 text-xs font-mono text-cyan-200 shadow-lg">
          <span className="tabular-nums">Zoom {Math.round(workspaceZoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setWorkspaceZoom(1)}
            className="px-2 py-0.5 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-[11px] text-slate-200"
          >
            Reset
          </button>
        </div>
      )}
    </>
  );
}
