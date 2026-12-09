# Phase 7 — Terminal and System Administration

**Document ID:** PHASE-07  
**Status:** Implemented & Verified  
**Depends on:** Phase 1 (Security Host & IPC), Phase 6 (AI Brain & Tool Orchestration)

---

## 1. Objectives & Deliverables

1. **Supervised Terminal Runners (`services/agent-core/jarvis_core/terminal/runner.py`):**
   - Honest probe & runner support across `powershell`, `cmd`, `python`, `node`, `git`, `docker`, `ssh`, and `bash`.
   - Workspace-confined working directory validation (`resolve_confined_cwd`) blocking `..` traversal outside allowed roots.
   - Pre-flight DLP check (`ERR_SECRET_DETECTED`) rejecting commands containing API keys, private keys, or credentials.
   - Non-blocking `subprocess.Popen(..., shell=False)` execution with live `stdout`/`stderr` capture (DLP-redacted), timeout watchdog, single-job kill (`terminal.cancel`), and global `Emergency Stop` child termination (`cancel_all`).

2. **Mandatory 10-Step Command Authorization & Hash Lock (`server/hostEngine.ts`, `server.ts`):**
   - Dual-computed `SHA-256(shell + "\0" + cwd + "\0" + command)` verification between Node Host Bridge and Python Sidecar (`ERR_COMMAND_HASH_MISMATCH` on mismatch).
   - 60-second single-use `ApprovalRequest` tokens (`TERMINAL_CMD` or `ELEVATION`) preventing replay or silent execution, including when planned via AI Brain `terminal.exec`.
   - Explicit Just-In-Time OS Elevation (`requestElevation`) handling ensuring native Windows UAC (`runas`) parity without permanent privilege escalation or Linux fallback spoofing.

3. **Terminal Control Workspace (`src/pages/TerminalControlPage.tsx`):**
   - Runner capability matrix, confined command proposal composer, full 10-step risk/implication preview card with SHA-256 hash lock & live expiry countdown, `Approve & Run Once` / `Deny` / `Kill Process` actions, and live polled `stdout`/`stderr` console.

---

## 2. Verification Summary

- **Python Unit Tests (`services/agent-core/tests/test_terminal.py`):** Directory traversal blocking, secret command rejection, hash-lock mismatch error, Emergency Stop refusal, real `python` subprocess execution + stdout secret redaction, and live process cancellation.
- **TypeScript Integration Tests (`tests/phase7.terminal.test.ts`, updated `tests/phase6.brain.test.ts`):** End-to-end 10-step proposal -> approval -> `shell=False` execution -> audit verification, single-use replay rejection, process kill, Emergency Stop termination, and UAC elevation gating.

---

## 3. Next Gate

Awaiting explicit user approval to begin **Phase 8 — Screen Intelligence**.
