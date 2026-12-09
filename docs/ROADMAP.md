# Implementation Roadmap (Phases 0–12) — JARVIS

**Document ID:** ROADMAP-001  
**Version:** 1.0

Progression across phases is strictly gated. A phase is complete only when implementation, unit/integration tests, security checks, and phase documentation pass acceptance criteria.

---

## Phase Overview

| Phase | Title | Primary Outcome | Gate Focus |
| :--- | :--- | :--- | :--- |
| **0** | Product Planning & Architecture | All 9+ core architecture, security, DB, API, and setup docs | Design completeness & user sign-off |
| **1** | Desktop & Security Foundation | Tauri v2 app, 12-page shell, tray, floating HUD, Rust–Python authenticated IPC, DPAPI, SQLCipher, Audit Log | Auth IPC, zero fake CV/AI, clean build & tests |
| **2** | Camera & Computer Vision | Local webcam lifecycle, 21-landmark hand tracking, calibration, confidence scoring | Local-only processing verified; <35ms frame inference |
| **3** | Gesture Recognition Engine | State machine (`IDLE..RELEASED`), static & dynamic gestures, debounce, custom gestures | Zero false-trigger tests; state transition suite |
| **4** | Windows Desktop Control | Mouse/keyboard, window management, multi-monitor, UI Automation, app launcher, clipboard | Permission-gated execution & audit coverage |
| **5** | Voice & Multilingual Engine | Wake word, PTT, VAD, local STT/TTS, 14-language provider matrix, headset routing, barge-in | Verified per-language capability matrix & latency |
| **6** | AI Brain & Tool Orchestration | Local LLM + consent-gated Cloud AI, intent, DAG planner, tool registry, verifier, memory | Prompt-injection & tool-boundary tests |
| **7** | Terminal & System Administration | PowerShell/CMD/Git/Docker/SSH, 10-step per-command approval, JIT UAC, audit & cancel | Hash-verified command lock; zero silent execution |
| **8** | Screen Intelligence | Local screenshot, OCR, UIA tree, active-window context, visual Q&A, chart/table analysis | Cloud consent gate before any screen upload |
| **9** | Automation Studio & Memory | Workflow editor (triggers/conditions/actions/verify), history, inspect/export/delete memory | Determinism, pause/cancel, zero-secret memory tests |
| **10** | Secure Remote Access | Outbound encrypted gateway, Ed25519 device pairing, short-lived tokens, remote approval parity | Pentest/revocation/expiry & no raw port exposure |
| **11** | Android Companion | Kotlin/Compose app, pairing, remote voice/TTS, status, screen preview, approval notifications | Reliable mobile pairing & revocation parity |
| **12** | Optimization, Security Testing & Release | Profiling, CPU/GPU tuning, dependency audit, WiX/NSIS signed installer, auto-updater, release docs | Full security audit & RC regression sign-off |

---

## Detailed Phase Deliverables & Dependencies

### Phase 0 — Product Planning and Architecture (Current)
- Deliverables: `PRD.md`, `ARCHITECTURE.md`, `ROADMAP.md`, `SECURITY.md`, `THREAT_MODEL.md`, `API_CONTRACTS.md`, `DATABASE_SCHEMA.md`, `CODING_STANDARDS.md`, `DEVELOPMENT_SETUP.md`, `PHASE_00.md`.

### Phase 1 — Desktop Foundation and Security Foundation
- **Depends on:** Phase 0 approval.
- **Scope:** Tauri v2 + React/TS 12-page navigation shell, Glassmorphic design tokens, Floating Assistant HUD shell, System Tray + Emergency Stop hotkey (`Ctrl+Shift+Esc`), Rust DPAPI secret store, SQLite/SQLCipher schema bootstrap, Audit Log service, Python sidecar supervisor with HMAC-SHA256 handshake, Permission Engine v1.
- **Explicit Exclusion:** No fake webcam tracking, no simulated AI responses, no shell execution yet.

### Phase 2 — Camera and Computer Vision
- **Depends on:** Phase 1.
- **Scope:** OpenCV camera manager (explicit user start/stop), MediaPipe 21-landmark extractor, 1-hand & 2-hand tracking, camera calibration wizard, FPS/confidence telemetry.

### Phase 3 — Gesture Recognition Engine
- **Depends on:** Phase 2.
- **Scope:** Static & dynamic gesture classifiers, 5-state FSM, One-Euro cursor smoothing, debouncing, cooldowns, Gesture Studio testing sandbox.

### Phase 4 — Windows Desktop Control
- **Depends on:** Phase 1, Phase 3.
- **Scope:** Win32 `SendInput`, multi-monitor DPI-aware window placement, drag/drop, scroll, Windows UI Automation (`uiautomation`), allowlisted app launcher, clipboard controller.

### Phase 5 — Voice and Multilingual Engine
- **Depends on:** Phase 1.
- **Scope:** Audio device & headset selector, RNNoise suppression, openWakeWord, PTT, faster-whisper STT, Piper/SAPI5 TTS, language detector, barge-in interruption, honest 14-language capability verification.

### Phase 6 — AI Brain and Tool Orchestration
- **Depends on:** Phase 1, Phase 4, Phase 5.
- **Scope:** `ModelProvider` (Ollama default + opt-in Gemini), intent parser, DAG task planner, typed `ToolRegistry`, `PermissionGateway`, `ExecutionEngine`, `VerificationEngine`, conversation context.

### Phase 7 — Terminal and System Administration
- **Depends on:** Phase 6.
- **Scope:** PowerShell/CMD/Python/Node/Git/Docker/SSH runners, 10-step Command Preview & Approval UI, cryptographic command-hash lock, streaming stdout/stderr, JIT UAC elevation, kill/cancel, full audit trail.

### Phase 8 — Screen Intelligence
- **Depends on:** Phase 4, Phase 6.
- **Scope:** Local DXGI/MSS capture, local OCR + UIA element tree, active-window metadata, chart/table analysis, explicit cloud consent prompt for external vision models.

### Phase 9 — Automation Studio and Memory
- **Depends on:** Phase 6, Phase 7, Phase 8.
- **Scope:** Trigger/condition/action/delay/verification workflow builder, pause/resume/history, proactive suggestion engine (non-intrusive, never auto-executed), user memory inspector/exporter/deleter with secret scrubber.

### Phase 10 — Secure Remote Access
- **Depends on:** Phase 1, Phase 7, Phase 8.
- **Scope:** Authenticated outbound relay / WireGuard / E2EE tunnel, device pairing, short-lived tokens, remote screen/voice/approvals, terminal approval parity, emergency disconnect & device revocation.

### Phase 11 — Android Companion
- **Depends on:** Phase 10 stability.
- **Scope:** Android companion app for paired remote voice/TTS, approval push alerts, host status, headset/earbud audio routing via phone, session revocation.

### Phase 12 — Optimization, Security Testing and Release
- **Depends on:** Phases 1–11.
- **Scope:** Memory/CPU/GPU profiling, OWASP/dependency audit, permission & prompt-injection red-teaming, code-signed Windows installer, signed auto-updates, user manual.
