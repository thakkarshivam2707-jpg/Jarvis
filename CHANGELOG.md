# Changelog

All notable changes to the JARVIS Desktop Operating Agent will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.0.0-phase12] - 2026-12-09

### Added
- Implemented Phase 12 Python profiler & red-team adversarial test runner (`services/agent-core/jarvis_core/security_audit.py`) testing prompt-injection isolation, secret DLP scrubbing, terminal CWD confinement (`/etc`), and SSRF/insecure gateway blocking via `system.profile` and `security.redteam_audit` RPCs.
- Added `system.release_audit` (`availableInPhase: 12`) to AI Brain `ToolRegistry`, `planner.py`, and `verifyToolExecutionResult` (`server/geminiBrain.ts`).
- Implemented Host Bridge profiler (`GET /api/system/profiler`), full OWASP/red-team audit (`POST /api/security/audit`), path-confined DLP-scrubbed state backup snapshots (`POST /api/system/backup`), and release readiness verification (`GET /api/release/readiness`) in `server/hostEngine.ts` + `server.ts`, bumping `phase: 12`.
- Upgraded `SecurityCenterPage` (`src/pages/SecurityCenterPage.tsx`), `JarvisContext`, `ipcClient`, `DesktopShell`, `DashboardPage`, `FloatingHud`, and `AIAssistantPage` with live Node/Python profiler telemetry, audit runner table, backup snapshot exporter, and release packaging checklist.
- Updated `src-tauri/tauri.conf.json` and `package.json` to `1.0.0` with `["nsis", "msi"]` Windows installer targets and Ed25519 signed auto-updater configuration; added `docs/USER_MANUAL.md`, `docs/phases/PHASE_12.md`, `services/agent-core/tests/test_release_security.py`, and `tests/phase12.release_security.test.ts`.

## [0.12.0-phase11] - 2026-12-09

### Added
- Implemented Phase 11 Android Companion push notification alert queue, DLP-scrubbed alert formatting (`companion.format_push_alert`), Bluetooth/phone audio routing guardrails (`companion.validate_audio`), and `companion.status` (`availableInPhase: 11`) in Python (`services/agent-core/jarvis_core/remote/gateway.py`, `brain/tools.py`, `brain/planner.py`).
- Added `jarvis://pair?...` deep-link companion URIs, real-time Bearer-authenticated Server-Sent Events (`/api/remote/companion/events`), companion alert & audio route APIs (`/api/remote/companion/notifications/*`, `/api/remote/companion/audio-route`), and remote `voice.command` spoken reply routing in `server/hostEngine.ts` + `server.ts`.
- Created native Kotlin + Jetpack Compose Android Companion project (`apps/android-companion/`) with hardware `AndroidKeyStore` Ed25519 key custody, Bluetooth HFP / speaker / earpiece audio router, high-priority notification channel, TLS-only OkHttp + SSE client, and touch-first Material 3 UI.
- Built interactive web `AndroidCompanionPanel` & `PairingUriCard` with standalone `?companion=1` mobile mode, deterministic pairing SVG matrix, live SSE alerts, Push-to-Talk & TTS audio routing, and updated Phase 11 indicators across `DesktopShell`, `DashboardPage`, `FloatingHud`, `AIAssistantPage`, `RemoteAccessPage`, and `App`.
- Added Python `unittest` & Vitest Phase 11 test coverage (`tests/phase11.android_companion.test.ts`) and `docs/phases/PHASE_11.md`.

## [0.11.0-phase10] - 2026-12-08

### Added
- Implemented Phase 10 Secure Remote Access sidecar guard (`services/agent-core/jarvis_core/remote/gateway.py`) enforcing zero raw inbound ports, `wss://`/`wg://` encrypted relay URLs, bounded token TTLs (`60s–3600s`), revocation/expiry validation, terminal approval parity, and automated security posture auditing (`remote.audit_posture`).
- Implemented native **Ed25519** device pairing (`createPairingTicket`, `completeDevicePairing`), anti-replay challenge-response short-lived session tokens (`openRemoteSession` storing SHA-256 `tokenHash` only), immediate session/device revocation, Emergency Disconnect kill-switch, and remote parity command handlers (`status.read`, `screen.preview`, `voice.command`, `approvals.decide`, `terminal.propose`, `emergency.stop`) in `server/hostEngine.ts` + `/api/remote/*` routes in `server.ts`.
- Unlocked `remote.status` (`availableInPhase: 10`) in AI Brain `ToolRegistry` and `planner.py`.
- Built `RemoteAccessPage` (`src/pages/RemoteAccessPage.tsx`) featuring outbound relay controls, posture checks, WebCrypto Ed25519 companion pairing, device/session revocation tables, and remote approval parity console; updated `App`, `DesktopShell`, `FloatingHud`, `DashboardPage`, `AIAssistantPage`, and `SecurityCenterPage`.
- Added Python `unittest` (`test_remote_access.py`), Vitest integration suite (`tests/phase10.remote_access.test.ts`), and `docs/phases/PHASE_10.md`.

## [0.10.0-phase9] - 2026-12-08

### Added
- Implemented Phase 9 Automation & Memory sidecar module (`jarvis_core/automation/engine.py`) with automated DLP secret rejection (`ERR_SECRET_DETECTED`), deterministic pre-condition evaluation (`EMERGENCY_STOP_CLEAR`, `APP_RUNNING`, `WINDOW_PRESENT`, `TIME_AFTER`), post-step verification (`WINDOW_EXISTS`, `WINDOW_FOCUSED`, `SCREEN_NON_EMPTY`), and non-auto-executing proactive workflow drafts (`autoExecute: False`).
- Added Host Bridge workflow execution engine, interruptible delay timers, mid-run pause/resume/cancel, 10-step terminal approval integration, Emergency Stop halt hooks, and Memory CRUD/export/purge endpoints (`server/hostEngine.ts`, `server.ts`, `server/geminiBrain.ts`).
- Unlocked `automation.suggest` and `memory.list` (`availableInPhase: 9`) in AI Brain `ToolRegistry` and deterministic planner.
- Built `AutomationStudioPage` (`src/pages/AutomationStudioPage.tsx`) and `MemoryPage` (`src/pages/MemoryPage.tsx`) with workflow builder, execution trace inspector, proactive suggestion draft cards, categorized memory browser, JSON export, and DLP guardrails; updated `App`, `DesktopShell`, `FloatingHud`, `DashboardPage`, and `AIAssistantPage`.
- Added Python `unittest` (`test_automation_memory.py`), Vitest integration suite (`tests/phase9.automation_memory.test.ts`), and `docs/phases/PHASE_09.md`.

## [0.9.0-phase8] - 2026-12-07

### Added
- Implemented Phase 8 Screen Intelligence analyzer in Python (`jarvis_core/screen/analyzer.py`) with honest `mss`/`dxcam`/`pytesseract`/`uiautomation` driver probing, pure-Python PNG/JPEG/WEBP validation and metadata extraction, local chart/table extraction, active-window + UIA tree correlation, `<<<UNTRUSTED_DATA>>>` injection detection, and automated DLP redaction.
- Added Gemini 4 Hydrogen multimodal Screen Vision bridge (`analyzeScreenWithGeminiCloud` in `server/geminiBrain.ts`) strictly behind explicit consent (`cloudConsentGranted`), policy checks (`screen.capture` & `ai.cloud.infer`), DLP scrubbing, and a 60-second `CLOUD_UPLOAD` `ApprovalRequest` queue with volatile-only image buffering (`server/hostEngine.ts` + `/api/screen/*` routes in `server.ts`).
- Unlocked `screen.analyze` in AI Brain (`ToolRegistry` & `planner.py`) for local screen/chart/table inspection DAGs.
- Built `ScreenIntelligencePage` (`src/pages/ScreenIntelligencePage.tsx`) with on-demand `getDisplayMedia` capture + local PNG/JPEG upload, interactive `<canvas>` crop & blur privacy masking, structured chart/table renderer, UIA inspector, and Cloud Vision consent preview card; updated `App`, `DesktopShell`, `FloatingHud`, `DashboardPage`, and `AIAssistantPage`.
- Added Python `unittest` (`test_screen.py`), Vitest integration suite (`tests/phase8.screen.test.ts`), and `docs/phases/PHASE_08.md`.

## [0.8.0-phase7] - 2026-12-07

### Added
- Implemented Phase 7 Terminal and System Administration runner in Python (`jarvis_core/terminal/runner.py`) with 8 runner capability probes (`powershell`, `cmd`, `python`, `node`, `git`, `docker`, `ssh`, `bash`), workspace `cwd` confinement, `shell=False` argument parsing, bounded live stdout/stderr streaming with DLP redaction, timeout watchdogs, and `cancel_job` / `cancel_all` process termination.
- Implemented mandatory 10-step command preview, dual Host/Sidecar `SHA-256(shell + "\0" + cwd + "\0" + command)` hash locks, 60-second single-use approval tokens (`TERMINAL_CMD` / `ELEVATION`), and full SHA-256 audit logging in `server/hostEngine.ts` + `/api/terminal/*` routes in `server.ts`.
- Unlocked `terminal.exec` in AI Brain (`ToolRegistry` & `executeAiPlan`) strictly behind mandatory `ASK` 10-step hash-locked approval (zero silent execution).
- Built `TerminalControlPage` (`src/pages/TerminalControlPage.tsx`) featuring runner availability cards, command composer, 10-step implication & hash-lock inspector, live streamed `stdout`/`stderr` console, and active process kill controls; updated `App`, `DesktopShell`, `FloatingHud`, and `DashboardPage`.
- Added Python `unittest` (`test_terminal.py`), Vitest integration suite (`tests/phase7.terminal.test.ts`), and `docs/phases/PHASE_07.md`.

## [0.7.0-phase6] - 2026-12-07

### Added
- Implemented Phase 6 AI Brain and Tool Orchestration in Python (`jarvis_core/brain/tools.py`, `planner.py`) with 12 typed schema-validated tools, local deterministic DAG planner, localhost Ollama probe, ambiguity clarification, and `<<<UNTRUSTED_DATA>>>` prompt-injection isolation.
- Added server-side Cloud Gemini planner bridge (`server/geminiBrain.ts`) using `@google/genai` (`gemini-4-hydrogen`) strictly behind explicit user consent (`cloudConsentGranted`), `ai.cloud.infer` policy evaluation, and pre-flight DLP secret scrubbing.
- Added DAG `ExecutionEngine` (capped at 10 tool calls/turn), `VerificationEngine` post-action desktop state checks, `ASK` step approval linkage in `server/hostEngine.ts`, and `/api/ai/*` endpoints in `server.ts`.
- Built `AIAssistantPage` (`src/pages/AIAssistantPage.tsx`) with Local/Cloud provider switch, DAG step inspector, verification evidence display, inline approval controls, and Registered Agent Tools table; updated phase indicators in `DesktopShell`, `FloatingHud`, and `DashboardPage`.
- Added Python `unittest` (`test_brain.py`), Vitest integration suite (`tests/phase6.brain.test.ts`), and `docs/phases/PHASE_06.md`.

## [0.6.0-phase5] - 2026-12-07

### Added
- Implemented Phase 5 Voice and Multilingual Engine in Python (`jarvis_core/voice/`) with extensible `SttProvider`/`TtsProvider` + `register_language_pack()` registry, deterministic 14-language detector + wake-word extractor, and honest runtime engine probing.
- Added Web Audio high-pass + RMS VAD capture, Web Speech STT/TTS integration, headset I/O routing, speaking speed control, and automatic TTS barge-in interruption (`src/voice/voiceController.ts`).
- Wired `/api/voice/*` Host Bridge endpoints with policy checks, Emergency Stop mic shutoff, and SHA-256 audit logging.
- Updated `DashboardPage`, `FloatingHud`, `DesktopShell`, and `SettingsPage` with live VAD telemetry, Push-to-Talk / Wake Word controls, multilingual command tester, and the verified 14-language Capability Matrix.
- Added Phase 5 Python `unittest` (`test_voice.py`), Vitest integration suite (`tests/phase5.voice.test.ts`), and `docs/phases/PHASE_05.md`.

## [0.5.0-phase4] - 2026-12-07

### Added
- Implemented Phase 4 Windows Desktop Control in Python (`jarvis_core/desktop/controller.py`) with `win32_native` (`user32` / `subprocess.Popen(..., shell=False)`) support on Windows and `non_windows_dry_run` fallback on Linux/macOS.
- Added permission-checked Host Bridge endpoints (`/api/desktop/state`, `/api/desktop/execute`, `/api/desktop/apps`, `/api/approvals`) with 120s-expiring `ApprovalRequest` queue for `ASK`-scoped actions (`keyboard.type`, `clipboard.read`), application allowlist enforcement, and DLP secret scanning.
- Built `DesktopControlPage` featuring multi-monitor layout cards, active window manager (focus, minimize, maximize, resize, monitor move), allowlisted application launcher, pending approvals queue, pointer/keyboard/clipboard/UIA controls, and opt-in `Arm Gesture Dispatch` safety toggle.
- Added Phase 4 Python `unittest` (`test_desktop.py`), Vitest integration suite (`tests/phase4.desktop.test.ts`), and `docs/phases/PHASE_04.md`.

## [0.4.0-phase3] - 2026-12-07

### Added
- Implemented Phase 3 Gesture Recognition Engine in Python (`jarvis_core/gesture/`) and TypeScript (`src/gesture/gestureEngine.ts`) with 5-state FSM (`IDLE → DETECTED → ACTIVATED → EXECUTING → RELEASED`).
- Added static (`OPEN_PALM`, `INDEX_POINT`, `PINCH`, `TWO_FINGER_MOVE`, `CLOSED_FIST`), dynamic (`DOUBLE_PINCH`, `SWIPE_*`, `TWO_HAND_ZOOM`), and custom 5-finger template gesture matching plus One-Euro cursor smoothing.
- Built `GestureStudioPage` with live FSM visualizer, threshold/debounce/cooldown controls, custom gesture builder, gesture-to-action mapping matrix, and deterministic Python sidecar sandbox.
- Added Phase 3 Python `unittest` and Vitest suites and `docs/phases/PHASE_03.md`.

## [0.3.0-phase2] - 2026-12-07

### Added
- Implemented Phase 2 local Computer Vision pipeline using locally served `@mediapipe/tasks-vision` WASM + `hand_landmarker.task` (1-hand & 2-hand 21-landmark tracking, handedness, confidence, and finger extension).
- Built `LiveCameraPage` with device selection, explicit hardware lifecycle toggle, live 21-point skeleton & ROI overlay, FPS/latency telemetry, and neutral palm span calibration.
- Added Python `jarvis_core/vision/` geometry & camera lifecycle manager with authenticated `vision.*` sidecar RPCs and Emergency Stop camera cutoff.
- Added Phase 2 Python `unittest` and Vitest test suites and `docs/phases/PHASE_02.md`.

## [0.2.0-phase1] - 2026-12-07

### Added
- Implemented Phase 1 Desktop & Security Foundation: 12-page Command Center, Floating Assistant HUD, System Tray menu, and global Emergency Stop.
- Implemented Python `services/agent-core` sidecar with per-boot HMAC-SHA256 authentication, replay protection, and DLP secret scrubbing.
- Implemented `server/hostEngine.ts` and `server.ts` local Host Bridge with SHA-256 hash-chained audit logs, Permission Engine v1, and Settings persistence.
- Added Windows Tauri v2 host crate (`src-tauri/`) with DPAPI key sealing, audit chain verification, and sidecar HMAC bridge modules.
- Added Phase 1 Python `unittest` and Vitest integration/security tests and `docs/phases/PHASE_01.md`.

## [0.1.0-phase0] - 2026-12-07

### Added
- Completed Phase 0 Product Planning and Architecture.
- Created core engineering documentation: `PRD.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `SECURITY.md`, `THREAT_MODEL.md`, `API_CONTRACTS.md`, `DATABASE_SCHEMA.md`, `CODING_STANDARDS.md`, `DEVELOPMENT_SETUP.md`, `TESTING_STRATEGY.md`, `DEPLOYMENT.md`, and `docs/phases/PHASE_00.md`.
- Defined 3-tier process architecture (Tauri/Rust Security Host, React/TypeScript UI, Python AI & CV Sidecar) and Phase 1 implementation checklist.
