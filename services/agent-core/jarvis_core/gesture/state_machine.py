"""7-State Gesture Control Engine FSM:
IDLE -> DETECTED -> RECOGNIZING -> ACTIVATED -> EXECUTING -> COOLDOWN -> RELEASED.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Sequence

from ..vision.landmarks import Landmark3D
from .classifier import (
    DynamicGestureTracker,
    OneEuroFilter2D,
    classify_static_gesture,
)

DEFAULT_ACTION_MAP: dict[str, str] = {
    "OPEN_PALM": "toggle_gesture_control",
    "INDEX_POINT": "mouse_move",
    "PINCH": "left_click",
    "MIDDLE_PINCH": "right_click",
    "DOUBLE_PINCH": "double_click",
    "TWO_FINGER_MOVE": "scroll",
    "SWIPE_LEFT": "window_switch",
    "SWIPE_RIGHT": "tab_nav",
    "SWIPE_UP": "maximize_window",
    "SWIPE_DOWN": "minimize_window",
    "CLOSED_FIST": "pause_gesture_control",
    "TWO_HAND_ZOOM": "zoom_resize",
}

DISCRETE_GESTURES = {
    "PINCH",
    "MIDDLE_PINCH",
    "DOUBLE_PINCH",
    "SWIPE_LEFT",
    "SWIPE_RIGHT",
    "SWIPE_UP",
    "SWIPE_DOWN",
    "OPEN_PALM",
    "CLOSED_FIST",
}


@dataclass
class GestureEngineConfig:
    enabled: bool = True
    emergency_paused: bool = False
    confidence_threshold: float = 0.72
    debounce_ms: int = 140
    cooldown_ms: int = 350
    pinch_threshold_ratio: float = 0.34
    cursor_smoothing_beta: float = 0.25
    stabilization_window_frames: int = 3
    hand_loss_grace_ms: int = 140
    drag_hold_ms: int = 280


@dataclass
class GestureStateMachine:
    config: GestureEngineConfig = field(default_factory=GestureEngineConfig)
    state: str = "IDLE"
    paused_by_clutch: bool = False
    _candidate_gesture: str | None = None
    _candidate_since_ms: float | None = None
    _consecutive_frames: int = 0
    _active_gesture: str | None = None
    _active_since_ms: float | None = None
    _cooldown_until_ms: float = 0.0
    _cooldown_gesture: str | None = None
    _activation_seq: int = 0
    _drag_active: bool = False
    _last_released_gesture: str | None = None
    _last_released_ms: float | None = None
    _posture_drop_frames: int = 0
    _last_aim_cursor: tuple[float, float] | None = None
    _cursor_filter: OneEuroFilter2D = field(default_factory=OneEuroFilter2D)
    _dynamic_tracker: DynamicGestureTracker = field(default_factory=DynamicGestureTracker)

    def reset(self) -> None:
        self.state = "IDLE"
        self._candidate_gesture = None
        self._candidate_since_ms = None
        self._consecutive_frames = 0
        self._active_gesture = None
        self._active_since_ms = None
        self._cooldown_until_ms = 0.0
        self._cooldown_gesture = None
        self._drag_active = False
        self._last_released_gesture = None
        self._last_released_ms = None
        self._posture_drop_frames = 0
        self._last_aim_cursor = None
        self._cursor_filter.reset()
        self._dynamic_tracker.reset()

    def configure(self, **kwargs: Any) -> dict[str, Any]:
        camel_map = {
            "emergencyPaused": "emergency_paused",
            "confidenceThreshold": "confidence_threshold",
            "debounceMs": "debounce_ms",
            "cooldownMs": "cooldown_ms",
            "pinchThresholdRatio": "pinch_threshold_ratio",
            "cursorSmoothingBeta": "cursor_smoothing_beta",
            "stabilizationWindowFrames": "stabilization_window_frames",
            "handLossGraceMs": "hand_loss_grace_ms",
            "dragHoldMs": "drag_hold_ms",
        }
        for raw_key, value in kwargs.items():
            key = camel_map.get(raw_key, raw_key)
            if hasattr(self.config, key) and value is not None:
                setattr(self.config, key, value)
        self._cursor_filter.beta = self.config.cursor_smoothing_beta
        return self.status()

    def status(self) -> dict[str, Any]:
        return {
            "state": self.state,
            "enabled": self.config.enabled,
            "emergencyPaused": self.config.emergency_paused,
            "pausedByClutch": self.paused_by_clutch,
            "activeGesture": self._active_gesture,
            "confidenceThreshold": self.config.confidence_threshold,
            "debounceMs": self.config.debounce_ms,
            "cooldownMs": self.config.cooldown_ms,
            "stabilizationWindowFrames": self.config.stabilization_window_frames,
            "handLossGraceMs": self.config.hand_loss_grace_ms,
            "dragHoldMs": self.config.drag_hold_ms,
        }

    def evaluate(
        self,
        hands: Sequence[Sequence[Landmark3D]],
        timestamp_ms: float,
        emergency_stopped: bool = False,
        custom_templates: Sequence[dict[str, Any]] | None = None,
        action_overrides: dict[str, str] | None = None,
        tracking_confidence: float | None = None,
    ) -> dict[str, Any]:
        t_conf = float(tracking_confidence) if tracking_confidence is not None else (1.0 if hands else 0.0)
        if emergency_stopped or not self.config.enabled or self.config.emergency_paused:
            was_dragging = self._drag_active
            self.reset()
            return self._snapshot(
                detected=None,
                confidence=0.0,
                tracking_conf=0.0,
                cursor=None,
                scroll_delta=None,
                zoom_delta=None,
                debounce_progress=0.0,
                timestamp_ms=timestamp_ms,
                action_overrides=action_overrides,
                should_release_held=was_dragging,
                rejection_reason="Emergency stop or engine paused",
            )

        if not hands:
            was_dragging = self._drag_active
            self._drag_active = False
            if self.state in ("ACTIVATED", "EXECUTING", "COOLDOWN"):
                self._last_released_gesture = None if was_dragging else self._active_gesture
                self._last_released_ms = timestamp_ms
                if was_dragging:
                    self._cooldown_until_ms = max(self._cooldown_until_ms, timestamp_ms + self.config.cooldown_ms)
                self.state = "RELEASED"
                self._active_gesture = None
                self._active_since_ms = None
            else:
                self.state = "IDLE"
            self._candidate_gesture = None
            self._candidate_since_ms = None
            self._consecutive_frames = 0
            self._dynamic_tracker.update([], classify_static_gesture([Landmark3D(0, 0, 0)] * 21), timestamp_ms)
            return self._snapshot(
                detected=None,
                confidence=0.0,
                tracking_conf=0.0,
                cursor=None,
                scroll_delta=None,
                zoom_delta=None,
                debounce_progress=0.0,
                timestamp_ms=timestamp_ms,
                action_overrides=action_overrides,
                should_release_held=was_dragging,
                rejection_reason="No hand detected",
            )

        static_res = classify_static_gesture(
            hands[0],
            pinch_threshold_ratio=self.config.pinch_threshold_ratio,
            custom_templates=custom_templates,
        )
        dyn_res = self._dynamic_tracker.update(hands, static_res, timestamp_ms)

        chosen_gesture: str | None = static_res.gesture_key
        chosen_conf: float = static_res.confidence
        is_dynamic = False

        if dyn_res["dynamicGesture"] is not None:
            chosen_gesture = str(dyn_res["dynamicGesture"])
            chosen_conf = float(dyn_res["dynamicConfidence"])  # type: ignore[arg-type]
            is_dynamic = True

        if (
            chosen_gesture is None
            and not self.paused_by_clutch
            and self.state in ("ACTIVATED", "EXECUTING")
            and self._active_gesture in ("INDEX_POINT", "TWO_FINGER_MOVE")
            and self._posture_drop_frames < 2
            and t_conf >= 0.45
        ):
            self._posture_drop_frames += 1
            chosen_gesture = self._active_gesture
            chosen_conf = self.config.confidence_threshold
        elif chosen_gesture is not None:
            self._posture_drop_frames = 0

        # Confidence gate
        if chosen_gesture is None or chosen_conf < self.config.confidence_threshold:
            was_dragging = self._drag_active
            self._drag_active = False
            self._posture_drop_frames = 0
            if self.state in ("ACTIVATED", "EXECUTING", "COOLDOWN"):
                self._last_released_gesture = None if was_dragging else self._active_gesture
                self._last_released_ms = timestamp_ms
                if was_dragging:
                    self._cooldown_until_ms = max(self._cooldown_until_ms, timestamp_ms + self.config.cooldown_ms)
                    self._cooldown_gesture = "PINCH"
                self.state = "RELEASED"
                self._active_gesture = None
                self._active_since_ms = None
            else:
                self.state = "IDLE"
            self._candidate_gesture = None
            self._candidate_since_ms = None
            self._consecutive_frames = 0
            return self._snapshot(
                detected=chosen_gesture,
                confidence=chosen_conf,
                tracking_conf=t_conf,
                cursor=None,
                scroll_delta=None,
                zoom_delta=None,
                debounce_progress=0.0,
                timestamp_ms=timestamp_ms,
                action_overrides=action_overrides,
                should_release_held=was_dragging,
                rejection_reason=(
                    f"Confidence {chosen_conf:.2f} below {self.config.confidence_threshold:.2f}"
                    if chosen_gesture
                    else "Unrecognized hand posture"
                ),
            )

        # Cooldown gate for re-triggering the same discrete gesture cleanly emits COOLDOWN state
        blocked_by_cooldown = (
            timestamp_ms < self._cooldown_until_ms
            and chosen_gesture in DISCRETE_GESTURES
            and chosen_gesture == self._cooldown_gesture
            and not (self.paused_by_clutch and chosen_gesture == "OPEN_PALM")
        )
        if blocked_by_cooldown and self.state in ("IDLE", "RELEASED", "COOLDOWN"):
            self.state = "COOLDOWN"
            self._candidate_gesture = None
            self._candidate_since_ms = None
            self._consecutive_frames = 0
            return self._snapshot(
                detected=chosen_gesture,
                confidence=chosen_conf,
                tracking_conf=t_conf,
                cursor=None,
                scroll_delta=None,
                zoom_delta=None,
                debounce_progress=0.0,
                timestamp_ms=timestamp_ms,
                action_overrides=action_overrides,
                rejection_reason="Cooldown active",
            )

        req_frames = max(1, int(self.config.stabilization_window_frames))
        debounce_progress = 0.0
        should_release_held = False

        # Brief tracking-drop grace recovery: if re-entering same gesture quickly after RELEASED
        fast_recover = (
            self.state == "RELEASED"
            and self._last_released_gesture == chosen_gesture
            and self._last_released_ms is not None
            and (timestamp_ms - self._last_released_ms) <= self.config.hand_loss_grace_ms
        )

        if is_dynamic:
            self.state = "ACTIVATED"
            self._active_gesture = chosen_gesture
            self._active_since_ms = timestamp_ms
            self._activation_seq += 1
            self._cooldown_until_ms = timestamp_ms + self.config.cooldown_ms
            self._cooldown_gesture = chosen_gesture
            debounce_progress = 1.0
            self._consecutive_frames = req_frames
        elif fast_recover:
            self.state = "ACTIVATED"
            self._active_gesture = chosen_gesture
            self._active_since_ms = timestamp_ms
            self._activation_seq += 1
            debounce_progress = 1.0
            self._consecutive_frames = req_frames
            self._last_released_gesture = None
        elif self.state in ("IDLE", "RELEASED", "COOLDOWN", "DETECTED", "RECOGNIZING"):
            if self._candidate_gesture != chosen_gesture:
                self._candidate_gesture = chosen_gesture
                self._candidate_since_ms = timestamp_ms
                self._consecutive_frames = 1
                self.state = "DETECTED"
                debounce_progress = 0.0
            else:
                self._consecutive_frames += 1
                since_ms = self._candidate_since_ms if self._candidate_since_ms is not None else timestamp_ms
                elapsed = timestamp_ms - since_ms
                time_ratio = min(1.0, elapsed / max(1, self.config.debounce_ms))
                frame_ratio = min(1.0, self._consecutive_frames / req_frames)
                debounce_progress = min(time_ratio, frame_ratio)
                if self._consecutive_frames >= req_frames and elapsed >= self.config.debounce_ms:
                    self.state = "ACTIVATED"
                    self._active_gesture = chosen_gesture
                    self._active_since_ms = timestamp_ms
                    self._activation_seq += 1
                    self._cooldown_until_ms = timestamp_ms + self.config.cooldown_ms
                    self._cooldown_gesture = chosen_gesture
                    debounce_progress = 1.0
                else:
                    self.state = "RECOGNIZING"
        elif self.state in ("ACTIVATED", "EXECUTING"):
            if chosen_gesture == self._active_gesture:
                self.state = "EXECUTING"
                debounce_progress = 1.0
                if (
                    not self.paused_by_clutch
                    and self._active_gesture == "PINCH"
                    and self._active_since_ms is not None
                    and (timestamp_ms - self._active_since_ms) >= self.config.drag_hold_ms
                ):
                    self._drag_active = True
                elif self.paused_by_clutch:
                    self._drag_active = False
            else:
                should_release_held = self._drag_active
                if self._drag_active:
                    self._cooldown_until_ms = max(self._cooldown_until_ms, timestamp_ms + self.config.cooldown_ms)
                    self._cooldown_gesture = "PINCH"
                self._drag_active = False
                self._active_gesture = None
                self._active_since_ms = None
                if (
                    timestamp_ms < self._cooldown_until_ms
                    and chosen_gesture in DISCRETE_GESTURES
                    and chosen_gesture == self._cooldown_gesture
                    and not (self.paused_by_clutch and chosen_gesture == "OPEN_PALM")
                ):
                    self.state = "COOLDOWN"
                    self._candidate_gesture = None
                    self._candidate_since_ms = None
                    self._consecutive_frames = 0
                else:
                    self.state = "RELEASED"
                    self._candidate_gesture = chosen_gesture
                    self._candidate_since_ms = timestamp_ms
                    self._consecutive_frames = 1

        # Safety clutch handling (CLOSED_FIST pauses; OPEN_PALM unlocks/resumes)
        if self.state == "ACTIVATED":
            if self._active_gesture == "CLOSED_FIST":
                self.paused_by_clutch = True
                if self._drag_active:
                    should_release_held = True
                    self._drag_active = False
            elif self._active_gesture == "OPEN_PALM":
                self.paused_by_clutch = False

        smoothed_cursor = None
        if (
            not self.paused_by_clutch
            and static_res.cursor_xy is not None
            and self.state in ("ACTIVATED", "EXECUTING")
        ):
            if self._active_gesture == "PINCH" and not self._drag_active and self._last_aim_cursor is not None:
                smoothed_cursor = self._last_aim_cursor
            elif self._active_gesture == "PINCH" and self._drag_active:
                mid_x = (hands[0][4].x + hands[0][8].x) / 2.0
                mid_y = (hands[0][4].y + hands[0][8].y) / 2.0
                smoothed_cursor = self._cursor_filter.filter(mid_x, mid_y, timestamp_ms)
                self._last_aim_cursor = smoothed_cursor
            else:
                smoothed_cursor = self._cursor_filter.filter(
                    static_res.cursor_xy[0], static_res.cursor_xy[1], timestamp_ms
                )
                if self._active_gesture == "INDEX_POINT":
                    self._last_aim_cursor = smoothed_cursor

        return self._snapshot(
            detected=chosen_gesture,
            confidence=chosen_conf,
            tracking_conf=t_conf,
            cursor=smoothed_cursor,
            scroll_delta=None if self.paused_by_clutch else dyn_res["scrollDelta"],  # type: ignore[arg-type]
            zoom_delta=None if self.paused_by_clutch else dyn_res["zoomDelta"],  # type: ignore[arg-type]
            debounce_progress=round(debounce_progress, 2),
            timestamp_ms=timestamp_ms,
            action_overrides=action_overrides,
            should_release_held=should_release_held,
            rejection_reason=None,
        )

    def _snapshot(
        self,
        detected: str | None,
        confidence: float,
        tracking_conf: float,
        cursor: tuple[float, float] | None,
        scroll_delta: dict[str, float] | None,
        zoom_delta: float | None,
        debounce_progress: float,
        timestamp_ms: float,
        action_overrides: dict[str, str] | None,
        should_release_held: bool = False,
        rejection_reason: str | None = None,
    ) -> dict[str, Any]:
        action_map = {**DEFAULT_ACTION_MAP, **(action_overrides or {})}
        mapped_action = action_map.get(self._active_gesture) if self._active_gesture else None
        if self.paused_by_clutch and self._active_gesture not in ("OPEN_PALM", "CLOSED_FIST"):
            mapped_action = None
            if not rejection_reason:
                rejection_reason = "Paused by fist safety clutch"

        exec_status = "IDLE"
        if rejection_reason and not mapped_action:
            exec_status = "REJECTED" if detected else "IDLE"
        elif mapped_action and self.state in ("ACTIVATED", "EXECUTING"):
            exec_status = "AUTHORIZED"

        cooldown_rem = max(0, int(self._cooldown_until_ms - timestamp_ms))
        return {
            "state": self.state,
            "detectedGesture": detected,
            "activeGesture": self._active_gesture,
            "mappedAction": mapped_action,
            "confidence": round(confidence, 3),
            "trackingConfidence": round(tracking_conf, 3),
            "gestureConfidence": round(confidence, 3),
            "activationSeq": self._activation_seq,
            "dragActive": False if self.paused_by_clutch else self._drag_active,
            "shouldReleaseHeldInput": should_release_held,
            "actionExecutionStatus": exec_status,
            "rejectionReason": rejection_reason,
            "consecutiveValidFrames": self._consecutive_frames,
            "pausedByClutch": self.paused_by_clutch,
            "cursor": {"x": cursor[0], "y": cursor[1]} if cursor else None,
            "scrollDelta": scroll_delta,
            "zoomDelta": zoom_delta,
            "debounceProgress": debounce_progress,
            "cooldownRemainingMs": cooldown_rem,
            "timestampMs": timestamp_ms,
        }
