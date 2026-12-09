# JARVIS Operator User Manual

**Release:** v1.0.0 (Phase 12)  
**Architecture:** Local-First Desktop Security Host + Python Sidecar + Optional Android Companion

---

## 1. Quick Start & Safety Controls

1. **Emergency Stop (`Ctrl+Shift+Esc` / `Ctrl+Shift+X` or Header Kill Switch):**
   - Immediately halts all camera streams, gesture dispatch, microphone capture, speech playback, running workflows, terminal child processes, and outbound remote sessions.
   - To resume, open the Dashboard or header bar and click **Resume Operations**.

2. **Privacy-First Defaults:**
   - **Camera & Mic:** Both default to **OFF** on launch (`cameraAutoStartBlocked: true`). Enabling the camera keeps MediaPipe tracking running locally in your browser across navigation tabs without restarting the stream.
   - **Cloud AI Consent:** Local deterministic planning runs first by default. Cloud Gemini inference (`ai.cloud.infer`) and Cloud Screen Vision (`CLOUD_UPLOAD`) require explicit operator opt-in and pass through automated DLP secret scrubbing first.

---

## 2. Core Workspaces (12 Modules)

- **Dashboard:** System status, Emergency Stop control, voice wake-word / push-to-talk controls, and recent audit events.
- **AI Assistant:** Natural-language command planner with step-by-step DAG preview, post-action verification evidence, and inline approval controls.
- **Live Camera & Gesture Studio:** 21-point hand landmark tracking, 5-state debounced gesture engine, custom gesture mapping, and opt-in `Arm Gesture Dispatch`.
- **Desktop Control:** Multi-monitor workspace view, active window actions, application allowlist, and timed approval queue.
- **Screen Intelligence:** On-demand display capture, privacy redaction brush (`blur`/`crop`), chart/table extraction, and consent-gated cloud vision.
- **Terminal Control:** Sandboxed subprocess execution (`powershell`, `cmd`, `python`, `node`, `git`, `docker`, `ssh`, `bash`) with workspace confinement (`shell=False`), mandatory 10-step implication preview, and SHA-256 hash locks.
- **Automation Studio & Memory Vault:** Conditional multi-step workflows with pause/resume/cancel, plus DLP-protected persistent memory.
- **Remote Access & Android Companion (`?companion=1`):** Zero-open-ports outbound relay pairing via Ed25519 keys, short-lived anti-replay bearer sessions, live Server-Sent Events alert streaming, and Bluetooth/phone audio routing.
- **Security Center & Settings:** Permission Policy matrix, DLP redaction tester, SHA-256 audit ledger verification, Phase 12 live performance profiler, automated OWASP/red-team audit suite, pre-upgrade state backups, and release readiness checks.

---

## 3. Upgrades, Backups & Packaging

- Before upgrading versions, open **Security Center -> Create Backup Snapshot** to export a DLP-scrubbed JSON snapshot (`state-backup-*.json.bak`) with SHA-256 checksum verification inside the host data folder.
- Windows release bundles target **NSIS (`.exe`)** and **WiX (`.msi`)** installers with SHA-256 Authenticode metadata and Ed25519-verified Tauri updater manifests (`src-tauri/tauri.conf.json`).
