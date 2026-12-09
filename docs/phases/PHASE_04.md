# Phase 4 Report — Windows Desktop Control

**Phase:** 4 — Windows Desktop Control  
**Status:** Implemented & Verified (Pending User Approval for Phase 5)

---

## 1. Objective
Build permission-checked Windows desktop control supporting multi-monitor pointer mapping, mouse/scroll/drag-drop actions, keyboard hotkeys and typing, active window management (focus, minimize, maximize, resize, monitor movement), allowlisted application launching (`shell=False`), DLP-protected clipboard operations, UI Automation element inspection/invocation, and an explicit Host Approval Queue for sensitive actions.

## 2. Architecture & Files Added/Updated
- `packages/shared-contracts/src/index.ts` — Added `MonitorInfoSchema`, `WindowInfoSchema`, `UiaElementSchema`, `AllowedAppSchema`, `DesktopActionRequestSchema`, `ApprovalRequestSchema`, and `DesktopSnapshot`.
- `services/agent-core/jarvis_core/desktop/controller.py` — Implemented `DesktopController` with `normalized_to_monitor_px`, Windows `ctypes.windll.user32` native bindings (`win32_native`), honest `non_windows_dry_run` fallback for Linux/macOS, multi-monitor window state, allowlisted `subprocess.Popen(..., shell=False)`, UIA tree listing/invocation, and DLP secret scanning on `keyboard.type` and `clipboard.write`.
- `services/agent-core/jarvis_core/main.py` — Wired `desktop.status` and `desktop.execute` HMAC-authenticated RPCs.
- `server/hostEngine.ts` & `server.ts` — Added Permission Engine evaluation (`ALLOW` / `ASK` / `DENY`), 120s-expiring `ApprovalRequest` queue, application allowlist persistence, SHA-256 audit logging for every desktop action/approval decision, and `/api/desktop/*` + `/api/approvals/*` endpoints.
- `src/pages/DesktopControlPage.tsx` & `src/pages/LiveCameraPage.tsx` — Built Desktop Control Command Center (multi-monitor layout, window actions, allowlisted launcher, approval queue, pointer/keyboard/clipboard/UIA deck) and opt-in `Arm Gesture Dispatch` toggle (default OFF).

## 3. Environment & Security Safeguards
- **Windows vs. Linux Runtime:** On Windows 10/11 (`win32`), `DesktopController` invokes `user32` pointer/input APIs and spawns allowlisted executables directly with `shell=False`. Inside this Linux preview container, `DesktopController` runs in verified `non_windows_dry_run` mode while still executing real HMAC IPC, policy evaluation, DLP redaction, and approval state transitions.
- **Zero Silent Sensitive Execution:** `keyboard.type`, `clipboard.read`, and any policy-marked `ASK` scope pause into `ApprovalRequest` (`PENDING`) until explicitly approved by the user.
- **Emergency Stop & DLP Lockout:** Emergency Stop immediately disarms gesture dispatch and rejects all desktop actions (`ERR_EMERGENCY_STOP_ACTIVE`); secret patterns (`sk-*`, `AIza*`, `Bearer`, `password=`, etc.) are blocked (`ERR_SECRET_DETECTED`).

## 4. Test Results
- **Python `unittest` (`services/agent-core/tests`):** Covers Phase 1–4 modules including `test_desktop.py` (multi-monitor coordinate math, window move/resize, allowlist enforcement, DLP secret blocking, and Emergency Stop lockout).
- **Vitest (`tests/phase4.desktop.test.ts` + Phases 1–3):** Covers end-to-end Host ↔ Python sidecar desktop execution, `ASK → PENDING → APPROVE → EXECUTED` approval workflow, non-allowlisted executable denial, DLP secret blocking, and Emergency Stop enforcement.
- **Typecheck, Lint & Build:** `tsc --noEmit`, `lint_applet`, and `compile_applet` verified cleanly.

## 5. Acceptance Criteria
- [x] Every desktop action is permission-checked, respects Emergency Stop, and writes an entry to the SHA-256 hash-chained audit log.
- [x] Multi-monitor coordinate mapping and window movement across monitors verified.
- [x] Sensitive desktop actions (`ASK`) queue in the Approval Panel and execute only upon explicit approval.
- [x] Application launcher enforces explicit allowlisting (`shell=False`) and rejects unauthorized executables.
- [x] Clipboard write and automated typing block secret material via DLP scanning.
