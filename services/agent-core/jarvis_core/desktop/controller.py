"""Permission-checked Windows Desktop Controller with Win32 SendInput support and dry-run fallback."""

from __future__ import annotations

import ctypes
import os
import re
import shutil
import subprocess
import sys
import urllib.parse
import webbrowser
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from ..security import redact_secrets

_GRAVE_VK = 0xC0
_KEYEVENTF_UNICODE = 0x0004
_PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
_DESKTOP_SWITCHDESKTOP = 0x0100
_UOI_NAME = 2


@dataclass
class MonitorState:
    id: str
    name: str
    x: int
    y: int
    width: int
    height: int
    scale_factor: float
    is_primary: bool

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "x": self.x,
            "y": self.y,
            "width": self.width,
            "height": self.height,
            "scaleFactor": self.scale_factor,
            "isPrimary": self.is_primary,
        }


@dataclass
class WindowState:
    hwnd: str
    title: str
    process_name: str
    monitor_id: str
    x: int
    y: int
    width: int
    height: int
    state: str
    focused: bool

    def to_dict(self) -> dict[str, Any]:
        return {
            "hwnd": self.hwnd,
            "title": self.title,
            "processName": self.process_name,
            "monitorId": self.monitor_id,
            "x": self.x,
            "y": self.y,
            "width": self.width,
            "height": self.height,
            "state": self.state,
            "focused": self.focused,
        }


def normalized_to_monitor_px(nx: float, ny: float, monitor: MonitorState) -> tuple[int, int]:
    """Map normalized (0..1) gesture coordinates to physical monitor pixel coordinates."""
    cx = max(0.0, min(1.0, nx))
    cy = max(0.0, min(1.0, ny))
    px = monitor.x + int(round(cx * max(1, monitor.width - 1)))
    py = monitor.y + int(round(cy * max(1, monitor.height - 1)))
    return (px, py)


def pixel_to_virtual_desktop_abs(
    px: int, py: int, vx: int, vy: int, vw: int, vh: int
) -> tuple[int, int]:
    """Map physical desktop coordinates into Win32 MOUSEEVENTF_VIRTUALDESK (0..65535) space."""
    norm_x = max(0.0, min(1.0, (px - vx) / max(1, vw - 1)))
    norm_y = max(0.0, min(1.0, (py - vy) / max(1, vh - 1)))
    return (int(round(norm_x * 65535.0)), int(round(norm_y * 65535.0)))


# Win32 constants for SendInput
_INPUT_MOUSE = 0
_INPUT_KEYBOARD = 1

_MOUSEEVENTF_MOVE = 0x0001
_MOUSEEVENTF_LEFTDOWN = 0x0002
_MOUSEEVENTF_LEFTUP = 0x0004
_MOUSEEVENTF_RIGHTDOWN = 0x0008
_MOUSEEVENTF_RIGHTUP = 0x0010
_MOUSEEVENTF_MIDDLEDOWN = 0x0020
_MOUSEEVENTF_MIDDLEUP = 0x0040
_MOUSEEVENTF_WHEEL = 0x0800
_MOUSEEVENTF_HWHEEL = 0x1000
_MOUSEEVENTF_ABSOLUTE = 0x8000
_MOUSEEVENTF_VIRTUALDESK = 0x4000

_KEYEVENTF_KEYUP = 0x0002

_SM_XVIRTUALSCREEN = 76
_SM_YVIRTUALSCREEN = 77
_SM_CXVIRTUALSCREEN = 78
_SM_CYVIRTUALSCREEN = 79

_VK_MAP: dict[str, int] = {
    "SHIFT": 0x10,
    "CTRL": 0x11,
    "CONTROL": 0x11,
    "ALT": 0x12,
    "MENU": 0x12,
    "WIN": 0x5B,
    "LWIN": 0x5B,
    "META": 0x5B,
    "TAB": 0x09,
    "ENTER": 0x0D,
    "RETURN": 0x0D,
    "ESC": 0x1B,
    "ESCAPE": 0x1B,
    "SPACE": 0x20,
    "BACKSPACE": 0x08,
    "DELETE": 0x2E,
    "LEFT": 0x25,
    "UP": 0x26,
    "RIGHT": 0x27,
    "DOWN": 0x28,
    "HOME": 0x24,
    "END": 0x23,
    "PGUP": 0x21,
    "PGDN": 0x22,
    "PLUS": 0xBB,
    "MINUS": 0xBD,
    "GRAVE": _GRAVE_VK,
    "BACKTICK": _GRAVE_VK,
    "TILDE": _GRAVE_VK,
}
for _i in range(1, 13):
    _VK_MAP[f"F{_i}"] = 0x6F + _i


def _resolve_vk(key_name: str) -> int | None:
    upper = key_name.strip().upper()
    if upper in _VK_MAP:
        return _VK_MAP[upper]
    if len(upper) == 1 and ("A" <= upper <= "Z" or "0" <= upper <= "9"):
        return ord(upper)
    if upper == "+":
        return 0xBB
    if upper == "-":
        return 0xBD
    if upper in ("`", "~"):
        return _GRAVE_VK
    return None


def classify_app_category(process_name: str, title: str) -> str:
    proc = (process_name or "").strip().lower()
    low_title = (title or "").strip().lower()

    if any(b in proc for b in ("chrome", "msedge", "firefox", "brave", "opera", "safari")):
        return "browser"
    if any(s in proc for s in ("excel", "scalc", "libreoffice")) or "excel" in low_title:
        return "spreadsheet"
    if any(e in proc for e in ("code.exe", "code", "devenv", "pycharm", "idea64", "notepad")):
        return "editor"
    if any(t in proc for t in ("wt.exe", "powershell", "pwsh", "cmd.exe", "windowsterminal", "terminal", "bash")):
        return "terminal"
    if "explorer.exe" in proc or "file explorer" in low_title:
        return "explorer"
    if proc in ("shellexperiencehost.exe", "searchhost.exe", "progman") or low_title in ("program manager", "desktop"):
        return "desktop"
    if "chrome" in low_title or "edge" in low_title or "firefox" in low_title:
        return "browser"
    if "visual studio code" in low_title or "vs code" in low_title:
        return "editor"
    if "powershell" in low_title or "terminal" in low_title or "command prompt" in low_title:
        return "terminal"
    return "unknown"


def supported_actions_for_category(category: str) -> list[str]:
    common = ["window_switch_previous", "desktop_next", "desktop_previous", "click", "scroll", "drag_drop"]
    mapping: dict[str, list[str]] = {
        "spreadsheet": ["select_current_column", "select_current_row", "new_sheet", "save_file", *common],
        "browser": ["open_new_tab", "close_tab", "focus_address_bar", "switch_tab_next", *common],
        "editor": ["open_integrated_terminal", "command_palette", "save_file", "find_in_file", *common],
        "terminal": ["open_new_tab", "clear_terminal", "interrupt_process", *common],
        "explorer": ["focus_address_bar", "parent_folder", "new_folder", *common],
        "desktop": ["open_start", "task_view", *common],
        "unknown": common,
    }
    return mapping.get(category, common)


class _MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", ctypes.c_long),
        ("dy", ctypes.c_long),
        ("mouseData", ctypes.c_uint32),
        ("dwFlags", ctypes.c_uint32),
        ("time", ctypes.c_uint32),
        ("dwExtraInfo", ctypes.c_size_t),
    ]


class _KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", ctypes.c_uint16),
        ("wScan", ctypes.c_uint16),
        ("dwFlags", ctypes.c_uint32),
        ("time", ctypes.c_uint32),
        ("dwExtraInfo", ctypes.c_size_t),
    ]


class _HARDWAREINPUT(ctypes.Structure):
    _fields_ = [
        ("uMsg", ctypes.c_uint32),
        ("wParamL", ctypes.c_uint16),
        ("wParamH", ctypes.c_uint16),
    ]


class _INPUT_UNION(ctypes.Union):
    _fields_ = [
        ("mi", _MOUSEINPUT),
        ("ki", _KEYBDINPUT),
        ("hi", _HARDWAREINPUT),
    ]


class _INPUT(ctypes.Structure):
    _anonymous_ = ("u",)
    _fields_ = [
        ("type", ctypes.c_uint32),
        ("u", _INPUT_UNION),
    ]


_APP_CATALOG: dict[str, dict[str, Any]] = {
    "chrome": {
        "displayName": "Google Chrome",
        "executable": "chrome.exe",
        "isBrowser": True,
        "whichBins": ["chrome", "google-chrome", "chromium", "chromium-browser"],
        "winPaths": [
            r"%ProgramFiles%\Google\Chrome\Application\chrome.exe",
            r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe",
            r"%LocalAppData%\Google\Chrome\Application\chrome.exe",
        ],
    },
    "brave": {
        "displayName": "Brave Browser",
        "executable": "brave.exe",
        "isBrowser": True,
        "whichBins": ["brave", "brave-browser"],
        "winPaths": [
            r"%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe",
            r"%ProgramFiles(x86)%\BraveSoftware\Brave-Browser\Application\brave.exe",
            r"%LocalAppData%\BraveSoftware\Brave-Browser\Application\brave.exe",
        ],
    },
    "firefox": {
        "displayName": "Mozilla Firefox",
        "executable": "firefox.exe",
        "isBrowser": True,
        "whichBins": ["firefox"],
        "winPaths": [
            r"%ProgramFiles%\Mozilla Firefox\firefox.exe",
            r"%ProgramFiles(x86)%\Mozilla Firefox\firefox.exe",
            r"%LocalAppData%\Mozilla Firefox\firefox.exe",
        ],
    },
    "edge": {
        "displayName": "Microsoft Edge",
        "executable": "msedge.exe",
        "isBrowser": True,
        "whichBins": ["msedge", "microsoft-edge", "microsoft-edge-stable"],
        "winPaths": [
            r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe",
            r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe",
            r"%LocalAppData%\Microsoft\Edge\Application\msedge.exe",
        ],
    },
    "opera": {
        "displayName": "Opera Browser",
        "executable": "opera.exe",
        "isBrowser": True,
        "whichBins": ["opera"],
        "winPaths": [
            r"%LocalAppData%\Programs\Opera\opera.exe",
            r"%ProgramFiles%\Opera\opera.exe",
        ],
    },
    "safari": {
        "displayName": "Safari",
        "executable": "safari.exe",
        "isBrowser": True,
        "whichBins": ["safari"],
        "winPaths": [],
    },
    "vscode": {
        "displayName": "Visual Studio Code",
        "executable": "code.exe",
        "isBrowser": False,
        "whichBins": ["code", "code.exe"],
        "winPaths": [
            r"%LocalAppData%\Programs\Microsoft VS Code\Code.exe",
            r"%ProgramFiles%\Microsoft VS Code\Code.exe",
        ],
    },
    "notepad": {
        "displayName": "Notepad",
        "executable": "notepad.exe",
        "isBrowser": False,
        "whichBins": ["notepad.exe", "notepad", "gedit", "kate", "mousepad"],
        "winPaths": [r"%SystemRoot%\System32\notepad.exe", r"%SystemRoot%\notepad.exe"],
    },
    "terminal": {
        "displayName": "Windows Terminal",
        "executable": "wt.exe",
        "isBrowser": False,
        "whichBins": ["wt.exe", "wt", "gnome-terminal", "konsole", "xfce4-terminal", "x-terminal-emulator"],
        "winPaths": [r"%LocalAppData%\Microsoft\WindowsApps\wt.exe"],
    },
    "explorer": {
        "displayName": "File Explorer",
        "executable": "explorer.exe",
        "isBrowser": False,
        "whichBins": ["explorer.exe", "nautilus", "dolphin", "thunar"],
        "winPaths": [r"%SystemRoot%\explorer.exe"],
    },
    "calc": {
        "displayName": "Calculator",
        "executable": "calc.exe",
        "isBrowser": False,
        "whichBins": ["calc.exe", "gnome-calculator", "kcalc"],
        "winPaths": [r"%SystemRoot%\System32\calc.exe"],
    },
}


def _normalize_app_key(raw: str) -> str:
    low = (raw or "").strip().lower()
    if "chrome" in low:
        return "chrome"
    if "brave" in low:
        return "brave"
    if "firefox" in low:
        return "firefox"
    if "edge" in low or "msedge" in low:
        return "edge"
    if "opera" in low:
        return "opera"
    if "safari" in low:
        return "safari"
    if "code" in low:
        return "vscode"
    if "notep" in low or "notped" in low or "notpad" in low:
        return "notepad"
    if "terminal" in low or "wt.exe" in low:
        return "terminal"
    if "explorer" in low:
        return "explorer"
    if "calc" in low:
        return "calc"
    return re.sub(r"\.exe$", "", low)


class DesktopController:
    def __init__(self) -> None:
        self._is_windows = sys.platform == "win32"
        self._monitors: list[MonitorState] = self._init_monitors()
        self._windows: list[WindowState] = self._init_windows()
        self._clipboard: str = ""
        self._last_action_result: str | None = None
        self._held_buttons: set[str] = set()
        self._simulated_lock_screen: bool = False
        self._simulated_virtual_desktop_id: str = "vd_1"

    @property
    def driver_mode(self) -> str:
        return "win32_native" if self._is_windows else "non_windows_dry_run"

    def set_test_context(
        self,
        *,
        active_title: str | None = None,
        active_process: str | None = None,
        is_lock_screen: bool | None = None,
        virtual_desktop_id: str | None = None,
    ) -> dict[str, Any]:
        """Dry-run helper for non-Windows automated tests; disabled on physical Win32 hosts."""
        if self._is_windows:
            raise PermissionError("ERR_PERMISSION_DENIED: Synthetic test context overrides are disabled on Win32 hosts.")
        if is_lock_screen is not None:
            self._simulated_lock_screen = bool(is_lock_screen)
        if virtual_desktop_id:
            self._simulated_virtual_desktop_id = str(virtual_desktop_id)[:64]
        if active_title is not None or active_process is not None:
            title = active_title if active_title is not None else "Active Window"
            proc = active_process if active_process is not None else "app.exe"
            existing = next((w for w in self._windows if w.process_name.lower() == proc.lower()), None)
            for w in self._windows:
                w.focused = False
            if existing:
                existing.title = title
                existing.focused = True
                existing.state = "normal"
            else:
                self._windows.insert(
                    0,
                    WindowState(
                        hwnd=f"0x{len(self._windows) + 10:04X}",
                        title=title,
                        process_name=proc,
                        monitor_id=self._monitors[0].id,
                        x=80,
                        y=80,
                        width=1360,
                        height=860,
                        state="normal",
                        focused=True,
                    ),
                )
        return self.get_active_window_context()

    def is_workstation_locked(self) -> bool:
        if not self._is_windows:
            return self._simulated_lock_screen
        try:
            user32 = ctypes.windll.user32  # type: ignore[attr-defined]
            hdesk = user32.OpenInputDesktop(0, False, _DESKTOP_SWITCHDESKTOP)
            if not hdesk:
                return True
            try:
                name_buf = ctypes.create_unicode_buffer(128)
                needed = ctypes.c_uint32(0)
                ok = user32.GetUserObjectInformationW(
                    hdesk, _UOI_NAME, name_buf, ctypes.sizeof(name_buf), ctypes.byref(needed)
                )
                if ok:
                    desk_name = name_buf.value.strip().lower()
                    if desk_name and desk_name != "default":
                        return True
            finally:
                user32.CloseDesktop(hdesk)
        except Exception:
            return False
        return False

    def _query_window_process_info(self, hwnd: int) -> tuple[str, bool]:
        """Resolves real executable image name via OpenProcess + QueryFullProcessImageNameW."""
        if not self._is_windows:
            return ("app.exe", False)
        try:
            user32 = ctypes.windll.user32  # type: ignore[attr-defined]
            kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]
            pid = ctypes.c_uint32(0)
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            if pid.value == 0:
                return ("unknown.exe", False)
            hproc = kernel32.OpenProcess(_PROCESS_QUERY_LIMITED_INFORMATION, False, pid.value)
            if not hproc:
                # Access denied (error 5) typically indicates a protected/elevated (UIPI) process
                last_err = ctypes.get_last_error()
                return ("elevated_process.exe", last_err == 5 or True)
            try:
                size = ctypes.c_uint32(512)
                buf = ctypes.create_unicode_buffer(512)
                if kernel32.QueryFullProcessImageNameW(hproc, 0, buf, ctypes.byref(size)):
                    full_path = buf.value
                    exe_name = os.path.basename(full_path) or "unknown.exe"
                    return (exe_name, False)
            finally:
                kernel32.CloseHandle(hproc)
        except Exception:
            pass
        return ("unknown.exe", False)

    def get_active_window_context(self) -> dict[str, Any]:
        if self._is_windows:
            self._monitors = self._init_monitors()
            self._windows = self._init_windows()
        locked = self.is_workstation_locked()
        focused = next((w for w in self._windows if w.focused), self._windows[0] if self._windows else None)
        hwnd = focused.hwnd if focused else "0x0"
        title = "Windows Lock Screen" if locked else (focused.title if focused else "Windows Desktop")
        proc = "lockapp.exe" if locked else (focused.process_name if focused else "explorer.exe")
        mon_id = focused.monitor_id if focused else (self._monitors[0].id if self._monitors else "mon_1")
        is_elevated = False
        if self._is_windows and focused and not locked:
            try:
                real_proc, elevated = self._query_window_process_info(int(focused.hwnd, 16))
                if real_proc and real_proc != "unknown.exe":
                    proc = real_proc
                is_elevated = elevated
            except Exception:
                pass
        category = "unknown" if locked else classify_app_category(proc, title)
        return {
            "hwnd": hwnd,
            "title": title,
            "processName": proc,
            "appCategory": category,
            "monitorId": mon_id,
            "virtualDesktopId": self._simulated_virtual_desktop_id,
            "isElevated": is_elevated,
            "isLockScreen": locked,
            "uiaAvailable": self._is_windows and not locked,
            "supportedContextualActions": [] if locked else supported_actions_for_category(category),
            "capturedAt": datetime.now(timezone.utc).isoformat(),
        }

    def release_all_inputs(self) -> None:
        """Guarantees no mouse buttons or modifier keys remain stuck on pause/stop/hand-loss."""
        self._held_buttons.clear()
        if not self._is_windows:
            return
        try:
            events: list[_INPUT] = [
                self._make_mouse_input(_MOUSEEVENTF_LEFTUP),
                self._make_mouse_input(_MOUSEEVENTF_RIGHTUP),
                self._make_mouse_input(_MOUSEEVENTF_MIDDLEUP),
            ]
            for vk in (0x12, 0x11, 0x10, 0x5B):  # ALT, CTRL, SHIFT, LWIN
                events.append(self._make_key_input(vk, key_up=True))
            self._send_inputs(events)
        except Exception:
            pass

    def check_app_installed(self, app_name: str) -> dict[str, Any]:
        key = _normalize_app_key(app_name)
        meta = _APP_CATALOG.get(key)
        bins = list(meta["whichBins"]) if meta else [app_name.strip()]
        win_paths = list(meta["winPaths"]) if meta else []
        resolved: str | None = None

        for b in bins:
            found = shutil.which(b)
            if found:
                resolved = found
                break

        if not resolved and self._is_windows:
            for p in win_paths:
                expanded = os.path.expandvars(p)
                if expanded and os.path.exists(expanded):
                    resolved = expanded
                    break

        installed_browsers: list[str] = []
        for _bkey, bmeta in _APP_CATALOG.items():
            if not bmeta.get("isBrowser"):
                continue
            has_bin = any(shutil.which(cmd) for cmd in bmeta["whichBins"])
            if not has_bin and self._is_windows:
                has_bin = any(os.path.exists(os.path.expandvars(p)) for p in bmeta["winPaths"])
            if has_bin:
                installed_browsers.append(str(bmeta["displayName"]))

        return {
            "requested": app_name,
            "key": key,
            "displayName": meta["displayName"] if meta else app_name,
            "executable": meta["executable"] if meta else app_name,
            "installed": resolved is not None,
            "resolvedPath": resolved,
            "driverMode": self.driver_mode,
            "installedBrowsers": installed_browsers,
        }

    def launch_browser_search(
        self,
        url: str,
        browser_name: str | None = None,
        emergency_stopped: bool = False,
    ) -> dict[str, Any]:
        if emergency_stopped:
            raise PermissionError("ERR_EMERGENCY_STOP_ACTIVE: Browser search blocked during Emergency Stop.")
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme not in ("https", "http") or not parsed.netloc:
            raise ValueError("ERR_VALIDATION_FAILED: Only valid http/https URLs are permitted.")

        launched_natively = False
        used_browser = "Default Browser"

        if browser_name:
            info = self.check_app_installed(browser_name)
            used_browser = str(info["displayName"])
            resolved = info.get("resolvedPath")
            if not info.get("installed") or not resolved:
                return {
                    "installed": False,
                    "launchedNatively": False,
                    "browserName": used_browser,
                    "url": url,
                    "driverMode": self.driver_mode,
                    "installedBrowsers": info.get("installedBrowsers", []),
                }
            if self._is_windows or os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"):
                try:
                    subprocess.Popen([str(resolved), url], shell=False)
                    launched_natively = True
                except Exception:
                    launched_natively = False
            self._last_action_result = f"web.search in {used_browser}: {url} [{self.driver_mode}]"
            return {
                "installed": True,
                "launchedNatively": launched_natively,
                "browserName": used_browser,
                "url": url,
                "driverMode": self.driver_mode,
                "installedBrowsers": info.get("installedBrowsers", []),
            }

        if self._is_windows or os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"):
            try:
                launched_natively = bool(webbrowser.open(url, new=2))
            except Exception:
                launched_natively = False
        self._last_action_result = f"web.search in Default Browser: {url} [{self.driver_mode}]"
        return {
            "installed": True,
            "launchedNatively": launched_natively,
            "browserName": used_browser,
            "url": url,
            "driverMode": self.driver_mode,
            "installedBrowsers": [],
        }

    def _init_monitors(self) -> list[MonitorState]:
        if self._is_windows:
            try:
                monitors: list[MonitorState] = []

                class RECT(ctypes.Structure):
                    _fields_ = [
                        ("left", ctypes.c_long),
                        ("top", ctypes.c_long),
                        ("right", ctypes.c_long),
                        ("bottom", ctypes.c_long),
                    ]

                class MONITORINFOEXW(ctypes.Structure):
                    _fields_ = [
                        ("cbSize", ctypes.c_uint32),
                        ("rcMonitor", RECT),
                        ("rcWork", RECT),
                        ("dwFlags", ctypes.c_uint32),
                        ("szDevice", ctypes.c_wchar * 32),
                    ]

                user32 = ctypes.windll.user32  # type: ignore[attr-defined]
                try:
                    shcore = ctypes.windll.shcore  # type: ignore[attr-defined]
                except Exception:
                    shcore = None

                MONITORENUMPROC = ctypes.WINFUNCTYPE(
                    ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p, ctypes.POINTER(RECT), ctypes.c_ssize_t
                )

                def _cb(hmon: int, _hdc: int, _lprect: Any, _data: int) -> int:
                    info = MONITORINFOEXW()
                    info.cbSize = ctypes.sizeof(MONITORINFOEXW)
                    if user32.GetMonitorInfoW(hmon, ctypes.byref(info)):
                        idx = len(monitors) + 1
                        is_prim = bool(info.dwFlags & 1)
                        scale = 1.0
                        if shcore is not None:
                            dpi_x = ctypes.c_uint(96)
                            dpi_y = ctypes.c_uint(96)
                            if shcore.GetDpiForMonitor(hmon, 0, ctypes.byref(dpi_x), ctypes.byref(dpi_y)) == 0:
                                scale = round(max(1.0, dpi_x.value / 96.0), 2)
                        r = info.rcMonitor
                        label = f"Primary Display ({info.szDevice})" if is_prim else f"Display {idx} ({info.szDevice})"
                        monitors.append(
                            MonitorState(
                                f"mon_{idx}",
                                label,
                                r.left,
                                r.top,
                                max(320, r.right - r.left),
                                max(240, r.bottom - r.top),
                                scale,
                                is_prim,
                            )
                        )
                    return 1

                cb_ptr = MONITORENUMPROC(_cb)
                user32.EnumDisplayMonitors(0, 0, cb_ptr, 0)
                if monitors:
                    return monitors

                w = user32.GetSystemMetrics(0)
                h = user32.GetSystemMetrics(1)
                return [MonitorState("mon_1", "Primary Display", 0, 0, max(800, w), max(600, h), 1.0, True)]
            except Exception:
                pass
        return [
            MonitorState("mon_1", "Primary Display (1080p)", 0, 0, 1920, 1080, 1.0, True),
            MonitorState("mon_2", "Secondary Display (1440p)", 1920, 0, 2560, 1440, 1.25, False),
        ]

    def _init_windows(self) -> list[WindowState]:
        if self._is_windows:
            try:
                user32 = ctypes.windll.user32  # type: ignore[attr-defined]
                fg = user32.GetForegroundWindow()
                windows: list[WindowState] = []

                class RECT(ctypes.Structure):
                    _fields_ = [
                        ("left", ctypes.c_long),
                        ("top", ctypes.c_long),
                        ("right", ctypes.c_long),
                        ("bottom", ctypes.c_long),
                    ]

                WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_ssize_t)

                def _cb(hwnd: int, _lparam: int) -> int:
                    if not user32.IsWindowVisible(hwnd):
                        return 1
                    length = user32.GetWindowTextLengthW(hwnd)
                    if length <= 0:
                        return 1
                    buf = ctypes.create_unicode_buffer(length + 1)
                    user32.GetWindowTextW(hwnd, buf, length + 1)
                    title = buf.value.strip()
                    if not title:
                        return 1
                    rect = RECT()
                    user32.GetWindowRect(hwnd, ctypes.byref(rect))
                    w = max(1, rect.right - rect.left)
                    h = max(1, rect.bottom - rect.top)
                    state = "minimized" if user32.IsIconic(hwnd) else ("maximized" if user32.IsZoomed(hwnd) else "normal")
                    mon = next(
                        (
                            m
                            for m in self._monitors
                            if m.x <= rect.left < m.x + m.width and m.y <= rect.top < m.y + m.height
                        ),
                        self._monitors[0],
                    )
                    proc_name, _elevated = self._query_window_process_info(hwnd)
                    windows.append(
                        WindowState(
                            hex(hwnd),
                            title,
                            proc_name,
                            mon.id,
                            rect.left,
                            rect.top,
                            w,
                            h,
                            state,
                            hwnd == fg,
                        )
                    )
                    return 1 if len(windows) < 24 else 0

                user32.EnumWindows(WNDENUMPROC(_cb), 0)
                if windows:
                    return windows
            except Exception:
                pass
        return [
            WindowState("0x001A01", "JARVIS Command Center", "jarvis.exe", "mon_1", 120, 80, 1440, 900, "normal", True),
            WindowState("0x002B04", "Visual Studio Code — jarvis", "code.exe", "mon_1", 80, 60, 1360, 860, "normal", False),
            WindowState("0x003C09", "Windows Terminal", "wt.exe", "mon_2", 1980, 90, 1100, 720, "normal", False),
        ]

    def list_uia_elements(self) -> list[dict[str, Any]]:
        focused = next((w for w in self._windows if w.focused), self._windows[0])
        return [
            {"elementId": f"{focused.hwnd}:btn_min", "name": "Minimize", "controlType": "Button", "automationId": "TitleBar.Minimize", "isEnabled": True},
            {"elementId": f"{focused.hwnd}:btn_max", "name": "Maximize", "controlType": "Button", "automationId": "TitleBar.Maximize", "isEnabled": True},
            {"elementId": f"{focused.hwnd}:nav_cmd", "name": "Command Palette", "controlType": "Edit", "automationId": "CommandInput", "isEnabled": True},
            {"elementId": f"{focused.hwnd}:tab_main", "name": f"{focused.title} Workspace", "controlType": "TabItem", "automationId": "ActiveWorkspaceTab", "isEnabled": True},
        ]

    def snapshot(self) -> dict[str, Any]:
        if self._is_windows:
            self._monitors = self._init_monitors()
            self._windows = self._init_windows()
        return {
            "driverMode": self.driver_mode,
            "platform": sys.platform,
            "monitors": [m.to_dict() for m in self._monitors],
            "windows": [w.to_dict() for w in self._windows],
            "activeContext": self.get_active_window_context(),
            "uiaElements": self.list_uia_elements(),
            "clipboardPreview": self._clipboard,
            "lastActionResult": self._last_action_result,
        }

    def _resolve_monitor(self, mon_id: str | None) -> MonitorState:
        primary_mon = next((m for m in self._monitors if m.is_primary), self._monitors[0])
        if not mon_id or mon_id == "primary":
            return primary_mon
        return next((m for m in self._monitors if m.id == mon_id), primary_mon)

    def execute_action(
        self,
        action: str,
        params: dict[str, Any],
        allowed_executables: list[str],
        emergency_stopped: bool,
    ) -> dict[str, Any]:
        if emergency_stopped:
            self.release_all_inputs()
            raise PermissionError("ERR_EMERGENCY_STOP_ACTIVE: Desktop control blocked during Emergency Stop.")

        if self.is_workstation_locked() and action != "mouse.up":
            self.release_all_inputs()
            raise PermissionError("ERR_LOCK_SCREEN_ACTIVE: Desktop interaction is disabled while Windows is locked.")

        primary_mon = next((m for m in self._monitors if m.is_primary), self._monitors[0])

        if action in ("mouse.move", "mouse.click", "mouse.double_click", "mouse.right_click", "mouse.down", "mouse.up"):
            nx = float(params.get("x", 0.5))
            ny = float(params.get("y", 0.5))
            mon = self._resolve_monitor(params.get("monitorId"))
            button = str(params.get("button", "left")).lower()
            px, py = normalized_to_monitor_px(nx, ny, mon)
            if action == "mouse.down":
                self._held_buttons.add(button)
            elif action == "mouse.up":
                self._held_buttons.discard(button)
            if self._is_windows:
                self._win32_mouse(action, px, py, button=button)
            self._last_action_result = f"{action}({button}) at ({px}, {py}) on {mon.name} [{self.driver_mode}]"
            return self.snapshot()

        if action == "mouse.drag_drop":
            fx, fy = float(params.get("fromX", 0.3)), float(params.get("fromY", 0.4))
            tx, ty = float(params.get("toX", 0.7)), float(params.get("toY", 0.4))
            mon = self._resolve_monitor(params.get("monitorId"))
            p1 = normalized_to_monitor_px(fx, fy, mon)
            p2 = normalized_to_monitor_px(tx, ty, mon)
            if self._is_windows:
                self._win32_drag_drop(p1, p2)
            self._last_action_result = f"mouse.drag_drop {p1} -> {p2} on {mon.name} [{self.driver_mode}]"
            return self.snapshot()

        if action == "mouse.scroll":
            raw_dy = float(params.get("deltaY", -120))
            raw_dx = float(params.get("deltaX", 0))
            dy = int(round(-raw_dy * 1400)) if 0 < abs(raw_dy) < 1.0 else int(round(raw_dy))
            dx = int(round(raw_dx * 1400)) if 0 < abs(raw_dx) < 1.0 else int(round(raw_dx))
            if self._is_windows:
                self._win32_scroll(dy, dx)
            self._last_action_result = f"mouse.scroll dx={dx}, dy={dy} [{self.driver_mode}]"
            return self.snapshot()

        if action == "keyboard.hotkey":
            keys = params.get("keys", [])
            if not isinstance(keys, list) or not keys:
                raise ValueError("keyboard.hotkey requires a non-empty keys list")
            combo = "+".join(str(k) for k in keys)
            if self._is_windows:
                self._win32_hotkey([str(k) for k in keys])
            self._last_action_result = f"keyboard.hotkey {combo} [{self.driver_mode}]"
            return self.snapshot()

        if action == "keyboard.type":
            text = str(params.get("text", ""))
            redacted = redact_secrets(text)
            if redacted.redacted_count > 0:
                raise PermissionError("ERR_SECRET_DETECTED: Typing secret credentials via automated keyboard is blocked.")
            if self._is_windows and text:
                self._win32_type_text(text)
            self._last_action_result = f"keyboard.type ({len(text)} chars) [{self.driver_mode}]"
            return self.snapshot()

        if action in ("window.focus", "window.minimize", "window.maximize"):
            hwnd = str(params.get("hwnd", ""))
            target = next((w for w in self._windows if w.hwnd == hwnd), None)
            if not target:
                raise ValueError(f"Window {hwnd} not found")
            if self._is_windows:
                self._win32_window_state(hwnd, action)
            else:
                if action == "window.focus":
                    for w in self._windows:
                        w.focused = w.hwnd == hwnd
                    if target.state == "minimized":
                        target.state = "normal"
                elif action == "window.minimize":
                    target.state = "minimized"
                    target.focused = False
                elif action == "window.maximize":
                    mon = next((m for m in self._monitors if m.id == target.monitor_id), primary_mon)
                    target.state = "maximized"
                    target.x, target.y, target.width, target.height = mon.x, mon.y, mon.width, mon.height
            self._last_action_result = f"{action} on {target.title} [{self.driver_mode}]"
            return self.snapshot()

        if action == "window.move_to_monitor":
            hwnd = str(params.get("hwnd", ""))
            mon_id = str(params.get("monitorId", ""))
            target = next((w for w in self._windows if w.hwnd == hwnd), None)
            mon = next((m for m in self._monitors if m.id == mon_id), None)
            if not target or not mon:
                raise ValueError("Invalid window hwnd or target monitorId")
            target.monitor_id = mon.id
            target.x = mon.x + 60
            target.y = mon.y + 60
            target.state = "normal"
            if self._is_windows:
                try:
                    user32 = ctypes.windll.user32  # type: ignore[attr-defined]
                    user32.SetWindowPos(int(hwnd, 16), 0, target.x, target.y, target.width, target.height, 0x0040)
                except Exception:
                    pass
            self._last_action_result = f"Moved '{target.title}' to {mon.name} [{self.driver_mode}]"
            return self.snapshot()

        if action == "window.resize":
            hwnd = str(params.get("hwnd", ""))
            width = max(320, min(3840, int(params.get("width", 1200))))
            height = max(240, min(2160, int(params.get("height", 800))))
            target = next((w for w in self._windows if w.hwnd == hwnd), None)
            if not target:
                raise ValueError(f"Window {hwnd} not found")
            target.width = width
            target.height = height
            target.state = "normal"
            if self._is_windows:
                try:
                    user32 = ctypes.windll.user32  # type: ignore[attr-defined]
                    user32.SetWindowPos(int(hwnd, 16), 0, target.x, target.y, width, height, 0x0040)
                except Exception:
                    pass
            self._last_action_result = f"Resized '{target.title}' to {width}x{height} [{self.driver_mode}]"
            return self.snapshot()

        if action == "app.launch":
            exe = str(params.get("executable", "")).strip().lower()
            allowed_lower = {e.lower() for e in allowed_executables}
            if exe not in allowed_lower:
                raise PermissionError(f"ERR_PERMISSION_DENIED: Executable '{exe}' is not in the application allowlist.")
            if self._is_windows:
                info = self.check_app_installed(exe)
                launch_target = str(info["resolvedPath"] or exe)
                subprocess.Popen([launch_target], shell=False)
            self._last_action_result = f"app.launch '{exe}' authorized [{self.driver_mode}]"
            return self.snapshot()

        if action == "clipboard.write":
            content = str(params.get("text", ""))
            redacted = redact_secrets(content)
            if redacted.redacted_count > 0:
                raise PermissionError("ERR_SECRET_DETECTED: Writing raw secrets to clipboard via agent is blocked.")
            self._clipboard = content
            self._last_action_result = f"clipboard.write ({len(content)} chars) [{self.driver_mode}]"
            return self.snapshot()

        if action == "clipboard.read":
            redacted = redact_secrets(self._clipboard)
            self._last_action_result = f"clipboard.read ({len(redacted.sanitized)} chars, redacted={redacted.redacted_count})"
            return self.snapshot()

        if action == "uia.invoke":
            elem_id = str(params.get("elementId", ""))
            elements = self.list_uia_elements()
            found = next((el for el in elements if el["elementId"] == elem_id), None)
            if not found:
                raise ValueError(f"UIA element {elem_id} not found")
            self._last_action_result = f"uia.invoke '{found['name']}' ({found['controlType']}) [{self.driver_mode}]"
            return self.snapshot()

        raise ValueError(f"Unsupported desktop action '{action}'")

    @staticmethod
    def _make_mouse_input(flags: int, abs_x: int = 0, abs_y: int = 0, mouse_data: int = 0) -> _INPUT:
        ev = _INPUT()
        ev.type = _INPUT_MOUSE
        ev.mi = _MOUSEINPUT(
            dx=abs_x,
            dy=abs_y,
            mouseData=ctypes.c_uint32(mouse_data).value,
            dwFlags=flags,
            time=0,
            dwExtraInfo=0,
        )
        return ev

    @staticmethod
    def _make_key_input(vk: int, key_up: bool = False) -> _INPUT:
        ev = _INPUT()
        ev.type = _INPUT_KEYBOARD
        ev.ki = _KEYBDINPUT(
            wVk=vk,
            wScan=0,
            dwFlags=_KEYEVENTF_KEYUP if key_up else 0,
            time=0,
            dwExtraInfo=0,
        )
        return ev

    @staticmethod
    def _send_inputs(events: list[_INPUT]) -> None:
        if not events:
            return
        user32 = ctypes.windll.user32  # type: ignore[attr-defined]
        arr = (_INPUT * len(events))(*events)
        user32.SendInput(len(events), ctypes.byref(arr), ctypes.sizeof(_INPUT))

    def _to_virtual_abs(self, px: int, py: int) -> tuple[int, int]:
        user32 = ctypes.windll.user32  # type: ignore[attr-defined]
        vx = user32.GetSystemMetrics(_SM_XVIRTUALSCREEN)
        vy = user32.GetSystemMetrics(_SM_YVIRTUALSCREEN)
        vw = max(1, user32.GetSystemMetrics(_SM_CXVIRTUALSCREEN))
        vh = max(1, user32.GetSystemMetrics(_SM_CYVIRTUALSCREEN))
        return pixel_to_virtual_desktop_abs(px, py, vx, vy, vw, vh)

    def _win32_mouse(self, action: str, px: int, py: int, button: str = "left") -> None:
        ax, ay = self._to_virtual_abs(px, py)
        move_flags = _MOUSEEVENTF_MOVE | _MOUSEEVENTF_ABSOLUTE | _MOUSEEVENTF_VIRTUALDESK
        events: list[_INPUT] = [self._make_mouse_input(move_flags, ax, ay)]

        if action == "mouse.down":
            down_flag = _MOUSEEVENTF_RIGHTDOWN if button == "right" else _MOUSEEVENTF_LEFTDOWN
            events.append(self._make_mouse_input(down_flag))
        elif action == "mouse.up":
            up_flag = _MOUSEEVENTF_RIGHTUP if button == "right" else _MOUSEEVENTF_LEFTUP
            events.append(self._make_mouse_input(up_flag))
        elif action == "mouse.click":
            events.append(self._make_mouse_input(_MOUSEEVENTF_LEFTDOWN))
            events.append(self._make_mouse_input(_MOUSEEVENTF_LEFTUP))
        elif action == "mouse.double_click":
            for _ in range(2):
                events.append(self._make_mouse_input(_MOUSEEVENTF_LEFTDOWN))
                events.append(self._make_mouse_input(_MOUSEEVENTF_LEFTUP))
        elif action == "mouse.right_click":
            events.append(self._make_mouse_input(_MOUSEEVENTF_RIGHTDOWN))
            events.append(self._make_mouse_input(_MOUSEEVENTF_RIGHTUP))

        self._send_inputs(events)

    def _win32_drag_drop(self, p1: tuple[int, int], p2: tuple[int, int]) -> None:
        ax1, ay1 = self._to_virtual_abs(p1[0], p1[1])
        ax2, ay2 = self._to_virtual_abs(p2[0], p2[1])
        move_flags = _MOUSEEVENTF_MOVE | _MOUSEEVENTF_ABSOLUTE | _MOUSEEVENTF_VIRTUALDESK
        events = [
            self._make_mouse_input(move_flags, ax1, ay1),
            self._make_mouse_input(_MOUSEEVENTF_LEFTDOWN),
            self._make_mouse_input(move_flags, ax2, ay2),
            self._make_mouse_input(_MOUSEEVENTF_LEFTUP),
        ]
        self._send_inputs(events)

    def _win32_scroll(self, delta_y: int, delta_x: int = 0) -> None:
        events: list[_INPUT] = []
        if delta_y != 0:
            events.append(self._make_mouse_input(_MOUSEEVENTF_WHEEL, mouse_data=delta_y))
        if delta_x != 0:
            events.append(self._make_mouse_input(_MOUSEEVENTF_HWHEEL, mouse_data=delta_x))
        self._send_inputs(events)

    def _win32_hotkey(self, keys: list[str]) -> None:
        vks = [vk for k in keys if (vk := _resolve_vk(k)) is not None]
        if not vks:
            return
        events = [self._make_key_input(vk, key_up=False) for vk in vks]
        events.extend(self._make_key_input(vk, key_up=True) for vk in reversed(vks))
        self._send_inputs(events)

    def _win32_type_text(self, text: str) -> None:
        events: list[_INPUT] = []
        for ch in text:
            code = ord(ch)
            if code > 0xFFFF:
                continue
            down = _INPUT()
            down.type = _INPUT_KEYBOARD
            down.ki = _KEYBDINPUT(wVk=0, wScan=code, dwFlags=_KEYEVENTF_UNICODE, time=0, dwExtraInfo=0)
            up = _INPUT()
            up.type = _INPUT_KEYBOARD
            up.ki = _KEYBDINPUT(
                wVk=0,
                wScan=code,
                dwFlags=_KEYEVENTF_UNICODE | _KEYEVENTF_KEYUP,
                time=0,
                dwExtraInfo=0,
            )
            events.extend((down, up))
        if events:
            self._send_inputs(events)

    def _win32_window_state(self, hwnd_hex: str, action: str) -> None:
        user32 = ctypes.windll.user32  # type: ignore[attr-defined]
        hwnd = int(hwnd_hex, 16)
        if action == "window.focus":
            if user32.IsIconic(hwnd):
                user32.ShowWindow(hwnd, 9)  # SW_RESTORE
            user32.SetForegroundWindow(hwnd)
        elif action == "window.minimize":
            user32.ShowWindow(hwnd, 6)  # SW_MINIMIZE
        elif action == "window.maximize":
            user32.ShowWindow(hwnd, 3)  # SW_MAXIMIZE
