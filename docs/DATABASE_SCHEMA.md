# Database Schema — JARVIS Desktop Operating Agent

**Document ID:** DB-001  
**Engine:** SQLite 3 + SQLCipher (AES-256-CBC, key sealed via Windows DPAPI)  
**Location:** `%LOCALAPPDATA%\JARVIS\data\jarvis.db`

---

## 1. Design Principles

1. **Encrypted at Rest:** All persistent state is stored inside SQLCipher with WAL mode enabled (`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`).
2. **No Raw Secrets in DB:** API keys and SSH passphrases live in Windows Credential Manager; DB stores only credential reference IDs (`cred_ref`).
3. **Inspectable & Deletable Memory:** User memory tables support full export (JSON) and surgical/complete deletion from the Memory page.
4. **Tamper-Evident Audit Chain:** Each `audit_logs` row stores `prev_hash` and `entry_hash` (`SHA-256`) so log tampering is detectable.

---

## 2. Core Tables

### 2.1 `settings`
Stores non-secret user and system configuration.
```sql
CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    category TEXT NOT NULL, -- 'general' | 'voice' | 'vision' | 'ai' | 'security' | 'ui'
    updated_at TEXT NOT NULL
);
```

### 2.2 `permissions_policy`
App allowlists, scope grants, and data-sharing consent rules.
```sql
CREATE TABLE permissions_policy (
    id TEXT PRIMARY KEY,
    scope TEXT NOT NULL,            -- e.g., 'desktop.app.launch', 'ai.cloud.vision'
    target_pattern TEXT NOT NULL,   -- e.g., 'code.exe', 'C:\\Projects\\*'
    decision TEXT NOT NULL CHECK (decision IN ('ALLOW', 'ASK', 'DENY')),
    max_data_class TEXT NOT NULL CHECK (max_data_class IN ('PUBLIC', 'PERSONAL', 'CONFIDENTIAL')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX idx_permissions_scope ON permissions_policy(scope);
```

### 2.3 `approval_requests`
Tracks pending, approved, denied, and expired sensitive/terminal operations.
```sql
CREATE TABLE approval_requests (
    id TEXT PRIMARY KEY,
    request_type TEXT NOT NULL CHECK (request_type IN ('TERMINAL_CMD', 'DESKTOP_SENSITIVE', 'CLOUD_UPLOAD', 'ELEVATION')),
    shell TEXT,                     -- 'powershell' | 'cmd' | 'git' | 'ssh' | NULL
    working_dir TEXT,
    command_text TEXT,              -- Exact command shown to user
    command_hash TEXT,              -- SHA-256(shell + '\0' + working_dir + '\0' + command_text)
    rationale TEXT NOT NULL,
    implications_json TEXT NOT NULL,-- {"network": bool, "filesystem": str, "privilege": str}
    status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'DENIED', 'EXPIRED', 'EXECUTED', 'FAILED')),
    requested_by TEXT NOT NULL,     -- 'local_user' | 'ai_planner' | 'remote_device:<id>'
    created_at TEXT NOT NULL,
    decided_at TEXT,
    expires_at TEXT NOT NULL
);
CREATE INDEX idx_approvals_status ON approval_requests(status, created_at);
```

### 2.4 `audit_logs`
Immutable, hash-chained security and execution log.
```sql
CREATE TABLE audit_logs (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    timestamp TEXT NOT NULL,
    actor TEXT NOT NULL,            -- 'user' | 'agent' | 'gesture_engine' | 'remote:<device_id>'
    module TEXT NOT NULL,           -- 'terminal' | 'desktop' | 'vision' | 'voice' | 'ai' | 'remote'
    action TEXT NOT NULL,
    target TEXT,
    data_class TEXT NOT NULL,
    approval_id TEXT,
    outcome TEXT NOT NULL CHECK (outcome IN ('SUCCESS', 'DENIED', 'FAILED', 'CANCELLED')),
    details_redacted_json TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    entry_hash TEXT NOT NULL,
    FOREIGN KEY (approval_id) REFERENCES approval_requests(id)
);
CREATE INDEX idx_audit_timestamp ON audit_logs(timestamp DESC);
CREATE INDEX idx_audit_module ON audit_logs(module, outcome);
```

### 2.5 `conversations` & `messages`
Conversational context and execution plan trace.
```sql
CREATE TABLE conversations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    model_mode TEXT NOT NULL CHECK (model_mode IN ('LOCAL', 'CLOUD_CONSENTED')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system', 'tool')),
    content TEXT NOT NULL,
    plan_json TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
);
CREATE INDEX idx_messages_conv ON messages(conversation_id, created_at);
```

### 2.6 `memory_items`
User-editable long-term memory (preferences, project context, instructions—never secrets).
```sql
CREATE TABLE memory_items (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL CHECK (category IN ('preference', 'frequent_app', 'project_context', 'instruction')),
    key TEXT NOT NULL,
    content TEXT NOT NULL,
    source TEXT NOT NULL,           -- 'explicit_user' | 'inferred_approved'
    confidence REAL NOT NULL DEFAULT 1.0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX idx_memory_cat ON memory_items(category);
```

### 2.7 `gesture_profiles` (Phase 3)
```sql
CREATE TABLE gesture_profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    gesture_type TEXT NOT NULL CHECK (gesture_type IN ('STATIC', 'DYNAMIC', 'CUSTOM')),
    landmarks_template_json TEXT,
    action_id TEXT NOT NULL,
    confidence_threshold REAL NOT NULL DEFAULT 0.80,
    debounce_ms INTEGER NOT NULL DEFAULT 150,
    cooldown_ms INTEGER NOT NULL DEFAULT 400,
    enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);
```

### 2.8 `workflows` & `workflow_runs` (Phase 9)
```sql
CREATE TABLE workflows (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    trigger_json TEXT NOT NULL,
    conditions_json TEXT NOT NULL,
    actions_json TEXT NOT NULL,
    verification_json TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE workflow_runs (
    id TEXT PRIMARY KEY,
    workflow_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('RUNNING', 'SUCCESS', 'FAILED', 'CANCELLED', 'AWAITING_APPROVAL')),
    started_at TEXT NOT NULL,
    finished_at TEXT,
    log_json TEXT NOT NULL,
    FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
);
```

### 2.9 `paired_devices` & `remote_sessions` (Phase 10–11)
```sql
CREATE TABLE paired_devices (
    id TEXT PRIMARY KEY,
    device_name TEXT NOT NULL,
    platform TEXT NOT NULL CHECK (platform IN ('ANDROID', 'BROWSER', 'DESKTOP')),
    public_key_ed25519 TEXT NOT NULL UNIQUE,
    scopes_json TEXT NOT NULL,
    paired_at TEXT NOT NULL,
    revoked_at TEXT
);

CREATE TABLE remote_sessions (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    token_jti TEXT NOT NULL UNIQUE,
    issued_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    last_seen_at TEXT,
    FOREIGN KEY (device_id) REFERENCES paired_devices(id) ON DELETE CASCADE
);
```
