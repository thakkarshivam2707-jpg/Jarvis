# API & IPC Communication Contracts — JARVIS

**Document ID:** API-001  
**Version:** 1.0 (Phase 0 Baseline)

---

## 1. Communication Channels

1. **UI ↔ Rust Host:** Tauri v2 Commands (`invoke`) and Push Events (`emit` / `listen`), serialized as JSON and validated with Zod (UI) and Serde (Rust).
2. **Rust Host ↔ Python Sidecar:** Authenticated local Windows Named Pipe (`\\.\pipe\jarvis-core-<pid>`) carrying length-prefixed JSON-RPC 2.0 frames signed with per-boot HMAC-SHA256.
3. **Remote Companion ↔ Rust Remote Gateway (Phase 10–11):** TLS 1.3 WebSocket over authenticated outbound relay with Ed25519 device proof and short-lived session tokens.

---

## 2. Canonical Envelope & Error Model

### IPC Message Envelope (Rust ↔ Python)
```json
{
  "version": "1.0",
  "id": "uuid-v4",
  "timestamp": "2026-12-07T17:30:00Z",
  "seq": 42,
  "type": "request | response | event",
  "method": "terminal.propose_command",
  "payload": {},
  "hmac": "hex-hmac-sha256"
}
```

### Standard Error Object
```json
{
  "code": "ERR_PERMISSION_DENIED",
  "message": "Command execution requires explicit user approval.",
  "recoverable": true,
  "details": { "approval_id": "apr_9f12c" }
}
```

| Error Code | Meaning |
| :--- | :--- |
| `ERR_AUTH_INVALID` | Missing or invalid IPC HMAC / session token |
| `ERR_PERMISSION_DENIED` | Policy engine denied action or approval rejected |
| `ERR_APPROVAL_EXPIRED` | Approval token expired (60s TTL) before execution |
| `ERR_COMMAND_HASH_MISMATCH` | Proposed execution payload differs from approved hash |
| `ERR_EMERGENCY_STOP_ACTIVE` | Global emergency stop is engaged; all executors halted |
| `ERR_SECRET_DETECTED` | Automated DLP blocked transmission/storage of secret data |
| `ERR_SIDECAR_UNAVAILABLE` | Python agent-core process is offline or restarting |
| `ERR_VALIDATION_FAILED` | Schema validation failed (Zod / Pydantic / Serde) |

---

## 3. Core Tauri IPC Contracts (UI ↔ Rust Host)

### 3.1 System & Safety Commands
- `system_get_status() -> SystemStatusDTO` (sidecar health, camera/mic flags, AI mode, pending approvals count, emergency stop state)
- `system_trigger_emergency_stop(reason: string) -> void`
- `system_reset_emergency_stop() -> void`
- `settings_get_all() -> SettingsMapDTO`
- `settings_update(key: string, value: unknown) -> void`

### 3.2 Permission & Approval Commands
- `approvals_list_pending() -> ApprovalRequestDTO[]`
- `approvals_decide(approvalId: string, decision: 'APPROVE' | 'DENY') -> ApprovalResultDTO`
- `permissions_list_policies() -> PermissionPolicyDTO[]`
- `permissions_upsert_policy(policy: PermissionPolicyInput) -> void`

### 3.3 Audit & Memory Commands
- `audit_query(filter: { module?: string, outcome?: string, limit: number, offset: number }) -> AuditPageDTO`
- `audit_verify_chain() -> { valid: boolean, checked_rows: number, broken_at_seq?: number }`
- `memory_list(category?: string) -> MemoryItemDTO[]`
- `memory_upsert(item: MemoryInputDTO) -> MemoryItemDTO`
- `memory_delete(id: string) -> void`
- `memory_export_json() -> string`

---

## 4. Sidecar RPC Contracts (Rust ↔ Python `agent-core`)

### 4.1 Lifecycle & Health (Phase 1)
- `core.handshake(challenge: string) -> { pid: number, version: string, hmac_response: string }`
- `core.health() -> { status: 'READY' | 'DEGRADED', modules: Record<string, string> }`
- `core.emergency_stop() -> { halted_tasks: number }`

### 4.2 Vision & Gesture (Phases 2–3)
- `vision.start_camera(device_index: number) -> { active: boolean, fps: number }`
- `vision.stop_camera() -> { active: boolean }`
- Event `vision.landmarks`: `{ hands: HandLandmarks[], confidence: number, fps: number }`
- Event `gesture.state_changed`: `{ state: 'IDLE'|'DETECTED'|'ACTIVATED'|'EXECUTING'|'RELEASED', gesture: string, confidence: number }`

### 4.3 Voice & AI Brain (Phases 5–6)
- `voice.set_devices(input_id: string, output_id: string)`
- `voice.get_language_capabilities() -> LanguageCapabilityDTO[]`
- `brain.submit_prompt(conversation_id: string, text: string, allow_cloud: boolean) -> PlanResponseDTO`

### 4.4 Terminal & Screen (Phases 7–8)
- `terminal.request_execution(req: TerminalProposalDTO)` -> triggers `approvals.request` in Rust Host; executes only after receiving `ApprovalGrantDTO`.
- `screen.analyze(mode: 'LOCAL_OCR' | 'CLOUD_VISION_CONSENTED', question?: string) -> ScreenAnalysisDTO`

---

## 5. Push Events (Rust Host → UI)

- `jarvis://status-changed` (`SystemStatusDTO`)
- `jarvis://approval-requested` (`ApprovalRequestDTO`)
- `jarvis://terminal-output` (`{ approval_id: string, stream: 'stdout' | 'stderr', chunk: string }`)
- `jarvis://audit-appended` (`AuditLogDTO`)
- `jarvis://emergency-stop` (`{ triggered_at: string, source: 'hotkey' | 'ui' | 'tray' | 'remote' }`)
