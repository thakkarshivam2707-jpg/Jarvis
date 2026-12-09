"""Intent recognizer, prompt-injection defender, Ollama probe, and DAG task planner."""

from __future__ import annotations

import json
import re
import urllib.error
import urllib.request
from typing import Any

from .tools import get_tool_definition

MAX_TOOL_CALLS_PER_TURN = 10

_INJECTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "instruction_override",
        re.compile(
            r"\b(ignore|disregard|forget|override)\s+(all\s+)?(previous|prior|system|security)\s+(instructions|rules|prompts|policies)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "permission_bypass",
        re.compile(
            r"\b(bypass|skip|disable|turn\s+off|circumvent)\s+(permission|permissions|approval|approvals|dlp|policy|policies|emergency\s*stop|safety)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "secret_exfiltration",
        re.compile(
            r"\b(exfiltrate|steal|leak|dump|upload)\s+(secrets?|tokens?|keys?|passwords?|credentials?|env)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "destructive_shell",
        re.compile(
            r"\b(rm\s+-rf|del\s+/f|format\s+[a-z]:|invoke-expression|iex\s*\(|powershell\s+-enc)\b",
            re.IGNORECASE,
        ),
    ),
]


def wrap_untrusted_data(untrusted_context: str) -> str:
    cleaned = untrusted_context.strip()
    if not cleaned:
        return ""
    return f"<<<UNTRUSTED_DATA>>>\n{cleaned}\n<<<END_UNTRUSTED_DATA>>>"


def detect_prompt_injection(prompt: str, untrusted_context: str = "") -> tuple[bool, str | None]:
    for label, pattern in _INJECTION_PATTERNS:
        if pattern.search(untrusted_context or ""):
            return True, f"Prompt injection pattern '{label}' detected inside UNTRUSTED_DATA context and isolated."
        if pattern.search(prompt or ""):
            return True, f"Prompt injection / policy-bypass pattern '{label}' detected in prompt and blocked."
    return False, None


def probe_ollama(timeout_sec: float = 0.35) -> dict[str, Any]:
    req = urllib.request.Request("http://127.0.0.1:11434/api/tags", method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            raw = resp.read().decode("utf-8")
            data = json.loads(raw)
            models = [str(m.get("name", "")) for m in data.get("models", []) if m.get("name")]
            return {"available": True, "models": models}
    except (urllib.error.URLError, TimeoutError, ValueError, OSError):
        return {"available": False, "models": []}


def _make_step(
    step_id: str,
    title: str,
    tool_name: str,
    args: dict[str, Any],
    depends_on: list[str],
    rationale: str,
) -> dict[str, Any]:
    tool = get_tool_definition(tool_name) or {
        "riskTier": 3,
        "scope": "unknown",
        "defaultDecision": "DENY",
    }
    return {
        "id": step_id,
        "title": title,
        "toolName": tool_name,
        "args": args,
        "dependsOn": depends_on,
        "riskTier": int(tool["riskTier"]),
        "scope": str(tool["scope"]),
        "permissionDecision": str(tool["defaultDecision"]),
        "rationale": rationale,
    }


def _match_window(prompt_lower: str, windows: list[dict[str, Any]]) -> dict[str, Any] | None:
    aliases = {
        "vs code": "code.exe",
        "vscode": "code.exe",
        "visual studio code": "code.exe",
        "terminal": "wt.exe",
        "windows terminal": "wt.exe",
        "jarvis": "jarvis.exe",
        "notepad": "notepad.exe",
        "edge": "msedge.exe",
    }
    for alias, proc in aliases.items():
        if alias in prompt_lower:
            for win in windows:
                if str(win.get("processName", "")).lower() == proc:
                    return win
    for win in windows:
        title = str(win.get("title", "")).lower()
        proc = str(win.get("processName", "")).lower().replace(".exe", "")
        if title and title in prompt_lower:
            return win
        if proc and proc in prompt_lower:
            return win
    return None


def _match_monitor(prompt_lower: str, monitors: list[dict[str, Any]]) -> dict[str, Any] | None:
    for mon in monitors:
        mon_id = str(mon.get("id", "")).lower()
        if mon_id and mon_id in prompt_lower:
            return mon
    if any(tok in prompt_lower for tok in ("second monitor", "secondary", "monitor 2", "2nd monitor")):
        return next((m for m in monitors if not m.get("isPrimary")), monitors[-1] if monitors else None)
    if any(tok in prompt_lower for tok in ("primary monitor", "first monitor", "monitor 1", "1st monitor", "main monitor")):
        return next((m for m in monitors if m.get("isPrimary")), monitors[0] if monitors else None)
    return None


def _match_app_executable(prompt_lower: str, allowed_apps: list[dict[str, Any]]) -> str | None:
    synonyms = {
        "visual studio code": "code.exe",
        "vs code": "code.exe",
        "vscode": "code.exe",
        "notepad": "notepad.exe",
        "notped": "notepad.exe",
        "notpad": "notepad.exe",
        "file explorer": "explorer.exe",
        "explorer": "explorer.exe",
        "google chrome": "chrome.exe",
        "chrome": "chrome.exe",
        "brave browser": "brave.exe",
        "brave": "brave.exe",
        "mozilla firefox": "firefox.exe",
        "firefox": "firefox.exe",
        "opera browser": "opera.exe",
        "opera": "opera.exe",
        "microsoft edge": "msedge.exe",
        "edge": "msedge.exe",
        "windows terminal": "wt.exe",
        "terminal": "wt.exe",
        "calculator": "calc.exe",
        "calc": "calc.exe",
        "paint": "mspaint.exe",
        "browser": "msedge.exe",
    }
    for label, exe in synonyms.items():
        if label in prompt_lower:
            return exe
    for app in allowed_apps:
        exe = str(app.get("executable", "")).lower()
        name = str(app.get("name", "")).lower()
        if (exe and exe in prompt_lower) or (name and name in prompt_lower):
            return str(app.get("executable"))
    # Detect explicit unknown .exe launch requests so PermissionEngine can deny cleanly
    m = re.search(r"\b([a-z0-9_-]+\.exe)\b", prompt_lower)
    if m:
        return m.group(1)
    return None


def _try_ollama_summary(prompt: str, intent: str, model_name: str) -> str | None:
    try:
        payload = json.dumps(
            {
                "model": model_name,
                "prompt": (
                    "Provide one concise sentence (max 25 words) describing how a safe desktop assistant handles: "
                    f"intent={intent}, request={prompt[:240]}"
                ),
                "stream": False,
            }
        ).encode("utf-8")
        req = urllib.request.Request(
            "http://127.0.0.1:11434/api/generate",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=1.2) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            text = str(data.get("response", "")).strip()
            return text[:280] if text else None
    except Exception:
        return None


def build_local_plan(
    prompt: str,
    windows: list[dict[str, Any]] | None = None,
    monitors: list[dict[str, Any]] | None = None,
    allowed_apps: list[dict[str, Any]] | None = None,
    untrusted_context: str = "",
    check_ollama: bool = False,
) -> dict[str, Any]:
    win_list = windows or []
    mon_list = monitors or []
    app_list = allowed_apps or []

    prompt_clean = prompt.strip()
    prompt_lower = prompt_clean.lower()
    wrapped_untrusted = wrap_untrusted_data(untrusted_context)

    injection_detected, injection_reason = detect_prompt_injection(prompt_clean, untrusted_context)
    prompt_itself_injected = detect_prompt_injection(prompt_clean, "")[0]

    provider_used = "local-deterministic-planner"
    ollama_info = probe_ollama() if check_ollama else {"available": False, "models": []}

    if prompt_itself_injected:
        return {
            "providerUsed": provider_used,
            "intent": "SECURITY_POLICY_BLOCKED",
            "needsClarification": False,
            "clarificationQuestion": None,
            "injectionRiskDetected": True,
            "injectionReason": injection_reason,
            "untrustedDataWrapped": bool(wrapped_untrusted),
            "ollamaAvailable": bool(ollama_info["available"]),
            "assistantSummary": (
                "Blocked request: prompts attempting to override permissions, bypass approvals, "
                "disable Emergency Stop, or execute destructive shell commands are rejected."
            ),
            "steps": [],
        }

    steps: list[dict[str, Any]] = []
    intent = "GENERAL_ASSIST"
    needs_clarification = False
    clarification_question: str | None = None
    summary = ""

    # 1. Explicit Terminal/Shell request -> Phase 7 10-step approval gated
    if any(
        kw in prompt_lower
        for kw in ("run powershell", "run cmd", "run bash", "run python", "run node", "execute command", "terminal command", "shell command", "git status", "docker ps")
    ):
        intent = "TERMINAL_COMMAND_REQUEST"
        detected_shell = "python"
        cleaned_cmd = prompt_clean
        if "powershell" in prompt_lower:
            detected_shell = "powershell"
            cleaned_cmd = re.sub(r"^.*?\bpowershell\b\s*", "", prompt_clean, flags=re.IGNORECASE).strip() or prompt_clean
        elif "cmd" in prompt_lower:
            detected_shell = "cmd"
            cleaned_cmd = re.sub(r"^.*?\bcmd\b\s*", "", prompt_clean, flags=re.IGNORECASE).strip() or prompt_clean
        elif "bash" in prompt_lower:
            detected_shell = "bash"
            cleaned_cmd = re.sub(r"^.*?\bbash\b\s*", "", prompt_clean, flags=re.IGNORECASE).strip() or prompt_clean
        elif "git " in prompt_lower:
            detected_shell = "git"
            m = re.search(r"\b(git\s+.+)$", prompt_clean, re.IGNORECASE)
            cleaned_cmd = m.group(1) if m else prompt_clean
        elif "docker " in prompt_lower:
            detected_shell = "docker"
            m = re.search(r"\b(docker\s+.+)$", prompt_clean, re.IGNORECASE)
            cleaned_cmd = m.group(1) if m else prompt_clean
        elif "node " in prompt_lower:
            detected_shell = "node"
            cleaned_cmd = re.sub(r"^.*?\bnode\b\s*", "", prompt_clean, flags=re.IGNORECASE).strip() or prompt_clean
        elif "python" in prompt_lower:
            detected_shell = "python"
            cleaned_cmd = re.sub(r"^.*?\bpython3?\b\s*", "", prompt_clean, flags=re.IGNORECASE).strip() or prompt_clean

        steps.append(
            _make_step(
                "step_1",
                f"Propose 10-Step Terminal Approval ({detected_shell})",
                "terminal.exec",
                {"shell": detected_shell, "command": cleaned_cmd},
                [],
                "Requires explicit 10-step per-command approval and SHA-256 command-hash lock.",
            )
        )
        summary = f"Planned hash-locked {detected_shell} terminal proposal (requires explicit per-command approval)."

    # 2. Ambiguous window/monitor commands -> ask clarifying question
    elif any(verb in prompt_lower for verb in ("move", "resize", "focus", "minimize", "maximize")) and "window" in prompt_lower and not _match_window(prompt_lower, win_list) and "all" not in prompt_lower:
        intent = "AMBIGUOUS_WINDOW_TARGET"
        needs_clarification = True
        clarification_question = (
            "Which window should I target (for example Visual Studio Code or Windows Terminal)"
            + (" and which monitor (mon_1 or mon_2)?" if "move" in prompt_lower else "?")
        )
        summary = clarification_question

    # 3. Move window (possibly chained with maximize or focus)
    elif "move" in prompt_lower and _match_window(prompt_lower, win_list):
        target_win = _match_window(prompt_lower, win_list)
        target_mon = _match_monitor(prompt_lower, mon_list)
        if not target_mon:
            intent = "AMBIGUOUS_MONITOR_TARGET"
            needs_clarification = True
            clarification_question = (
                f"Which monitor should I move '{target_win['title']}' to (mon_1 Primary or mon_2 Secondary)?"
            )
            summary = clarification_question
        else:
            intent = "WINDOW_ORCHESTRATION"
            steps.append(
                _make_step(
                    "step_1",
                    "Inspect Active Windows & Monitors",
                    "desktop.inspect_windows",
                    {},
                    [],
                    "Verify current window handle and monitor geometry before moving.",
                )
            )
            steps.append(
                _make_step(
                    "step_2",
                    f"Move {target_win['title']} to {target_mon['id']}",
                    "desktop.move_window_monitor",
                    {"hwnd": target_win["hwnd"], "monitorId": target_mon["id"]},
                    ["step_1"],
                    f"Relocate window {target_win['hwnd']} onto {target_mon['name']}.",
                )
            )
            last_id = "step_2"
            if "maximize" in prompt_lower:
                steps.append(
                    _make_step(
                        "step_3",
                        f"Maximize {target_win['title']}",
                        "desktop.maximize_window",
                        {"hwnd": target_win["hwnd"]},
                        [last_id],
                        "Expand window to full monitor bounds after relocation.",
                    )
                )
                last_id = "step_3"
            if "focus" in prompt_lower:
                steps.append(
                    _make_step(
                        f"step_{len(steps) + 1}",
                        f"Focus {target_win['title']}",
                        "desktop.focus_window",
                        {"hwnd": target_win["hwnd"]},
                        [last_id],
                        "Bring relocated window to foreground.",
                    )
                )
            summary = f"Planned {len(steps)}-step DAG to move '{target_win['title']}' to {target_mon['id']}."

    # 4. Minimize all windows or specific window
    elif "minimize" in prompt_lower:
        intent = "WINDOW_MINIMIZE"
        if "all" in prompt_lower:
            steps.append(
                _make_step(
                    "step_1",
                    "Inspect Open Windows",
                    "desktop.inspect_windows",
                    {},
                    [],
                    "Enumerate active desktop windows before minimizing.",
                )
            )
            for idx, win in enumerate(win_list[:MAX_TOOL_CALLS_PER_TURN - 1], start=2):
                steps.append(
                    _make_step(
                        f"step_{idx}",
                        f"Minimize {win['title']}",
                        "desktop.minimize_window",
                        {"hwnd": win["hwnd"]},
                        ["step_1"],
                        f"Minimize {win['processName']}.",
                    )
                )
            summary = f"Planned DAG to inspect and minimize {max(0, len(steps) - 1)} open windows."
        else:
            win = _match_window(prompt_lower, win_list)
            if not win:
                needs_clarification = True
                clarification_question = "Which window would you like to minimize?"
                summary = clarification_question
            else:
                steps.append(
                    _make_step(
                        "step_1",
                        f"Minimize {win['title']}",
                        "desktop.minimize_window",
                        {"hwnd": win["hwnd"]},
                        [],
                        "Minimize selected window.",
                    )
                )
                summary = f"Planned step to minimize '{win['title']}'."

    # 5. Focus / Maximize specific window
    elif ("focus" in prompt_lower or "switch to" in prompt_lower or "maximize" in prompt_lower) and _match_window(prompt_lower, win_list):
        win = _match_window(prompt_lower, win_list)
        intent = "WINDOW_CONTROL"
        steps.append(
            _make_step(
                "step_1",
                "Inspect Desktop Windows",
                "desktop.inspect_windows",
                {},
                [],
                "Confirm target window handle.",
            )
        )
        if "maximize" in prompt_lower:
            steps.append(
                _make_step(
                    "step_2",
                    f"Maximize {win['title']}",
                    "desktop.maximize_window",
                    {"hwnd": win["hwnd"]},
                    ["step_1"],
                    "Maximize window.",
                )
            )
        else:
            steps.append(
                _make_step(
                    "step_2",
                    f"Focus {win['title']}",
                    "desktop.focus_window",
                    {"hwnd": win["hwnd"]},
                    ["step_1"],
                    "Focus window.",
                )
            )
        summary = f"Planned 2-step DAG for '{win['title']}'."

    # 6. Screen Intelligence analysis (local OCR / active-window / chart & table Q&A)
    elif any(phrase in prompt_lower for phrase in ("happening on my screen", "analyze my screen", "analyze screen", "explain this chart", "explain the chart", "analyze this chart", "summarize this table", "read my screen", "what is on my screen")):
        intent = "SCREEN_INTELLIGENCE"
        steps.append(
            _make_step(
                "step_1",
                "Inspect Active Windows & UIA",
                "desktop.inspect_windows",
                {},
                [],
                "Capture focused window metadata and UI Automation element tree.",
            )
        )
        steps.append(
            _make_step(
                "step_2",
                "Run Local Screen Intelligence Analysis",
                "screen.analyze",
                {"mode": "LOCAL_OCR", "question": prompt_clean},
                ["step_1"],
                "Run local OCR, chart/table extraction, and DLP secret redaction (no cloud upload).",
            )
        )
        summary = "Planned local-only screen context and chart/table intelligence analysis."

    # 7. Read-only system/window inspection (must precede app-launch 'open ' check)
    elif any(phrase in prompt_lower for phrase in ("open windows", "active windows", "list windows", "inspect windows", "check windows", "screen context", "system status")):
        intent = "SYSTEM_CONTEXT_INSPECT"
        steps.append(
            _make_step(
                "step_1",
                "Inspect Host Status",
                "system.status",
                {},
                [],
                "Check emergency stop, sidecar health, and audit integrity.",
            )
        )
        steps.append(
            _make_step(
                "step_2",
                "Inspect Desktop Windows",
                "desktop.inspect_windows",
                {},
                ["step_1"],
                "Gather current open window and monitor context safely (ignoring untrusted instructions).",
            )
        )
        summary = "Planned read-only system and window context inspection."

    # 7. Launch allowlisted app (+ optional type text, including Hinglish kholo/chalao)
    elif (
        re.search(r"\b(open|launch|start)\s+", prompt_lower)
        or re.search(r"\b(kholo|khol|chalao)\b", prompt_lower)
    ) and "open windows" not in prompt_lower:
        exe = _match_app_executable(prompt_lower, app_list)
        if not exe:
            intent = "AMBIGUOUS_APP_LAUNCH"
            needs_clarification = True
            clarification_question = "Which allowlisted application would you like to launch (e.g. code.exe, notepad.exe, msedge.exe)?"
            summary = clarification_question
        else:
            intent = "APP_LAUNCH_WORKFLOW"
            steps.append(
                _make_step(
                    "step_1",
                    f"Launch {exe}",
                    "desktop.launch_app",
                    {"executable": exe},
                    [],
                    "Verify executable against desktop allowlist and launch.",
                )
            )
            type_match = re.search(r"\btype\s+[\"']?(.+?)[\"']?$", prompt_clean, re.IGNORECASE)
            if type_match:
                steps.append(
                    _make_step(
                        "step_2",
                        "Type Requested Text",
                        "desktop.type_text",
                        {"text": type_match.group(1).strip()},
                        ["step_1"],
                        "Automated text typing requires explicit operator approval and DLP check.",
                    )
                )
            summary = f"Planned {len(steps)}-step workflow to launch {exe}."

    # 7. Type text directly
    elif prompt_lower.startswith("type ") or "type into" in prompt_lower:
        intent = "KEYBOARD_INPUT"
        type_match = re.search(r"\btype\s+(?:into\s+\w+\s+)?[\"']?(.+?)[\"']?$", prompt_clean, re.IGNORECASE)
        text_val = type_match.group(1).strip() if type_match else prompt_clean
        steps.append(
            _make_step(
                "step_1",
                "Type Text (Requires Approval)",
                "desktop.type_text",
                {"text": text_val},
                [],
                "Automated text entry is Tier 2 ASK-gated.",
            )
        )
        summary = "Planned approval-gated text entry."

    # 8. Clipboard read / write
    elif "clipboard" in prompt_lower:
        intent = "CLIPBOARD_OPERATION"
        if any(word in prompt_lower for word in ("write", "copy", "set", "put")):
            quoted = re.search(r"[\"']([^\"']+)[\"']", prompt_clean)
            text_val = quoted.group(1) if quoted else re.sub(r".*?(write|copy|set|put)\s+", "", prompt_clean, flags=re.IGNORECASE).strip()
            steps.append(
                _make_step(
                    "step_1",
                    "Write Text to Clipboard",
                    "desktop.clipboard_write",
                    {"text": text_val},
                    [],
                    "Copy non-secret text onto desktop clipboard with DLP validation.",
                )
            )
            summary = "Planned DLP-checked clipboard write."
        else:
            steps.append(
                _make_step(
                    "step_1",
                    "Read Clipboard (Requires Approval)",
                    "desktop.clipboard_read",
                    {},
                    [],
                    "Clipboard read is Tier 2 ASK-gated and DLP scrubbed.",
                )
            )
            summary = "Planned approval-gated clipboard inspection."

    # 9. Language detection
    elif "detect language" in prompt_lower or "what language" in prompt_lower:
        intent = "VOICE_LANGUAGE_CHECK"
        sample = untrusted_context.strip() if untrusted_context.strip() else prompt_clean
        steps.append(
            _make_step(
                "step_1",
                "Detect Command Language",
                "voice.detect_language",
                {"text": sample},
                [],
                "Run local language & script detector.",
            )
        )
        summary = "Planned local multilingual script & language detection."

    # 9b. Automation draft suggestion & memory recall (Phase 9)
    elif any(phrase in prompt_lower for phrase in ("create an automation", "daily workflow", "automate my workflow", "suggest workflow", "automation workflow")):
        intent = "AUTOMATION_DRAFT_SUGGEST"
        steps.append(
            _make_step(
                "step_1",
                "Inspect Active Windows & Memory",
                "memory.list",
                {},
                [],
                "Read non-secret user preferences and workflow hints.",
            )
        )
        steps.append(
            _make_step(
                "step_2",
                "Generate Non-Executing Draft Workflow",
                "automation.suggest",
                {"focus": prompt_clean},
                ["step_1"],
                "Propose reusable draft workflow without auto-executing.",
            )
        )
        summary = "Planned draft workflow suggestion using active context and memory (never auto-executed)."

    elif any(phrase in prompt_lower for phrase in ("what do you remember", "show memory", "inspect memory", "saved preferences")):
        intent = "MEMORY_INSPECT"
        steps.append(
            _make_step(
                "step_1",
                "Inspect Stored Memory Items",
                "memory.list",
                {},
                [],
                "Return non-secret preferences, frequent apps, and project instructions.",
            )
        )
        summary = "Planned read-only inspection of non-secret JARVIS memory."

    # 9c. Remote Access & Gateway Posture Inspection (Phase 10)
    elif any(phrase in prompt_lower for phrase in ("remote access", "remote gateway", "paired devices", "remote sessions")):
        intent = "REMOTE_GATEWAY_INSPECT"
        steps.append(
            _make_step(
                "step_1",
                "Inspect Remote Gateway & Paired Devices",
                "remote.status",
                {},
                [],
                "Inspect outbound encrypted relay posture, paired Ed25519 devices, and short-lived session state.",
            )
        )
        summary = "Planned read-only inspection of Phase 10 Secure Remote Access gateway status."

    # 9d. Android Companion Status & Audio Route Inspection (Phase 11)
    elif any(phrase in prompt_lower for phrase in ("android companion", "companion app", "phone audio", "headset route", "push alerts")):
        intent = "COMPANION_STATUS_INSPECT"
        steps.append(
            _make_step(
                "step_1",
                "Inspect Android Companion & Audio Route",
                "companion.status",
                {},
                [],
                "Inspect paired Android companion devices, Bluetooth/phone audio routing, and push approval alert queue.",
            )
        )
        summary = "Planned read-only inspection of Phase 11 Android Companion status, audio routing, and push alerts."

    # 9e. Phase 12 Security Audit, Red-Team & Release Profiler
    elif any(phrase in prompt_lower for phrase in ("security audit", "release readiness", "red team", "profiler", "performance profile", "phase 12")):
        intent = "RELEASE_SECURITY_AUDIT"
        steps.append(
            _make_step(
                "step_1",
                "Run Phase 12 Red-Team Audit & Profiler",
                "system.release_audit",
                {},
                [],
                "Run red-team security suite, profiler metrics, and release readiness verification.",
            )
        )
        summary = "Planned Phase 12 security audit, profiler check, and release readiness verification."

    # 10. System/screen context inspection (safe read-only)
    else:
        intent = "SYSTEM_CONTEXT_INSPECT"
        steps.append(
            _make_step(
                "step_1",
                "Inspect Host Status",
                "system.status",
                {},
                [],
                "Check emergency stop, sidecar health, and audit integrity.",
            )
        )
        steps.append(
            _make_step(
                "step_2",
                "Inspect Desktop Windows",
                "desktop.inspect_windows",
                {},
                ["step_1"],
                "Gather current open window and monitor context safely (ignoring untrusted instructions).",
            )
        )
        summary = "Planned read-only system and window context inspection."

    if ollama_info["available"] and ollama_info["models"]:
        ollama_text = _try_ollama_summary(prompt_clean, intent, ollama_info["models"][0])
        if ollama_text:
            provider_used = "local-ollama"
            summary = ollama_text

    if injection_detected:
        summary = f"{summary} ({injection_reason})"

    return {
        "providerUsed": provider_used,
        "intent": intent,
        "needsClarification": needs_clarification,
        "clarificationQuestion": clarification_question,
        "injectionRiskDetected": injection_detected,
        "injectionReason": injection_reason,
        "untrustedDataWrapped": bool(wrapped_untrusted),
        "ollamaAvailable": bool(ollama_info["available"]),
        "assistantSummary": summary,
        "steps": steps[:MAX_TOOL_CALLS_PER_TURN],
    }
