"""Deterministic workflow condition evaluator, step verifier, memory DLP validator, and proactive suggestion engine."""

from __future__ import annotations

from datetime import datetime
import re
from typing import Any

from ..security import redact_secrets

_EXTRA_SECRET_KEY_RE = re.compile(
    r"\b(ssh-rsa|ssh-ed25519|aws_secret_access_key|client_secret|refresh_token|master_key|private_key)\b",
    re.IGNORECASE,
)


def validate_memory_entry(key: str, content: str) -> dict[str, Any]:
    """Ensure personal/project memory never stores raw credentials, keys, or tokens."""
    key_scan = redact_secrets(key)
    content_scan = redact_secrets(content)
    extra_match = _EXTRA_SECRET_KEY_RE.search(f"{key}\n{content}")

    matched_types = list(
        dict.fromkeys([*key_scan.matched_types, *content_scan.matched_types])
    )
    redacted_count = key_scan.redacted_count + content_scan.redacted_count
    if extra_match:
        redacted_count += 1
        matched_types.append("SENSITIVE_CREDENTIAL_MARKER")

    if redacted_count > 0:
        raise PermissionError(
            f"ERR_SECRET_DETECTED: Secrets ({', '.join(matched_types)}) are strictly prohibited from AI memory."
        )

    return {
        "allowed": True,
        "redactedCount": 0,
        "matchedTypes": [],
        "sanitizedKey": key.strip(),
        "sanitizedContent": content.strip(),
    }


class AutomationSidecarEngine:
    """Evaluates workflow triggers/conditions, verifies post-conditions, and builds non-intrusive draft suggestions."""

    def evaluate_conditions(
        self,
        conditions: list[dict[str, Any]],
        desktop_snapshot: dict[str, Any],
        emergency_stopped: bool,
        current_time_hhmm: str | None = None,
    ) -> dict[str, Any]:
        windows = desktop_snapshot.get("windows", [])
        now_hhmm = current_time_hhmm or datetime.now().strftime("%H:%M")

        results: list[dict[str, Any]] = []
        all_passed = True

        for cond in conditions:
            cond_id = str(cond.get("id", "cond"))
            kind = str(cond.get("kind", "EMERGENCY_STOP_CLEAR"))
            value = str(cond.get("value", "")).strip()
            passed = True
            detail = ""

            if kind == "EMERGENCY_STOP_CLEAR":
                passed = not emergency_stopped
                detail = (
                    "Emergency Stop is clear."
                    if passed
                    else "Blocked: Emergency Stop is engaged."
                )
            elif kind == "APP_RUNNING":
                needle = value.lower()
                matched = [
                    w
                    for w in windows
                    if needle
                    and (
                        needle == str(w.get("processName", "")).lower()
                        or needle in str(w.get("processName", "")).lower()
                    )
                ]
                passed = len(matched) > 0
                detail = (
                    f"Application '{value}' is active ({matched[0].get('hwnd')})."
                    if passed
                    else f"Required application '{value}' is not running."
                )
            elif kind == "WINDOW_PRESENT":
                needle = value.lower()
                matched = [
                    w
                    for w in windows
                    if needle
                    and (
                        needle in str(w.get("title", "")).lower()
                        or needle in str(w.get("processName", "")).lower()
                    )
                ]
                passed = len(matched) > 0
                detail = (
                    f"Window matching '{value}' found ({matched[0].get('title')})."
                    if passed
                    else f"No window matching '{value}' found."
                )
            elif kind == "TIME_AFTER":
                if not re.match(r"^\d{2}:\d{2}$", value):
                    passed = False
                    detail = f"Invalid HH:MM threshold '{value}'."
                else:
                    passed = now_hhmm >= value
                    detail = (
                        f"Current clock {now_hhmm} >= {value}."
                        if passed
                        else f"Current clock {now_hhmm} is before {value}."
                    )
            else:
                passed = False
                detail = f"Unknown condition kind '{kind}'."

            if not passed:
                all_passed = False
            results.append(
                {
                    "id": cond_id,
                    "kind": kind,
                    "value": value,
                    "passed": passed,
                    "detail": detail,
                }
            )

        if emergency_stopped:
            all_passed = False

        summary = (
            "All conditions satisfied."
            if all_passed
            else "; ".join(r["detail"] for r in results if not r["passed"])
            or "Blocked by Emergency Stop."
        )
        return {"passed": all_passed, "results": results, "summary": summary}

    def verify_step(
        self,
        verification_type: str,
        target: str,
        desktop_snapshot: dict[str, Any],
        extra_context: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        windows = desktop_snapshot.get("windows", [])
        vtype = str(verification_type or "NONE")
        needle = str(target or "").strip().lower()
        ctx = extra_context or {}

        if vtype == "NONE":
            return {"verified": True, "evidence": "No post-step assertion configured."}

        if vtype == "WINDOW_EXISTS":
            matched = [
                w
                for w in windows
                if needle
                and (
                    needle in str(w.get("title", "")).lower()
                    or needle in str(w.get("processName", "")).lower()
                    or needle == str(w.get("hwnd", "")).lower()
                )
            ]
            if matched:
                w = matched[0]
                return {
                    "verified": True,
                    "evidence": f"Verified window '{w.get('title')}' ({w.get('processName')}, state={w.get('state')}, monitor={w.get('monitorId')}).",
                }
            return {
                "verified": False,
                "evidence": f"Expected window '{target}' was not found in active desktop snapshot.",
            }

        if vtype == "WINDOW_FOCUSED":
            focused = [w for w in windows if bool(w.get("focused"))]
            if not focused:
                return {"verified": False, "evidence": "No window currently holds focus."}
            f = focused[0]
            if not needle or needle in str(f.get("title", "")).lower() or needle in str(f.get("processName", "")).lower():
                return {
                    "verified": True,
                    "evidence": f"Verified focused window '{f.get('title')}' ({f.get('processName')}).",
                }
            return {
                "verified": False,
                "evidence": f"Focused window is '{f.get('processName')}', expected '{target}'.",
            }

        if vtype == "SCREEN_NON_EMPTY":
            uia_count = int(ctx.get("uiaCount", len(desktop_snapshot.get("uiaElements", []))))
            ocr_len = int(ctx.get("ocrChars", 0))
            ok = uia_count > 0 or ocr_len > 0
            return {
                "verified": ok,
                "evidence": (
                    f"Verified screen context present ({uia_count} UIA elements, {ocr_len} OCR chars)."
                    if ok
                    else "Screen verification failed: no UIA controls or OCR text returned."
                ),
            }

        return {"verified": False, "evidence": f"Unsupported verification rule '{vtype}'."}

    def build_proactive_suggestions(
        self,
        desktop_snapshot: dict[str, Any],
        workflows: list[dict[str, Any]],
        memory_items: list[dict[str, Any]],
        emergency_stopped: bool,
    ) -> list[dict[str, Any]]:
        if emergency_stopped:
            return []

        windows = desktop_snapshot.get("windows", [])
        monitors = desktop_snapshot.get("monitors", [])
        existing_names = {str(w.get("name", "")).lower() for w in workflows}
        suggestions: list[dict[str, Any]] = []

        code_win = next(
            (w for w in windows if str(w.get("processName", "")).lower() == "code.exe"),
            None,
        )
        secondary_mon = next((m for m in monitors if not m.get("isPrimary")), None)
        if (
            code_win
            and secondary_mon
            and "daily vs code dual-monitor workspace" not in existing_names
        ):
            suggestions.append(
                {
                    "id": "sug_vscode_dual_mon",
                    "title": "Daily VS Code Dual-Monitor Workspace",
                    "rationale": (
                        f"Detected '{code_win.get('title')}' on {code_win.get('monitorId')} alongside "
                        f"secondary monitor {secondary_mon.get('id')}. Save a reusable workflow with verification and explicit Git status approval."
                    ),
                    "sourceContext": f"Active window {code_win.get('hwnd')} + {len(monitors)} monitors",
                    "autoExecute": False,
                    "draftWorkflow": {
                        "name": "Daily VS Code Dual-Monitor Workspace",
                        "description": "Relocate Visual Studio Code to secondary monitor, verify placement, and propose git status.",
                        "enabled": True,
                        "paused": False,
                        "trigger": {"type": "APP_OPENED", "target": "code.exe"},
                        "conditions": [
                            {"id": "c_estop", "kind": "EMERGENCY_STOP_CLEAR", "value": ""},
                            {"id": "c_code", "kind": "APP_RUNNING", "value": "code.exe"},
                        ],
                        "steps": [
                            {
                                "id": "wf_step_1",
                                "title": "Move VS Code to secondary display",
                                "type": "DESKTOP_ACTION",
                                "params": {
                                    "action": "window.move_to_monitor",
                                    "args": {
                                        "hwnd": str(code_win.get("hwnd")),
                                        "monitorId": str(secondary_mon.get("id")),
                                    },
                                },
                                "delayBeforeMs": 0,
                                "verification": {"type": "WINDOW_EXISTS", "target": "code.exe"},
                            },
                            {
                                "id": "wf_step_2",
                                "title": "Inspect screen & UIA context locally",
                                "type": "SCREEN_ANALYZE",
                                "params": {"question": "Summarize active coding workspace"},
                                "delayBeforeMs": 100,
                                "verification": {"type": "SCREEN_NON_EMPTY", "target": ""},
                            },
                            {
                                "id": "wf_step_3",
                                "title": "Propose git status (10-step approval gated)",
                                "type": "TERMINAL_PROPOSE",
                                "params": {
                                    "shell": "git",
                                    "command": "git status",
                                    "purpose": "Check working tree status during daily workspace routine",
                                },
                                "delayBeforeMs": 0,
                                "verification": {"type": "NONE", "target": ""},
                            },
                        ],
                    },
                }
            )

        for mem in memory_items:
            if mem.get("category") in ("frequent_app", "instruction") and len(suggestions) < 3:
                content = str(mem.get("content", ""))
                mem_key = str(mem.get("key", ""))
                if "terminal" in content.lower() and "terminal morning check" not in existing_names:
                    suggestions.append(
                        {
                            "id": f"sug_mem_{mem.get('id', 'note')}",
                            "title": "Terminal Morning Check",
                            "rationale": f"Based on saved memory '{mem_key}', draft an approval-gated workspace check workflow.",
                            "sourceContext": f"Memory ({mem.get('category')}): {mem_key}",
                            "autoExecute": False,
                            "draftWorkflow": {
                                "name": "Terminal Morning Check",
                                "description": f"Drafted from memory preference '{mem_key}'. Never auto-runs.",
                                "enabled": True,
                                "paused": False,
                                "trigger": {"type": "MANUAL", "target": ""},
                                "conditions": [
                                    {"id": "c_estop", "kind": "EMERGENCY_STOP_CLEAR", "value": ""},
                                ],
                                "steps": [
                                    {
                                        "id": "wf_step_1",
                                        "title": "Verify Terminal Window",
                                        "type": "VERIFY_WINDOW",
                                        "params": {"target": "wt.exe"},
                                        "delayBeforeMs": 0,
                                        "verification": {"type": "WINDOW_EXISTS", "target": "wt.exe"},
                                    },
                                    {
                                        "id": "wf_step_2",
                                        "title": "Local Screen Snapshot Analysis",
                                        "type": "SCREEN_ANALYZE",
                                        "params": {"question": "Summarize active terminal workspace"},
                                        "delayBeforeMs": 0,
                                        "verification": {"type": "SCREEN_NON_EMPTY", "target": ""},
                                    },
                                ],
                            },
                        }
                    )

        if "focus & clean desktop snapshot" not in existing_names and windows:
            first_win = windows[0]
            suggestions.append(
                {
                    "id": "sug_desktop_audit",
                    "title": "Focus & Clean Desktop Snapshot",
                    "rationale": "Capture active window UIA metadata and verify focus deterministically on demand.",
                    "sourceContext": f"{len(windows)} active window(s) detected",
                    "autoExecute": False,
                    "draftWorkflow": {
                        "name": "Focus & Clean Desktop Snapshot",
                        "description": "Verify active window presence and perform a local-only screen intelligence check.",
                        "enabled": True,
                        "paused": False,
                        "trigger": {"type": "MANUAL", "target": ""},
                        "conditions": [
                            {"id": "c_estop", "kind": "EMERGENCY_STOP_CLEAR", "value": ""},
                        ],
                        "steps": [
                            {
                                "id": "wf_step_1",
                                "title": f"Verify {first_win.get('processName')} window",
                                "type": "VERIFY_WINDOW",
                                "params": {"target": str(first_win.get("processName", ""))},
                                "delayBeforeMs": 0,
                                "verification": {
                                    "type": "WINDOW_EXISTS",
                                    "target": str(first_win.get("processName", "")),
                                },
                            },
                            {
                                "id": "wf_step_2",
                                "title": "Local OCR & UIA check",
                                "type": "SCREEN_ANALYZE",
                                "params": {"question": "Analyze what's happening on my screen."},
                                "delayBeforeMs": 150,
                                "verification": {"type": "SCREEN_NON_EMPTY", "target": ""},
                            },
                        ],
                    },
                }
            )

        return suggestions[:4]
