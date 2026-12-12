# System Architecture — JARVIS Desktop Operating Agent

**Document ID:** ARCH-001  
**Version:** 1.0 (Phase 0 Baseline)

---

## 1. Architectural Philosophy

JARVIS is structured as a **three-plane, capability-isolated desktop architecture**:

1. **Presentation Plane (`apps/desktop-ui` — React + TypeScript):** Renders the 12-page Command Center, Floating Assistant HUD, approval modals, and live telemetry. Has **zero direct access** to the filesystem, shell, camera hardware, or OS input APIs.
2. **Security & Host Plane (`src-tauri` — Rust Core):** The trusted computing base (TCB) for the desktop app. Owns the window/tray lifecycle, Windows Credential Manager / DPAPI secret vault, encrypted SQLite/SQLCipher database, Permission Engine, Audit Logger, Emergency Stop coordinator, and local IPC gateway.
3. **Intelligence, Vision & Execution Plane (`services/agent-core` — Python Local Sidecar + OS Drivers):** Runs locally as a supervised child process over authenticated local IPC. Hosts local CV (MediaPipe/OpenCV), Gesture Engine, Voice Pipeline (faster-whisper/Piper), AI Brain & Planner, Screen Intelligence (OCR/UIA), and OS/Terminal executors.

---

## 2. High-Level System Architecture

```
+-----------------------------------------------------------------------------------+
|                        PRESENTATION PLANE (Tauri WebView2)                        |
|  React 19 + TypeScript (Strict) + Tailwind CSS + Zustand                          |
|  [12 Main Pages]  [Floating Assistant HUD]  [Approval Modals]  [Emergency Stop]   |
+-----------------------------------------+-----------------------------------------+
                                          | Authenticated Tauri IPC (invoke + events)
                                          v
+-----------------------------------------------------------------------------------+
|                        SECURITY & HOST PLANE (Rust / src-tauri)                   |
|  +-----------------+  +--------------------+  +--------------------------------+  |
|  | Window & Tray   |  | Permission Engine  |  | Audit Log & SQLCipher Vault    |  |
|  | Manager         |  | & Policy Evaluator |  | (Windows DPAPI Master Key)     |  |
|  +-----------------+  +--------------------+  +--------------------------------+  |
|  +-----------------+  +--------------------+  +--------------------------------+  |
|  | Emergency Stop  |  | Sidecar Supervisor |  | Remote Gateway (Ph.10 Outbound)|  |
|  | Global Hotkey   |  | & HMAC Token Auth  |  | mTLS / E2EE Relay              |  |
|  +-----------------+  +--------------------+  +--------------------------------+  |
+-----------------------------------------+-----------------------------------------+
                                          | Named Pipe / Loopback WS + Per-Boot HMAC Token
                                          v
+-----------------------------------------------------------------------------------+
|                 INTELLIGENCE & EXECUTION PLANE (Python Sidecar)                   |
|                                                                                   |
|  [Perception Layer — Local Only by Default]                                       |
|   ├── Vision Engine (OpenCV + MediaPipe 21-Landmark Hand Tracker)                 |
|   ├── Gesture State Machine (IDLE -> DETECTED -> ACTIVATED -> EXECUTING -> REL)   |
|   ├── Voice Pipeline (Audio Router -> VAD -> WakeWord -> Faster-Whisper -> Piper) |
|   └── Screen Intelligence (DXGI/MSS Capture -> PaddleOCR/Tesseract -> Win UIA)    |
|                                                                                   |
|  [Cognitive & Orchestration Layer]                                                |
|   ├── Intent Recognizer & Task Planner (DAG)                                      |
|   ├── AI Provider Gateway (Local Ollama/llama.cpp | Consent-Gated Cloud Gemini)   |
|   ├── Memory Manager (Short-term Context + Long-term Preferences, No Secrets)     |
|   └── Automation Engine (Trigger -> Condition -> Action -> Verify)                |
|                                                                                   |
|  [Controlled Execution Layer — Every Call Policy-Checked]                         |
|   ├── Desktop Driver (Win32 / SendInput / UIAutomation / Multi-Monitor)           |
|   ├── Terminal Runner (PowerShell / CMD / Git / SSH — Hash-Verified Approval)     |
|   └── Web Intelligence (Sandboxed Fetch + Prompt-Injection Sanitizer)             |
+-----------------------------------------------------------------------------------+
```

---

## 3. Recommended Technology Stack & Justification

| Layer | Choice | Rationale |
| :--- | :--- | :--- |
| **Desktop Shell** | **Tauri v2 (Rust)** | Native Windows WebView2 binary (~10–20 MB vs Electron ~150+ MB), memory-safe Rust host for the Permission Engine, tray, global hotkeys, and direct Win32/DPAPI bindings. |
| **Frontend UI** | **React 19 + TypeScript (Strict) + Vite + Tailwind CSS v4** | Component modularity, strict static typing aligned with IPC schemas, rapid styling for glassmorphic dark HUDs, zero runtime CSS overhead. |
| **State & Routing** | **Zustand + Typed IPC Client** | Lightweight deterministic stores separated by domain (auth, approvals, vision, voice, terminal, audit) without Redux boilerplate. |
| **Sidecar Runtime** | **Python 3.11+ (asyncio + FastAPI/Uvicorn over Named Pipe / localhost)** | First-class ecosystem for MediaPipe, OpenCV, ONNX Runtime, faster-whisper, Piper TTS, and Windows `pywinauto`/`uiautomation` while keeping the Tauri host lean. |
| **Computer Vision** | **OpenCV + MediaPipe Hands (local)** | Proven 21-landmark 3D hand tracking at 30–60 FPS on CPU/iGPU with zero cloud dependency. |
| **Voice (STT / TTS)** | **openWakeWord + faster-whisper (CTranslate2) + Piper/Windows SAPI5** | Low-latency local wake word, quantized Whisper multilingual STT, fast neural local TTS, extensible via provider plugins. |
| **Local AI / Cloud AI** | **Ollama / llama.cpp (Default) + Google Gemini API (Opt-in)** | Local-first inference for privacy and offline capability; optional Gemini multimodal/reasoning when user explicitly approves data classification & cloud consent. |
| **Database & Secrets** | **SQLite + SQLCipher + Windows DPAPI / Credential Manager** | Zero-admin embedded relational storage encrypted at rest; master key sealed by Windows DPAPI so keys are never stored in plaintext config files. |
| **Validation & Schemas** | **Zod (TS) + Pydantic v2 (Python) + Serde (Rust)** | End-to-end runtime schema validation across all IPC boundaries. |

---

## 4. Module Dependency Graph

```
[apps/desktop-ui]
    └── depends on ──> [packages/shared-contracts] (DTOs, Error Codes, Permissions)
    └── talks via Tauri IPC to ──> [src-tauri (Rust Host)]

[src-tauri (Rust Host)]
    ├── security::dpapi_vault
    ├── security::permission_engine ──> [packages/shared-contracts]
    ├── security::audit_logger ──> [db::sqlcipher]
    ├── ipc::sidecar_bridge (HMAC-signed Named Pipe / WS)
    └── system::tray_and_hotkeys (Emergency Stop)

[services/agent-core (Python Sidecar)]
    ├── core::ipc_server (validates Host HMAC token)
    ├── core::permission_client (requests approval from Rust Host before sensitive tools)
    ├── brain::orchestrator
    │     ├── brain::model_router (local_ollama | cloud_gemini [consent-checked])
    │     ├── brain::intent_engine
    │     ├── brain::planner
    │     └── brain::verifier
    ├── tools::registry ──> [tools::desktop | tools::terminal | tools::web | tools::screen]
    ├── vision::camera_manager ──> vision::hand_tracker ──> gesture::state_machine
    ├── voice::audio_router ──> voice::wake_word ──> voice::stt_manager ──> voice::tts_manager
    └── automation::workflow_engine ──> memory::memory_store (via Rust DB API)
```

**Strict Dependency Rule:** `brain/` and `tools/` may NEVER bypass `core::permission_client` or import `ui` logic. `vision/` and `voice/` emit structured events only; cursor or OS actions happen only after `gesture::state_machine` or `brain::orchestrator` passes the Permission Engine.

---

## 5. Complete Repository Structure

```
jarvis/
├── README.md
├── CHANGELOG.md
├── package.json                      # Workspace scripts & UI build
├── tsconfig.json
├── .env.example
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── ROADMAP.md
│   ├── SECURITY.md
│   ├── THREAT_MODEL.md
│   ├── API_CONTRACTS.md
│   ├── DATABASE_SCHEMA.md
│   ├── CODING_STANDARDS.md
│   ├── DEVELOPMENT_SETUP.md
│   ├── TESTING_STRATEGY.md
│   ├── DEPLOYMENT.md
│   └── phases/
│       └── PHASE_00.md               # Phase 0..12 completion docs
├── packages/
│   └── shared-contracts/             # Canonical JSON schemas & TS types
│       ├── schemas/
│       └── src/
├── apps/
│   └── desktop-ui/                   # React + TypeScript UI (or /src during Phase 1 migration)
│       ├── src/
│       │   ├── app/                  # Router, layout shell, tray/HUD entrypoints
│       │   ├── components/           # HUD, GlassCard, ApprovalModal, EmergencyStop
│       │   ├── pages/                # 12 core pages
│       │   ├── stores/               # Zustand stores
│       │   ├── services/             # Typed Tauri IPC bridge
│       │   └── styles/               # Tailwind design tokens
│       └── tests/
├── src-tauri/                        # Rust Host, Security TCB & SQLCipher
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   └── src/
│       ├── main.rs
│       ├── lib.rs
│       ├── commands/                 # Tauri IPC handlers
│       ├── security/                 # DPAPI, Permission Engine, Command Hasher, Audit
│       ├── db/                       # SQLite/SQLCipher migrations & queries
│       ├── sidecar/                  # Process supervisor, HMAC handshake, Pipe/WS client
│       ├── tray/                     # System tray & global Emergency Stop hotkey
│       └── remote/                   # Phase 10 outbound mTLS/relay gateway
├── services/
│   └── agent-core/                   # Python Local AI, CV, Voice & Tool Sidecar
│       ├── pyproject.toml
│       ├── jarvis_core/
│       │   ├── main.py
│       │   ├── config/
│       │   ├── ipc/                  # Authenticated Named Pipe / WS server
│       │   ├── brain/                # Model providers, intent, planner, verifier
│       │   ├── permissions/          # Host approval bridge & data classification
│       │   ├── vision/               # Camera lifecycle, MediaPipe 21-landmark tracker
│       │   ├── gesture/              # State machine, filters, custom gesture matcher
│       │   ├── voice/                # Audio devices, wake word, STT/TTS providers
│       │   ├── screen/               # Screen capture, OCR, Windows UIA
│       │   ├── desktop/              # Win32 mouse/keyboard/window/monitor control
│       │   ├── terminal/             # Shell runner (PS/CMD/Git/SSH) w/ hash check
│       │   ├── web/                  # Sanitized web search & doc reader
│       │   ├── automation/           # Trigger-condition-action workflow engine
│       │   └── memory/               # Scoped memory & secret scrubber
│       └── tests/
├── mobile/
│   └── android-companion/            # Phase 11 Kotlin/Compose companion (created in Ph.11)
└── scripts/                          # Dev bootstrap, schema codegen, security audit scripts
```

---

## 6. Key Data Flows

### 6.1 Terminal Command Execution Flow (Zero Silent Execution)
1. User issues request (`"Check git status and install pytest"`).
2. `brain::planner` produces discrete tool proposals (`cmd_1: git status`, `cmd_2: pip install pytest`).
3. Sidecar sends `CommandApprovalRequest` (exact command, shell, cwd, rationale, network/fs/privilege impact, SHA-256 command hash) to Rust `PermissionEngine`.
4. Rust persists `PENDING` approval record and pushes event to UI `ApprovalModal`.
5. User clicks **Approve** on `cmd_1` (and independently reviews `cmd_2`).
6. Rust generates a single-use `ApprovalGrant` bound to `command_hash + cwd + shell + 60s TTL` and logs approval in `audit_logs`.
7. Sidecar `terminal/runner.py` verifies `sha256(command) == grant.command_hash`, executes exact string without shell-template mutation, streams stdout/stderr, verifies exit code, and reports outcome to `audit_logs`.

### 6.2 Local Camera, Calibration, HMAC IPC & Global Gesture Flow
1. User explicitly toggles Camera ON → local MediaPipe 21-landmark tracker captures video strictly in RAM (**never uploaded**).
2. `Calibrate Span` captures >= 8 steady frames of an open, neutral palm, verifies landmark confidence & wrist/span variance, persists the calibrated `neutralPalmSpan` + target display + pointer sensitivity to disk, and reloads it automatically on subsequent launches.
3. All host ↔ Python sidecar RPC payloads pass through `canonicalIpcJson` / `canonical_ipc_dumps` (fixed 6-decimal non-scientific float formatting with sorted keys) and constant-time HMAC-SHA256 verification backed by a persistent `0600` `ipc-keyring.json` with deliberate rotation support (`POST /api/system/rotate-ipc-key`).
4. MediaPipe landmarks feed the 7-state FSM (`IDLE → DETECTED → RECOGNIZING → ACTIVATED → EXECUTING → COOLDOWN → RELEASED`) with One-Euro smoothing, temporal stabilization, `MIDDLE_PINCH` right-click, hold-to-drag (`mouse.down`/`mouse.move`/`mouse.up`), and guaranteed button release on hand loss or Emergency Stop.
5. After Permission Engine checks, global desktop actions execute via Tauri Rust `SendInput` (`src-tauri/src/desktop/mod.rs`) or Python Win32 `SendInput` (`jarvis_core/desktop/controller.py`) across all virtual-desktop monitors and background system tray mode.

---

## 7. Global System-Wide Operation, Unified Router & Lifecycle

1. **Canonical Shared Command Router (`server/commandRouter.ts` & `jarvis_core/router.py`):** Voice transcripts, discrete gestures (`Swipe Left`, `Swipe Up`, etc.), and typed text commands normalize into a single `UnifiedCommandRequest` (`modality`, `intent`, `params`, `audioOrigin`, `backgroundContext`, `confirmed`). All three modalities share identical intent normalization, active-window context checks, confirmation rules, and Win32 execution.
2. **Active Foreground Window & UIA Context (`desktop/mod.rs` & `desktop/controller.py`):** Resolves `GetForegroundWindow`, `GetWindowThreadProcessId`, `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION)` + `QueryFullProcessImageNameW`, `MonitorFromWindow`, and `OpenInputDesktop` lock-screen detection. Exposes `processName`, `appCategory`, `isElevated`, `isLockScreen`, and supported contextual actions without continuous screen capture.
3. **Background Lifecycle vs Full Shutdown:**
   - `BACKGROUND_TRAY` (`POST /api/system/lifecycle`): Window minimized to tray; global gesture ticker / native sidecar camera loop and wake-word voice pipeline remain active while `globalControls.backgroundOperation` is enabled.
   - `SHUTDOWN` (`POST /api/system/shutdown`): Stops camera and microphone streams, releases held mouse/keyboard states (`mouse.up` / `desktop_release_all_inputs`), revokes remote sessions, cancels running terminal jobs & workflow runs, persists calibration/settings, and shuts down the sidecar cleanly.
4. **Bluetooth & Audio Hot-Swap Recovery:** `LocalVoicePipeline` monitors `MediaStreamTrack.onended` and `navigator.mediaDevices` `devicechange`, reporting disconnect events to `POST /api/voice/device-event` (`VoiceLifecycleManager`) and automatically failing over to the system default microphone so background voice control never silently dies when a Bluetooth headset disconnects.


