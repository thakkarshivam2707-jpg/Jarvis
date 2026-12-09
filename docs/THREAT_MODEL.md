# Threat Model (STRIDE) — JARVIS Desktop Operating Agent

**Document ID:** THREAT-001  
**Version:** 1.0 (Phase 0 Baseline)

---

## 1. Trust Boundaries

1. **TB-1 (User ↔ Presentation UI):** User physical input, WebView2 DOM boundary.
2. **TB-2 (UI ↔ Rust Host):** Tauri IPC commands/events. WebView is treated as semi-trusted (XSS/UI compromise must not yield arbitrary OS execution).
3. **TB-3 (Rust Host ↔ Python Sidecar):** Local Named Pipe / loopback IPC. Other local processes on the same Windows host must not hijack the sidecar.
4. **TB-4 (Agent ↔ Untrusted External Content):** Web pages, GitHub READMEs, terminal output, OCR text, third-party documents.
5. **TB-5 (Windows Host ↔ Cloud AI / Remote Companion):** Outbound internet / encrypted relay boundary.

---

## 2. STRIDE Threat Matrix & Mitigations

| ID | Category | Threat Scenario | Severity | Mitigation |
| :--- | :--- | :--- | :--- | :--- |
| **T-01** | **Elevation of Privilege** | Indirect prompt injection inside a webpage or terminal log tricks the LLM into running `powershell -enc ...` or modifying system files. | Critical | Strict `UNTRUSTED_DATA` framing; AI cannot execute shells without Rust `PermissionEngine` + user clicking Approve on exact command hash; no silent execution. |
| **T-02** | **Tampering** | AI or compromised Python sidecar alters a command *after* user approves it (TOCTOU attack). | Critical | Approval grant signs `SHA-256(shell + cwd + exact_command + nonce)`. Rust/runner verifies hash match immediately before `CreateProcess` and rejects mismatches. |
| **T-03** | **Spoofing** | Malicious local process connects to Python sidecar port and issues desktop/terminal commands. | High | Named Pipe with Windows ACL restricted to current user SID + per-boot 256-bit HMAC challenge-response + monotonic sequence numbers. |
| **T-04** | **Information Disclosure** | Secret API keys, `.env` files, or SSH keys are uploaded to Cloud AI during "explain my project" or screen Q&A. | Critical | 4-tier Data Classification; automated DLP scanner blocks `SECRET` patterns and `.env`/`id_rsa` paths; explicit consent modal with payload preview before any cloud call. |
| **T-05** | **Information Disclosure** | Webcam video or microphone audio is recorded or exfiltrated silently. | High | Camera/Mic disabled by default; hardware initialization gated by Rust state flag; raw frames stay in local RAM; persistent HUD/Tray indicator; no network egress from `vision/` module. |
| **T-06** | **Repudiation** | User or attacker disputes what action JARVIS executed on the system. | Medium | Append-only hash-chained `audit_logs` table in SQLCipher recording timestamp, actor, tool, inputs (redacted), approval ID, and exit status. |
| **T-07** | **Denial of Service** | Runaway gesture loop or recursive AI agent loop hijacks mouse/keyboard or exhausts CPU. | High | Global Emergency Stop (`Ctrl+Shift+Esc`), gesture confidence/cooldown FSM, Closed Fist clutch, max tool iterations per turn, execution timeouts. |
| **T-08** | **Elevation / Spoofing (Remote)** | Unauthenticated attacker discovers remote access endpoint and takes over Windows host. | Critical | Zero public listening ports; outbound authenticated encrypted relay; Ed25519 mutual device pairing; short-lived tokens; instant device revocation; remote terminal still enforces local/remote explicit command approval. |
| **T-09** | **Information Disclosure** | Secrets leaked into SQLite AI memory or plaintext log files. | High | DLP secret scrubber runs before memory persistence and logging; SQLCipher encrypts DB using DPAPI-sealed key. |

---

## 3. Residual Risks & Explicit Assumptions

- **Compromised Local OS / Admin Malware:** If malware already has Administrator privileges on the user's Windows machine, it can inspect process memory or DPAPI keys under that user session. JARVIS protects against accidental AI misuse, remote intrusion, and untrusted local non-admin interference, not against a pre-compromised kernel.
- **User Approval Fatigue:** Repeated low-risk prompts can desensitize users. Mitigated by clean Tier 0–3 classification, concise risk summaries, and reserving blocking modal prompts for genuinely sensitive or terminal operations.
