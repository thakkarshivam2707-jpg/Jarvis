# Phase 6 — AI Brain and Tool Orchestration

**Document ID:** PHASE-06  
**Status:** Implemented & Verified  
**Depends on:** Phase 1 (Security Host & IPC), Phase 4 (Desktop Control), Phase 5 (Voice & Multilingual Engine)

---

## 1. Objectives & Deliverables

1. **Separated Cognitive & Orchestration Subsystems:**
   - **Tool Registry (`services/agent-core/jarvis_core/brain/tools.py`):** 12 typed tool definitions with parameter descriptions, security scopes, risk tiers (`0..3`), default permission decisions (`ALLOW`, `ASK`, `DENY`), and phase availability gates. `terminal.exec` (Tier 3) stays locked until Phase 7.
   - **Intent Recognizer, Prompt-Injection Guard & Local DAG Planner (`services/agent-core/jarvis_core/brain/planner.py`):**
     - Local-first deterministic planner with automatic localhost Ollama probe (`http://127.0.0.1:11434/api/tags` / `/api/generate`).
     - Ambiguity detector raising clarifying questions (`NEEDS_CLARIFICATION`) when target windows, monitors, or applications are omitted.
     - Untrusted data wrapper (`<<<UNTRUSTED_DATA>>>`) and prompt-injection pattern detector isolating untrusted context and rejecting policy/Emergency Stop override attempts.
   - **Cloud Gemini Bridge (`server/geminiBrain.ts`):** Opt-in server-side `@google/genai` integration using `gemini-4-hydrogen` with structured JSON `responseSchema`, pre-flight DLP secret redaction (`redactSecrets`), explicit `cloudConsentGranted` + `ai.cloud.infer` policy gating, and zero client-side API key exposure.
   - **Execution & Verification Engine (`server/hostEngine.ts`):** DAG walker respecting `dependsOn`, capped at `MAX_TOOL_CALLS_PER_TURN = 10`, queueing `ASK`-scoped steps into the 120s `ApprovalRequest` queue, halting cleanly on Emergency Stop, and running `verifyToolExecutionResult()` post-action checks on live desktop state.

2. **Command Center UI (`src/pages/AIAssistantPage.tsx`):**
   - Provider toggle (`Local Brain` vs opt-in `Cloud Gemini`), explicit consent checkbox, optional `UNTRUSTED_DATA` drawer, conversational command history with voice transcript import & TTS readout, DAG plan visualizer, inline `Approve Step` / `Deny Step` controls, `VerificationEngine` evidence output, and Registered Agent Tools inspection table.

---

## 2. Verification Summary

- **Python Unit Tests (`services/agent-core/tests/test_brain.py`):** Tool registry Phase 7 lock, multi-step DAG generation, clarifying question emission, prompt injection rejection, and `UNTRUSTED_DATA` isolation.
- **TypeScript Integration Tests (`tests/phase6.brain.test.ts`):** Local DAG execution + `VerificationEngine` state assertions, ambiguity handling, prompt injection isolation, Cloud Gemini consent gate blocking, Tier 3 `terminal.exec` blocking, `ASK` approval workflow completion, and Emergency Stop halt behavior.
- **Security Checks:** Zero client imports of `@google/genai`, strict DLP scrubbing prior to any external call, and tamper-evident SHA-256 audit entries for planning, DLP scrubbing, approvals, and execution.

---

## 3. Next Gate

Awaiting explicit user approval to begin **Phase 7 — Terminal and System Administration**.
