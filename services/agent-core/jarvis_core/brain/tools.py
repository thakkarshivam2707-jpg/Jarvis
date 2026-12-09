"""Typed Tool Registry for JARVIS Phase 6 AI Brain orchestration."""

from __future__ import annotations

from typing import Any

TOOL_REGISTRY: list[dict[str, Any]] = [
    {
        "name": "system.status",
        "description": "Read current JARVIS host status, sidecar health, and safety gates.",
        "scope": "system.status.read",
        "riskTier": 0,
        "defaultDecision": "ALLOW",
        "availableInPhase": 1,
        "parameters": {},
    },
    {
        "name": "desktop.inspect_windows",
        "description": "List open desktop windows, active monitor layout, and UI Automation elements.",
        "scope": "desktop.window.inspect",
        "riskTier": 0,
        "defaultDecision": "ALLOW",
        "availableInPhase": 4,
        "parameters": {},
    },
    {
        "name": "desktop.focus_window",
        "description": "Bring a specific desktop window handle (hwnd) into foreground focus.",
        "scope": "desktop.control",
        "riskTier": 1,
        "defaultDecision": "ALLOW",
        "availableInPhase": 4,
        "parameters": {"hwnd": "Target window handle (e.g. 0x002B04)"},
    },
    {
        "name": "desktop.minimize_window",
        "description": "Minimize a desktop window handle (hwnd).",
        "scope": "desktop.control",
        "riskTier": 1,
        "defaultDecision": "ALLOW",
        "availableInPhase": 4,
        "parameters": {"hwnd": "Target window handle (e.g. 0x002B04)"},
    },
    {
        "name": "desktop.maximize_window",
        "description": "Maximize a desktop window handle (hwnd) on its current monitor.",
        "scope": "desktop.control",
        "riskTier": 1,
        "defaultDecision": "ALLOW",
        "availableInPhase": 4,
        "parameters": {"hwnd": "Target window handle (e.g. 0x002B04)"},
    },
    {
        "name": "desktop.move_window_monitor",
        "description": "Move a window handle (hwnd) to another monitor (e.g. mon_1, mon_2).",
        "scope": "desktop.control",
        "riskTier": 1,
        "defaultDecision": "ALLOW",
        "availableInPhase": 4,
        "parameters": {
            "hwnd": "Target window handle (e.g. 0x002B04)",
            "monitorId": "Target monitor ID (e.g. mon_2)",
        },
    },
    {
        "name": "desktop.launch_app",
        "description": "Launch an allowlisted Windows application executable.",
        "scope": "desktop.app.launch",
        "riskTier": 2,
        "defaultDecision": "ALLOW",
        "availableInPhase": 4,
        "parameters": {"executable": "Allowlisted executable name (e.g. notepad.exe)"},
    },
    {
        "name": "desktop.type_text",
        "description": "Type text into the focused window (requires approval and DLP secret scan).",
        "scope": "desktop.keyboard.type",
        "riskTier": 2,
        "defaultDecision": "ASK",
        "availableInPhase": 4,
        "parameters": {"text": "Plain text to type into the active window"},
    },
    {
        "name": "desktop.clipboard_read",
        "description": "Read desktop clipboard text with automatic secret redaction (requires approval).",
        "scope": "desktop.clipboard.read",
        "riskTier": 2,
        "defaultDecision": "ASK",
        "availableInPhase": 4,
        "parameters": {},
    },
    {
        "name": "desktop.clipboard_write",
        "description": "Copy non-secret text onto the desktop clipboard (DLP checked).",
        "scope": "desktop.clipboard.write",
        "riskTier": 1,
        "defaultDecision": "ALLOW",
        "availableInPhase": 4,
        "parameters": {"text": "Text to place on clipboard"},
    },
    {
        "name": "voice.detect_language",
        "description": "Detect spoken command language and extract wake-word stripped command.",
        "scope": "voice.detect",
        "riskTier": 0,
        "defaultDecision": "ALLOW",
        "availableInPhase": 5,
        "parameters": {"text": "Transcript sample to classify"},
    },
    {
        "name": "terminal.exec",
        "description": "Run a hash-locked shell/runner command (Tier 3 — requires 10-step per-command approval).",
        "scope": "terminal.exec",
        "riskTier": 3,
        "defaultDecision": "ASK",
        "availableInPhase": 7,
        "parameters": {
            "shell": "Runner (powershell, cmd, python, node, git, docker, ssh, bash)",
            "command": "Exact command string",
        },
    },
    {
        "name": "screen.analyze",
        "description": "Inspect active window UIA elements and run local OCR/chart/table screen analysis.",
        "scope": "screen.capture",
        "riskTier": 0,
        "defaultDecision": "ALLOW",
        "availableInPhase": 8,
        "parameters": {
            "question": "Visual question or analysis focus",
            "mode": "LOCAL_OCR or CLOUD_VISION_CONSENTED",
        },
    },
    {
        "name": "automation.suggest",
        "description": "Draft a non-auto-executing automation workflow recommendation from current context and memory.",
        "scope": "automation.read",
        "riskTier": 0,
        "defaultDecision": "ALLOW",
        "availableInPhase": 9,
        "parameters": {"focus": "Target application or workflow focus"},
    },
    {
        "name": "memory.list",
        "description": "Inspect stored non-secret personal preferences and project context memory items.",
        "scope": "memory.read",
        "riskTier": 0,
        "defaultDecision": "ALLOW",
        "availableInPhase": 9,
        "parameters": {"category": "Optional memory category filter"},
    },
    {
        "name": "remote.status",
        "description": "Inspect outbound remote gateway tunnel state, paired Ed25519 devices, and active sessions.",
        "scope": "remote.read",
        "riskTier": 0,
        "defaultDecision": "ALLOW",
        "availableInPhase": 10,
        "parameters": {},
    },
    {
        "name": "companion.status",
        "description": "Inspect paired Android Companion status, Bluetooth/phone audio routing, and approval push alert queue.",
        "scope": "remote.read",
        "riskTier": 0,
        "defaultDecision": "ALLOW",
        "availableInPhase": 11,
        "parameters": {},
    },
    {
        "name": "system.release_audit",
        "description": "Run Phase 12 optimization profiler, red-team security checks, and release readiness verification.",
        "scope": "security.audit",
        "riskTier": 0,
        "defaultDecision": "ALLOW",
        "availableInPhase": 12,
        "parameters": {},
    },
]


def list_tools() -> list[dict[str, Any]]:
    return [dict(item) for item in TOOL_REGISTRY]


def get_tool_definition(name: str) -> dict[str, Any] | None:
    for item in TOOL_REGISTRY:
        if item["name"] == name:
            return dict(item)
    return None
