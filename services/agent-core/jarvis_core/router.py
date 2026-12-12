"""Unified Shared Command Router across Voice, Gesture, and Text inputs."""

from __future__ import annotations

import re
from typing import Any

from .desktop.controller import DesktopController

_EMERGENCY_PATTERNS = re.compile(
    r"\b(emergency\s+stop|stop\s+everything|halt\s+all|abort\s+all|panic\s+stop)\b",
    re.IGNORECASE,
)

_DESTRUCTIVE_PATTERNS = re.compile(
    r"\b(delete|remove|format|shutdown|restart|reboot|kill|terminate|drop\s+table|rm\s+-rf|rmdir|wipe)\b",
    re.IGNORECASE,
)


def _contextual_hotkey(intent: str, category: str) -> tuple[list[str] | None, str]:
    if intent == "CONTEXT_SELECT_COLUMN":
        if category == "spreadsheet":
            return (["Ctrl", "Space"], "Selected current column in spreadsheet")
        return (None, f"'select current column' is only supported in spreadsheet apps (active: {category})")
    if intent == "CONTEXT_OPEN_NEW_TAB":
        if category in ("browser", "terminal", "explorer"):
            return (["Ctrl", "T"], f"Opened new tab in active {category}")
        return (None, f"'open a new tab' is not supported in active category '{category}'")
    if intent == "CONTEXT_OPEN_INTEGRATED_TERMINAL":
        if category == "editor":
            return (["Ctrl", "Grave"], "Toggled integrated terminal in editor")
        return (None, f"'open integrated terminal' is only supported in code editors (active: {category})")
    return (None, f"No contextual mapping for intent '{intent}'")


class SharedCommandRouter:
    """Single canonical command router unifying Voice, Gesture, and Text inputs."""

    def resolve_and_execute(
        self,
        *,
        modality: str,
        raw_input: str,
        desktop: DesktopController,
        controls: dict[str, Any],
        background_context: bool = False,
        trigger_source: str = "DIRECT",
        audio_origin: str = "microphone",
        confirmed: bool = False,
        allowed_executables: list[str] | None = None,
    ) -> dict[str, Any]:
        mod = (modality or "text").strip().lower()
        text = (raw_input or "").strip()
        trigger = (trigger_source or "DIRECT").strip().upper()
        origin = (audio_origin or "microphone").strip().lower()

        # 1. Offline Emergency Stop bypasses every gate & immediately stops hardware
        if _EMERGENCY_PATTERNS.search(text) or text.upper() == "EMERGENCY_STOP":
            desktop.release_all_inputs()
            return {
                "accepted": True,
                "modality": mod,
                "intent": "EMERGENCY_STOP",
                "action": "system.emergency_stop",
                "summary": "Emergency Stop triggered via unified command router.",
                "activeContext": desktop.get_active_window_context(),
                "requiresConfirmation": False,
            }

        # 2. Enforce global emergency stop & lock screen
        if bool(controls.get("globalEmergencyStop", False)):
            return {
                "accepted": False,
                "modality": mod,
                "intent": "BLOCKED",
                "errorCode": "ERR_EMERGENCY_STOP_ACTIVE",
                "reason": "Global Emergency Stop is active.",
                "activeContext": desktop.get_active_window_context(),
            }

        ctx = desktop.get_active_window_context()
        if ctx.get("isLockScreen"):
            desktop.release_all_inputs()
            return {
                "accepted": False,
                "modality": mod,
                "intent": "BLOCKED",
                "errorCode": "ERR_LOCK_SCREEN_ACTIVE",
                "reason": "Windows lock screen is active; desktop control is disabled.",
                "activeContext": ctx,
            }

        # 3. Enforce independent global feature toggles
        if background_context and not bool(controls.get("backgroundOperation", True)):
            return {
                "accepted": False,
                "modality": mod,
                "intent": "BLOCKED",
                "errorCode": "ERR_BACKGROUND_DISABLED",
                "reason": "Background operation switch is disabled.",
                "activeContext": ctx,
            }

        if mod == "voice":
            if origin in ("web_media", "tts_loopback", "system_audio", "speaker_feedback"):
                return {
                    "accepted": False,
                    "modality": mod,
                    "intent": "BLOCKED",
                    "errorCode": "ERR_UNTRUSTED_AUDIO_ORIGIN",
                    "reason": f"Rejected audio from untrusted source '{origin}'.",
                    "activeContext": ctx,
                }
            if not bool(controls.get("globalVoiceControl", True)):
                return {
                    "accepted": False,
                    "modality": mod,
                    "intent": "BLOCKED",
                    "errorCode": "ERR_VOICE_DISABLED",
                    "reason": "Global Voice Control switch is OFF.",
                    "activeContext": ctx,
                }
            if trigger == "WAKE_WORD" and not bool(controls.get("wakeWordDetection", True)):
                return {
                    "accepted": False,
                    "modality": mod,
                    "intent": "BLOCKED",
                    "errorCode": "ERR_WAKE_WORD_DISABLED",
                    "reason": "Wake-word detection switch is OFF.",
                    "activeContext": ctx,
                }
            if trigger == "PUSH_TO_TALK" and not bool(controls.get("pushToTalk", True)):
                return {
                    "accepted": False,
                    "modality": mod,
                    "intent": "BLOCKED",
                    "errorCode": "ERR_PTT_DISABLED",
                    "reason": "Push-to-talk switch is OFF.",
                    "activeContext": ctx,
                }

        if mod == "gesture":
            if not bool(controls.get("globalGestureControl", True)) or not bool(controls.get("activeCamera", True)):
                return {
                    "accepted": False,
                    "modality": mod,
                    "intent": "BLOCKED",
                    "errorCode": "ERR_GESTURE_DISABLED",
                    "reason": "Global Gesture Control or Active Camera switch is OFF.",
                    "activeContext": ctx,
                }

        # 4. Never allow background voice (or unconfirmed destructive intent) to run destructive ops
        if _DESTRUCTIVE_PATTERNS.search(text) and not confirmed:
            return {
                "accepted": False,
                "modality": mod,
                "intent": "CONFIRMATION_REQUIRED",
                "errorCode": "ERR_CONFIRMATION_REQUIRED",
                "requiresConfirmation": True,
                "reason": "Destructive actions require explicit foreground user confirmation.",
                "activeContext": ctx,
            }

        # 5. Canonical intent resolution across Voice, Gesture, and Text
        low = text.lower()
        upper = text.upper()
        intent = "UNKNOWN"
        desktop_action: str | None = None
        action_params: dict[str, Any] = {}
        summary = ""

        if (
            upper in ("SWIPE_LEFT", "WINDOW_SWITCH_PREVIOUS", "ALT_TAB")
            or re.search(r"\b(switch|go)\b.*\b(previous|last)\s+window\b", low)
            or "alt tab" in low
        ):
            intent = "WINDOW_SWITCH_PREVIOUS"
            desktop_action = "keyboard.hotkey"
            action_params = {"keys": ["Alt", "Tab"]}
            summary = "Switched to previous window (Alt+Tab)"
        elif upper in ("SWIPE_RIGHT", "VIRTUAL_DESKTOP_NEXT") or re.search(r"\bnext\s+(virtual\s+)?desktop\b", low):
            intent = "VIRTUAL_DESKTOP_NEXT"
            desktop_action = "keyboard.hotkey"
            action_params = {"keys": ["Win", "Ctrl", "Right"]}
            summary = "Switched to next Windows virtual desktop"
        elif upper in ("VIRTUAL_DESKTOP_PREVIOUS",) or re.search(r"\bprevious\s+(virtual\s+)?desktop\b", low):
            intent = "VIRTUAL_DESKTOP_PREVIOUS"
            desktop_action = "keyboard.hotkey"
            action_params = {"keys": ["Win", "Ctrl", "Left"]}
            summary = "Switched to previous Windows virtual desktop"
        elif "select current column" in low or "select column" in low:
            intent = "CONTEXT_SELECT_COLUMN"
            keys, msg = _contextual_hotkey(intent, str(ctx.get("appCategory", "unknown")))
            if not keys:
                return {
                    "accepted": False,
                    "modality": mod,
                    "intent": intent,
                    "errorCode": "ERR_CONTEXT_UNSUPPORTED",
                    "reason": msg,
                    "activeContext": ctx,
                }
            desktop_action = "keyboard.hotkey"
            action_params = {"keys": keys}
            summary = msg
        elif "open a new tab" in low or "open new tab" in low or "new tab" == low:
            intent = "CONTEXT_OPEN_NEW_TAB"
            keys, msg = _contextual_hotkey(intent, str(ctx.get("appCategory", "unknown")))
            if not keys:
                return {
                    "accepted": False,
                    "modality": mod,
                    "intent": intent,
                    "errorCode": "ERR_CONTEXT_UNSUPPORTED",
                    "reason": msg,
                    "activeContext": ctx,
                }
            desktop_action = "keyboard.hotkey"
            action_params = {"keys": keys}
            summary = msg
        elif "open integrated terminal" in low or "toggle integrated terminal" in low or "open terminal inside" in low:
            intent = "CONTEXT_OPEN_INTEGRATED_TERMINAL"
            keys, msg = _contextual_hotkey(intent, str(ctx.get("appCategory", "unknown")))
            if not keys:
                return {
                    "accepted": False,
                    "modality": mod,
                    "intent": intent,
                    "errorCode": "ERR_CONTEXT_UNSUPPORTED",
                    "reason": msg,
                    "activeContext": ctx,
                }
            desktop_action = "keyboard.hotkey"
            action_params = {"keys": keys}
            summary = msg
        elif upper in ("PINCH_CLICK", "LEFT_CLICK", "DOUBLE_CLICK", "RIGHT_CLICK", "SCROLL", "DRAG_DROP"):
            intent = f"GESTURE_{upper}"
            desktop_action = (
                "mouse.right_click"
                if upper == "RIGHT_CLICK"
                else "mouse.double_click"
                if upper == "DOUBLE_CLICK"
                else "mouse.scroll"
                if upper == "SCROLL"
                else "mouse.drag_drop"
                if upper == "DRAG_DROP"
                else "mouse.click"
            )
            action_params = {"x": 0.5, "y": 0.5} if desktop_action != "mouse.scroll" else {"deltaY": -240}
            summary = f"Executed canonical pointer action {desktop_action}"
        elif re.match(r"^(?:open|launch|start)\s+(?:vs\s*code|visual\s+studio\s+code)$", low):
            intent = "APP_LAUNCH"
            desktop_action = "app.launch"
            action_params = {"executable": "code.exe"}
            summary = "Launched Visual Studio Code"
        elif re.match(r"^(?:open|launch|start)\s+notepad$", low):
            intent = "APP_LAUNCH"
            desktop_action = "app.launch"
            action_params = {"executable": "notepad.exe"}
            summary = "Launched Notepad"
        elif re.match(r"^(?:open|launch|start)\s+(?:terminal|windows\s+terminal)$", low):
            intent = "APP_LAUNCH"
            desktop_action = "app.launch"
            action_params = {"executable": "wt.exe"}
            summary = "Launched Windows Terminal"
        else:
            return {
                "accepted": False,
                "modality": mod,
                "intent": "UNRESOLVED",
                "errorCode": "ERR_INTENT_UNRESOLVED",
                "reason": f"No canonical desktop route matched '{text}'.",
                "activeContext": ctx,
            }

        snap = desktop.execute_action(
            action=desktop_action,
            params=action_params,
            allowed_executables=allowed_executables or ["code.exe", "notepad.exe", "wt.exe", "chrome.exe", "msedge.exe", "explorer.exe"],
            emergency_stopped=False,
        )
        return {
            "accepted": True,
            "modality": mod,
            "intent": intent,
            "action": desktop_action,
            "params": action_params,
            "summary": summary,
            "activeContext": snap.get("activeContext", ctx),
            "lastActionResult": snap.get("lastActionResult"),
            "requiresConfirmation": False,
        }
