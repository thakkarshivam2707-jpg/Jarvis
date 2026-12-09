# Testing Strategy — JARVIS

**Document ID:** TEST-001  
**Version:** 1.0

---

## 1. Phase Gate Rule
No phase is marked complete solely because UI compiles or renders. Every phase must pass automated unit, integration, error-handling, and security tests mapped to its acceptance criteria.

---

## 2. Test Pyramid

| Level | Scope | Frameworks |
| :--- | :--- | :--- |
| **Unit Tests** | Pure logic: FSM transitions, DLP scrubber, command hash verifier, Zod/Pydantic schemas, permission policy rules | Vitest, `cargo test`, `pytest` |
| **Integration Tests** | UI ↔ Rust IPC, Rust ↔ Python HMAC Named Pipe handshake, SQLCipher migrations & audit chain verification | Rust integration tests + Python `pytest-asyncio` |
| **End-to-End (E2E)** | Window/tray lifecycle, command approval flow, Emergency Stop < 100ms, camera toggle lifecycle | Playwright / Tauri WebDriver |
| **Security Tests** | Unauthorized pipe connection rejection, TOCTOU command mutation rejection, prompt-injection fuzzing, secret leak assertions | Custom security test suite + `cargo audit` + `pip-audit` |

---

## 3. Mandatory Security Regression Checks (Phases 1–12)
- Attempting to execute a terminal command without an `ApprovalGrant` MUST fail with `ERR_PERMISSION_DENIED`.
- Mutating a single character of a command after approval MUST fail with `ERR_COMMAND_HASH_MISMATCH`.
- Triggering Emergency Stop MUST halt active runners and reject new execution requests until explicitly reset.
- Passing synthetic `AIza...` / `ghp_...` / `-----BEGIN OPENSSH PRIVATE KEY-----` tokens through logging or AI memory MUST redact them cleanly.
