import unittest

from jarvis_core.brain.planner import build_local_plan
from jarvis_core.brain.tools import get_tool_definition
from jarvis_core.remote.gateway import (
    audit_remote_posture,
    format_approval_push_alert,
    validate_companion_audio_route,
    validate_gateway_config,
    validate_remote_command,
)


class RemoteAccessGuardTests(unittest.TestCase):
    def test_rejects_raw_ports_insecure_schemes_and_invalid_ttl(self) -> None:
        with self.assertRaises(PermissionError):
            validate_gateway_config(
                {
                    "relayMode": "WSS_E2EE_RELAY",
                    "relayUrl": "wss://relay.jarvis.local/tunnel",
                    "tokenTtlSec": 900,
                    "requireE2eeEnvelope": True,
                    "rawInboundPortsExposed": True,
                }
            )

        with self.assertRaises(ValueError):
            validate_gateway_config(
                {
                    "relayMode": "WSS_E2EE_RELAY",
                    "relayUrl": "ws://insecure.local/tunnel",
                    "tokenTtlSec": 900,
                    "requireE2eeEnvelope": True,
                    "rawInboundPortsExposed": False,
                }
            )

        with self.assertRaises(PermissionError):
            validate_gateway_config(
                {
                    "relayMode": "WSS_E2EE_RELAY",
                    "relayUrl": "wss://169.254.169.254/metadata",
                    "tokenTtlSec": 900,
                    "requireE2eeEnvelope": True,
                    "rawInboundPortsExposed": False,
                }
            )

        with self.assertRaises(ValueError):
            validate_gateway_config(
                {
                    "relayMode": "WSS_E2EE_RELAY",
                    "relayUrl": "wss://relay.jarvis.local/tunnel",
                    "tokenTtlSec": 86400,
                    "requireE2eeEnvelope": True,
                    "rawInboundPortsExposed": False,
                }
            )

        ok = validate_gateway_config(
            {
                "relayMode": "WIREGUARD_TUNNEL",
                "relayUrl": "wg://relay.jarvis.local:51820",
                "tokenTtlSec": 600,
                "requireE2eeEnvelope": True,
                "rawInboundPortsExposed": False,
            }
        )
        self.assertTrue(ok["valid"])
        self.assertFalse(ok["rawInboundPortsExposed"])

    def test_revocation_expiry_scope_and_terminal_parity_checks(self) -> None:
        # Revoked device
        with self.assertRaises(PermissionError):
            validate_remote_command(
                "status.read",
                ["status.read"],
                tunnel_connected=True,
                device_status="REVOKED",
                session_status="ACTIVE",
                token_expired=False,
                emergency_stopped=False,
            )

        # Revoked session
        with self.assertRaises(PermissionError):
            validate_remote_command(
                "status.read",
                ["status.read"],
                tunnel_connected=True,
                device_status="ACTIVE",
                session_status="REVOKED",
                token_expired=False,
                emergency_stopped=False,
            )

        # Expired token
        with self.assertRaises(PermissionError):
            validate_remote_command(
                "status.read",
                ["status.read"],
                tunnel_connected=True,
                device_status="ACTIVE",
                session_status="ACTIVE",
                token_expired=True,
                emergency_stopped=False,
            )

        # Missing scope
        with self.assertRaises(PermissionError):
            validate_remote_command(
                "approvals.decide",
                ["status.read"],
                tunnel_connected=True,
                device_status="ACTIVE",
                session_status="ACTIVE",
                token_expired=False,
                emergency_stopped=False,
            )

        # Emergency stop blocks remote mutations
        with self.assertRaises(PermissionError):
            validate_remote_command(
                "terminal.propose",
                ["terminal.propose"],
                tunnel_connected=True,
                device_status="ACTIVE",
                session_status="ACTIVE",
                token_expired=False,
                emergency_stopped=True,
            )

        # Valid terminal proposal enforces mandatory approval parity
        ok = validate_remote_command(
            "terminal.propose",
            ["status.read", "terminal.propose"],
            tunnel_connected=True,
            device_status="ACTIVE",
            session_status="ACTIVE",
            token_expired=False,
            emergency_stopped=False,
        )
        self.assertTrue(ok["authorized"])
        self.assertTrue(ok["requiresApproval"])

    def test_posture_audit_and_phase10_brain_tool(self) -> None:
        checks = audit_remote_posture(
            {
                "relayUrl": "wss://relay.jarvis.local/v1/outbound-tunnel",
                "tokenTtlSec": 900,
                "requireE2eeEnvelope": True,
                "rawInboundPortsExposed": False,
            },
            devices=[{"id": "d1", "status": "ACTIVE", "publicKeyPem": "-----BEGIN PUBLIC KEY-----\nABC"}],
            sessions=[{"id": "s1", "status": "ACTIVE", "ttlSec": 900}],
            emergency_stopped=False,
        )
        self.assertTrue(all(chk["passed"] for chk in checks))

        tool = get_tool_definition("remote.status")
        self.assertIsNotNone(tool)
        self.assertEqual(tool["availableInPhase"], 10)

        plan = build_local_plan("Check remote access gateway and paired devices")
        self.assertEqual(plan["intent"], "REMOTE_GATEWAY_INSPECT")
        self.assertEqual(plan["steps"][0]["toolName"], "remote.status")

    def test_companion_audio_route_push_alert_and_brain_tool(self) -> None:
        bt_ok = validate_companion_audio_route(
            {
                "mode": "BLUETOOTH_HEADSET",
                "headsetLabel": "Pixel Buds Pro",
                "micRelayEnabled": True,
                "ttsPlaybackOnPhone": True,
            },
            emergency_stopped=False,
        )
        self.assertTrue(bt_ok["valid"])
        self.assertTrue(bt_ok["audioEndpointOnly"])
        self.assertEqual(bt_ok["mode"], "BLUETOOTH_HEADSET")

        with self.assertRaises(PermissionError):
            validate_companion_audio_route(
                {"mode": "PHONE_SPEAKER", "headsetLabel": "Phone Speaker"},
                emergency_stopped=True,
            )

        with self.assertRaises(PermissionError):
            validate_companion_audio_route(
                {"mode": "BLUETOOTH_HEADSET", "headsetLabel": "Buds sk-secret1234567890abcd"},
                emergency_stopped=False,
            )

        with self.assertRaises(ValueError):
            validate_companion_audio_route(
                {"mode": "BLUETOOTH_HEADSET", "headsetLabel": "   "},
                emergency_stopped=False,
            )

        alert = format_approval_push_alert(
            {
                "id": "apr_test_1",
                "requestType": "TERMINAL_CMD",
                "scope": "terminal.exec",
                "target": "curl -H Bearer ghp_abcdefghijklmnopqrstuvwxyz123456",
                "rationale": "Run git status token=supersecretvalue99",
                "status": "PENDING",
            }
        )
        self.assertNotIn("ghp_abcdefghijklmnopqrstuvwxyz123456", alert["target"])
        self.assertNotIn("supersecretvalue99", alert["rationale"])
        self.assertGreaterEqual(alert["redactedCount"], 1)

        tool = get_tool_definition("companion.status")
        self.assertIsNotNone(tool)
        self.assertEqual(tool["availableInPhase"], 11)

        plan = build_local_plan("Check Android companion audio route and push alerts")
        self.assertEqual(plan["intent"], "COMPANION_STATUS_INSPECT")
        self.assertEqual(plan["steps"][0]["toolName"], "companion.status")


if __name__ == "__main__":
    unittest.main()
