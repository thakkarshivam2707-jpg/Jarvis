"""21-landmark hand geometry, orientation vector, and confidence computation."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Sequence


@dataclass(frozen=True)
class Landmark3D:
    x: float
    y: float
    z: float


@dataclass(frozen=True)
class HandOrientation:
    heading_deg: float
    palm_span: float
    facing_camera: bool
    finger_extension: dict[str, float]


def _dist2d(a: Landmark3D, b: Landmark3D) -> float:
    return math.hypot(a.x - b.x, a.y - b.y)


def _clamp01(value: float) -> float:
    return max(0.0, min(1.0, value))


def compute_hand_orientation(landmarks: Sequence[Landmark3D]) -> HandOrientation:
    """Compute palm span, wrist-to-MCP heading, facing heuristic, and 5-finger extension ratios."""
    if len(landmarks) != 21:
        raise ValueError(f"Expected exactly 21 hand landmarks, got {len(landmarks)}")

    wrist = landmarks[0]
    index_mcp = landmarks[5]
    middle_mcp = landmarks[9]
    pinky_mcp = landmarks[17]

    # Palm span: wrist to middle MCP normalized distance
    palm_span = max(1e-4, _dist2d(wrist, middle_mcp))

    # Heading angle in degrees (-180..180, -90 is upright hand pointing up)
    dx = middle_mcp.x - wrist.x
    dy = middle_mcp.y - wrist.y
    heading_deg = round(math.degrees(math.atan2(dy, dx)), 2)

    # Approximate facing heuristic via 2D cross product of palm triangle (wrist -> index_mcp x wrist -> pinky_mcp)
    cross_z = (index_mcp.x - wrist.x) * (pinky_mcp.y - wrist.y) - (
        index_mcp.y - wrist.y
    ) * (pinky_mcp.x - wrist.x)
    facing_camera = cross_z != 0.0

    # Finger extension ratios relative to palm_span
    # Thumb: tip(4) distance from pinky_mcp(17) vs ip(3)
    thumb_ratio = _clamp01((_dist2d(landmarks[4], pinky_mcp) / palm_span - 0.55) / 0.85)
    index_ratio = _clamp01((_dist2d(landmarks[8], wrist) / palm_span - 0.85) / 1.05)
    middle_ratio = _clamp01((_dist2d(landmarks[12], wrist) / palm_span - 0.85) / 1.15)
    ring_ratio = _clamp01((_dist2d(landmarks[16], wrist) / palm_span - 0.80) / 1.05)
    pinky_ratio = _clamp01((_dist2d(landmarks[20], wrist) / palm_span - 0.70) / 0.95)

    return HandOrientation(
        heading_deg=heading_deg,
        palm_span=round(palm_span, 4),
        facing_camera=facing_camera,
        finger_extension={
            "thumb": round(thumb_ratio, 3),
            "index": round(index_ratio, 3),
            "middle": round(middle_ratio, 3),
            "ring": round(ring_ratio, 3),
            "pinky": round(pinky_ratio, 3),
        },
    )
