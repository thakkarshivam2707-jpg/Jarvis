# Coding Standards & Engineering Practices — JARVIS

**Document ID:** STD-001  
**Version:** 1.0

---

## 1. General Rules
1. **Strict Separation of Concerns:** UI components never execute OS logic; Python AI/CV modules never bypass Rust `PermissionEngine`.
2. **File & Function Size:** Keep React components < 250 LOC and functions focused (< 50 LOC where practical). Split domain logic into services/hooks.
3. **Zero Silent Failures:** Every error must be typed, logged (with secrets scrubbed), and surfaced cleanly to the caller.
4. **No Placeholder Claims:** Never mark a module or language as "supported" unless runtime verification and tests pass.
5. **No Hardcoded Secrets:** All secrets use Windows Credential Manager / DPAPI or `.env` templates (`.env.example` only).

---

## 2. TypeScript / React (`apps/desktop-ui`, `packages/shared-contracts`)
- `strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitAny: true`.
- Validate all IPC payloads from Tauri/Sidecar with **Zod** schemas.
- Functional components + custom hooks only; state organized into domain Zustand stores (`useSystemStore`, `useApprovalStore`, etc.).
- Styling via Tailwind CSS utility classes and design tokens—no inline `style={{}}` hacks except dynamic coordinates (e.g., cursor/overlay telemetry).
- Linting/formatting: ESLint + Prettier + `tsc --noEmit`.

---

## 3. Rust (`src-tauri`)
- Enforce `#![deny(clippy::unwrap_used)]` and `#![deny(clippy::expect_used)]` in production modules; propagate errors with `thiserror` / `anyhow`.
- Every Tauri `#[tauri::command]` validates caller inputs, enforces permission checks, and logs security-relevant operations.
- Formatting & static checks: `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo audit`.

---

## 4. Python (`services/agent-core`)
- Python 3.11+ with full type annotations (`mypy --strict`) and **Pydantic v2** data contracts.
- Never use `subprocess.run(..., shell=True)` for AI-generated commands. Terminal execution requires hash-verified `ApprovalGrant` from Rust Host.
- Structured JSON logging via `structlog` routed through the DLP secret scrubber.
- Linting/formatting: `ruff check`, `ruff format --check`, `pytest`.

---

## 5. Git & Documentation Workflow
- Conventional commits (`feat(phase-1): ...`, `sec(ipc): ...`, `docs: ...`).
- Every phase creates/updates `docs/phases/PHASE_XX.md` and `CHANGELOG.md` before phase sign-off.
