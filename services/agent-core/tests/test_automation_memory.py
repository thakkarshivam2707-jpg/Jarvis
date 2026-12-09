"""Unit tests for JARVIS Phase 9 Automation Studio & Memory Safety Engine."""

import unittest

from jarvis_core.automation import AutomationSidecarEngine, validate_memory_entry


class AutomationAndMemoryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.engine = AutomationSidecarEngine()
        self.snapshot = {
            "monitors": [
                {"id": "mon_1", "name": "Primary", "isPrimary": True},
                {"id": "mon_2", "name": "Secondary", "isPrimary": False},
            ],
            "windows": [
                {
                    "hwnd": "0x002B04",
                    "title": "Visual Studio Code — jarvis",
                    "processName": "code.exe",
                    "monitorId": "mon_2",
                    "state": "maximized",
                    "focused": True,
                },
                {
                    "hwnd": "0x003C09",
                    "title": "Windows Terminal — PowerShell",
                    "processName": "wt.exe",
                    "monitorId": "mon_1",
                    "state": "normal",
                    "focused": False,
                },
            ],
            "uiaElements": [
                {"elementId": "uia_1", "name": "Explorer", "controlType": "Tree"}
            ],
        }

    def test_memory_blocks_secrets_with_err_secret_detected(self) -> None:
        ok = validate_memory_entry("preferred_editor", "Use Visual Studio Code on Secondary Monitor")
        self.assertTrue(ok["allowed"])

        for bad_sample in (
            "api_key=" + "AIzaSyDummySecretValue1234567890",
            "token=" + "ghp_1234567890abcdefghijklmnop",
            "password=" + "hunter2supersecret",
            "-----BEGIN RSA PRIVATE KEY-----\nABC\n-----END RSA PRIVATE KEY-----",
        ):
            with self.assertRaises(PermissionError) as ctx:
                validate_memory_entry("credential_note", bad_sample)
            self.assertIn("ERR_SECRET_DETECTED", str(ctx.exception))

    def test_deterministic_conditions_and_step_verification(self) -> None:
        passed = self.engine.evaluate_conditions(
            [
                {"id": "c1", "kind": "EMERGENCY_STOP_CLEAR", "value": ""},
                {"id": "c2", "kind": "APP_RUNNING", "value": "code.exe"},
                {"id": "c3", "kind": "TIME_AFTER", "value": "08:30"},
            ],
            self.snapshot,
            emergency_stopped=False,
            current_time_hhmm="09:15",
        )
        self.assertTrue(passed["passed"])

        failed_time = self.engine.evaluate_conditions(
            [{"id": "c3", "kind": "TIME_AFTER", "value": "10:00"}],
            self.snapshot,
            emergency_stopped=False,
            current_time_hhmm="09:15",
        )
        self.assertFalse(failed_time["passed"])

        failed_stop = self.engine.evaluate_conditions(
            [{"id": "c2", "kind": "APP_RUNNING", "value": "code.exe"}],
            self.snapshot,
            emergency_stopped=True,
        )
        self.assertFalse(failed_stop["passed"])

        ver_ok = self.engine.verify_step("WINDOW_FOCUSED", "code.exe", self.snapshot)
        self.assertTrue(ver_ok["verified"])
        ver_fail = self.engine.verify_step("WINDOW_EXISTS", "nonexistent.exe", self.snapshot)
        self.assertFalse(ver_fail["verified"])

    def test_proactive_suggestions_never_auto_execute(self) -> None:
        suggestions = self.engine.build_proactive_suggestions(
            desktop_snapshot=self.snapshot,
            workflows=[],
            memory_items=[
                {
                    "id": "mem_1",
                    "category": "frequent_app",
                    "key": "daily_terminal",
                    "content": "Open Windows Terminal beside VS Code",
                }
            ],
            emergency_stopped=False,
        )
        self.assertGreaterEqual(len(suggestions), 1)
        for sug in suggestions:
            self.assertIs(sug["autoExecute"], False)
            self.assertIn("draftWorkflow", sug)

        stopped_suggestions = self.engine.build_proactive_suggestions(
            desktop_snapshot=self.snapshot,
            workflows=[],
            memory_items=[],
            emergency_stopped=True,
        )
        self.assertEqual(stopped_suggestions, [])


if __name__ == "__main__":
    unittest.main()
