"""Cryptographic IPC verification and DLP secret redaction for JARVIS sidecar."""

from __future__ import annotations

import hashlib
import hmac
import json
import math
import re
from dataclasses import dataclass
from typing import Any

SECRET_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("GOOGLE_API_KEY", re.compile(r"AIza[0-9A-Za-z_-]{20,}")),
    ("OPENAI_STYLE_KEY", re.compile(r"\bsk-[A-Za-z0-9_-]{16,}")),
    ("GITHUB_TOKEN", re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}")),
    (
        "PRIVATE_KEY_BLOCK",
        re.compile(
            r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----"
        ),
    ),
    ("BEARER_TOKEN", re.compile(r"Bearer\s+[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE)),
    (
        "ASSIGNMENT_SECRET",
        re.compile(
            r"\b(password|passwd|secret|api_key|apikey|token)\s*[:=]\s*[\"']?([^\s\"']{6,})[\"']?",
            re.IGNORECASE,
        ),
    ),
)


@dataclass(frozen=True)
class RedactionResult:
    sanitized: str
    redacted_count: int
    matched_types: list[str]


def format_canonical_number(val: int | float) -> str:
    """Format int/float identically to TypeScript formatCanonicalNumber (never emitting scientific notation for landmarks)."""
    if isinstance(val, bool):
        return "true" if val else "false"
    if isinstance(val, int):
        return str(val)
    if not math.isfinite(val):
        raise ValueError("ERR_VALIDATION_FAILED: Non-finite float cannot be signed.")
    if abs(val) < 5e-7:
        return "0"
    if val.is_integer() and abs(val) <= 9_007_199_254_740_991:
        return str(int(val))
    if abs(val) >= 1e9:
        return str(round(val))
    rounded = round(val * 1_000_000) / 1_000_000.0
    if rounded == 0.0:
        return "0"
    if rounded.is_integer():
        return str(int(rounded))
    s = f"{rounded:.6f}".rstrip("0").rstrip(".")
    return "0" if s in ("", "-0") else s


def canonical_ipc_dumps(val: Any) -> str:
    """Recursively serialize JSON with sorted keys and deterministic number formatting matching TS canonicalIpcJson."""
    if val is None:
        return "null"
    if isinstance(val, bool):
        return "true" if val else "false"
    if isinstance(val, (int, float)):
        return format_canonical_number(val)
    if isinstance(val, str):
        return json.dumps(val, ensure_ascii=False)
    if isinstance(val, (list, tuple)):
        return "[" + ",".join(canonical_ipc_dumps(item) for item in val) + "]"
    if isinstance(val, dict):
        parts: list[str] = []
        for k in sorted(val.keys(), key=lambda x: str(x)):
            parts.append(f"{json.dumps(str(k), ensure_ascii=False)}:{canonical_ipc_dumps(val[k])}")
        return "{" + ",".join(parts) + "}"
    return json.dumps(str(val), ensure_ascii=False)


def compute_hmac(secret: bytes, payload: str) -> str:
    """Compute hex-encoded HMAC-SHA256 tag over canonical payload string."""
    return hmac.new(secret, payload.encode("utf-8"), hashlib.sha256).hexdigest()


def verify_hmac(secret: bytes, payload: str, tag: str) -> bool:
    """Constant-time verification of HMAC-SHA256 tag."""
    if not isinstance(tag, str) or len(tag) != 64:
        return False
    expected = compute_hmac(secret, payload)
    return hmac.compare_digest(expected, tag.lower())


def compute_command_hash(shell: str, working_dir: str, command_text: str) -> str:
    """Compute canonical command approval digest bound to shell, cwd, and command."""
    material = f"{shell}\x00{working_dir}\x00{command_text}".encode("utf-8")
    return hashlib.sha256(material).hexdigest()


def redact_secrets(text: str) -> RedactionResult:
    """Scrub secret patterns prior to logging or memory storage."""
    sanitized = text
    redacted_count = 0
    matched: list[str] = []

    for label, pattern in SECRET_PATTERNS:
        matches = list(pattern.finditer(sanitized))
        if not matches:
            continue
        matched.append(label)
        redacted_count += len(matches)
        if label == "ASSIGNMENT_SECRET":
            sanitized = pattern.sub(r"\1=[REDACTED_SECRET]", sanitized)
        else:
            sanitized = pattern.sub(f"[REDACTED:{label}]", sanitized)

    return RedactionResult(
        sanitized=sanitized,
        redacted_count=redacted_count,
        matched_types=matched,
    )
