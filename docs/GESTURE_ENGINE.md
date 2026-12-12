# JARVIS Gesture Engine & Calibration Architecture (`GESTURE_ENGINE.md`)

**Status:** Implemented across `src/vision/localHandTracker.ts`, `src/gesture/gestureEngine.ts`, `src/state/JarvisContext.tsx`, `services/agent-core/jarvis_core/vision/background_service.py`, `services/agent-core/jarvis_core/gesture/state_machine.py`, and `src-tauri/src/desktop/mod.rs`.

---

## 1. Persistent Background Gesture Loop

- **Window-Independent Execution:** Hand tracking runs against an offscreen video decoder in `JarvisProvider` (`requestAnimationFrame` at ~60 fps in foreground + `window.setInterval` 30 fps background ticker when `document.hidden` or `minimizedToTray` is true) and can also run directly in the Python sidecar (`BackgroundGestureService` in `vision/background_service.py`) over OpenCV/MediaPipe.
- **Global Windows Input Injection:** Cursor positioning, clicks, hold-to-drag, scroll, and window/desktop switches dispatch to `dispatchGlobalDesktopInput()` (`src/services/nativeDesktopBridge.ts`), prioritizing Tauri Rust Win32 `SendInput` (`MOUSEEVENTF_VIRTUALDESK`) and falling back to the authenticated Python sidecar desktop controller.
- **Calibration Preservation:** Moving between Chrome, Edge, Excel, VS Code, File Explorer, terminals, virtual desktops, and tray mode preserves the active `VisionCalibrationProfile` and `GestureEngineConfig`.

---

## 2. Guided Calibration Workflow & Geometry Independence

1. **Positioning & Verification:** Requires all 21 MediaPipe hand landmarks visible in frame, rejects low-confidence (`< detectionConfidence`) or jittery frames, and collects **at least 30 valid frames** of a neutral open palm.
2. **Robust Neutral Span:** Computes `neutralPalmSpan` using the **median** (outlier-resistant) of valid wrist-to-MCP palm measurements and persists it alongside `activeCamera` / `cameraLabel` / `targetMonitorId` / `mirrorPreview`, signed via canonical HMAC-SHA256 (`canonicalIpcJson`).
3. **Automatic Startup Reload:** Saved calibration loads automatically on launch so operators are never forced to recalibrate every session; manual recalibration remains available in Live Camera / Gesture Studio.
4. **Geometry Independence:**
   - **Independent of `neutralPalmSpan`:** Air Mouse cursor coordinates (`INDEX_POINT`), thumb-index click/drag (`PINCH`), thumb-middle right-click (`MIDDLE_PINCH`), two-finger scroll (`TWO_FINGER_SCROLL`), `OPEN_PALM`, `CLOSED_FIST`, and directional swipes use scale-invariant landmark ratios (pinch distance normalized by index-MCP/hand length) and joint angles.
   - **Dependent on `neutralPalmSpan`:** Relative zoom scaling and neutral-hand scale baselines use calibrated `neutralPalmSpan`.

---

## 3. 7-State FSM, Smoothing & Safety Clutch

```text
IDLE → DETECTED → RECOGNIZING → ACTIVATED → EXECUTING → COOLDOWN → RELEASED
```

- **No Single-Frame Misfires:** Requires `confirmFrames` consecutive valid frames before transitioning `RECOGNIZING → ACTIVATED`.
- **One-Euro Adaptive Smoothing:** Minimizes high-frequency cursor jitter at low velocity while preserving zero-lag responsiveness during rapid pointer sweeps.
- **Safety Clutch Discipline:**
  - `CLOSED_FIST` engages the safety clutch (`pausedByClutch = true`) and immediately releases any held mouse button.
  - `OPEN_PALM` wakes / clears the safety clutch (`toggle_gesture_control` never disarms/traps the operator).
- **Guaranteed Input Release:** Hand loss, state transition to `RELEASED` or `IDLE`, clutch activation, disabling `globalGestureControl` / `activeCamera`, Windows Lock Screen detection, full Shutdown, or Emergency Stop immediately emits `mouse.up` / `desktop_release_all_inputs` so the left mouse button never gets stuck down.

---

## 4. Gesture-to-Action Mapping (Canonical Router Integration)

| Gesture | OS Action | Execution Path |
| :--- | :--- | :--- |
| `OPEN_PALM` | Arm / Clear Safety Clutch | Gesture FSM (`toggle_gesture_control`) |
| `CLOSED_FIST` | Pause / Safety Clutch | Gesture FSM (`pause_gesture_control`) + `mouse.up` |
| `INDEX_POINT` | Air Mouse Cursor Movement | Win32 `SendInput` (`MOUSEEVENTF_MOVE \| VIRTUALDESK`) |
| `PINCH` (tap / hold) | Left Click / Hold-to-Drag & Drop | `mouse.click` or `mouse.down` → `mouse.move` → `mouse.up` |
| `DOUBLE_PINCH` | Double Left Click | `mouse.double_click` |
| `MIDDLE_PINCH` | Right Click Context Menu | `mouse.right_click` |
| `TWO_FINGER_SCROLL` | Vertical / Horizontal Scroll | `mouse.scroll` (`MOUSEEVENTF_WHEEL` / `HWHEEL`) |
| `SWIPE_LEFT` | Previous Window (`Alt+Tab` / Focus) | Canonical Shared Router (`WINDOW_SWITCH_PREVIOUS`) |
| `SWIPE_UP` / `SWIPE_DOWN` | Maximize / Minimize Active Window | `window.maximize` / `window.minimize` |
| `TWO_HAND_ZOOM` | Zoom / Resize Focused Window | `window.resize` / viewport zoom |
