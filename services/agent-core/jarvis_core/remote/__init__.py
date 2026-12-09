"""Phase 10 Secure Remote Access validation & posture audit package."""

from .gateway import (
    ALLOWED_REMOTE_SCOPES,
    RemoteAccessGuard,
    audit_remote_posture,
    validate_gateway_config,
    validate_remote_command,
)

__all__ = [
    "ALLOWED_REMOTE_SCOPES",
    "RemoteAccessGuard",
    "audit_remote_posture",
    "validate_gateway_config",
    "validate_remote_command",
]
