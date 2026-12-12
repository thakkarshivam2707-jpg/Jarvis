# Product Requirements Document (PRD) — JARVIS Desktop Operating Agent

**Document ID:** PRD-001  
**Version:** 1.0 (Phase 0 Baseline)  
**Target Platform:** Windows 11 / Windows 10 (64-bit) Host; Companion Mobile/Browser Remote Client (Phases 10–11)

---

## 1. Executive Summary

JARVIS is a security-first, modular Windows desktop operating agent. Unlike a standalone chatbot or webcam demo, JARVIS perceives user intent across voice, text, hand gestures, and active screen context, plans multi-step workflows, enforces fine-grained permissions, executes authorized OS and terminal operations through controlled tools, verifies outcomes, and records an immutable audit trail.

---

## 2. Product Goals & Non-Goals

### Goals
- **Unified Multimodal Control:** Seamless interaction via natural voice (14 target languages), hand gestures (local 21-landmark CV), keyboard/text command palette, and active screen context.
- **Controlled Execution:** Every OS action, file mutation, network call, and terminal command passes through a deterministic Policy & Permission Engine.
- **Zero Silent Shell Execution:** Every terminal command is previewed with exact command string, shell, working directory, risk assessment, and requires explicit per-command approval before execution.
- **Local-First Privacy:** Webcam frames, microphone audio, wake-word detection, gesture inference, and baseline OCR run locally on the user's machine by default.
- **Extensible Modularity:** Swappable AI providers (local LLM via Ollama/llama.cpp default; optional cloud AI with explicit consent), voice engines, and tool plugins.

### Non-Goals
- Unrestricted autonomous background execution without user oversight.
- Unauthenticated public internet exposure of terminal or desktop control APIs.
- Automatic cloud upload of raw webcam video, screen recordings, or secrets.
- Implementing Android companion before the Windows desktop host is stable (deferred to Phase 11).

---

## 3. Target User Personas

1. **Software Engineer / Power User:** Wants voice/keyboard-assisted coding, terminal automation with strict command preview, Git/Docker orchestration, and multi-monitor window management.
2. **Hands-Free / Ergonomic Operator:** Uses air mouse, pinch-click, two-finger scroll, and voice commands while away from the keyboard or wearing a headset.
3. **Remote Operator:** Connects from a paired mobile device or secure browser client to monitor builds, approve terminal commands, or view host status safely.

---

## 4. Functional Requirements

### 4.1 Futuristic Desktop Interface (12 Core Pages + Shell)
- **Visual Language:** Dark navy/obsidian (`#050811` – `#0B1221`), glassmorphic panels, electric cyan (`#00E5FF`) and sapphire blue (`#2979FF`) primary accents, subtle violet (`#7C4DFF`) secondary accents, crisp technical typography (`Inter`, `JetBrains Mono`).
- **Global Persistent Shell:**
  - Custom frameless titlebar (minimize, maximize, close-to-tray).
  - System tray integration (quick pause, emergency stop, open command center, quit).
  - Floating Assistant Overlay (always-on-top compact HUD for voice waveform, active plan, and pending approvals).
  - Live hardware & safety indicators: Camera active LED, Mic active LED, AI Engine state (Idle/Thinking/Executing/Paused), Local vs. Cloud AI badge, Pending Approvals count, and **Hardware/Software Emergency Stop (`Ctrl+Shift+Esc` / UI button)**.
- **12 Main Pages:**
  1. `Dashboard`: System health, active tasks, hardware telemetry, pending approvals queue, recent audit events, quick command bar.
  2. `AI Assistant`: Conversational thread, step-by-step execution plan cards, tool call transparency, clarify/approve/reject controls, model selector (Local vs. Cloud).
  3. `Live Camera`: Local webcam feed, 21-point hand skeleton overlay, FPS/latency readout, calibration wizard, confidence gauges. (Active *only* when user enables camera).
  4. `Gesture Studio`: State machine visualizer (`IDLE → DETECTED → ACTIVATED → EXECUTING → RELEASED`), threshold/debounce/cooldown sliders, custom gesture-to-action mapping, sandbox tester.
  5. `Desktop Control`: Multi-monitor map, active window inspector, app allowlist manager, macro/mouse/keyboard automation status.
  6. `Screen Intelligence`: On-demand screenshot capture, local OCR bounding boxes, UI Automation tree inspector, chart/table visual Q&A (explicit permission before any cloud vision call).
  7. `Automation Studio`: Visual trigger-condition-action workflow builder, delay/verification blocks, schedule/event triggers, execution history.
  8. `Terminal Control`: Multi-shell console (`PowerShell`, `CMD`, `Python`, `Node`, `Git`, `Docker`, `SSH`), mandatory command preview & approval modal, JIT UAC elevation indicator, output stream & verification status.
  9. `Remote Access`: Paired device registry, short-lived QR/code pairing, active encrypted tunnels, remote voice/screen capability toggles, one-click session & device revocation.
  10. `Memory`: Categorized inspector (Preferences, Frequent Apps, Workflows, Gestures, Project Context, Custom Instructions) with search, edit, JSON export, and purge controls. Secrets are blocked from AI memory.
  11. `Security Center`: Tamper-evident audit log viewer, permission scopes matrix, data classification rules (`PUBLIC`, `PERSONAL`, `CONFIDENTIAL`, `SECRET`), cloud consent ledger, rate-limit & prompt-injection alerts.
  12. `Settings`: Audio devices & headset selection, speaking speed, language providers, local LLM path/model settings, theme/HUD opacity, startup & update preferences.

### 4.2 Computer Vision & Gesture Control Engine
- **Local Vision Pipeline:** MediaPipe / ONNX local hand tracking extracting 21 3D landmarks per hand (1-hand and 2-hand support), handedness, orientation, and confidence score.
- **Initial Gesture Vocabulary:**
  - `Open Palm` → Activate / Toggle interaction
  - `Index Finger` → Air mouse cursor movement (with Kalman/One-Euro smoothing)
  - `Pinch` → Left click / drag when held
  - `Double Pinch` → Double click
  - `Two-Finger Move` → Vertical/horizontal scroll
  - `Swipe (L/R/U/D)` → Window/tab/desktop navigation
  - `Closed Fist` → Pause gesture control (safety clutch)
  - `Two-Hand Spread/Pinch` → Zoom / window resize
  - `Custom Gestures` → User-recorded vector templates mapped to authorized actions
- **Gesture State Machine:** `IDLE → DETECTED → ACTIVATED → EXECUTING → RELEASED` with configurable confidence thresholds, frame debouncing, per-action cooldowns, accidental activation guard, and instant emergency pause.

### 4.3 Multilingual Voice Assistant
- **Pipeline:** Audio Device Capture (headset/mic selector + RNNoise/WebRTC noise suppression) → Wake Word (`openWakeWord` / local keyword spotting) or Push-to-Talk → VAD → Local STT (`faster-whisper`) → Language Detection → Intent/AI Brain → Local TTS (`Piper` / `Kokoro` / Windows SAPI5) with barge-in interruption.
- **Provider Architecture:** Abstract `SttProvider` and `TtsProvider` interfaces per language pack so languages can be added or upgraded independently.
- **14 Target Languages:** English, Hindi, Hinglish, Gujarati, Marathi, Punjabi, Tamil, Telugu, Bengali, Spanish, French, German, Arabic, Japanese. Each language reports honest capability flags (`sttSupported`, `ttsSupported`, `wakeWordSupported`, `verifiedModel`) in Settings rather than assuming uniform coverage.

### 4.4 AI Brain, Tool Orchestration & Screen Intelligence
- **Separated Subsystems:**
  1. `ModelProvider` (Local Ollama / llama.cpp default; optional Gemini / Cloud API behind explicit consent gate)
  2. `IntentRecognizer` (fast classification + ambiguity detection)
  3. `PlanningEngine` (DAG/stepwise task plans with preconditions & rollback hints)
  4. `ToolRegistry` (typed JSON-schema tools; zero raw shell bypass)
  5. `PermissionEngine` (data classification + scope + risk tier evaluator)
  6. `ExecutionEngine` (sandboxed runner with timeouts & cancellation tokens)
  7. `VerificationEngine` (post-action state check: did file exist, did window open, exit code == 0?)
  8. `MemorySystem` (SQLite-backed structured preferences & context; secret scrubber)
- **Proactive Intelligence (Non-Intrusive):** Suggests repetitive workflow automation, flags terminal/app errors, and surfaces relevant shortcuts as dismissible cards—never auto-executes proactive suggestions.

### 4.5 Terminal-Level Access (Mandatory 10-Step Authorization Rule)
For **every individual command**, the system MUST:
1. Display exact command string.
2. Display target shell (`powershell.exe`, `cmd.exe`, `ssh`, etc.).
3. Display exact working directory.
4. Explain plain-language purpose.
5. Highlight network, filesystem, and privilege implications.
6. Block and wait for explicit user approval.
7. Execute **only** the exact approved command (hash-verified; no post-approval substitution).
8. Stream actual stdout/stderr.
9. Verify exit code and expected state.
10. Persist full record in audit log (with secrets redacted).

### 4.6 Secure Remote Access & Android Companion (Phases 10–11)
- Windows host initiates outbound encrypted relay / WireGuard / mTLS WebSocket session—never exposes unauthenticated raw ports to the public internet.
- Mutual device pairing with ECDSA/Ed25519 device keys, short-lived JWT/PASETO access tokens, explicit session expiry, remote approval parity (remote terminal requests still require explicit approval), and instant kill-switch / revocation.
- Bluetooth headsets/earbuds pair via Windows host or Android companion device; they are treated as audio endpoints, not standalone internet nodes.

---

## 5. Non-Functional Requirements

| Category | Requirement |
| :--- | :--- |
| **Latency** | Gesture-to-cursor < 30 ms local; Wake-word-to-listening < 250 ms; UI interactions 60 fps. |
| **Privacy** | 0 bytes of raw webcam frames or unapproved confidential files leave localhost. |
| **Reliability** | Sidecar crash auto-recovers without losing UI state; Emergency Stop halts all executors in < 100 ms. |
| **Security** | Local IPC authenticated per session; secrets stored in Windows Credential Manager / DPAPI; SQLCipher at rest. |
| **Maintainability** | Strict TypeScript, typed Python (mypy/pydantic), Rust clippy clean, automated phase gate tests. |

---

## 6. Global System-Wide Voice & Gesture Control (Cross-Application OS Operation)

JARVIS operates globally across Windows 10/11 regardless of which browser tab, desktop application, monitor, or virtual desktop currently has focus, or whether the JARVIS Command Center is minimized to the System Tray:

- **Persistent Background Gesture Service:** Webcam tracking and the 7-state gesture FSM remain active independently of React window focus and drive the OS cursor (`SendInput` with `MOUSEEVENTF_VIRTUALDESK`), clicks, hold-to-drag, scroll, `Alt+Tab` window switching, and virtual desktop switches across all connected monitors while preserving saved calibration.
- **Persistent Background Voice Service:** Microphone capture, local wake-word spotting, 14-language STT/detection, TTS barge-in, Push-to-Talk fallback, and Bluetooth headset hot-swap auto-recovery continue operating in the background across tab and application switches.
- **Canonical Shared Command Router:** Voice, Gesture, and Text commands resolve through one unified intent, active-context, permission, and Win32 execution pipeline (`server/commandRouter.ts` and `services/agent-core/jarvis_core/router.py`).
- **Active Foreground Window & Application Context:** Queries real foreground `hwnd`, executable `processName`, window title, monitor ID, virtual desktop ID, elevation (UIPI) state, lock-screen state, and contextual actions (e.g., `select current column` in Excel → `Ctrl+Space`; `open a new tab` in Browser/Terminal/Explorer → `Ctrl+T`; `open integrated terminal` in VS Code → ``Ctrl+` ``). Never runs continuous screenshot capture.
- **Eight Independent Global Control Switches:** Operators can independently toggle `Global Voice Control`, `Global Gesture Control`, `Wake Word Detection`, `Push-to-Talk`, `Background Operation`, `Active Microphone`, `Active Camera`, and `Global Emergency Stop` in Settings without locking out unrelated modalities.
- **Background Tray vs Full Shutdown Lifecycle:** Minimizing to tray hides the dashboard while keeping background voice/gesture services alive (if `Background Operation` is enabled). Full exit/shutdown stops camera and microphone hardware, releases any held inputs/keys, revokes active remote sessions, cancels pending terminal/workflow jobs, persists calibration/settings, and terminates the sidecar cleanly.

