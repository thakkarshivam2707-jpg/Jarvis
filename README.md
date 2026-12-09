# JARVIS — AI-Powered Desktop Operating Agent

> Production-oriented Windows desktop operating agent built with Tauri (Rust), React + TypeScript, and a local Python AI/Vision runtime.

**Current Phase:** Phase 0 — Product Planning and Architecture  
**Status:** Architecture & Documentation Complete (Awaiting Phase 1 Approval)

---

## Core Principles

1. **Security & Privacy First:** Local-first processing for webcam, voice, and screen capture. Explicit user consent before any cloud AI transmission. Zero silent terminal execution.
2. **Modular Architecture:** Strict separation between UI (`apps/desktop-ui`), Host/Security Gateway (`src-tauri`), Local Intelligence & Vision Sidecar (`services/agent-core`), and Windows OS Drivers.
3. **Predictable & Auditable Execution:** Every desktop action and terminal command passes through a permission gateway, displays exact scope/risk, requires approval when sensitive, verifies outcomes, and writes to a tamper-evident audit log.
4. **Incremental Delivery:** Built strictly phase-by-phase (Phases 0–12) with automated tests and release gates between every phase.

---

## Documentation Index

| Document | Purpose | Path |
| :--- | :--- | :--- |
| Product Requirements (PRD) | Vision, personas, functional & non-functional requirements, 12 main pages | [`docs/PRD.md`](docs/PRD.md) |
| System Architecture | Multi-process architecture, module boundaries, data flow, tech stack | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) |
| Implementation Roadmap | Phases 0–12 breakdown, deliverables, dependencies, acceptance gates | [`docs/ROADMAP.md`](docs/ROADMAP.md) |
| Security Architecture | Controls, DPAPI secrets, data classification, command authorization | [`docs/SECURITY.md`](docs/SECURITY.md) |
| Threat Model | STRIDE analysis, prompt injection defenses, remote access mitigations | [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) |
| API & IPC Contracts | Tauri IPC, WebSocket/UDS/Named Pipe JSON-RPC schemas, error codes | [`docs/API_CONTRACTS.md`](docs/API_CONTRACTS.md) |
| Database Schema | SQLite/SQLCipher tables, indexes, retention & privacy rules | [`docs/DATABASE_SCHEMA.md`](docs/DATABASE_SCHEMA.md) |
| Coding Standards | TypeScript, Rust, Python conventions, testing & PR rules | [`docs/CODING_STANDARDS.md`](docs/CODING_STANDARDS.md) |
| Development Setup | Windows toolchain, Python venv, Rust/Tauri, local LLM setup | [`docs/DEVELOPMENT_SETUP.md`](docs/DEVELOPMENT_SETUP.md) |
| Testing Strategy | Unit, integration, E2E, security, and phase gate verification | [`docs/TESTING_STRATEGY.md`](docs/TESTING_STRATEGY.md) |
| Deployment & Release | Packaging, code signing, updater, rollback procedures | [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |
| Phase 0 Report | Phase 0 scope, acceptance criteria, and Phase 1 readiness checklist | [`docs/phases/PHASE_00.md`](docs/phases/PHASE_00.md) |
| Changelog | Versioned milestone history | [`CHANGELOG.md`](CHANGELOG.md) |
