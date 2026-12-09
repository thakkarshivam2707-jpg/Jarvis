"""5-State Gesture Control Engine FSM: IDLE -> DETECTED -> ACTIVATED -> EXECUTING -> RELEASED."""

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
    "DOUBLE_PINCH": "double_click",
    "TWO_FINGER_MOVE": "scroll",
    "SWIPE_LEFT": "window_switch",
    "SWIPE_RIGHT": "window_switch",
    "SWIPE_UP": "maximize_window",
    "SWIPE_DOWN": "minimize_window",
    "CLOSED_FIST": "pause_gesture_control",
    "TWO_HAND_ZOOM": "zoom_resize",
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


@dataclass
class GestureStateMachine:
    config: GestureEngineConfig = field(default_factory=GestureEngineConfig)
    state: str = "IDLE"
    paused_by_clutch: bool = False
    _candidate_gesture: str | None = None
    _candidate_since_ms: float | None = None
    _active_gesture: str | None = None
    _cooldown_until_ms: float = 0.0
    _cursor_filter: OneEuroFilter2D = field(default_factory=OneEuroFilter2D)
    _dynamic_tracker: DynamicGestureTracker = field(default_factory=DynamicGestureTracker)

    def reset(self) -> None:
        self.state = "IDLE"
        self._candidate_gesture = None
        self._candidate_since_ms = None
        self._active_gesture = None
        self._cooldown_until_ms = 0.0
        self._cursor_filter.reset()
        self._dynamic_tracker.reset()

    def configure(self, **kwargs: Any) -> dict[str, Any]:
        for key, value in kwargs.items():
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
        }

    def evaluate(
        self,
        hands: Sequence[Sequence[Landmark3D]],
        timestamp_ms: float,
        emergency_stopped: bool = False,
        custom_templates: Sequence[dict[str, Any]] | None = None,
        action_overrides: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        if emergency_stopped or not self.config.enabled or self.config.emergency_paused:
            self.reset()
            return self._snapshot(
                detected=None,
                confidence=0.0,
                cursor=None,
                scroll_delta=None,
                zoom_delta=None,
                debounce_progress=0.0,
                timestamp_ms=timestamp_ms,
                action_overrides=action_overrides,
            )

        if not hands:
            if self.state in ("ACTIVATED", "EXECUTING"):
                self.state = "RELEASED"
                self._active_gesture = None
            else:
                self.state = "IDLE"
                self._candidate_gesture = None
                self._candidate_since_ms = None
            self._dynamic_tracker.update([], classify_static_gesture([Landmark3D(0, 0, 0)] * 21), timestamp_ms)
            return self._snapshot(
                detected=None,
                confidence=0.0,
                cursor=None,
                scroll_delta=None,
                zoom_delta=None,
                debounce_progress=0.0,
                timestamp_ms=timestamp_ms,
                action_overrides=action_overrides,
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

        # Confidence gate
        if chosen_gesture is None or chosen_conf < self.config.confidence_threshold:
            if self.state in ("ACTIVATED", "EXECUTING"):
                self.state = "RELEASED"
                self._active_gesture = None
            else:
                self.state = "IDLE"
            self._candidate_gesture = None
            self._candidate_since_ms = None
            return self._snapshot(
                detected=None,
                confidence=chosen_conf,
                cursor=None,
                scroll_delta=None,
                zoom_delta=None,
                debounce_progress=0.0,
                timestamp_ms=timestamp_ms,
                action_overrides=action_overrides,
            )

        # Cooldown gate prevents accidental rapid re-triggers
        if timestamp_ms < self._cooldown_until_ms and self.state in ("IDLE", "RELEASED"):
            return self._snapshot(
                detected=chosen_gesture,
                confidence=chosen_conf,
                cursor=None,
                scroll_delta=None,
                zoom_delta=None,
                debounce_progress=0.0,
                timestamp_ms=timestamp_ms,
                action_overrides=action_overrides,
            )

        debounce_progress = 0.0
        if is_dynamic:
            # Dynamic gestures (swipe / double_pinch / two_hand_zoom) trigger immediately once threshold passes
            self.state = "ACTIVATED"
            self._active_gesture = chosen_gesture
            self._cooldown_until_ms = timestamp_ms + self.config.cooldown_ms
            debounce_progress = 1.0
        elif self.state in ("IDLE", "RELEASED", "DETECTED"):
            if self._candidate_gesture != chosen_gesture:
                self._candidate_gesture = chosen_gesture
                self._candidate_since_ms = timestamp_ms
                self.state = "DETECTED"
                debounce_progress = 0.0
            else:
                since_ms = (
                    self._candidate_since_ms
                    if self._candidate_since_ms is not None
                    else timestamp_ms
                )
                elapsed = timestamp_ms - since_ms
                debounce_progress = min(1.0, elapsed / max(1, self.config.debounce_ms))
                if elapsed >= self.config.debounce_ms:
                    self.state = "ACTIVATED"
                    self._active_gesture = chosen_gesture
                    self._cooldown_until_ms = timestamp_ms + self.config.cooldown_ms
                else:
                    self.state = "DETECTED"
        elif self.state in ("ACTIVATED", "EXECUTING"):
            if chosen_gesture == self._active_gesture:
                self.state = "EXECUTING"
                debounce_progress = 1.0
            else:
                self.state = "RELEASED"
                self._active_gesture = None
                self._candidate_gesture = chosen_gesture
                self._candidate_since_ms = timestamp_ms

        # Safety clutch handling (CLOSED_FIST pauses; OPEN_PALM toggles/resumes)
        if self.state == "ACTIVATED":
            if self._active_gesture == "CLOSED_FIST":
                self.paused_by_clutch = True
            elif self._active_gesture == "OPEN_PALM":
                self.paused_by_clutch = not self.paused_by_clutch

        smoothed_cursor = None
        if (
            not self.paused_by_clutch
            and static_res.cursor_xy is not None
            and self.state in ("ACTIVATED", "EXECUTING")
        ):
            smoothed_cursor = self._cursor_filter.filter(
                static_res.cursor_xy[0], static_res.cursor_xy[1], timestamp_ms
            )

        return self._snapshot(
            detected=chosen_gesture,
            confidence=chosen_conf,
            cursor=smoothed_cursor,
            scroll_delta=None if self.paused_by_clutch else dyn_res["scrollDelta"],  # type: ignore[arg-type]
            zoom_delta=None if self.paused_by_clutch else dyn_res["zoomDelta"],  # type: ignore[arg-type]
            debounce_progress=round(debounce_progress, 2),
            timestamp_ms=timestamp_ms,
            action_overrides=action_overrides,
        )

    def _snapshot(
        self,
        detected: str | None,
        confidence: float,
        cursor: tuple[float, float] | None,
        scroll_delta: dict[str, float] | None,
        zoom_delta: float | None,
        debounce_progress: float,
        timestamp_ms: float,
        action_overrides: dict[str, str] | None,
    ) -> dict[str, Any]:
        action_map = {**DEFAULT_ACTION_MAP, **(action_overrides or {})}
        mapped_action = action_map.get(self._active_gesture) if self._active_gesture else None
        if self.paused_by_clutch and self._active_gesture not in ("OPEN_PALM", "CLOSED_FIST"):
            mapped_action = None

        cooldown_rem = max(0, int(self._cooldown_until_ms - timestamp_ms))
        return {
            "state": self.state,
            "detectedGesture": detected,
            "activeGesture": self._active_gesture,
            "mappedAction": mapped_action,
            "confidence": round(confidence, 3),
            "pausedByClutch": self.paused_by_clutch,
            "cursor": {"x": cursor[0], "y": cursor[1]} if cursor else None,
            "scrollDelta": scroll_delta,
            "zoomDelta": zoom_delta,
            "debounceProgress": debounce_progress,
            "cooldownRemainingMs": cooldown_rem,
            "timestampMs": timestamp_ms,
        }
