"""Phase 2 unit tests for 21-landmark geometry, orientation, calibration, and camera lifecycle."""

import unittest

from jarvis_core.vision.camera_manager import CameraLifecycleManager
from jarvis_core.vision.landmarks import Landmark3D, compute_hand_orientation


def make_open_hand_landmarks() -> list[Landmark3D]:
    """Construct a valid 21-landmark upright open hand geometry."""
    pts = [Landmark3D(0.5, 0.8, 0.0)] * 21
    pts[0] = Landmark3D(0.5, 0.80, 0.0)   # wrist
    # Thumb
    pts[1] = Landmark3D(0.43, 0.74, 0.0)
    pts[2] = Landmark3D(0.38, 0.68, 0.0)
    pts[3] = Landmark3D(0.34, 0.62, 0.0)
    pts[4] = Landmark3D(0.30, 0.56, 0.0)
    # Index
    pts[5] = Landmark3D(0.45, 0.62, 0.0)
    pts[6] = Landmark3D(0.44, 0.52, 0.0)
    pts[7] = Landmark3D(0.44, 0.44, 0.0)
    pts[8] = Landmark3D(0.44, 0.36, 0.0)
    # Middle
    pts[9] = Landmark3D(0.50, 0.60, 0.0)
    pts[10] = Landmark3D(0.50, 0.49, 0.0)
    pts[11] = Landmark3D(0.50, 0.40, 0.0)
    pts[12] = Landmark3D(0.50, 0.32, 0.0)
    # Ring
    pts[13] = Landmark3D(0.55, 0.62, 0.0)
    pts[14] = Landmark3D(0.56, 0.52, 0.0)
    pts[15] = Landmark3D(0.56, 0.44, 0.0)
    pts[16] = Landmark3D(0.56, 0.37, 0.0)
    # Pinky
    pts[17] = Landmark3D(0.60, 0.65, 0.0)
    pts[18] = Landmark3D(0.62, 0.57, 0.0)
    pts[19] = Landmark3D(0.63, 0.51, 0.0)
    pts[20] = Landmark3D(0.64, 0.45, 0.0)
    return pts


class VisionModuleTests(unittest.TestCase):
    def test_21_landmark_orientation_and_extension(self) -> None:
        pts = make_open_hand_landmarks()
        orientation = compute_hand_orientation(pts)
        self.assertAlmostEqual(orientation.palm_span, 0.2, places=3)
        self.assertAlmostEqual(orientation.heading_deg, -90.0, places=1)
        self.assertGreater(orientation.finger_extension["index"], 0.8)
        self.assertGreater(orientation.finger_extension["middle"], 0.8)

    def test_rejects_invalid_landmark_count(self) -> None:
        with self.assertRaises(ValueError):
            compute_hand_orientation([Landmark3D(0.0, 0.0, 0.0)] * 10)

    def test_camera_lifecycle_and_emergency_stop_block(self) -> None:
        mgr = CameraLifecycleManager()
        with self.assertRaises(PermissionError):
            mgr.start(0, "Integrated Webcam", emergency_stopped=True)
        self.assertFalse(mgr.active)

        status = mgr.start(0, "Integrated Webcam", emergency_stopped=False)
        self.assertTrue(status["active"])
        self.assertTrue(status["localOnlyProcessing"])

        stopped = mgr.stop()
        self.assertFalse(stopped["active"])

    def test_calibration_updates_neutral_palm_span(self) -> None:
        mgr = CameraLifecycleManager()
        pts = [{"x": p.x, "y": p.y, "z": p.z} for p in make_open_hand_landmarks()]
        cal = mgr.calibrate_from_landmarks(
            raw_landmarks=pts,
            mirrored=False,
            max_hands=1,
            min_detection_confidence=0.72,
        )
        self.assertAlmostEqual(cal["neutralPalmSpan"], 0.2, places=3)
        self.assertFalse(cal["mirrored"])
        self.assertEqual(cal["maxHands"], 1)
        self.assertIsNotNone(cal["calibratedAt"])


if __name__ == "__main__":
    unittest.main()
