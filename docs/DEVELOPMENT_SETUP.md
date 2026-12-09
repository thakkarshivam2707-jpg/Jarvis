# Development Setup Guide — JARVIS

**Document ID:** DEV-001  
**Target OS:** Windows 11 / Windows 10 (64-bit)

---

## 1. Prerequisites

| Tool | Minimum Version | Purpose |
| :--- | :--- | :--- |
| **Node.js** | 20.x LTS | Frontend build & workspace tooling |
| **Rust Toolchain** | stable (1.78+) + `msvc` | Tauri v2 host & Windows security bindings |
| **Visual Studio Build Tools** | 2022 (C++ Desktop workload) | Windows SDK, WebView2 & native Rust/Python wheels |
| **WebView2 Runtime** | Evergreen (pre-installed Win11) | Tauri desktop rendering engine |
| **Python** | 3.11.x (64-bit) | `agent-core` CV, Voice, AI & Tool sidecar |
| **uv** or **venv + pip** | latest | Isolated Python virtual environment |
| **Ollama** (Optional local LLM) | latest | Local LLM inference in Phase 6+ |

---

## 2. Repository Bootstrap (Executed starting Phase 1)

```powershell
# 1. Install frontend dependencies
npm install

# 2. Create isolated Python sidecar environment (Phase 1+)
python -m venv services/agent-core/.venv
services/agent-core/.venv/Scripts/Activate.ps1
pip install -e "services/agent-core[dev]"

# 3. Verify Rust & Tauri CLI
cargo --version
npm run tauri info

# 4. Configure environment template (non-secret defaults)
Copy-Item .env.example .env
```

---

## 3. Running in Development Mode (Phase 1+)

```powershell
# Runs Vite dev server + Tauri Rust host + supervised Python sidecar
npm run tauri dev
```

---

## 4. Quality & Verification Commands

```powershell
# Frontend typecheck, lint & unit tests
npm run lint
npm run build
npm test

# Rust checks (Phase 1+)
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml

# Python checks (Phase 1+)
ruff check services/agent-core
mypy services/agent-core
pytest services/agent-core/tests
```
