"""JARVIS Phase 1 Sidecar Process Entrypoint.

Communicates over line-delimited JSON-RPC via stdin/stdout when supervised by
the Host TCB (Rust Tauri Host or local Node Host Bridge). Every request is
authenticated with a per-boot HMAC-SHA256 secret and monotonic sequence number.
"""

from __future__ import annotations

import json
import os
import platform
import sys
import time
from typing import Any

from . import __version__
from .automation import AutomationSidecarEngine, validate_memory_entry
from .brain import build_local_plan, list_tools, probe_ollama
from .desktop.controller import DesktopController
from .gesture.state_machine import GestureStateMachine
from .remote import RemoteAccessGuard
from .router import SharedCommandRouter
from .screen import ScreenIntelligenceAnalyzer
from .security import canonical_ipc_dumps, compute_hmac, verify_hmac
from .security_audit import collect_profiler_snapshot, run_security_and_redteam_audit
from .terminal import TerminalProcessManager
from .vision.background_service import BackgroundGestureService
from .vision.camera_manager import CameraLifecycleManager
from .vision.landmarks import Landmark3D
from .voice.manager import VoiceLifecycleManager


def _normalize_json(val: Any) -> Any:
    if isinstance(val, float) and val.is_integer():
        return int(val)
    if isinstance(val, list):
        return [_normalize_json(v) for v in val]
    if isinstance(val, dict):
        return {k: _normalize_json(v) for k, v in val.items()}
    return val


class SidecarRuntime:
    def __init__(self, ipc_secret: bytes) -> None:
        self._secret = ipc_secret
        self._started_at = time.monotonic()
        self._last_seq = 0
        self._emergency_stopped = False
        self._camera = CameraLifecycleManager()
        self._gesture_fsm = GestureStateMachine()
        self._desktop = DesktopController()
        self._background_gesture = BackgroundGestureService(
            camera=self._camera,
            gesture_fsm=self._gesture_fsm,
            desktop=self._desktop,
        )
        self._voice = VoiceLifecycleManager()
        self._router = SharedCommandRouter()
        self._screen = ScreenIntelligenceAnalyzer()
        self._automation = AutomationSidecarEngine()
        self._remote = RemoteAccessGuard()
        workspace_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
        self._terminal = TerminalProcessManager(workspace_root=workspace_root)

    def handle_frame(self, raw_line: str) -> dict[str, Any]:
        try:
            frame = json.loads(raw_line)
        except json.JSONDecodeError:
            return self._error_response(None, "ERR_VALIDATION_FAILED", "Malformed JSON frame")

        msg_id = frame.get("id")
        seq = frame.get("seq")
        method = frame.get("method")
        payload = frame.get("payload", {})
        tag = frame.get("hmac", "")

        if not isinstance(seq, int) or seq <= self._last_seq:
            return self._error_response(
                msg_id,
                "ERR_AUTH_INVALID",
                f"[SEQ_REPLAY] Invalid or replayed sequence number (got={seq}, last={self._last_seq})",
            )

        try:
            canonical = canonical_ipc_dumps(
                {"id": msg_id, "seq": seq, "method": method, "payload": payload}
            )
        except ValueError as exc:
            return self._error_response(
                msg_id,
                "ERR_VALIDATION_FAILED",
                f"[CANONICAL_SERIALIZATION] {exc}",
            )

        if not isinstance(tag, str) or not verify_hmac(self._secret, canonical, tag):
            tag_len = len(tag) if isinstance(tag, str) else 0
            sys.stderr.write(
                f"[jarvis-sidecar] [REQUEST_VERIFY] HMAC verification failed for method={method} seq={seq} id={msg_id} canonicalBytes={len(canonical)} tagLen={tag_len}\n"
            )
            sys.stderr.flush()
            return self._error_response(
                msg_id,
                "ERR_AUTH_INVALID",
                f"[REQUEST_VERIFY] HMAC verification failed for method={method} seq={seq} (tagLen={tag_len}, canonicalBytes={len(canonical)})",
            )

        self._last_seq = seq

        if method == "core.handshake":
            challenge = str(payload.get("challenge", ""))
            return self._ok_response(
                msg_id,
                {
                    "pid": os.getpid(),
                    "version": __version__,
                    "pythonVersion": platform.python_version(),
                    "hmacResponse": compute_hmac(self._secret, f"handshake:{challenge}"),
                },
            )

        if method == "core.health":
            return self._ok_response(
                msg_id,
                {
                    "status": "STOPPED" if self._emergency_stopped else "READY",
                    "pid": os.getpid(),
                    "emergencyStopped": self._emergency_stopped,
                    "cameraActive": self._camera.active,
                    "protocolVersion": "1.0",
                    "pythonVersion": platform.python_version(),
                },
            )

        if method == "core.emergency_stop":
            self._emergency_stopped = True
            self._background_gesture.stop(reason="EMERGENCY_STOP")
            self._voice.stop_mic()
            halted_procs = self._terminal.cancel_all()
            return self._ok_response(
                msg_id,
                {
                    "haltedTasks": halted_procs,
                    "emergencyStopped": True,
                    "cameraActive": False,
                    "micActive": False,
                    "inputsReleased": True,
                },
            )

        if method == "core.reset_emergency_stop":
            self._emergency_stopped = False
            return self._ok_response(
                msg_id,
                {"emergencyStopped": False},
            )

        if method == "core.shutdown":
            bg_status = self._background_gesture.stop(reason="SHUTDOWN")
            self._voice.stop_mic()
            self._desktop.release_all_inputs()
            halted_procs = self._terminal.cancel_all()
            return self._ok_response(
                msg_id,
                {
                    "shutdown": True,
                    "cameraActive": bg_status["activeCamera"],
                    "micActive": self._voice.mic_active,
                    "inputsReleased": True,
                    "haltedTasks": halted_procs,
                },
            )

        if method == "vision.status":
            return self._ok_response(msg_id, self._camera.status())

        if method == "vision.background_state":
            if any(
                k in payload
                for k in ("globalGestureControl", "activeCamera", "backgroundOperation")
            ):
                res = self._background_gesture.update_switches(
                    global_gesture_control=payload.get("globalGestureControl"),
                    active_camera=payload.get("activeCamera"),
                    background_operation=payload.get("backgroundOperation"),
                    emergency_stopped=self._emergency_stopped,
                )
            else:
                res = self._background_gesture.status()
            return self._ok_response(msg_id, res)

        if method == "vision.start_camera":
            device_index = int(payload.get("deviceIndex", 0))
            device_label = str(payload.get("deviceLabel", "Local Webcam"))
            try:
                self._background_gesture.start(
                    device_index=device_index,
                    device_label=device_label,
                    emergency_stopped=self._emergency_stopped,
                    global_gesture_control=bool(payload.get("globalGestureControl", True)),
                    background_operation=bool(payload.get("backgroundOperation", True)),
                )
                return self._ok_response(msg_id, self._camera.status())
            except PermissionError as exc:
                msg = str(exc)
                code = "ERR_LOCK_SCREEN_ACTIVE" if "ERR_LOCK_SCREEN_ACTIVE" in msg else "ERR_EMERGENCY_STOP_ACTIVE"
                return self._error_response(msg_id, code, msg)

        if method == "vision.stop_camera":
            self._background_gesture.stop(reason="STOPPED")
            return self._ok_response(msg_id, self._camera.stop())

        if method == "vision.calibrate":
            try:
                frames = payload.get("frames")
                if isinstance(frames, list) and len(frames) > 0:
                    cal = self._camera.calibrate_from_frames(
                        raw_frames=frames,
                        confidences=payload.get("confidences"),
                        mirrored=payload.get("mirrored"),
                        max_hands=payload.get("maxHands"),
                        min_detection_confidence=payload.get("minDetectionConfidence"),
                        min_tracking_confidence=payload.get("minTrackingConfidence"),
                        roi_padding=payload.get("roiPadding"),
                        device_id=payload.get("deviceId"),
                        device_label=payload.get("deviceLabel"),
                        pointer_sensitivity=payload.get("pointerSensitivity"),
                        target_monitor_id=payload.get("targetMonitorId"),
                        global_desktop_control=payload.get("globalDesktopControl"),
                        stabilization_window_frames=payload.get("stabilizationWindowFrames"),
                    )
                elif isinstance(payload.get("landmarks"), list) and len(payload.get("landmarks")) > 0:
                    cal = self._camera.calibrate_from_landmarks(
                        raw_landmarks=payload.get("landmarks"),
                        mirrored=payload.get("mirrored"),
                        max_hands=payload.get("maxHands"),
                        min_detection_confidence=payload.get("minDetectionConfidence"),
                        min_tracking_confidence=payload.get("minTrackingConfidence"),
                        roi_padding=payload.get("roiPadding"),
                        device_id=payload.get("deviceId"),
                        device_label=payload.get("deviceLabel"),
                        pointer_sensitivity=payload.get("pointerSensitivity"),
                        target_monitor_id=payload.get("targetMonitorId"),
                        global_desktop_control=payload.get("globalDesktopControl"),
                        stabilization_window_frames=payload.get("stabilizationWindowFrames"),
                    )
                else:
                    cal = self._camera.restore_or_update_settings(
                        mirrored=payload.get("mirrored"),
                        max_hands=payload.get("maxHands"),
                        min_detection_confidence=payload.get("minDetectionConfidence"),
                        min_tracking_confidence=payload.get("minTrackingConfidence"),
                        roi_padding=payload.get("roiPadding"),
                        neutral_palm_span=payload.get("neutralPalmSpan"),
                        calibrated_at=payload.get("calibratedAt"),
                        calibration_sample_count=payload.get("calibrationSampleCount"),
                        calibration_rejected_count=payload.get("calibrationRejectedCount"),
                        calibration_variance=payload.get("calibrationVariance"),
                        device_id=payload.get("deviceId"),
                        device_label=payload.get("deviceLabel"),
                        pointer_sensitivity=payload.get("pointerSensitivity"),
                        target_monitor_id=payload.get("targetMonitorId"),
                        global_desktop_control=payload.get("globalDesktopControl"),
                        stabilization_window_frames=payload.get("stabilizationWindowFrames"),
                    )
                return self._ok_response(msg_id, cal)
            except (ValueError, TypeError) as exc:
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", str(exc))

        if method == "gesture.status":
            return self._ok_response(msg_id, self._gesture_fsm.status())

        if method == "gesture.reset":
            self._desktop.release_all_inputs()
            self._gesture_fsm.reset()
            return self._ok_response(msg_id, self._gesture_fsm.status())

        if method == "gesture.configure":
            updated = self._gesture_fsm.configure(
                enabled=payload.get("enabled"),
                emergency_paused=payload.get("emergencyPaused"),
                confidence_threshold=payload.get("confidenceThreshold"),
                debounce_ms=payload.get("debounceMs"),
                cooldown_ms=payload.get("cooldownMs"),
                pinch_threshold_ratio=payload.get("pinchThresholdRatio"),
                cursor_smoothing_beta=payload.get("cursorSmoothingBeta"),
                stabilization_window_frames=payload.get("stabilizationWindowFrames"),
                hand_loss_grace_ms=payload.get("handLossGraceMs"),
                drag_hold_ms=payload.get("dragHoldMs"),
            )
            return self._ok_response(msg_id, updated)

        if method == "gesture.evaluate":
            raw_hands = payload.get("hands", [])
            hands: list[list[Landmark3D]] = []
            for hand in raw_hands:
                hands.append([Landmark3D(x=p["x"], y=p["y"], z=p.get("z", 0.0)) for p in hand])
            ts = float(payload.get("timestampMs", 0.0))
            res = self._gesture_fsm.evaluate(
                hands=hands,
                timestamp_ms=ts,
                emergency_stopped=self._emergency_stopped,
                custom_templates=payload.get("customTemplates"),
                action_overrides=payload.get("actionOverrides"),
                tracking_confidence=float(payload.get("trackingConfidence", 1.0 if hands else 0.0)),
            )
            self._background_gesture.record_frame_evaluation(res)
            return self._ok_response(msg_id, res)

        if method == "desktop.status":
            return self._ok_response(msg_id, self._desktop.snapshot())

        if method == "desktop.active_context":
            return self._ok_response(msg_id, self._desktop.get_active_window_context())

        if method == "desktop.lock_status":
            return self._ok_response(msg_id, {"isLockScreen": self._desktop.is_workstation_locked()})

        if method == "desktop.set_test_context":
            try:
                ctx = self._desktop.set_test_context(
                    active_title=payload.get("activeTitle"),
                    active_process=payload.get("activeProcess"),
                    is_lock_screen=payload.get("isLockScreen"),
                    virtual_desktop_id=payload.get("virtualDesktopId"),
                )
                return self._ok_response(msg_id, ctx)
            except PermissionError as exc:
                return self._error_response(msg_id, "ERR_PERMISSION_DENIED", str(exc))

        if method == "desktop.check_app":
            app_name = str(payload.get("appName", "")).strip()
            if not app_name:
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", "appName is required.")
            return self._ok_response(msg_id, self._desktop.check_app_installed(app_name))

        if method == "desktop.web_search":
            url = str(payload.get("url", "")).strip()
            browser_name = payload.get("browserName")
            try:
                res = self._desktop.launch_browser_search(
                    url=url,
                    browser_name=str(browser_name) if browser_name else None,
                    emergency_stopped=self._emergency_stopped,
                )
                return self._ok_response(msg_id, res)
            except PermissionError as exc:
                return self._error_response(msg_id, "ERR_EMERGENCY_STOP_ACTIVE", str(exc))
            except ValueError as exc:
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", str(exc))

        if method == "desktop.execute":
            action = str(payload.get("action", ""))
            params = payload.get("params", {})
            allowed_exes = [str(x) for x in payload.get("allowedExecutables", [])]
            try:
                snap = self._desktop.execute_action(
                    action=action,
                    params=params if isinstance(params, dict) else {},
                    allowed_executables=allowed_exes,
                    emergency_stopped=self._emergency_stopped,
                )
                return self._ok_response(msg_id, snap)
            except PermissionError as exc:
                msg = str(exc)
                code = (
                    "ERR_SECRET_DETECTED"
                    if "ERR_SECRET_DETECTED" in msg
                    else "ERR_LOCK_SCREEN_ACTIVE"
                    if "ERR_LOCK_SCREEN_ACTIVE" in msg
                    else "ERR_EMERGENCY_STOP_ACTIVE"
                    if "ERR_EMERGENCY_STOP_ACTIVE" in msg
                    else "ERR_PERMISSION_DENIED"
                )
                return self._error_response(msg_id, code, msg)
            except ValueError as exc:
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", str(exc))

        if method == "voice.status":
            return self._ok_response(msg_id, self._voice.status())

        if method == "voice.start_mic":
            mode = str(payload.get("mode", "PUSH_TO_TALK"))
            device_label = str(payload.get("deviceLabel", "System Default Microphone"))
            device_id = str(payload.get("deviceId", "default"))
            is_bt = bool(payload.get("isBluetooth", False))
            try:
                return self._ok_response(
                    msg_id,
                    self._voice.start_mic(
                        mode,
                        device_label,
                        self._emergency_stopped,
                        device_id=device_id,
                        is_bluetooth=is_bt,
                    ),
                )
            except PermissionError as exc:
                return self._error_response(msg_id, "ERR_EMERGENCY_STOP_ACTIVE", str(exc))

        if method == "voice.stop_mic":
            return self._ok_response(msg_id, self._voice.stop_mic())

        if method == "voice.device_event":
            try:
                res = self._voice.handle_device_event(
                    event_type=str(payload.get("eventType", "")),
                    device_id=str(payload.get("deviceId", "default")),
                    device_label=str(payload.get("deviceLabel", "System Default Microphone")),
                    is_bluetooth=bool(payload.get("isBluetooth", False)),
                    fallback_device_id=str(payload.get("fallbackDeviceId", "default")),
                    fallback_device_label=str(payload.get("fallbackDeviceLabel", "System Default Microphone")),
                    emergency_stopped=self._emergency_stopped,
                )
                return self._ok_response(msg_id, res)
            except ValueError as exc:
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", str(exc))

        if method == "voice.capabilities":
            return self._ok_response(
                msg_id,
                self._voice.capabilities(
                    browser_stt_available=bool(payload.get("browserSttAvailable", False)),
                    browser_voices=payload.get("browserVoices")
                    if isinstance(payload.get("browserVoices"), list)
                    else None,
                ),
            )

        if method == "voice.detect":
            text = str(payload.get("text", ""))
            if not text.strip():
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", "Text is required for detection.")
            try:
                return self._ok_response(
                    msg_id,
                    self._voice.detect(
                        text=text,
                        wake_phrase=str(payload.get("wakePhrase", "jarvis")),
                        default_lang=str(payload.get("defaultLanguage", "en-US")),
                        audio_origin=str(payload.get("audioOrigin", "microphone")),
                    ),
                )
            except PermissionError as exc:
                return self._error_response(msg_id, "ERR_UNTRUSTED_AUDIO_ORIGIN", str(exc))

        if method == "router.resolve":
            try:
                controls = payload.get("controls") if isinstance(payload.get("controls"), dict) else {}
                if self._emergency_stopped:
                    controls = {**controls, "globalEmergencyStop": True}
                res = self._router.resolve_and_execute(
                    modality=str(payload.get("modality", "text")),
                    raw_input=str(payload.get("rawInput", "")),
                    desktop=self._desktop,
                    controls=controls,
                    background_context=bool(payload.get("backgroundContext", False)),
                    trigger_source=str(payload.get("triggerSource", "DIRECT")),
                    audio_origin=str(payload.get("audioOrigin", "microphone")),
                    confirmed=bool(payload.get("confirmed", False)),
                    allowed_executables=payload.get("allowedExecutables")
                    if isinstance(payload.get("allowedExecutables"), list)
                    else None,
                )
                if res.get("intent") == "EMERGENCY_STOP":
                    self._emergency_stopped = True
                    self._background_gesture.stop(reason="EMERGENCY_STOP")
                    self._voice.stop_mic()
                    self._terminal.cancel_all()
                return self._ok_response(msg_id, res)
            except PermissionError as exc:
                msg = str(exc)
                code = (
                    "ERR_LOCK_SCREEN_ACTIVE"
                    if "ERR_LOCK_SCREEN_ACTIVE" in msg
                    else "ERR_EMERGENCY_STOP_ACTIVE"
                    if "ERR_EMERGENCY_STOP_ACTIVE" in msg
                    else "ERR_PERMISSION_DENIED"
                )
                return self._error_response(msg_id, code, msg)

        if method == "brain.tools":
            ollama = probe_ollama() if bool(payload.get("checkOllama", False)) else {"available": False, "models": []}
            return self._ok_response(
                msg_id,
                {"tools": list_tools(), "ollamaAvailable": bool(ollama["available"]), "ollamaModels": ollama["models"]},
            )

        if method == "brain.plan":
            prompt = str(payload.get("prompt", "")).strip()
            if not prompt:
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", "Prompt is required for planning.")
            desktop_snap = self._desktop.snapshot()
            allowed_apps = payload.get("allowedApps") if isinstance(payload.get("allowedApps"), list) else []
            untrusted = str(payload.get("untrustedContext", ""))
            plan = build_local_plan(
                prompt=prompt,
                windows=desktop_snap.get("windows", []),
                monitors=desktop_snap.get("monitors", []),
                allowed_apps=allowed_apps,
                untrusted_context=untrusted,
                check_ollama=bool(payload.get("checkOllama", False)),
            )
            return self._ok_response(msg_id, plan)

        if method == "terminal.capabilities":
            return self._ok_response(msg_id, {"runners": self._terminal.capabilities()})

        if method == "terminal.analyze":
            try:
                res = self._terminal.analyze(
                    shell=str(payload.get("shell", "")),
                    command=str(payload.get("command", "")),
                    working_dir=payload.get("workingDir"),
                    purpose=payload.get("purpose"),
                    request_elevation=bool(payload.get("requestElevation", False)),
                )
                return self._ok_response(msg_id, res)
            except PermissionError as exc:
                msg = str(exc)
                code = "ERR_SECRET_DETECTED" if "ERR_SECRET_DETECTED" in msg else "ERR_PERMISSION_DENIED"
                return self._error_response(msg_id, code, msg)
            except ValueError as exc:
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", str(exc))

        if method == "terminal.start":
            try:
                res = self._terminal.start_job(
                    job_id=str(payload.get("jobId", "")),
                    shell=str(payload.get("shell", "")),
                    working_dir=str(payload.get("workingDir", "")),
                    command=str(payload.get("command", "")),
                    expected_hash=str(payload.get("expectedHash", "")),
                    timeout_sec=int(payload.get("timeoutSec", 30)),
                    request_elevation=bool(payload.get("requestElevation", False)),
                    emergency_stopped=self._emergency_stopped,
                )
                return self._ok_response(msg_id, res)
            except PermissionError as exc:
                msg = str(exc)
                code = (
                    "ERR_COMMAND_HASH_MISMATCH"
                    if "ERR_COMMAND_HASH_MISMATCH" in msg
                    else "ERR_EMERGENCY_STOP_ACTIVE"
                    if "ERR_EMERGENCY_STOP_ACTIVE" in msg
                    else "ERR_SECRET_DETECTED"
                    if "ERR_SECRET_DETECTED" in msg
                    else "ERR_PERMISSION_DENIED"
                )
                return self._error_response(msg_id, code, msg)
            except (ValueError, FileNotFoundError) as exc:
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", str(exc))

        if method == "terminal.poll":
            try:
                return self._ok_response(msg_id, self._terminal.poll_job(str(payload.get("jobId", ""))))
            except ValueError as exc:
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", str(exc))

        if method == "terminal.cancel":
            try:
                return self._ok_response(msg_id, self._terminal.cancel_job(str(payload.get("jobId", ""))))
            except ValueError as exc:
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", str(exc))

        if method == "screen.capabilities":
            return self._ok_response(
                msg_id,
                self._screen.capabilities(
                    browser_display_media=bool(payload.get("browserDisplayMediaSupported", False)),
                    cloud_vision_configured=bool(payload.get("cloudVisionConfigured", False)),
                ),
            )

        if method == "screen.analyze":
            try:
                res = self._screen.analyze_local(
                    source=str(payload.get("source", "ACTIVE_WINDOW_CONTEXT")),
                    question=str(payload.get("question", "Analyze what's happening on my screen.")),
                    desktop_snapshot=self._desktop.snapshot(),
                    image_base64=payload.get("imageBase64"),
                    mime_type=str(payload.get("mimeType", "image/png")),
                    ocr_hint_text=payload.get("ocrHintText"),
                    cropped=bool(payload.get("cropped", False)),
                    masked_regions_count=int(payload.get("maskedRegionsCount", 0)),
                    emergency_stopped=self._emergency_stopped,
                )
                return self._ok_response(msg_id, res)
            except PermissionError as exc:
                return self._error_response(msg_id, "ERR_EMERGENCY_STOP_ACTIVE", str(exc))
            except ValueError as exc:
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", str(exc))

        if method == "memory.validate":
            try:
                res = validate_memory_entry(
                    key=str(payload.get("key", "")),
                    content=str(payload.get("content", "")),
                )
                return self._ok_response(msg_id, res)
            except PermissionError as exc:
                return self._error_response(msg_id, "ERR_SECRET_DETECTED", str(exc))

        if method == "automation.evaluate_conditions":
            conditions = payload.get("conditions") if isinstance(payload.get("conditions"), list) else []
            res = self._automation.evaluate_conditions(
                conditions=conditions,
                desktop_snapshot=self._desktop.snapshot(),
                emergency_stopped=self._emergency_stopped,
                current_time_hhmm=payload.get("currentTimeHhmm"),
            )
            return self._ok_response(msg_id, res)

        if method == "automation.verify_step":
            res = self._automation.verify_step(
                verification_type=str(payload.get("verificationType", "NONE")),
                target=str(payload.get("target", "")),
                desktop_snapshot=self._desktop.snapshot(),
                extra_context=payload.get("extraContext")
                if isinstance(payload.get("extraContext"), dict)
                else None,
            )
            return self._ok_response(msg_id, res)

        if method == "automation.suggest":
            workflows = payload.get("workflows") if isinstance(payload.get("workflows"), list) else []
            memory_items = payload.get("memoryItems") if isinstance(payload.get("memoryItems"), list) else []
            suggestions = self._automation.build_proactive_suggestions(
                desktop_snapshot=self._desktop.snapshot(),
                workflows=workflows,
                memory_items=memory_items,
                emergency_stopped=self._emergency_stopped,
            )
            return self._ok_response(msg_id, {"suggestions": suggestions})

        if method == "remote.validate_config":
            try:
                res = self._remote.validate_config(payload.get("config") or {})
                return self._ok_response(msg_id, res)
            except PermissionError as exc:
                return self._error_response(msg_id, "ERR_PERMISSION_DENIED", str(exc))
            except ValueError as exc:
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", str(exc))

        if method == "remote.validate_command":
            try:
                res = self._remote.validate_command(
                    command_type=str(payload.get("commandType", "")),
                    token_scopes=list(payload.get("tokenScopes") or []),
                    tunnel_connected=bool(payload.get("tunnelConnected", False)),
                    device_status=str(payload.get("deviceStatus", "REVOKED")),
                    session_status=str(payload.get("sessionStatus", "REVOKED")),
                    token_expired=bool(payload.get("tokenExpired", True)),
                    emergency_stopped=self._emergency_stopped,
                )
                return self._ok_response(msg_id, res)
            except PermissionError as exc:
                msg = str(exc)
                code = (
                    "ERR_AUTH_INVALID"
                    if "ERR_AUTH_INVALID" in msg
                    else "ERR_APPROVAL_EXPIRED"
                    if "ERR_APPROVAL_EXPIRED" in msg
                    else "ERR_EMERGENCY_STOP_ACTIVE"
                    if "ERR_EMERGENCY_STOP_ACTIVE" in msg
                    else "ERR_PERMISSION_DENIED"
                )
                return self._error_response(msg_id, code, msg)
            except ValueError as exc:
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", str(exc))

        if method == "remote.audit_posture":
            checks = self._remote.audit_posture(
                config=payload.get("config") or {},
                devices=payload.get("devices") if isinstance(payload.get("devices"), list) else [],
                sessions=payload.get("sessions") if isinstance(payload.get("sessions"), list) else [],
                emergency_stopped=self._emergency_stopped,
            )
            return self._ok_response(msg_id, {"checks": checks})

        if method == "companion.validate_audio":
            try:
                res = self._remote.validate_companion_audio(
                    payload.get("route") or {},
                    emergency_stopped=self._emergency_stopped,
                )
                return self._ok_response(msg_id, res)
            except PermissionError as exc:
                msg = str(exc)
                code = (
                    "ERR_EMERGENCY_STOP_ACTIVE"
                    if "ERR_EMERGENCY_STOP_ACTIVE" in msg
                    else "ERR_SECRET_DETECTED"
                    if "ERR_SECRET_DETECTED" in msg
                    else "ERR_PERMISSION_DENIED"
                )
                return self._error_response(msg_id, code, msg)
            except ValueError as exc:
                return self._error_response(msg_id, "ERR_VALIDATION_FAILED", str(exc))

        if method == "companion.format_push_alert":
            alert = self._remote.build_push_alert(payload.get("approval") or {})
            return self._ok_response(msg_id, alert)

        if method == "system.profile":
            return self._ok_response(
                msg_id,
                collect_profiler_snapshot(started_at=self._started_at),
            )

        if method == "security.redteam_audit":
            return self._ok_response(
                msg_id,
                run_security_and_redteam_audit(self._terminal),
            )

        return self._error_response(
            msg_id,
            "ERR_PERMISSION_DENIED",
            f"Method '{method}' is not enabled yet.",
        )

    def _ok_response(self, msg_id: Any, result: dict[str, Any]) -> dict[str, Any]:
        normalized_result = _normalize_json(result)
        body = {"id": msg_id, "ok": True, "result": normalized_result}
        canonical = canonical_ipc_dumps(body)
        body["hmac"] = compute_hmac(self._secret, canonical)
        return body

    def _error_response(self, msg_id: Any, code: str, message: str) -> dict[str, Any]:
        body = {"id": msg_id, "ok": False, "error": {"code": code, "message": message}}
        canonical = canonical_ipc_dumps(_normalize_json(body))
        body["hmac"] = compute_hmac(self._secret, canonical)
        return body


def main() -> int:
    secret_hex = os.environ.get("JARVIS_IPC_SECRET", "")
    if not secret_hex:
        sys.stderr.write("JARVIS_IPC_SECRET missing; refusing unauthenticated startup.\n")
        return 1

    runtime = SidecarRuntime(bytes.fromhex(secret_hex))
    # Clear secret from process environment after reading into memory
    os.environ.pop("JARVIS_IPC_SECRET", None)

    for line in sys.stdin:
        stripped = line.strip()
        if not stripped:
            continue
        response = runtime.handle_frame(stripped)
        sys.stdout.write(json.dumps(response) + "\n")
        sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
