"""Local-only camera lifecycle and calibration manager for JARVIS Phase 2.

Frames stay strictly in local memory. Hardware capture uses OpenCV + MediaPipe
when running natively on Windows; when native CV wheels are absent, the manager
reports `nativeCvAvailable: False` honestly instead of fabricating landmarks.
"""

from __future__ import annotations

import importlib.util
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from .landmarks import Landmark3D, compute_hand_orientation


@dataclass
class CalibrationProfile:
    mirrored: bool = True
    max_hands: int = 2
    min_detection_confidence: float = 0.60
    min_tracking_confidence: float = 0.55
    neutral_palm_span: float = 0.18
    roi_padding: float = 0.06
    calibrated_at: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "mirrored": self.mirrored,
            "maxHands": self.max_hands,
            "minDetectionConfidence": self.min_detection_confidence,
            "minTrackingConfidence": self.min_tracking_confidence,
            "neutralPalmSpan": self.neutral_palm_span,
            "roiPadding": self.roi_padding,
            "calibratedAt": self.calibrated_at,
        }


@dataclass
class CameraLifecycleManager:
    active: bool = False
    device_index: int = 0
    device_label: str = "Uninitialized"
    calibration: CalibrationProfile = field(default_factory=CalibrationProfile)

    @staticmethod
    def native_cv_available() -> bool:
        has_cv2 = importlib.util.find_spec("cv2") is not None
        has_mp = importlib.util.find_spec("mediapipe") is not None
        return has_cv2 and has_mp

    def start(self, device_index: int, device_label: str, emergency_stopped: bool) -> dict[str, Any]:
        if emergency_stopped:
            raise PermissionError("ERR_EMERGENCY_STOP_ACTIVE: Cannot start camera during Emergency Stop.")
        self.active = True
        self.device_index = device_index
        self.device_label = device_label
        return self.status()

    def stop(self) -> dict[str, Any]:
        self.active = False
        return self.status()

    def calibrate_from_landmarks(
        self,
        raw_landmarks: list[dict[str, float]] | None,
        mirrored: bool | None = None,
        max_hands: int | None = None,
        min_detection_confidence: float | None = None,
        min_tracking_confidence: float | None = None,
        roi_padding: float | None = None,
    ) -> dict[str, Any]:
        if mirrored is not None:
            self.calibration.mirrored = mirrored
        if max_hands in (1, 2):
            self.calibration.max_hands = max_hands
        if min_detection_confidence is not None:
            self.calibration.min_detection_confidence = max(0.3, min(0.95, min_detection_confidence))
        if min_tracking_confidence is not None:
            self.calibration.min_tracking_confidence = max(0.3, min(0.95, min_tracking_confidence))
        if roi_padding is not None:
            self.calibration.roi_padding = max(0.0, min(0.25, roi_padding))

        if raw_landmarks is not None:
            pts = [Landmark3D(x=p["x"], y=p["y"], z=p.get("z", 0.0)) for p in raw_landmarks]
            orientation = compute_hand_orientation(pts)
            self.calibration.neutral_palm_span = max(0.02, min(0.8, orientation.palm_span))

        self.calibration.calibrated_at = datetime.now(timezone.utc).isoformat()
        return self.calibration.to_dict()

    def status(self) -> dict[str, Any]:
        return {
            "active": self.active,
            "deviceIndex": self.device_index,
            "deviceLabel": self.device_label,
            "nativeCvAvailable": self.native_cv_available(),
            "localOnlyProcessing": True,
            "calibration": self.calibration.to_dict(),
        }
