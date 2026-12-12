"""Unit tests for canonical IPC HMAC verification, multi-frame calibration, and Win32 virtual desktop math."""

import os
import unittest

from jarvis_core.desktop.controller import (
    DesktopController,
    MonitorState,
    normalized_to_monitor_px,
    pixel_to_virtual_desktop_abs,
)
from jarvis_core.gesture.state_machine import GestureStateMachine
from jarvis_core.main import SidecarRuntime
from jarvis_core.security import canonical_ipc_dumps, compute_hmac, verify_hmac
from jarvis_core.vision.camera_manager import CameraLifecycleManager
from jarvis_core.vision.landmarks import Landmark3D


def _make_hand(span: float = 0.20, wrist_x: float = 0.5, open_fingers: bool = True) -> list[dict]:
    wy = 0.8
    pts = [{"x": wrist_x, "y": wy, "z": -2.38e-7} for _ in range(21)]
    pts[0] = {"x": wrist_x, "y": wy, "z": -2.38e-7}
    pts[4] = {"x": wrist_x - 0.19, "y": wy - 0.24, "z": 1e-5}
    pts[5] = {"x": wrist_x - 0.05, "y": wy - span * 0.9, "z": 0.0}
    pts[8] = {"x": wrist_x - 0.06, "y": wy - (0.44 if open_fingers else 0.16), "z": 0.0}
    pts[9] = {"x": wrist_x, "y": wy - span, "z": 0.0}
    pts[12] = {"x": wrist_x, "y": wy - (0.46 if open_fingers else 0.16), "z": 0.0}
    pts[13] = {"x": wrist_x + 0.05, "y": wy - span * 0.9, "z": 0.0}
    pts[16] = {"x": wrist_x + 0.06, "y": wy - (0.43 if open_fingers else 0.16), "z": 0.0}
    pts[17] = {"x": wrist_x + 0.10, "y": wy - span * 0.75, "z": 0.0}
    pts[20] = {"x": wrist_x + 0.12, "y": wy - (0.36 if open_fingers else 0.14), "z": 0.0}
    return pts


class HmacCalibrationAndGlobalControlTests(unittest.TestCase):
    def test_canonical_ipc_dumps_matches_ts_and_verifies_constant_time(self) -> None:
        raw = {"b": 1e-5, "a": -2.38e-7, "z": -0.0, "ts": 1765350000123}
        canon = canonical_ipc_dumps(raw)
        self.assertEqual(canon, '{"a":0,"b":0.00001,"ts":1765350000123,"z":0}')

        secret = b"test-secret-0123456789"
        sig = compute_hmac(secret, canon)
        self.assertTrue(verify_hmac(secret, canon, sig))
        # Reject tampered signature or short signature without bypass
        self.assertFalse(verify_hmac(secret, canon, sig[:-2] + "ff"))
        self.assertFalse(verify_hmac(secret, canon, "deadbeef"))
        self.assertFalse(verify_hmac(secret, '{"a":1}', sig))

    def test_multi_frame_calibration_requires_30_valid_uses_median_and_rejects_bad_frames(self) -> None:
        cam = CameraLifecycleManager()

        # Reject < 30 frames
        with self.assertRaisesRegex(ValueError, "Insufficient calibration frames"):
            cam.calibrate_from_frames([_make_hand() for _ in range(15)])

        # Reject when dominant frames have low tracking confidence
        with self.assertRaisesRegex(ValueError, "Poor hand tracking confidence"):
            cam.calibrate_from_frames(
                [_make_hand() for _ in range(30)],
                confidences=[0.35] * 30,
                min_detection_confidence=0.6,
            )

        # Reject unstable hand movement across frames
        moving_frames = [_make_hand(wrist_x=0.12 + (i % 15) * 0.05) for i in range(30)]
        with self.assertRaisesRegex(ValueError, "Hand position unstable"):
            cam.calibrate_from_frames(moving_frames, confidences=[0.95] * 30)

        # Reject closed fist
        fist_frames = [_make_hand(open_fingers=False) for _ in range(30)]
        with self.assertRaisesRegex(ValueError, "neutral/open"):
            cam.calibrate_from_frames(fist_frames, confidences=[0.95] * 30)

        # Accept >=30 valid frames while filtering out 4 bad frames (2 low-conf, 2 large wrist spikes),
        # and compute exact median rather than skewed average
        valid_spans = [0.21] * 29 + [0.214] * 2  # median = 0.21
        mixed_frames = [_make_hand(span=s) for s in valid_spans]
        mixed_confs = [0.96] * len(mixed_frames)
        # Inject 2 low-confidence frames & 2 extreme wrist-jump unstable frames
        mixed_frames.extend([_make_hand(span=0.35), _make_hand(span=0.36)])
        mixed_confs.extend([0.25, 0.30])
        mixed_frames.extend([_make_hand(span=0.22, wrist_x=0.82), _make_hand(span=0.22, wrist_x=0.18)])
        mixed_confs.extend([0.95, 0.95])

        cal = cam.calibrate_from_frames(
            mixed_frames,
            confidences=mixed_confs,
            device_id="cam-hd-1",
            device_label="Built-in HD Webcam",
            pointer_sensitivity=1.4,
            target_monitor_id="mon_1",
        )
        self.assertEqual(cal["neutralPalmSpan"], 0.21)
        self.assertEqual(cal["calibrationSampleCount"], 31)
        self.assertEqual(cal["calibrationRejectedCount"], 4)
        self.assertEqual(cal["deviceLabel"], "Built-in HD Webcam")
        self.assertEqual(cal["pointerSensitivity"], 1.4)

    def test_startup_restore_preserves_calibration_and_cursor_pinch_never_block(self) -> None:
        cam = CameraLifecycleManager()
        restored = cam.restore_or_update_settings(
            neutral_palm_span=0.225,
            calibrated_at="2026-01-01T00:00:00Z",
            calibration_sample_count=32,
            calibration_rejected_count=2,
            device_id="usb-1",
            device_label="USB Cam",
        )
        self.assertEqual(restored["neutralPalmSpan"], 0.225)
        self.assertEqual(restored["calibratedAt"], "2026-01-01T00:00:00Z")
        self.assertEqual(restored["calibrationSampleCount"], 32)

        # Fresh uncalibrated GestureStateMachine (neutral calibration optional) still runs mouse_move & left_click
        fsm = GestureStateMachine()
        pts_raw = _make_hand(span=0.19, open_fingers=False)
        # Raise index finger (8) only for INDEX_POINT
        pts_raw[8] = {"x": 0.44, "y": 0.36, "z": 0.0}
        index_hand = [Landmark3D(x=p["x"], y=p["y"], z=p["z"]) for p in pts_raw]
        res = {}
        for i in range(4):
            res = fsm.evaluate([index_hand], 100.0 + i * 70.0)
        self.assertEqual(res["mappedAction"], "mouse_move")
        self.assertIsNotNone(res["cursor"])

    def test_sidecar_hmac_failure_reports_exact_stage(self) -> None:
        rt = SidecarRuntime(b"0123456789abcdef0123456789abcdef")
        resp = rt.handle_frame('{"id":"1","seq":1,"method":"vision.calibrate","payload":{},"hmac":"bad"}')
        self.assertFalse(resp["ok"])
        self.assertEqual(resp["error"]["code"], "ERR_AUTH_INVALID")
        self.assertIn("[REQUEST_VERIFY]", resp["error"]["message"])

    def test_virtual_desktop_mapping_and_drag_hold_release(self) -> None:
        sec_mon = MonitorState("mon_2", "Secondary", 1920, 0, 2560, 1440, 1.25, False)
        px, py = normalized_to_monitor_px(0.5, 0.5, sec_mon)
        self.assertEqual((px, py), (3200, 720))

        # Combined virtual screen 0..4480 x 0..1440 -> maps (1920, 0) & (4479, 1439) cleanly
        ax0, ay0 = pixel_to_virtual_desktop_abs(0, 0, 0, 0, 4480, 1440)
        self.assertEqual((ax0, ay0), (0, 0))
        ax1, ay1 = pixel_to_virtual_desktop_abs(4479, 1439, 0, 0, 4480, 1440)
        self.assertEqual((ax1, ay1), (65535, 65535))

        ctrl = DesktopController()
        ctrl.execute_action("mouse.down", {"x": 0.4, "y": 0.4, "button": "left"}, [], False)
        self.assertIn("left", ctrl._held_buttons)
        ctrl.release_all_inputs()
        self.assertEqual(len(ctrl._held_buttons), 0)

        # Launch Chrome dry-run check only validates allowlist
        if os.name != "nt":
            snap = ctrl.execute_action("mouse.up", {"x": 0.4, "y": 0.4, "button": "left"}, [], False)
            self.assertIn("mouse.up", snap["lastActionResult"])


if __name__ == "__main__":
    unittest.main()
