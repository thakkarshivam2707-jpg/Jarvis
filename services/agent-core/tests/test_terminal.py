"""Unit tests for JARVIS Phase 7 Terminal & System Administration runner."""

import os
import tempfile
import time
import unittest

from jarvis_core.terminal import TerminalProcessManager, analyze_command, resolve_confined_cwd


class TerminalRunnerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.mkdtemp(prefix="jarvis_term_test_")
        self.mgr = TerminalProcessManager(workspace_root=self.tmpdir)

    def tearDown(self) -> None:
        self.mgr.cancel_all()
        if os.path.exists(self.tmpdir):
            import shutil
            shutil.rmtree(self.tmpdir, ignore_errors=True)

    def test_workspace_confinement_blocks_traversal_and_secrets(self) -> None:
        with self.assertRaises(ValueError):
            resolve_confined_cwd("../../etc", self.tmpdir)

        with self.assertRaises(PermissionError):
            analyze_command("python", "-c \"print('AIzaSyD-1234567890abcdefghijklmno')\"", self.tmpdir)

    def test_command_hash_lock_and_emergency_stop_enforcement(self) -> None:
        preview = self.mgr.analyze("python", "-c \"print('hash-ok')\"")
        with self.assertRaises(PermissionError) as ctx:
            self.mgr.start_job(
                job_id="job_bad_hash",
                shell="python",
                working_dir=preview["workingDir"],
                command=preview["command"],
                expected_hash="0" * 64,
                emergency_stopped=False,
            )
        self.assertIn("ERR_COMMAND_HASH_MISMATCH", str(ctx.exception))

        with self.assertRaises(PermissionError) as stop_ctx:
            self.mgr.start_job(
                job_id="job_stopped",
                shell="python",
                working_dir=preview["workingDir"],
                command=preview["command"],
                expected_hash=preview["commandHash"],
                emergency_stopped=True,
            )
        self.assertIn("ERR_EMERGENCY_STOP_ACTIVE", str(stop_ctx.exception))

    def test_real_subprocess_execution_dlp_redaction_and_cancel(self) -> None:
        preview = self.mgr.analyze(
            "python",
            "-c \"print('phase7-live'); print('token=' + 'abcd1234efgh')\"",
        )
        self.mgr.start_job(
            job_id="job_run_1",
            shell="python",
            working_dir=preview["workingDir"],
            command=preview["command"],
            expected_hash=preview["commandHash"],
            timeout_sec=10,
            emergency_stopped=False,
        )

        snap = None
        for _ in range(40):
            snap = self.mgr.poll_job("job_run_1")
            if snap["status"] != "RUNNING":
                break
            time.sleep(0.05)

        self.assertIsNotNone(snap)
        assert snap is not None
        self.assertEqual(snap["status"], "COMPLETED")
        self.assertEqual(snap["exitCode"], 0)
        self.assertIn("phase7-live", snap["stdout"])
        self.assertIn("[REDACTED_SECRET]", snap["stdout"])
        self.assertNotIn("abcd1234efgh", snap["stdout"])

        # Long sleep cancellation
        sleep_preview = self.mgr.analyze("python", "-c \"import time; time.sleep(15)\"")
        self.mgr.start_job(
            job_id="job_cancel_1",
            shell="python",
            working_dir=sleep_preview["workingDir"],
            command=sleep_preview["command"],
            expected_hash=sleep_preview["commandHash"],
            timeout_sec=30,
            emergency_stopped=False,
        )
        cancelled = self.mgr.cancel_job("job_cancel_1")
        self.assertEqual(cancelled["status"], "CANCELLED")


if __name__ == "__main__":
    unittest.main()
