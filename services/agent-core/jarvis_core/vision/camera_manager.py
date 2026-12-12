"""Local-only camera lifecycle and robust multi-frame calibration manager for JARVIS."""

from __future__ import annotations

import importlib.util
import math
import statistics
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Sequence

from .landmarks import Landmark3D, compute_hand_orientation


def _validate_landmark_list(raw_pts: Sequence[dict[str, Any]]) -> list[Landmark3D]:
    if not isinstance(raw_pts, (list, tuple)) or len(raw_pts) != 21:
        raise ValueError("ERR_VALIDATION_FAILED: Expected 21 valid landmarks per hand frame.")
    pts: list[Landmark3D] = []
    in_bounds = 0
    for idx, p in enumerate(raw_pts):
        if not isinstance(p, dict):
            raise ValueError(f"ERR_VALIDATION_FAILED: Invalid landmark object at index {idx}.")
        x = float(p.get("x", math.nan))
        y = float(p.get("y", math.nan))
        z = float(p.get("z", 0.0))
        if not (math.isfinite(x) and math.isfinite(y) and math.isfinite(z)):
            raise ValueError("ERR_VALIDATION_FAILED: Landmarks contain non-finite coordinates.")
        if -0.08 <= x <= 1.08 and -0.08 <= y <= 1.08:
            in_bounds += 1
        pts.append(Landmark3D(x=x, y=y, z=z))
    if in_bounds < 19:
        raise ValueError(
            "ERR_VALIDATION_FAILED: Hand is clipped near frame border. Center your open hand inside the view."
        )
    return pts


@dataclass
class CalibrationProfile:
    mirrored: bool = True
    max_hands: int = 2
    min_detection_confidence: float = 0.60
    min_tracking_confidence: float = 0.55
    neutral_palm_span: float = 0.18
    roi_padding: float = 0.06
    calibrated_at: str | None = None
    device_id: str = "default"
    device_label: str = "Local Webcam"
    pointer_sensitivity: float = 1.25
    target_monitor_id: str = "primary"
    global_desktop_control: bool = True
    stabilization_window_frames: int = 3
    calibration_sample_count: int = 0
    calibration_rejected_count: int = 0
    calibration_variance: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "mirrored": self.mirrored,
            "maxHands": self.max_hands,
            "minDetectionConfidence": self.min_detection_confidence,
            "minTrackingConfidence": self.min_tracking_confidence,
            "neutralPalmSpan": self.neutral_palm_span,
            "roiPadding": self.roi_padding,
            "calibratedAt": self.calibrated_at,
            "deviceId": self.device_id,
            "deviceLabel": self.device_label,
            "pointerSensitivity": self.pointer_sensitivity,
            "targetMonitorId": self.target_monitor_id,
            "globalDesktopControl": self.global_desktop_control,
            "stabilizationWindowFrames": self.stabilization_window_frames,
            "calibrationSampleCount": self.calibration_sample_count,
            "calibrationRejectedCount": self.calibration_rejected_count,
            "calibrationVariance": self.calibration_variance,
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

    def _apply_common_settings(
        self,
        mirrored: bool | None = None,
        max_hands: int | None = None,
        min_detection_confidence: float | None = None,
        min_tracking_confidence: float | None = None,
        roi_padding: float | None = None,
        device_id: str | None = None,
        device_label: str | None = None,
        pointer_sensitivity: float | None = None,
        target_monitor_id: str | None = None,
        global_desktop_control: bool | None = None,
        stabilization_window_frames: int | None = None,
    ) -> None:
        if mirrored is not None:
            self.calibration.mirrored = bool(mirrored)
        if max_hands in (1, 2):
            self.calibration.max_hands = int(max_hands)
        if min_detection_confidence is not None:
            self.calibration.min_detection_confidence = round(max(0.3, min(0.95, float(min_detection_confidence))), 4)
        if min_tracking_confidence is not None:
            self.calibration.min_tracking_confidence = round(max(0.3, min(0.95, float(min_tracking_confidence))), 4)
        if roi_padding is not None:
            self.calibration.roi_padding = round(max(0.0, min(0.25, float(roi_padding))), 4)
        if device_id:
            self.calibration.device_id = str(device_id)[:160]
        if device_label:
            self.calibration.device_label = str(device_label)[:160]
        if pointer_sensitivity is not None:
            self.calibration.pointer_sensitivity = round(max(0.4, min(3.0, float(pointer_sensitivity))), 3)
        if target_monitor_id:
            self.calibration.target_monitor_id = str(target_monitor_id)[:64]
        if global_desktop_control is not None:
            self.calibration.global_desktop_control = bool(global_desktop_control)
        if stabilization_window_frames is not None:
            self.calibration.stabilization_window_frames = max(1, min(12, int(stabilization_window_frames)))

    def restore_or_update_settings(
        self,
        mirrored: bool | None = None,
        max_hands: int | None = None,
        min_detection_confidence: float | None = None,
        min_tracking_confidence: float | None = None,
        roi_padding: float | None = None,
        neutral_palm_span: float | None = None,
        calibrated_at: str | None = None,
        calibration_sample_count: int | None = None,
        calibration_rejected_count: int | None = None,
        calibration_variance: float | None = None,
        **extra: Any,
    ) -> dict[str, Any]:
        """Restore persisted calibration & configuration settings on startup without forcing recalibration."""
        self._apply_common_settings(
            mirrored=mirrored,
            max_hands=max_hands,
            min_detection_confidence=min_detection_confidence,
            min_tracking_confidence=min_tracking_confidence,
            roi_padding=roi_padding,
            device_id=extra.get("device_id"),
            device_label=extra.get("device_label"),
            pointer_sensitivity=extra.get("pointer_sensitivity"),
            target_monitor_id=extra.get("target_monitor_id"),
            global_desktop_control=extra.get("global_desktop_control"),
            stabilization_window_frames=extra.get("stabilization_window_frames"),
        )
        if neutral_palm_span is not None:
            span = float(neutral_palm_span)
            if math.isfinite(span) and 0.02 <= span <= 0.8:
                self.calibration.neutral_palm_span = round(span, 4)
        if calibrated_at is not None:
            self.calibration.calibrated_at = str(calibrated_at) if calibrated_at else None
        if calibration_sample_count is not None:
            self.calibration.calibration_sample_count = max(0, int(calibration_sample_count))
        if calibration_rejected_count is not None:
            self.calibration.calibration_rejected_count = max(0, int(calibration_rejected_count))
        if calibration_variance is not None:
            self.calibration.calibration_variance = round(max(0.0, float(calibration_variance)), 6)
        return self.calibration.to_dict()

    def calibrate_from_landmarks(
        self,
        raw_landmarks: list[dict[str, float]] | None,
        mirrored: bool | None = None,
        max_hands: int | None = None,
        min_detection_confidence: float | None = None,
        min_tracking_confidence: float | None = None,
        roi_padding: float | None = None,
        **extra: Any,
    ) -> dict[str, Any]:
        if raw_landmarks is None:
            return self.restore_or_update_settings(
                mirrored=mirrored,
                max_hands=max_hands,
                min_detection_confidence=min_detection_confidence,
                min_tracking_confidence=min_tracking_confidence,
                roi_padding=roi_padding,
                **extra,
            )

        self._apply_common_settings(
            mirrored=mirrored,
            max_hands=max_hands,
            min_detection_confidence=min_detection_confidence,
            min_tracking_confidence=min_tracking_confidence,
            roi_padding=roi_padding,
            device_id=extra.get("device_id"),
            device_label=extra.get("device_label"),
            pointer_sensitivity=extra.get("pointer_sensitivity"),
            target_monitor_id=extra.get("target_monitor_id"),
            global_desktop_control=extra.get("global_desktop_control"),
            stabilization_window_frames=extra.get("stabilization_window_frames"),
        )

        pts = _validate_landmark_list(raw_landmarks)
        orientation = compute_hand_orientation(pts)
        self.calibration.neutral_palm_span = round(max(0.02, min(0.8, orientation.palm_span)), 4)
        self.calibration.calibration_sample_count = 1
        self.calibration.calibration_rejected_count = 0
        self.calibration.calibration_variance = 0.0
        self.calibration.calibrated_at = datetime.now(timezone.utc).isoformat()
        return self.calibration.to_dict()

    def calibrate_from_frames(
        self,
        raw_frames: Sequence[Sequence[dict[str, Any]]],
        confidences: Sequence[float] | None = None,
        mirrored: bool | None = None,
        max_hands: int | None = None,
        min_detection_confidence: float | None = None,
        min_tracking_confidence: float | None = None,
        roi_padding: float | None = None,
        device_id: str | None = None,
        device_label: str | None = None,
        pointer_sensitivity: float | None = None,
        target_monitor_id: str | None = None,
        global_desktop_control: bool | None = None,
        stabilization_window_frames: int | None = None,
        min_required_frames: int = 30,
    ) -> dict[str, Any]:
        self._apply_common_settings(
            mirrored=mirrored,
            max_hands=max_hands,
            min_detection_confidence=min_detection_confidence,
            min_tracking_confidence=min_tracking_confidence,
            roi_padding=roi_padding,
            device_id=device_id,
            device_label=device_label,
            pointer_sensitivity=pointer_sensitivity,
            target_monitor_id=target_monitor_id,
            global_desktop_control=global_desktop_control,
            stabilization_window_frames=stabilization_window_frames,
        )

        if not isinstance(raw_frames, (list, tuple)) or len(raw_frames) < min_required_frames:
            captured = len(raw_frames) if isinstance(raw_frames, (list, tuple)) else 0
            raise ValueError(
                f"ERR_VALIDATION_FAILED: Insufficient calibration frames ({captured}/{min_required_frames}). Hold a steady open palm facing the camera."
            )

        min_conf_gate = max(0.5, self.calibration.min_detection_confidence)
        candidates: list[tuple[float, float, float]] = []
        rejected_low_conf = 0
        rejected_landmarks = 0
        rejected_not_open = 0
        rejected_distance = 0
        first_landmark_err: str | None = None

        for idx, frame in enumerate(raw_frames):
            if confidences and idx < len(confidences):
                try:
                    conf = float(confidences[idx])
                except (TypeError, ValueError):
                    rejected_low_conf += 1
                    continue
                if not math.isfinite(conf) or conf < min_conf_gate:
                    rejected_low_conf += 1
                    continue
            try:
                pts = _validate_landmark_list(frame)
            except ValueError as exc:
                rejected_landmarks += 1
                if first_landmark_err is None:
                    first_landmark_err = str(exc).replace("ERR_VALIDATION_FAILED: ", "")
                continue

            orientation = compute_hand_orientation(pts)
            if orientation.palm_span < 0.04 or orientation.palm_span > 0.72:
                rejected_distance += 1
                continue

            avg_open = (
                orientation.finger_extension["index"]
                + orientation.finger_extension["middle"]
                + orientation.finger_extension["ring"]
            ) / 3.0
            if avg_open < 0.45:
                rejected_not_open += 1
                continue

            candidates.append((orientation.palm_span, pts[0].x, pts[0].y))

        valid_count = len(candidates)
        if valid_count < min_required_frames:
            if rejected_low_conf > 0 and rejected_low_conf >= max(
                rejected_landmarks, rejected_not_open, rejected_distance
            ):
                raise ValueError(
                    f"ERR_VALIDATION_FAILED: Poor hand tracking confidence ({rejected_low_conf} samples below {min_conf_gate:.2f}; {valid_count}/{min_required_frames} valid). Improve lighting and keep your palm steady."
                )
            if rejected_not_open > 0 and rejected_not_open >= max(rejected_landmarks, rejected_distance):
                raise ValueError(
                    f"ERR_VALIDATION_FAILED: Hand posture not neutral/open during calibration ({rejected_not_open} curled/fist frames; {valid_count}/{min_required_frames} valid). Hold all fingers gently extended."
                )
            if rejected_landmarks > 0 and rejected_landmarks >= rejected_distance:
                raise ValueError(
                    f"ERR_VALIDATION_FAILED: {first_landmark_err or 'Expected 21 valid landmarks per hand frame'} ({valid_count}/{min_required_frames} valid)."
                )
            if rejected_distance > 0:
                raise ValueError(
                    f"ERR_VALIDATION_FAILED: Invalid hand distance ({rejected_distance} out-of-range frames; {valid_count}/{min_required_frames} valid). Keep your palm 35-65 cm from the camera."
                )
            raise ValueError(
                f"ERR_VALIDATION_FAILED: Insufficient valid calibration frames ({valid_count}/{min_required_frames}). Hold a steady open palm facing the camera."
            )

        # Reject individual unstable outlier frames relative to median hand center & median span
        all_spans = [c[0] for c in candidates]
        all_wx = [c[1] for c in candidates]
        all_wy = [c[2] for c in candidates]
        coarse_span_med = statistics.median(all_spans)
        coarse_wx_med = statistics.median(all_wx)
        coarse_wy_med = statistics.median(all_wy)

        steady_spans: list[float] = []
        steady_wx: list[float] = []
        steady_wy: list[float] = []
        rejected_unstable = 0

        for span, wx, wy in candidates:
            rel_span_err = abs(span - coarse_span_med) / max(1e-4, coarse_span_med)
            pos_drift = math.hypot(wx - coarse_wx_med, wy - coarse_wy_med)
            if rel_span_err > 0.16 or pos_drift > 0.08:
                rejected_unstable += 1
                continue
            steady_spans.append(span)
            steady_wx.append(wx)
            steady_wy.append(wy)

        if len(steady_spans) < min_required_frames:
            span_spread = (max(all_spans) - min(all_spans)) / max(1e-4, coarse_span_med)
            wrist_drift = math.hypot(max(all_wx) - min(all_wx), max(all_wy) - min(all_wy))
            raise ValueError(
                f"ERR_VALIDATION_FAILED: Hand position unstable during capture ({len(steady_spans)}/{min_required_frames} steady frames; span drift {span_spread:.0%}, position drift {wrist_drift:.2f}). Hold hand still facing the camera."
            )

        span_spread = (max(steady_spans) - min(steady_spans)) / max(1e-4, coarse_span_med)
        wrist_drift = math.hypot(max(steady_wx) - min(steady_wx), max(steady_wy) - min(steady_wy))
        if span_spread > 0.28 or wrist_drift > 0.14:
            raise ValueError(
                f"ERR_VALIDATION_FAILED: Hand position unstable during capture (span drift {span_spread:.0%}, position drift {wrist_drift:.2f}). Hold hand still for ~1.5 seconds."
            )

        # Robust baseline neutral palm span = exact median of valid steady measurements
        median_baseline = statistics.median(steady_spans)
        variance = statistics.pvariance(steady_spans) if len(steady_spans) > 1 else 0.0
        total_rejected = (
            rejected_low_conf
            + rejected_landmarks
            + rejected_not_open
            + rejected_distance
            + rejected_unstable
        )

        self.calibration.neutral_palm_span = round(max(0.02, min(0.8, median_baseline)), 4)
        self.calibration.calibration_sample_count = len(steady_spans)
        self.calibration.calibration_rejected_count = total_rejected
        self.calibration.calibration_variance = round(variance, 6)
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
