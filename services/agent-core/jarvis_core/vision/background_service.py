"""Persistent Background Gesture Service independent of React/browser window focus."""

from __future__ import annotations

import threading
import time
from datetime import datetime, timezone
from typing import Any

from ..desktop.controller import DesktopController
from ..gesture.state_machine import GestureStateMachine
from .camera_manager import CameraLifecycleManager


class BackgroundGestureService:
    """Supervises camera capture, FSM tracking, calibration retention, and input-release cleanup."""

    def __init__(
        self,
        camera: CameraLifecycleManager,
        gesture_fsm: GestureStateMachine,
        desktop: DesktopController,
    ) -> None:
        self._camera = camera
        self._gesture_fsm = gesture_fsm
        self._desktop = desktop
        self._lock = threading.Lock()
        self.running: bool = False
        self.global_gesture_control: bool = True
        self.active_camera: bool = False
        self.background_operation: bool = True
        self.frames_processed: int = 0
        self.last_gesture: str | None = None
        self.last_gesture_at: str | None = None
        self.worker_mode: str = "native_headless" if camera.native_cv_available() else "host_bridge"
        self.pause_reason: str | None = None
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None

    def start(
        self,
        *,
        device_index: int = 0,
        device_label: str = "Local Webcam",
        emergency_stopped: bool = False,
        global_gesture_control: bool = True,
        background_operation: bool = True,
    ) -> dict[str, Any]:
        if emergency_stopped:
            raise PermissionError("ERR_EMERGENCY_STOP_ACTIVE: Global gesture service cannot start during Emergency Stop.")
        if self._desktop.is_workstation_locked():
            self.pause_reason = "WINDOWS_LOCK_SCREEN"
            raise PermissionError("ERR_LOCK_SCREEN_ACTIVE: Gesture capture blocked while Windows is locked.")

        with self._lock:
            self._camera.start(device_index, device_label, emergency_stopped=emergency_stopped)
            self.global_gesture_control = bool(global_gesture_control)
            self.background_operation = bool(background_operation)
            self.active_camera = True
            self.running = bool(global_gesture_control)
            self.pause_reason = None if self.running else "GLOBAL_GESTURE_DISABLED"
            self._stop_event.clear()

            if self._camera.native_cv_available() and (self._thread is None or not self._thread.is_alive()):
                self.worker_mode = "native_headless"
                self._thread = threading.Thread(
                    target=self._headless_watchdog_loop,
                    name="jarvis-global-gesture-worker",
                    daemon=True,
                )
                self._thread.start()
        return self.status()

    def _headless_watchdog_loop(self) -> None:
        """Maintains safe lock-screen & release supervision when running native headless OpenCV."""
        while not self._stop_event.wait(timeout=0.5):
            if self._desktop.is_workstation_locked():
                self._desktop.release_all_inputs()
                self._gesture_fsm.reset()
                with self._lock:
                    self.running = False
                    self.pause_reason = "WINDOWS_LOCK_SCREEN"
                break

    def record_frame_evaluation(self, result: dict[str, Any]) -> None:
        with self._lock:
            self.frames_processed += 1
            gesture = result.get("gesture")
            if gesture and gesture != "NONE":
                self.last_gesture = str(gesture)
                self.last_gesture_at = datetime.now(timezone.utc).isoformat()

    def update_switches(
        self,
        *,
        global_gesture_control: bool | None = None,
        active_camera: bool | None = None,
        background_operation: bool | None = None,
        emergency_stopped: bool = False,
    ) -> dict[str, Any]:
        with self._lock:
            if global_gesture_control is not None:
                self.global_gesture_control = bool(global_gesture_control)
            if background_operation is not None:
                self.background_operation = bool(background_operation)
            if active_camera is not None:
                self.active_camera = bool(active_camera)

            if emergency_stopped or not self.active_camera or not self.global_gesture_control:
                self._desktop.release_all_inputs()
                self._gesture_fsm.reset()
                if not self.active_camera or emergency_stopped:
                    self._camera.stop()
                self.running = False
                self.pause_reason = (
                    "EMERGENCY_STOP"
                    if emergency_stopped
                    else "CAMERA_DISABLED"
                    if not self.active_camera
                    else "GLOBAL_GESTURE_DISABLED"
                )
            else:
                self.running = True
                self.pause_reason = None
        return self.status()

    def stop(self, reason: str = "STOPPED") -> dict[str, Any]:
        self._stop_event.set()
        self._desktop.release_all_inputs()
        self._gesture_fsm.reset()
        self._camera.stop()
        with self._lock:
            self.running = False
            self.active_camera = False
            self.pause_reason = reason
        if self._thread is not None and self._thread.is_alive():
            self._thread.join(timeout=0.5)
        self._thread = None
        return self.status()

    def status(self) -> dict[str, Any]:
        cal = self._camera.calibration.to_dict()
        return {
            "running": self.running,
            "globalGestureControl": self.global_gesture_control,
            "activeCamera": self.active_camera,
            "backgroundOperation": self.background_operation,
            "workerMode": self.worker_mode,
            "nativeCvAvailable": self._camera.native_cv_available(),
            "framesProcessed": self.frames_processed,
            "lastGesture": self.last_gesture,
            "lastGestureAt": self.last_gesture_at,
            "pauseReason": self.pause_reason,
            "calibrationPreserved": cal.get("calibratedAt") is not None,
            "calibration": cal,
            "updatedAt": time.time(),
        }
