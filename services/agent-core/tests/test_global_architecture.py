"""Automated tests for Global System-Wide Gesture, Voice, Active Context, Router & Security Gates."""

import os
import tempfile
import unittest

from jarvis_core.desktop.controller import DesktopController, classify_app_category
from jarvis_core.gesture.state_machine import GestureStateMachine
from jarvis_core.main import SidecarRuntime
from jarvis_core.router import SharedCommandRouter
from jarvis_core.vision.background_service import BackgroundGestureService
from jarvis_core.vision.camera_manager import CameraLifecycleManager
from jarvis_core.voice.manager import VoiceLifecycleManager


def _make_hand(span: float = 0.20) -> list[dict]:
    wy = 0.8
    pts = [{"x": 0.5, "y": wy, "z": 0.0} for _ in range(21)]
    pts[0] = {"x": 0.5, "y": wy, "z": 0.0}
    pts[4] = {"x": 0.31, "y": wy - 0.24, "z": 0.0}
    pts[5] = {"x": 0.45, "y": wy - span * 0.9, "z": 0.0}
    pts[8] = {"x": 0.44, "y": wy - 0.44, "z": 0.0}
    pts[9] = {"x": 0.50, "y": wy - span, "z": 0.0}
    pts[12] = {"x": 0.50, "y": wy - 0.46, "z": 0.0}
    pts[13] = {"x": 0.55, "y": wy - span * 0.9, "z": 0.0}
    pts[16] = {"x": 0.56, "y": wy - 0.43, "z": 0.0}
    pts[17] = {"x": 0.60, "y": wy - span * 0.75, "z": 0.0}
    pts[20] = {"x": 0.62, "y": wy - 0.36, "z": 0.0}
    return pts


class GlobalArchitectureTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.cal_path = os.path.join(self._tmp.name, "cal.json")
        self.desktop = DesktopController()
        self.camera = CameraLifecycleManager()
        self.fsm = GestureStateMachine()
        self.bg_gesture = BackgroundGestureService(self.camera, self.fsm, self.desktop)
        self.voice = VoiceLifecycleManager()
        self.router = SharedCommandRouter()
        self.default_controls = {
            "globalVoiceControl": True,
            "globalGestureControl": True,
            "wakeWordDetection": True,
            "pushToTalk": True,
            "backgroundOperation": True,
            "activeMicrophone": "System Default",
            "activeCamera": "default",
            "globalEmergencyStop": False,
        }

    def tearDown(self) -> None:
        self.bg_gesture.stop()
        self._tmp.cleanup()

    def test_persistent_background_gesture_service_preserves_calibration_and_isolates_switches(self) -> None:
        self.camera.calibrate_from_frames([_make_hand(0.21) for _ in range(30)], confidences=[0.95] * 30)
        status = self.bg_gesture.start(device_index=0, device_label="HD Webcam")
        self.assertTrue(status["running"])
        self.assertTrue(status["calibrationPreserved"])

        # Turning off gesture switch stops gesture execution cleanly while keeping calibration
        paused = self.bg_gesture.update_switches(global_gesture_control=False)
        self.assertFalse(paused["running"])
        self.assertEqual(paused["pauseReason"], "GLOBAL_GESTURE_DISABLED")
        self.assertTrue(paused["calibrationPreserved"])

        resumed = self.bg_gesture.update_switches(global_gesture_control=True)
        self.assertTrue(resumed["running"])
        self.assertIsNone(resumed["pauseReason"])

    def test_canonical_command_router_unifies_voice_gesture_and_text(self) -> None:
        res_voice = self.router.resolve_and_execute(
            modality="voice",
            raw_input="Jarvis, switch to my previous window.",
            desktop=self.desktop,
            controls=self.default_controls,
            trigger_source="WAKE_WORD",
        )
        res_gesture = self.router.resolve_and_execute(
            modality="gesture",
            raw_input="SWIPE_LEFT",
            desktop=self.desktop,
            controls=self.default_controls,
            trigger_source="GESTURE",
        )
        res_text = self.router.resolve_and_execute(
            modality="text",
            raw_input="switch to previous window",
            desktop=self.desktop,
            controls=self.default_controls,
            trigger_source="TEXT",
        )

        self.assertTrue(res_voice["accepted"])
        self.assertTrue(res_gesture["accepted"])
        self.assertTrue(res_text["accepted"])
        self.assertEqual(res_voice["intent"], "WINDOW_SWITCH_PREVIOUS")
        self.assertEqual(res_gesture["intent"], "WINDOW_SWITCH_PREVIOUS")
        self.assertEqual(res_text["intent"], "WINDOW_SWITCH_PREVIOUS")
        self.assertEqual(res_voice["params"], {"keys": ["Alt", "Tab"]})
        self.assertEqual(res_gesture["params"], {"keys": ["Alt", "Tab"]})
        self.assertEqual(res_text["params"], {"keys": ["Alt", "Tab"]})

    def test_active_window_context_gates_contextual_commands(self) -> None:
        self.assertEqual(classify_app_category("excel.exe", "Budget.xlsx - Excel"), "spreadsheet")
        self.assertEqual(classify_app_category("chrome.exe", "Docs - Google Chrome"), "browser")
        self.assertEqual(classify_app_category("Code.exe", "app.tsx - Visual Studio Code"), "editor")

        # Excel allows select current column
        self.desktop.set_test_context(active_process="excel.exe", active_title="Budget.xlsx - Excel")
        ok_excel = self.router.resolve_and_execute(
            modality="voice",
            raw_input="select current column",
            desktop=self.desktop,
            controls=self.default_controls,
        )
        self.assertTrue(ok_excel["accepted"])
        self.assertEqual(ok_excel["params"], {"keys": ["Ctrl", "Space"]})

        # Chrome rejects select current column, allows open a new tab
        self.desktop.set_test_context(active_process="chrome.exe", active_title="New Tab - Google Chrome")
        denied_col = self.router.resolve_and_execute(
            modality="voice",
            raw_input="select current column",
            desktop=self.desktop,
            controls=self.default_controls,
        )
        self.assertFalse(denied_col["accepted"])
        self.assertEqual(denied_col["errorCode"], "ERR_CONTEXT_UNSUPPORTED")

        ok_tab = self.router.resolve_and_execute(
            modality="voice",
            raw_input="open a new tab",
            desktop=self.desktop,
            controls=self.default_controls,
        )
        self.assertTrue(ok_tab["accepted"])
        self.assertEqual(ok_tab["params"], {"keys": ["Ctrl", "T"]})

        # VS Code allows integrated terminal
        self.desktop.set_test_context(active_process="Code.exe", active_title="main.py - Visual Studio Code")
        ok_term = self.router.resolve_and_execute(
            modality="voice",
            raw_input="open integrated terminal",
            desktop=self.desktop,
            controls=self.default_controls,
        )
        self.assertTrue(ok_term["accepted"])
        self.assertEqual(ok_term["params"], {"keys": ["Ctrl", "Grave"]})

    def test_security_gates_audio_origin_lock_screen_destructive_and_offline_estop(self) -> None:
        # 1. Reject web_media and tts_loopback audio origins
        for origin in ("web_media", "tts_loopback", "system_audio"):
            blocked = self.router.resolve_and_execute(
                modality="voice",
                raw_input="Jarvis, open VS Code",
                desktop=self.desktop,
                controls=self.default_controls,
                audio_origin=origin,
            )
            self.assertFalse(blocked["accepted"])
            self.assertEqual(blocked["errorCode"], "ERR_UNTRUSTED_AUDIO_ORIGIN")

        # 2. Windows Lock Screen disables desktop execution
        self.desktop.set_test_context(is_lock_screen=True)
        locked = self.router.resolve_and_execute(
            modality="gesture",
            raw_input="PINCH_CLICK",
            desktop=self.desktop,
            controls=self.default_controls,
        )
        self.assertFalse(locked["accepted"])
        self.assertEqual(locked["errorCode"], "ERR_LOCK_SCREEN_ACTIVE")
        with self.assertRaisesRegex(PermissionError, "ERR_LOCK_SCREEN_ACTIVE"):
            self.desktop.execute_action("mouse.click", {"x": 0.5, "y": 0.5}, [], False)
        self.desktop.set_test_context(is_lock_screen=False)

        # 3. Destructive voice commands in background require explicit confirmation
        bg_destructive = self.router.resolve_and_execute(
            modality="voice",
            raw_input="delete all temp files",
            desktop=self.desktop,
            controls=self.default_controls,
            background_context=True,
            confirmed=False,
        )
        self.assertFalse(bg_destructive["accepted"])
        self.assertTrue(bg_destructive["requiresConfirmation"])
        self.assertEqual(bg_destructive["errorCode"], "ERR_CONFIRMATION_REQUIRED")

        # 4. Emergency stop works offline even when voice/gesture switches are off
        controls_off = {**self.default_controls, "globalVoiceControl": False}
        estop = self.router.resolve_and_execute(
            modality="voice",
            raw_input="emergency stop",
            desktop=self.desktop,
            controls=controls_off,
        )
        self.assertTrue(estop["accepted"])
        self.assertEqual(estop["intent"], "EMERGENCY_STOP")

    def test_bluetooth_disconnect_and_auto_recovery(self) -> None:
        s1 = self.voice.start_mic(
            mode="WAKE_WORD",
            device_label="Sony WH-1000XM5 Bluetooth Hands-Free",
            emergency_stopped=False,
            device_id="bt-1",
            is_bluetooth=True,
        )
        self.assertTrue(s1["micActive"])
        self.assertTrue(s1["bluetoothDeviceActive"])

        s2 = self.voice.handle_device_event(
            event_type="DISCONNECTED",
            device_id="bt-1",
            device_label="Sony WH-1000XM5 Bluetooth Hands-Free",
            is_bluetooth=True,
        )
        self.assertTrue(s2["micActive"])
        self.assertEqual(s2["recoveryStatus"], "FALLBACK_ACTIVE")
        self.assertEqual(s2["deviceLabel"], "System Default Microphone")
        self.assertEqual(s2["reconnectCount"], 1)

        s3 = self.voice.handle_device_event(
            event_type="RECONNECTED",
            device_id="bt-1",
            device_label="Sony WH-1000XM5 Bluetooth Hands-Free",
            is_bluetooth=True,
        )
        self.assertTrue(s3["micActive"])
        self.assertEqual(s3["recoveryStatus"], "READY")
        self.assertTrue(s3["bluetoothDeviceActive"])
        self.assertEqual(s3["reconnectCount"], 2)

    def test_sidecar_runtime_core_shutdown_releases_hardware_and_inputs(self) -> None:
        runtime = SidecarRuntime(b"0123456789abcdef0123456789abcdef")
        runtime._voice.start_mic("WAKE_WORD", "Default Mic", False)
        runtime._background_gesture.start(device_index=0, device_label="Cam")
        runtime._desktop._held_buttons.add("left")

        # Verify core.shutdown handles cleanup cleanly via direct handler
        from jarvis_core.security import canonical_ipc_dumps, compute_hmac

        payload = {"reason": "unit test shutdown"}
        msg = {
            "id": "sd-1",
            "seq": 1,
            "method": "core.shutdown",
            "payload": payload,
        }
        import json

        msg["hmac"] = compute_hmac(
            runtime._secret,
            canonical_ipc_dumps(
                {"id": msg["id"], "seq": msg["seq"], "method": msg["method"], "payload": payload}
            ),
        )
        resp = runtime.handle_frame(json.dumps(msg))
        self.assertTrue(resp["ok"])
        self.assertTrue(resp["result"]["shutdown"])
        self.assertFalse(resp["result"]["cameraActive"])
        self.assertFalse(resp["result"]["micActive"])
        self.assertEqual(len(runtime._desktop._held_buttons), 0)


if __name__ == "__main__":
    unittest.main()
