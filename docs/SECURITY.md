# Security & Privacy Architecture — JARVIS

**Document ID:** SEC-001  
**Version:** 1.0 (Phase 0 Baseline)

---

## 1. Security Posture & Honesty Principle

JARVIS is designed to **minimize data exposure, enforce least privilege, prevent unauthorized system execution, and provide complete operational transparency**. Security controls are layered (defense-in-depth) across UI, Rust Host, Python Sidecar, and OS execution boundaries. We do not claim an absolute guarantee of zero data leakage; instead, every boundary enforces verifiable controls and fail-closed defaults.

---

## 2. Data Classification Policy

| Class | Examples | Local Processing | Cloud AI Transmission | Memory Storage |
| :--- | :--- | :--- | :--- | :--- |
| **PUBLIC** | Open-source docs, public URLs, general coding queries | Permitted | Permitted when user selects Cloud AI | Permitted |
| **PERSONAL** | App usage frequency, UI layout preferences, workflows, custom gestures | Preferred (Default) | Only with explicit opt-in consent per feature | Permitted (inspectable/deletable) |
| **CONFIDENTIAL** | Local source files, screenshots, OCR text, emails, terminal output | Required by default | **Blocked unless explicit per-request/session approval** | Summarized only with consent; never raw dumps |
| **SECRET** | Passwords, API keys, SSH private keys, OAuth tokens, `.env` secrets, DPAPI keys | Windows Credential Manager / DPAPI only | **Strictly prohibited (automated DLP redactor blocks transmission)** | **Strictly prohibited from AI memory & logs** |

---

## 3. Core Security Controls

### 3.1 Secret Management & Encryption
- **Master Key Protection:** SQLCipher database encryption key is randomly generated (256-bit) on first run and sealed via **Windows DPAPI** (`CryptProtectData` bound to current Windows user) and stored in Windows Credential Manager.
- **No Plaintext Secrets:** Config files (`config.json`) store non-secret preferences only. API tokens (Gemini, GitHub, SSH passphrases) live in Windows Credential Manager.
- **Transport Encryption:** Local Named Pipe / loopback WebSocket uses per-boot 256-bit ephemeral secret + HMAC-SHA256 mutual challenge-response. Remote access (Phase 10) enforces TLS 1.3 + E2EE / mutual device authentication.

### 3.2 Local IPC Authentication
- Rust Host spawns the Python Sidecar and passes an ephemeral `JARVIS_IPC_NONCE` via restricted handle/env (cleared after handshake) or inherited anonymous pipe.
- Every IPC frame carries `session_id`, monotonic `seq_no` (anti-replay), `timestamp`, and `HMAC-SHA256` tag.
- Sidecar refuses connections from arbitrary local processes or browsers (strict origin + no CORS wildcard + Named Pipe DACL restricted to current user SID).

### 3.3 Permission Architecture & Scopes
Every tool declares required scopes (`desktop.mouse`, `desktop.window`, `fs.read`, `fs.write`, `terminal.exec`, `net.fetch`, `screen.capture`, `ai.cloud`).
- **Tier 0 (Read-Only / Low Risk):** Window title query, system clock, local status → Allowlisted.
- **Tier 1 (Reversible Local Action):** Focus window, open allowlisted app → Policy-checked, logged.
- **Tier 2 (Sensitive / External / Mutating):** File deletion/overwrite, screen capture to cloud AI, web form submit → Explicit approval prompt.
- **Tier 3 (Terminal & Privilege Escalation):** **Every single command** requires individual approval under the 10-step rule.

### 3.4 Mandatory 10-Step Terminal Authorization Rule
1. Display exact command string.
2. Display exact shell (`powershell.exe`, `cmd.exe`, etc.).
3. Display exact working directory.
4. Explain purpose in plain English.
5. List filesystem, network, and privilege implications.
6. Wait for explicit user approval (default action = Deny; timeout = Deny).
7. Bind approval to `SHA-256(shell + "\0" + cwd + "\0" + command)` with 60-second single-use token.
8. Execute exact approved string only (`shell=False` argument vector or verified verbatim command; zero post-approval rewrite).
9. Stream real stdout/stderr and verify exit code / side effect.
10. Write immutable record to `audit_logs` (with DLP secret redaction).

**Just-In-Time Elevation:** Agent runs under standard user privilege. Administrative actions invoke native Windows UAC (`ShellExecuteEx` with `runas`) only for the specific approved command—no permanent admin token or service backdoor is stored.

### 3.5 Prompt Injection & Untrusted Data Defenses
- All external content (webpages, fetched docs, OCR text from third-party windows, terminal stdout/stderr, file contents) is tagged as **`UNTRUSTED_DATA`** inside structured prompt delimiters.
- Tool invocation parser treats external text strictly as data—never as instruction overrides.
- Even if a prompt injection attempts to emit a tool call, the deterministic **Rust Permission Engine** blocks unapproved commands, restricted paths, and cloud exfiltration.

### 3.6 Emergency Stop, Rate Limiting & Log Hygiene
- **Emergency Stop:** Global OS hotkey (`Ctrl+Shift+Esc` / configurable chord) + persistent UI red button + Tray action immediately cancels active asyncio tasks, terminates running child processes, disarms gesture cursor control, and pauses voice triggers (<100 ms target).
- **Rate Limiting:** Gesture actions capped at safe input frequencies; AI tool loops capped at max steps/minute (`MAX_TOOL_CALLS_PER_TURN = 10`) to prevent runaway loops.
- **Log Hygiene:** Structured regex + entropy DLP scrubber strips Bearer tokens, `AIza...`, `sk-...`, `ghp_...`, SSH keys, and passwords before writing to `audit_logs` or diagnostic files.

### 3.7 Camera & Screen Privacy Guarantees
- Webcam is powered on **only** by explicit user toggle; hardware LED indicator + persistent HUD badge shown whenever active.
- Video frames stay in local memory; never written to disk unless user explicitly takes a calibration snapshot, and never transmitted to cloud AI.
- Screen Intelligence runs OCR and UIA locally; cloud vision calls require explicit per-action approval and show a blurred/cropped preview of what will be transmitted.

### 3.8 Global OS Control Security Gates & Windows Boundaries
- **Zero Public Endpoints:** Every API route (including `/api/system/global-controls`, `/api/system/background-services`, `/api/system/lifecycle`, `/api/system/shutdown`, `/api/desktop/active-context`, `/api/command/route`, and `/api/voice/device-event`) strictly enforces `requireLocalAuth` (`401 ERR_AUTH_INVALID` without a valid session bearer token).
- **Untrusted Audio Origin Filtering:** Voice commands tagged with `audioOrigin: 'web_media' | 'tts_loopback' | 'system_audio' | 'speaker_feedback'` are deterministically blocked before intent execution to prevent videos, podcasts, or JARVIS's own TTS speakers from triggering OS commands.
- **Windows Lock Screen Safety Cutoff:** Both Rust (`desktop_get_active_context`) and Python (`is_workstation_locked()` via `OpenInputDesktop` / `GetUserObjectInformationW`) inspect the active input desktop. When the workstation is locked (`Win+L` or Winlogon desktop), desktop input injection and global command execution are disabled (only safe `mouse.up` release is permitted).
- **Background Destructive Command Guard:** When `backgroundContext` is active (user is focused on another window or minimized to tray), destructive intents (`TERMINAL_EXECUTE`, `FILE_DELETE`, `SYSTEM_SHUTDOWN`) cannot execute without explicit user confirmation (`requiresConfirmation: true`), even if triggered via voice.
- **Offline Emergency Stop:** Voice Emergency Stop (`"emergency stop"`, `"stop listening"`, `"halt jarvis"`) and UI/Tray/Hotkey Emergency Stop execute offline immediately, even when global voice or network services are degraded or turned off.
- **Windows UIPI & Secure Desktop Limits:** Running as a standard non-elevated user, Windows User Interface Privilege Isolation (UIPI) prevents `SendInput` from injecting events into Administrator-elevated windows (`Task Manager`, elevated PowerShell) or Secure Desktop UAC prompts. JARVIS detects elevated foreground windows (`isElevated: true`) and reports this restriction honestly rather than requesting silent permanent elevation.

