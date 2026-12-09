# Deployment & Release Guide — JARVIS

**Document ID:** DEPLOY-001  
**Version:** 1.0

---

## 1. Release Packaging Architecture (Target: Phase 12)
- **Windows Installer:** Tauri NSIS / WiX `.msi` bundle containing:
  - Signed `jarvis.exe` (Rust + bundled React assets)
  - Embedded/frozen `agent-core` Python runtime (`PyInstaller` / `Nuitka` signed executable)
  - Bundled SQLCipher native library
- **Code Signing:** Authenticode signing certificate required before public distribution to avoid SmartScreen warnings and establish binary integrity for Windows UAC prompts.
- **Auto-Updater:** Tauri signed update manifest (`latest.json` verified via Ed25519 signature) with explicit user release-notes confirmation before applying updates.

---

## 2. Environment & Upgrade Safety
- Database schema migrations run automatically on startup inside a transaction after creating an encrypted pre-migration backup (`jarvis.db.bak`).
- Rollback restores previous signed binary and pre-migration SQLCipher snapshot.
