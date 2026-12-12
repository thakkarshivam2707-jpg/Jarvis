"""Static, dynamic, and custom gesture classifiers with One-Euro cursor smoothing."""

from __future__ import annotations

import math
from collections import deque
from dataclasses import dataclass
from typing import Sequence

from ..vision.landmarks import Landmark3D, compute_hand_orientation


@dataclass(frozen=True)
class ClassificationResult:
    gesture_key: str | None
    confidence: float
    gesture_type: str  # 'STATIC' | 'DYNAMIC' | 'CUSTOM'
    pinch_ratio: float
    cursor_xy: tuple[float, float] | None


class OneEuroFilter2D:
    """Adaptive low-pass filter eliminating cursor jitter at low speeds while keeping high-speed responsiveness."""

    def __init__(self, min_cutoff: float = 1.35, beta: float = 0.25) -> None:
        self.min_cutoff = min_cutoff
        self.beta = beta
        self._prev_x: float | None = None
        self._prev_y: float | None = None
        self._prev_dx = 0.0
        self._prev_dy = 0.0
        self._last_t: float | None = None

    def reset(self) -> None:
        self._prev_x = None
        self._prev_y = None
        self._prev_dx = 0.0
        self._prev_dy = 0.0
        self._last_t = None

    @staticmethod
    def _alpha(cutoff: float, dt: float) -> float:
        tau = 1.0 / (2.0 * math.pi * max(0.01, cutoff))
        return 1.0 / (1.0 + tau / max(1e-4, dt))

    def filter(self, x: float, y: float, timestamp_ms: float) -> tuple[float, float]:
        if self._prev_x is None or self._prev_y is None or self._last_t is None:
            self._prev_x, self._prev_y, self._last_t = x, y, timestamp_ms
            return (round(x, 4), round(y, 4))

        dt = max(1e-3, (timestamp_ms - self._last_t) / 1000.0)
        dx = (x - self._prev_x) / dt
        dy = (y - self._prev_y) / dt

        a_d = self._alpha(1.0, dt)
        edx = a_d * dx + (1.0 - a_d) * self._prev_dx
        edy = a_d * dy + (1.0 - a_d) * self._prev_dy
        speed = math.hypot(edx, edy)

        cutoff = self.min_cutoff + self.beta * speed
        a = self._alpha(cutoff, dt)

        fx = a * x + (1.0 - a) * self._prev_x
        fy = a * y + (1.0 - a) * self._prev_y

        # Anti-jump clamp prevents single-frame MediaPipe teleportation glitches
        max_step = max(0.06, min(0.35, speed * dt * 1.45))
        if math.hypot(fx - self._prev_x, fy - self._prev_y) > 0.35:
            scale = max_step / max(1e-6, math.hypot(fx - self._prev_x, fy - self._prev_y))
            fx = self._prev_x + (fx - self._prev_x) * scale
            fy = self._prev_y + (fy - self._prev_y) * scale

        self._prev_x, self._prev_y = fx, fy
        self._prev_dx, self._prev_dy = edx, edy
        self._last_t = timestamp_ms
        return (round(fx, 4), round(fy, 4))


def _dist2d(a: Landmark3D, b: Landmark3D) -> float:
    return math.hypot(a.x - b.x, a.y - b.y)


def classify_static_gesture(
    landmarks: Sequence[Landmark3D],
    pinch_threshold_ratio: float = 0.34,
    custom_templates: Sequence[dict] | None = None,
) -> ClassificationResult:
    """Classify static hand posture and optional user-defined custom finger templates."""
    orientation = compute_hand_orientation(landmarks)
    ext = orientation.finger_extension
    palm_span = orientation.palm_span

    pinch_dist = _dist2d(landmarks[4], landmarks[8])
    pinch_ratio = pinch_dist / max(1e-4, palm_span)
    middle_pinch_dist = _dist2d(landmarks[4], landmarks[12])
    middle_pinch_ratio = middle_pinch_dist / max(1e-4, palm_span)
    cursor_xy = (round(landmarks[8].x, 4), round(landmarks[8].y, 4))

    # 1. Custom gesture template matching (5-finger extension vector L1 similarity)
    if custom_templates:
        best_custom_key: str | None = None
        best_custom_conf = 0.0
        for tpl in custom_templates:
            vec = tpl.get("customVector")
            if not tpl.get("enabled", True) or not vec:
                continue
            err = (
                abs(ext["thumb"] - vec["thumb"])
                + abs(ext["index"] - vec["index"])
                + abs(ext["middle"] - vec["middle"])
                + abs(ext["ring"] - vec["ring"])
                + abs(ext["pinky"] - vec["pinky"])
            ) / 5.0
            conf = max(0.0, 1.0 - err * 1.45)
            if conf >= float(tpl.get("confidenceThreshold", 0.78)) and conf > best_custom_conf:
                best_custom_conf = conf
                best_custom_key = str(tpl["gestureKey"])
        if best_custom_key:
            return ClassificationResult(
                gesture_key=best_custom_key,
                confidence=round(best_custom_conf, 3),
                gesture_type="CUSTOM",
                pinch_ratio=round(pinch_ratio, 3),
                cursor_xy=cursor_xy,
            )

    # 2. Index Pinch (Thumb tip close to Index tip)
    if pinch_ratio <= pinch_threshold_ratio and (
        pinch_ratio <= middle_pinch_ratio or middle_pinch_ratio > pinch_threshold_ratio * 1.15
    ):
        conf = min(0.99, max(0.68, 1.0 - (pinch_ratio / max(0.05, pinch_threshold_ratio)) * 0.28))
        return ClassificationResult(
            gesture_key="PINCH",
            confidence=round(conf, 3),
            gesture_type="STATIC",
            pinch_ratio=round(pinch_ratio, 3),
            cursor_xy=cursor_xy,
        )

    # 2b. Middle Pinch (Thumb tip meets lifted Middle tip while Index remains extended) -> Right Click
    middle_from_mcp = _dist2d(landmarks[12], landmarks[9]) / max(1e-4, palm_span)
    thumb_from_wrist = _dist2d(landmarks[4], landmarks[0]) / max(1e-4, palm_span)
    if (
        middle_pinch_ratio <= pinch_threshold_ratio * 1.05
        and middle_from_mcp >= 0.42
        and thumb_from_wrist >= 0.95
        and ext["index"] >= 0.55
    ):
        conf = min(0.98, max(0.68, 1.0 - (middle_pinch_ratio / max(0.05, pinch_threshold_ratio * 1.05)) * 0.26))
        return ClassificationResult(
            gesture_key="MIDDLE_PINCH",
            confidence=round(conf, 3),
            gesture_type="STATIC",
            pinch_ratio=round(middle_pinch_ratio, 3),
            cursor_xy=cursor_xy,
        )

    # 3. Closed Fist (all 4 fingers curled, thumb tucked)
    avg_four = (ext["index"] + ext["middle"] + ext["ring"] + ext["pinky"]) / 4.0
    if avg_four <= 0.25 and ext["thumb"] <= 0.45:
        conf = min(0.98, 1.0 - avg_four)
        return ClassificationResult(
            gesture_key="CLOSED_FIST",
            confidence=round(conf, 3),
            gesture_type="STATIC",
            pinch_ratio=round(pinch_ratio, 3),
            cursor_xy=None,
        )

    # 4. Open Palm (all 5 digits extended)
    if (
        ext["thumb"] >= 0.55
        and ext["index"] >= 0.70
        and ext["middle"] >= 0.70
        and ext["ring"] >= 0.65
        and ext["pinky"] >= 0.60
    ):
        avg_all = sum(ext.values()) / 5.0
        return ClassificationResult(
            gesture_key="OPEN_PALM",
            confidence=round(min(0.99, avg_all), 3),
            gesture_type="STATIC",
            pinch_ratio=round(pinch_ratio, 3),
            cursor_xy=None,
        )

    # 5. Two-Finger Move (Index + Middle extended, Ring + Pinky curled)
    if ext["index"] >= 0.56 and ext["middle"] >= 0.56 and ext["ring"] <= 0.52 and ext["pinky"] <= 0.54:
        conf = (ext["index"] + ext["middle"] + (1.0 - ext["ring"]) + (1.0 - ext["pinky"])) / 4.0
        return ClassificationResult(
            gesture_key="TWO_FINGER_MOVE",
            confidence=round(min(0.98, conf), 3),
            gesture_type="STATIC",
            pinch_ratio=round(pinch_ratio, 3),
            cursor_xy=cursor_xy,
        )

    # 6. Index Point (Index extended, Middle/Ring/Pinky curled with clear separation)
    if (
        ext["index"] >= 0.56
        and ext["middle"] <= 0.56
        and ext["ring"] <= 0.56
        and ext["pinky"] <= 0.60
        and (ext["index"] - max(ext["middle"], ext["ring"])) >= 0.14
    ):
        conf = (ext["index"] + (1.0 - ext["middle"] * 0.8) + (1.0 - ext["ring"] * 0.8)) / 3.0
        return ClassificationResult(
            gesture_key="INDEX_POINT",
            confidence=round(min(0.98, max(0.74, conf)), 3),
            gesture_type="STATIC",
            pinch_ratio=round(pinch_ratio, 3),
            cursor_xy=cursor_xy,
        )

    return ClassificationResult(
        gesture_key=None,
        confidence=0.0,
        gesture_type="STATIC",
        pinch_ratio=round(pinch_ratio, 3),
        cursor_xy=None,
    )


class DynamicGestureTracker:
    """Sliding-window tracker for swipes, double-pinch, two-finger scroll delta, and two-hand zoom."""

    def __init__(self) -> None:
        self._wrist_history: deque[tuple[float, float, float]] = deque(maxlen=12)
        self._prev_pinch_active = False
        self._last_pinch_release_ms: float | None = None
        self._last_two_finger_xy: tuple[float, float] | None = None
        self._last_two_hand_dist: float | None = None
        self._last_swipe_ms = -10_000.0

    def reset(self) -> None:
        self._wrist_history.clear()
        self._prev_pinch_active = False
        self._last_pinch_release_ms = None
        self._last_two_finger_xy = None
        self._last_two_hand_dist = None

    def update(
        self,
        hands: Sequence[Sequence[Landmark3D]],
        static_primary: ClassificationResult,
        timestamp_ms: float,
    ) -> dict[str, object]:
        dynamic_gesture: str | None = None
        dynamic_conf = 0.0
        scroll_delta: dict[str, float] | None = None
        zoom_delta: float | None = None

        if not hands:
            self.reset()
            return {
                "dynamicGesture": None,
                "dynamicConfidence": 0.0,
                "scrollDelta": None,
                "zoomDelta": None,
            }

        primary = hands[0]

        # Double Pinch detection (two pinch onsets separated by brief release <= 550ms)
        is_pinch = static_primary.gesture_key == "PINCH"
        if not is_pinch and self._prev_pinch_active:
            self._last_pinch_release_ms = timestamp_ms
        elif (
            is_pinch
            and not self._prev_pinch_active
            and self._last_pinch_release_ms is not None
            and 40.0 <= (timestamp_ms - self._last_pinch_release_ms) <= 550.0
        ):
            dynamic_gesture = "DOUBLE_PINCH"
            dynamic_conf = max(0.85, static_primary.confidence)
            self._last_pinch_release_ms = None
        self._prev_pinch_active = is_pinch

        # Two-finger scroll delta
        if static_primary.gesture_key == "TWO_FINGER_MOVE" and static_primary.cursor_xy:
            cx, cy = static_primary.cursor_xy
            if self._last_two_finger_xy is not None:
                scroll_delta = {
                    "dx": round(cx - self._last_two_finger_xy[0], 4),
                    "dy": round(cy - self._last_two_finger_xy[1], 4),
                }
            self._last_two_finger_xy = (cx, cy)
        else:
            self._last_two_finger_xy = None

        # Two-hand zoom / resize delta
        if len(hands) == 2:
            dist = _dist2d(hands[0][0], hands[1][0])
            if self._last_two_hand_dist is not None:
                delta = dist - self._last_two_hand_dist
                if abs(delta) >= 0.008:
                    zoom_delta = round(delta, 4)
                    dynamic_gesture = "TWO_HAND_ZOOM"
                    dynamic_conf = min(0.95, 0.74 + abs(delta) * 4.5)
            self._last_two_hand_dist = dist
        else:
            self._last_two_hand_dist = None

        # Suppress accidental swipes during explicit pointer, pinch, or two-hand gestures
        suppress_swipe = static_primary.gesture_key in ("TWO_FINGER_MOVE", "PINCH", "MIDDLE_PINCH") or len(hands) == 2

        wrist = primary[0]
        if suppress_swipe:
            self._wrist_history.clear()
        else:
            self._wrist_history.append((timestamp_ms, wrist.x, wrist.y))
            if len(self._wrist_history) >= 3 and (timestamp_ms - self._last_swipe_ms) > 450.0:
                t0, x0, y0 = self._wrist_history[0]
                dt_sec = (timestamp_ms - t0) / 1000.0
                if 0.08 <= dt_sec <= 0.45:
                    vx = (wrist.x - x0) / dt_sec
                    vy = (wrist.y - y0) / dt_sec
                    speed = math.hypot(vx, vy)
                    if speed >= 0.95:
                        self._last_swipe_ms = timestamp_ms
                        if abs(vx) >= abs(vy):
                            dynamic_gesture = "SWIPE_RIGHT" if vx > 0 else "SWIPE_LEFT"
                        else:
                            dynamic_gesture = "SWIPE_DOWN" if vy > 0 else "SWIPE_UP"
                        dynamic_conf = round(min(0.96, 0.68 + (speed - 0.85) * 0.25), 3)

        return {
            "dynamicGesture": dynamic_gesture,
            "dynamicConfidence": dynamic_conf,
            "scrollDelta": scroll_delta,
            "zoomDelta": zoom_delta,
        }
