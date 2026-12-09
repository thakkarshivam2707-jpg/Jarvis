"""Phase 4 unit tests for Windows Desktop Control, allowlists, multi-monitor math, and DLP."""

import unittest

from jarvis_core.desktop.controller import DesktopController, MonitorState, normalized_to_monitor_px


class DesktopControllerTests(unittest.TestCase):
    def test_multi_monitor_coordinate_mapping(self) -> None:
        mon2 = MonitorState("mon_2", "Secondary", 1920, 0, 2560, 1440, 1.25, False)
        px, py = normalized_to_monitor_px(0.5, 0.5, mon2)
        self.assertGreaterEqual(px, 1920)
        self.assertLess(px, 1920 + 2560)
        self.assertGreaterEqual(py, 0)
        self.assertLess(py, 1440)

    def test_allowlist_and_emergency_stop_enforcement(self) -> None:
        ctrl = DesktopController()
        # Non-allowlisted executable rejected
        with self.assertRaises(PermissionError):
            ctrl.execute_action(
                "app.launch",
                {"executable": "powershell.exe"},
                allowed_executables=["code.exe", "notepad.exe"],
                emergency_stopped=False,
            )

        # Allowlisted executable permitted
        snap = ctrl.execute_action(
            "app.launch",
            {"executable": "code.exe"},
            allowed_executables=["code.exe", "notepad.exe"],
            emergency_stopped=False,
        )
        self.assertIn("code.exe", snap["lastActionResult"])

        # Emergency stop blocks all actions
        with self.assertRaises(PermissionError):
            ctrl.execute_action(
                "mouse.click",
                {"x": 0.5, "y": 0.5},
                allowed_executables=["code.exe"],
                emergency_stopped=True,
            )

    def test_window_move_resize_and_dlp_clipboard_guard(self) -> None:
        ctrl = DesktopController()
        snap = ctrl.execute_action(
            "window.move_to_monitor",
            {"hwnd": "0x002B04", "monitorId": "mon_2"},
            allowed_executables=[],
            emergency_stopped=False,
        )
        moved = next(w for w in snap["windows"] if w["hwnd"] == "0x002B04")
        self.assertEqual(moved["monitorId"], "mon_2")
        self.assertGreaterEqual(moved["x"], 1920)

        # Secret writing to clipboard or keyboard is blocked
        with self.assertRaises(PermissionError):
            ctrl.execute_action(
                "clipboard.write",
                {"text": "ghp_1234567890abcdef1234567890abcdef"},
                allowed_executables=[],
                emergency_stopped=False,
            )
        with self.assertRaises(PermissionError):
            ctrl.execute_action(
                "keyboard.type",
                {"text": "AIzaSyDummySecretValue1234567890"},
                allowed_executables=[],
                emergency_stopped=False,
            )


if __name__ == "__main__":
    unittest.main()
