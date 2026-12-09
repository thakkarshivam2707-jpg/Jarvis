"""Permission-checked Windows Desktop Controller with Win32 native support and dry-run fallback."""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import urllib.parse
import webbrowser
from dataclasses import dataclass, field
from typing import Any

from ..security import redact_secrets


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
    px = monitor.x + int(round(cx * (monitor.width - 1)))
    py = monitor.y + int(round(cy * (monitor.height - 1)))
    return (px, py)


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

    @property
    def driver_mode(self) -> str:
        return "win32_native" if self._is_windows else "non_windows_dry_run"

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
        for bkey, bmeta in _APP_CATALOG.items():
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
                import ctypes
                user32 = ctypes.windll.user32  # type: ignore[attr-defined]
                w = user32.GetSystemMetrics(0)
                h = user32.GetSystemMetrics(1)
                return [
                    MonitorState("mon_1", "Primary Display", 0, 0, max(800, w), max(600, h), 1.0, True)
                ]
            except Exception:
                pass
        return [
            MonitorState("mon_1", "Primary Display (1080p)", 0, 0, 1920, 1080, 1.0, True),
            MonitorState("mon_2", "Secondary Display (1440p)", 1920, 0, 2560, 1440, 1.25, False),
        ]

    def _init_windows(self) -> list[WindowState]:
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
        return {
            "driverMode": self.driver_mode,
            "platform": sys.platform,
            "monitors": [m.to_dict() for m in self._monitors],
            "windows": [w.to_dict() for w in self._windows],
            "uiaElements": self.list_uia_elements(),
            "clipboardPreview": self._clipboard,
            "lastActionResult": self._last_action_result,
        }

    def execute_action(
        self,
        action: str,
        params: dict[str, Any],
        allowed_executables: list[str],
        emergency_stopped: bool,
    ) -> dict[str, Any]:
        if emergency_stopped:
            raise PermissionError("ERR_EMERGENCY_STOP_ACTIVE: Desktop control blocked during Emergency Stop.")

        primary_mon = next((m for m in self._monitors if m.is_primary), self._monitors[0])

        if action in ("mouse.move", "mouse.click", "mouse.double_click", "mouse.right_click"):
            nx = float(params.get("x", 0.5))
            ny = float(params.get("y", 0.5))
            mon_id = str(params.get("monitorId", primary_mon.id))
            mon = next((m for m in self._monitors if m.id == mon_id), primary_mon)
            px, py = normalized_to_monitor_px(nx, ny, mon)
            if self._is_windows:
                self._win32_mouse(action, px, py)
            self._last_action_result = f"{action} at ({px}, {py}) on {mon.name} [{self.driver_mode}]"
            return self.snapshot()

        if action == "mouse.drag_drop":
            fx, fy = float(params.get("fromX", 0.3)), float(params.get("fromY", 0.4))
            tx, ty = float(params.get("toX", 0.7)), float(params.get("toY", 0.4))
            p1 = normalized_to_monitor_px(fx, fy, primary_mon)
            p2 = normalized_to_monitor_px(tx, ty, primary_mon)
            if self._is_windows:
                self._win32_drag_drop(p1, p2)
            self._last_action_result = f"mouse.drag_drop {p1} -> {p2} [{self.driver_mode}]"
            return self.snapshot()

        if action == "mouse.scroll":
            raw_dy = float(params.get("deltaY", -120))
            raw_dx = float(params.get("deltaX", 0))
            dy = int(round(-raw_dy * 1400)) if 0 < abs(raw_dy) < 1.0 else int(round(raw_dy))
            dx = int(round(raw_dx * 1400)) if 0 < abs(raw_dx) < 1.0 else int(round(raw_dx))
            if self._is_windows:
                self._win32_scroll(dy)
            self._last_action_result = f"mouse.scroll dx={dx}, dy={dy} [{self.driver_mode}]"
            return self.snapshot()

        if action == "keyboard.hotkey":
            keys = params.get("keys", [])
            if not isinstance(keys, list) or not keys:
                raise ValueError("keyboard.hotkey requires a non-empty keys list")
            combo = "+".join(str(k) for k in keys)
            self._last_action_result = f"keyboard.hotkey {combo} [{self.driver_mode}]"
            return self.snapshot()

        if action == "keyboard.type":
            text = str(params.get("text", ""))
            redacted = redact_secrets(text)
            if redacted.redacted_count > 0:
                raise PermissionError("ERR_SECRET_DETECTED: Typing secret credentials via automated keyboard is blocked.")
            self._last_action_result = f"keyboard.type ({len(text)} chars) [{self.driver_mode}]"
            return self.snapshot()

        if action in ("window.focus", "window.minimize", "window.maximize"):
            hwnd = str(params.get("hwnd", ""))
            target = next((w for w in self._windows if w.hwnd == hwnd), None)
            if not target:
                raise ValueError(f"Window {hwnd} not found")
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

    def _win32_mouse(self, action: str, px: int, py: int) -> None:
        import ctypes
        user32 = ctypes.windll.user32  # type: ignore[attr-defined]
        user32.SetCursorPos(px, py)
        if action == "mouse.click":
            user32.mouse_event(0x0002, 0, 0, 0, 0)
            user32.mouse_event(0x0004, 0, 0, 0, 0)
        elif action == "mouse.double_click":
            for _ in range(2):
                user32.mouse_event(0x0002, 0, 0, 0, 0)
                user32.mouse_event(0x0004, 0, 0, 0, 0)
        elif action == "mouse.right_click":
            user32.mouse_event(0x0008, 0, 0, 0, 0)
            user32.mouse_event(0x0010, 0, 0, 0, 0)

    def _win32_drag_drop(self, p1: tuple[int, int], p2: tuple[int, int]) -> None:
        import ctypes
        user32 = ctypes.windll.user32  # type: ignore[attr-defined]
        user32.SetCursorPos(p1[0], p1[1])
        user32.mouse_event(0x0002, 0, 0, 0, 0)
        user32.SetCursorPos(p2[0], p2[1])
        user32.mouse_event(0x0004, 0, 0, 0, 0)

    def _win32_scroll(self, delta_y: int) -> None:
        import ctypes
        user32 = ctypes.windll.user32  # type: ignore[attr-defined]
        user32.mouse_event(0x0800, 0, 0, delta_y, 0)
