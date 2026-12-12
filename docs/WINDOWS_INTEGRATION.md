# Windows OS Integration, Context Awareness & Compatibility (`WINDOWS_INTEGRATION.md`)

**Status:** Implemented across `src-tauri/src/desktop/mod.rs`, `src-tauri/src/lib.rs`, `services/agent-core/jarvis_core/desktop/controller.py`, and `server/commandRouter.ts`.

---

## 1. Win32 Global Input & Multi-Monitor Architecture

- **Coordinate Space:** Physical multi-monitor coordinates are enumerated via `EnumDisplayMonitors` + `GetMonitorInfoW` (`MonitorInfo`).
- **Virtual Desktop `SendInput`:** Normalized coordinates map per target monitor or span the entire Windows virtual desktop (`GetSystemMetrics(SM_XVIRTUALSCREEN / SM_YVIRTUALSCREEN / SM_CXVIRTUALSCREEN / SM_CYVIRTUALSCREEN)`) using `MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK` (`0..65535`) so pointer movement and clicks work seamlessly across secondary monitors and DPI scales.
- **Unicode & Shortcut Injection:**
  - `keyboard.hotkey` translates modifier and key names (`Win`, `Ctrl`, `Alt`, `Shift`, `Tab`, `Space`, `Grave`/`Backtick`, `Left`/`Right`/`Up`/`Down`, F-keys, alphanumeric VKs) into hardware `INPUT_KEYBOARD` keydown/keyup sequences.
  - `keyboard.type` dispatches UTF-16 code units via `KEYEVENTF_UNICODE` without requiring US-ASCII layout assumptions.
- **Virtual Desktops:** `DESKTOP_NEXT` / `DESKTOP_PREVIOUS` invoke `Win + Ctrl + Right` / `Win + Ctrl + Left`.

---

## 2. Active Foreground Window & UIA Context Service

Queried on demand via `desktop_get_active_context` (Tauri Rust), `desktop.active_context` (Python sidecar), and `GET /api/desktop/active-context` (Host API):

1. `GetForegroundWindow()` + `GetWindowTextW()` → `hwnd`, `title`.
2. `GetWindowThreadProcessId()` + `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid)` + `QueryFullProcessImageNameW()` → real executable `processName` (e.g., `chrome.exe`, `excel.exe`, `Code.exe`, `explorer.exe`).
3. **Elevation (UIPI) Detection:** If `OpenProcess` returns `ERROR_ACCESS_DENIED` (`5`), JARVIS flags `isElevated = true` so the user and router know an Administrator-level app is focused.
4. **Lock Screen Detection:** `OpenInputDesktop` + `GetUserObjectInformationW(UOI_NAME)` inspects the active input desktop (`Winlogon` / `Screen-saver` or `OpenInputDesktop == NULL`). When locked, `isLockScreen = true` and **all desktop input injection is disabled**.
5. **App Classification (`appCategory`):** Maps executable/title into `browser`, `spreadsheet`, `ide`, `file_explorer`, `terminal`, `desktop`, `lock_screen`, or `unknown`. **Zero continuous screenshots** are captured or uploaded.

---

## 3. Application Compatibility Matrix

| Application | Category | Contextual Voice / Gesture / Text Actions | Notes & Boundaries |
| :--- | :--- | :--- | :--- |
| **Google Chrome (`chrome.exe`)** | `browser` | `open a new tab` (`Ctrl+T`), `scroll`, `right_click`, `window_switch`, web search URL launch | Works across background tabs via global `SendInput` and Voice/Gesture HUD |
| **Microsoft Edge (`msedge.exe`)** | `browser` | `open a new tab` (`Ctrl+T`), `scroll`, `right_click`, `window_switch`, web search URL launch | Same browser contextual bindings as Chrome |
| **Microsoft Excel (`excel.exe`)** | `spreadsheet` | `select current column` (`Ctrl+Space`), scroll sheets, pinch click cells, drag selection | Contextual column shortcut blocked cleanly when focus leaves Excel |
| **VS Code (`code.exe`)** | `ide` | `open integrated terminal` (``Ctrl+` ``), scroll editor, pinch click, `Alt+Tab` switch | Native `VK_OEM_3` (`0xC0`) mapped for backtick chord |
| **File Explorer (`explorer.exe`)** | `file_explorer` | `open a new tab` (`Ctrl+T`), drag-and-drop files (pinch hold), right-click menu | Shell desktop (`Program Manager` / `Shell_TrayWnd`) categorized as `desktop` |
| **Windows Terminal / PowerShell / CMD** | `terminal` | `open a new tab` (`Ctrl+T`), window focus/maximize/minimize | Direct shell command execution always requires 10-step Terminal approval |
| **Windows Desktop / Virtual Desktops** | `desktop` | Air Mouse pointer, `Alt+Tab`, `Win+Ctrl+Left/Right`, `Show Desktop` (`Win+D`) | Preserves active calibration across desktop switches |

---

## 4. Windows UIPI & UAC Security Limitations

- **User Interface Privilege Isolation (UIPI):** Running JARVIS as a standard user is intentional least-privilege security. Windows blocks standard-integrity `SendInput` calls targeting elevated processes (e.g., Task Manager, elevated PowerShell, Registry Editor). JARVIS exposes `isElevated` in `ActiveWindowContext` so users understand why input cannot control an elevated window unless explicitly run elevated.
- **Secure Desktop (UAC Prompts):** Windows isolates UAC credential/consent prompts on the Winlogon Secure Desktop. JARVIS intentionally **stops** desktop input injection whenever `OpenInputDesktop` indicates a non-Default/locked desktop—the user must interact with UAC or the Lock Screen physically.
- **Linux Development Sandbox vs Windows Hardware:** Native Win32 `SendInput`, `OpenProcess`, `OpenInputDesktop`, and Rust Tauri compilation require a Windows 10/11 host with MSVC/Cargo; Linux CI runs sidecar simulation/API tests honestly without claiming physical Windows GUI execution.
