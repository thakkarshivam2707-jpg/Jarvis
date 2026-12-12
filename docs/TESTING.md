# JARVIS Testing & Acceptance Verification Plan (`TESTING.md`)

---

## 1. Automated Verification Suites (Verified in Repository CI / Sandbox)

### A. Python Sidecar Suites (`services/agent-core/tests/`)
Run with:
```bash
python3 -m unittest discover -s services/agent-core/tests -v
```
Covers:
- **`test_phase14_gesture_pipeline.py`**: Guided 30-frame median calibration, geometry-independent cursor/pinch vs palm-span dependence, canonical HMAC signing/verification, 7-state FSM debouncing, Fist safety clutch vs Open Palm wake, guaranteed mouse release on hand loss.
- **`test_global_architecture.py`**:
  - `BackgroundGestureService` start/stop/switch isolation, calibration preservation across app switches, and Lock Screen input cutoff.
  - `SharedCommandRouter` canonical parity across `voice`, `gesture`, and `text` inputs.
  - Active Window Context gating (`excel.exe` → `Ctrl+Space` allowed vs Chrome rejected; `chrome.exe` → `Ctrl+T`; `code.exe` → ``Ctrl+` ``).
  - Untrusted audio origin rejection (`web_media`, `tts_loopback`, `system_audio`).
  - Lock Screen (`is_workstation_locked`) cutoff and background confirmation guard for destructive commands.
  - `VoiceLifecycleManager` Bluetooth disconnect & auto-recovery state transitions.
  - `core.shutdown` stopping hardware and cancelling active jobs.

### B. Host, Router, Security & TypeScript Suites (`tests/`)
Run with:
```bash
npx tsc --noEmit
npm test
npm run lint
npm run build
```
Covers:
- **Phase 0–14 tests**: IPC HMAC chain, audit ledger integrity, desktop approvals, voice 14-language detection, AI planner, terminal 10-step approval, remote mTLS/pairing, security audit, and gesture diagnostics.
- **`tests/phase15.global_system_control.test.ts`**:
  - Independent toggling & enforcement of all **8 Global Control Switches** (disabling gestures does not break voice; disabling wake-word preserves Push-to-Talk; `backgroundOperation: false` blocks background commands while foreground still works).
  - Canonical Shared Router equivalence across `voice`, `gesture`, and `text` for `WINDOW_SWITCH_PREVIOUS` via `POST /api/command/route`.
  - Context-aware execution in Excel (`select current column`), Chrome/Edge/Terminal/Explorer (`open a new tab`), and VS Code (`open integrated terminal`), plus honest rejection when focused on an incompatible app.
  - Bluetooth disconnect (`DISCONNECTED` / `DEVICE_LOST`) → fallback → `RECONNECTED` recovery via `POST /api/voice/device-event`.
  - Untrusted audio rejection (`audioOrigin: 'web_media'` and `'tts_loopback'`).
  - Windows Lock Screen block (`isLockScreen: true`).
  - Background voice safety refusal for destructive actions without confirmation (`requiresConfirmation: true`).
  - Offline Emergency Stop functioning even when network/voice toggles are off.
  - Full Shutdown (`POST /api/system/shutdown`) releasing inputs, stopping camera/mic, revoking remote sessions, cancelling active terminal jobs & workflow runs, preserving calibration, and cleaning up sidecar state.
  - Auth boundary verification: confirming `401 ERR_AUTH_INVALID` on every global/command/shutdown endpoint without a bearer token (zero public endpoints).

---

## 2. Manual Windows 10/11 Laptop Acceptance Test Plan (13 Checks)

> **Environment Note:** Physical Win32 `SendInput`, multi-monitor DPI scaling, webcam capture, Bluetooth headset HFP drops, and Windows Lock Screen behavior require execution on a physical Windows 10/11 machine running the built Tauri desktop binary (`npm run tauri build`). Linux CI sandboxes cannot execute Win32 GUI APIs or Rust Windows builds when `cargo` is unavailable.

1. **Multi-Monitor Air Mouse & Click:** Connect an external monitor; enable Camera + `globalGestureControl`; move index finger across both monitors and pinch-click desktop icons on Monitor 2.
2. **Global Drag, Drop & Scroll Across Apps:** Open File Explorer and Chrome side-by-side; hold pinch to drag a file, release hand/fist to verify mouse button releases cleanly; perform two-finger scroll inside Chrome while JARVIS is unfocused.
3. **Minimized-to-Tray Background Operation:** Click **Minimize to Tray (Keep Background)** in System Tray; confirm camera and wake-word mic stay active; say `"Jarvis, open a new tab"` while focused on Edge.
4. **Canonical Parity Check:** Execute `"Jarvis, switch to my previous window"` by voice, then Swipe Left by gesture, then `"switch to my previous window"` in Command Center text—verify identical window focus switch.
5. **Context-Aware Commands (Chrome/Edge/Excel/VS Code/Explorer/Terminal):**
   - Focus **Excel** → say `"select current column"` → verifies `Ctrl+Space` selects column.
   - Focus **Chrome** → say `"select current column"` → verifies polite contextual refusal (`only supported in Excel`); say `"open a new tab"` → verifies `Ctrl+T` opens tab.
   - Focus **VS Code** → say `"open integrated terminal"` → verifies ``Ctrl+` `` opens terminal.
   - Focus **File Explorer / Windows Terminal** → say `"open a new tab"` → verifies `Ctrl+T`.
6. **Virtual Desktop Switch:** Trigger virtual desktop switch (`Win+Ctrl+Right` / `Win+Ctrl+Left`) and verify calibration (`neutralPalmSpan`) and gesture tracking remain intact on the new desktop.
7. **Bluetooth Headset Hot-Swap Recovery:** Pair Bluetooth earbuds, start Wake Word mode, power off the earbuds mid-session, verify automatic fallback to built-in laptop mic (`RECONNECTED` notice) without restarting JARVIS.
8. **Speaker Loopback & YouTube Audio Guard:** Play YouTube audio saying `"Jarvis, switch to previous window"` or check TTS speaker feedback; verify `web_media` / `tts_loopback` is rejected and does not fire desktop actions.
9. **Independent Switch Isolation:** Disable **Global Gesture Control** in Settings → confirm voice still routes; disable **Wake Word Detection** → confirm Push-to-Talk still routes; disable **Background Operation** → confirm background window commands are blocked while foreground works.
10. **Windows Lock Screen Safety (`Win+L`):** Lock Windows (`Win+L`); verify `desktop_get_active_context` reports `isLockScreen: true` and all `SendInput` / command executions are blocked until unlocked.
11. **UIPI Elevated App Detection:** Focus **Task Manager** (Admin); verify Dashboard / Floating HUD shows `Elevated (UIPI)` and informs user cleanly instead of silently failing.
12. **Emergency Stop (Offline & Hotkey):** Disconnect Wi-Fi/internet, press `Ctrl+Shift+Esc` or say `"emergency stop"`; verify camera, mic, workflows, and held inputs stop in < 100 ms.
13. **Quit & Full Hardware Shutdown:** Click **Quit & Shutdown All Hardware** in System Tray; verify camera LED turns off, mic stops, held inputs release, active terminal/workflow jobs cancel, remote sessions revoke, calibration persists on relaunch, and zero background JARVIS processes remain in Task Manager.
