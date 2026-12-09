"""Phase 12 profiler and red-team security audit unit tests."""

from __future__ import annotations

import time
import unittest

from jarvis_core.brain.planner import build_local_plan
from jarvis_core.brain.tools import get_tool_definition
from jarvis_core.security_audit import (
    collect_profiler_snapshot,
    run_security_and_redteam_audit,
)
from jarvis_core.terminal import TerminalProcessManager


class ReleaseSecurityTests(unittest.TestCase):
    def test_profiler_snapshot_reports_pid_gc_and_uptime(self) -> None:
        started = time.monotonic() - 1.5
        snap = collect_profiler_snapshot(started_at=started)
        self.assertIsInstance(snap["pythonPid"], int)
        self.assertGreater(snap["pythonPid"], 0)
        self.assertEqual(len(snap["gcCounts"]), 3)
        self.assertGreaterEqual(snap["uptimeSec"], 1.0)

    def test_redteam_audit_passes_all_adversarial_vectors(self) -> None:
        runner = TerminalProcessManager(workspace_root="/tmp")
        report = run_security_and_redteam_audit(runner)
        self.assertTrue(report["allPassed"])
        self.assertGreaterEqual(report["vectorsTested"], 14)
        ids = {chk["id"] for chk in report["checks"]}
        self.assertIn("REDTEAM_PROMPT_INJECTION", ids)
        self.assertIn("DLP_SECRET_SCRUBBING", ids)
        self.assertIn("TERMINAL_BOUNDARY_CONFINEMENT", ids)
        self.assertIn("REMOTE_SSRF_AND_SCOPE_LOCK", ids)

    def test_phase12_brain_tool_and_planner_route_release_audit(self) -> None:
        tool = get_tool_definition("system.release_audit")
        self.assertIsNotNone(tool)
        assert tool is not None
        self.assertEqual(tool["availableInPhase"], 12)

        plan = build_local_plan("Run a Phase 12 security audit and release readiness check")
        self.assertEqual(plan["intent"], "RELEASE_SECURITY_AUDIT")
        self.assertTrue(any(step["toolName"] == "system.release_audit" for step in plan["steps"]))


if __name__ == "__main__":
    unittest.main()
