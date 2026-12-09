"""Phase 1 unit tests for JARVIS Python sidecar security and lifecycle."""

import json
import unittest

from jarvis_core.main import SidecarRuntime
from jarvis_core.security import compute_command_hash, compute_hmac, redact_secrets, verify_hmac


class SidecarSecurityTests(unittest.TestCase):
    def setUp(self) -> None:
        self.secret = b"0123456789abcdef0123456789abcdef"
        self.runtime = SidecarRuntime(self.secret)

    def _sign_request(self, req_id: str, seq: int, method: str, payload: dict) -> str:
        canonical = json.dumps(
            {"id": req_id, "seq": seq, "method": method, "payload": payload},
            separators=(",", ":"),
            sort_keys=True,
        )
        frame = {
            "id": req_id,
            "seq": seq,
            "method": method,
            "payload": payload,
            "hmac": compute_hmac(self.secret, canonical),
        }
        return json.dumps(frame)

    def test_valid_handshake_and_health(self) -> None:
        hs = self.runtime.handle_frame(
            self._sign_request("1", 1, "core.handshake", {"challenge": "abc"})
        )
        self.assertTrue(hs["ok"])
        self.assertTrue(
            verify_hmac(self.secret, "handshake:abc", hs["result"]["hmacResponse"])
        )

        health = self.runtime.handle_frame(self._sign_request("2", 2, "core.health", {}))
        self.assertTrue(health["ok"])
        self.assertEqual(health["result"]["status"], "READY")

    def test_rejects_invalid_hmac_and_replay(self) -> None:
        bad_frame = json.dumps(
            {"id": "1", "seq": 1, "method": "core.health", "payload": {}, "hmac": "deadbeef"}
        )
        res = self.runtime.handle_frame(bad_frame)
        self.assertFalse(res["ok"])
        self.assertEqual(res["error"]["code"], "ERR_AUTH_INVALID")

        # Valid seq 1 succeeds
        ok_res = self.runtime.handle_frame(self._sign_request("2", 1, "core.health", {}))
        self.assertTrue(ok_res["ok"])

        # Replayed seq 1 fails
        replay = self.runtime.handle_frame(self._sign_request("3", 1, "core.health", {}))
        self.assertFalse(replay["ok"])
        self.assertEqual(replay["error"]["code"], "ERR_AUTH_INVALID")

    def test_emergency_stop_and_unimplemented_phase_gate(self) -> None:
        stop_res = self.runtime.handle_frame(
            self._sign_request("1", 1, "core.emergency_stop", {})
        )
        self.assertTrue(stop_res["ok"])
        self.assertTrue(stop_res["result"]["emergencyStopped"])

        gate_res = self.runtime.handle_frame(
            self._sign_request("2", 2, "terminal.execute", {"cmd": "dir"})
        )
        self.assertFalse(gate_res["ok"])
        self.assertEqual(gate_res["error"]["code"], "ERR_PERMISSION_DENIED")

    def test_dlp_secret_redaction_and_command_hash_lock(self) -> None:
        sample = "token=sk-1234567890abcdef1234 and AIzaSyDummyKeyValue1234567890"
        result = redact_secrets(sample)
        self.assertGreaterEqual(result.redacted_count, 2)
        self.assertNotIn("sk-1234567890", result.sanitized)
        self.assertNotIn("AIzaSyDummyKeyValue", result.sanitized)

        h1 = compute_command_hash("powershell", "C:\\proj", "git status")
        h2 = compute_command_hash("powershell", "C:\\proj", "git status ")
        self.assertNotEqual(h1, h2)


if __name__ == "__main__":
    unittest.main()
