"""Phase 3 unit tests for static/dynamic/custom gestures and 7-state FSM."""

import unittest

from jarvis_core.gesture.classifier import OneEuroFilter2D, classify_static_gesture
from jarvis_core.gesture.state_machine import GestureStateMachine
from jarvis_core.vision.landmarks import Landmark3D


def make_pose(
    index_up: bool = False,
    middle_up: bool = False,
    ring_up: bool = False,
    pinky_up: bool = False,
    thumb_out: bool = False,
    pinch: bool = False,
    middle_pinch: bool = False,
    wrist_x: float = 0.5,
    wrist_y: float = 0.8,
) -> list[Landmark3D]:
    pts = [Landmark3D(wrist_x, wrist_y, 0.0) for _ in range(21)]
    pts[0] = Landmark3D(wrist_x, wrist_y, 0.0)
    pts[5] = Landmark3D(wrist_x - 0.05, wrist_y - 0.18, 0.0)
    pts[9] = Landmark3D(wrist_x, wrist_y - 0.20, 0.0)
    pts[13] = Landmark3D(wrist_x + 0.05, wrist_y - 0.18, 0.0)
    pts[17] = Landmark3D(wrist_x + 0.10, wrist_y - 0.15, 0.0)

    pts[8] = Landmark3D(wrist_x - 0.06, wrist_y - (0.44 if index_up else 0.16), 0.0)
    pts[12] = Landmark3D(wrist_x, wrist_y - (0.46 if middle_up else 0.16), 0.0)
    pts[16] = Landmark3D(wrist_x + 0.06, wrist_y - (0.43 if ring_up else 0.16), 0.0)
    pts[20] = Landmark3D(wrist_x + 0.12, wrist_y - (0.36 if pinky_up else 0.14), 0.0)

    if pinch:
        pts[8] = Landmark3D(wrist_x - 0.06, wrist_y - 0.40, 0.0)
        pts[4] = Landmark3D(wrist_x - 0.055, wrist_y - 0.39, 0.0)
    elif middle_pinch:
        pts[8] = Landmark3D(wrist_x - 0.06, wrist_y - 0.44, 0.0)
        pts[12] = Landmark3D(wrist_x - 0.01, wrist_y - 0.32, 0.0)
        pts[4] = Landmark3D(wrist_x - 0.015, wrist_y - 0.31, 0.0)
    elif thumb_out:
        pts[4] = Landmark3D(wrist_x - 0.20, wrist_y - 0.24, 0.0)
    else:
        pts[4] = Landmark3D(wrist_x + 0.02, wrist_y - 0.18, 0.0)
    return pts


class GestureEngineTests(unittest.TestCase):
    def test_static_gesture_classification_and_custom_template(self) -> None:
        palm = make_pose(True, True, True, True, thumb_out=True)
        self.assertEqual(classify_static_gesture(palm).gesture_key, "OPEN_PALM")

        point = make_pose(index_up=True)
        self.assertEqual(classify_static_gesture(point).gesture_key, "INDEX_POINT")

        two_finger = make_pose(index_up=True, middle_up=True)
        self.assertEqual(classify_static_gesture(two_finger).gesture_key, "TWO_FINGER_MOVE")

        pinch = make_pose(index_up=True, pinch=True)
        self.assertEqual(classify_static_gesture(pinch).gesture_key, "PINCH")

        mid_pinch = make_pose(middle_pinch=True)
        self.assertEqual(classify_static_gesture(mid_pinch).gesture_key, "MIDDLE_PINCH")

        fist = make_pose()
        self.assertEqual(classify_static_gesture(fist).gesture_key, "CLOSED_FIST")

        # Custom Rock-On / Hang-Loose vector (thumb + pinky extended)
        hang_loose = make_pose(pinky_up=True, thumb_out=True)
        res = classify_static_gesture(
            hang_loose,
            custom_templates=[
                {
                    "gestureKey": "SHAKA_CUSTOM",
                    "enabled": True,
                    "confidenceThreshold": 0.75,
                    "customVector": {
                        "thumb": 1.0,
                        "index": 0.0,
                        "middle": 0.0,
                        "ring": 0.0,
                        "pinky": 1.0,
                    },
                }
            ],
        )
        self.assertEqual(res.gesture_key, "SHAKA_CUSTOM")
        self.assertEqual(res.gesture_type, "CUSTOM")

    def test_state_machine_lifecycle_debounce_cooldown_and_clutch(self) -> None:
        fsm = GestureStateMachine()
        point = make_pose(index_up=True)

        # Frame 1 at t=0 -> DETECTED
        s1 = fsm.evaluate([point], timestamp_ms=0)
        self.assertEqual(s1["state"], "DETECTED")
        self.assertIsNone(s1["activeGesture"])

        # Frame 2 at t=80ms -> RECOGNIZING (multi-frame stabilization in progress)
        s2 = fsm.evaluate([point], timestamp_ms=80)
        self.assertEqual(s2["state"], "RECOGNIZING")
        self.assertIsNone(s2["activeGesture"])

        # Frame 3 at t=170ms (>= 140ms debounce & 3 valid frames) -> ACTIVATED
        s3 = fsm.evaluate([point], timestamp_ms=170)
        self.assertEqual(s3["state"], "ACTIVATED")
        self.assertEqual(s3["activeGesture"], "INDEX_POINT")
        self.assertEqual(s3["mappedAction"], "mouse_move")
        self.assertIsNotNone(s3["cursor"])

        # Frame 4 continues -> EXECUTING
        s4 = fsm.evaluate([point], timestamp_ms=210)
        self.assertEqual(s4["state"], "EXECUTING")

        # Closed fist engages clutch after stabilization
        fist = make_pose()
        fsm.evaluate([fist], timestamp_ms=240)
        fsm.evaluate([fist], timestamp_ms=600)
        fsm.evaluate([fist], timestamp_ms=660)
        s_clutch = fsm.evaluate([fist], timestamp_ms=760)
        self.assertTrue(s_clutch["pausedByClutch"])
        self.assertFalse(s_clutch["dragActive"])

        # Open palm clears clutch (and never toggles back into pause when already unpaused)
        palm = make_pose(True, True, True, True, thumb_out=True)
        fsm.evaluate([palm], timestamp_ms=800)
        fsm.evaluate([palm], timestamp_ms=880)
        s_resume = fsm.evaluate([palm], timestamp_ms=980)
        self.assertFalse(s_resume["pausedByClutch"])

        # Hand disappears -> RELEASED
        s_rel = fsm.evaluate([], timestamp_ms=1020)
        self.assertEqual(s_rel["state"], "RELEASED")

    def test_double_pinch_and_two_hand_zoom_and_emergency_stop(self) -> None:
        fsm = GestureStateMachine()
        pinch = make_pose(index_up=True, pinch=True)
        open_hand = make_pose(True, True, True, True, thumb_out=True)

        fsm.evaluate([pinch], timestamp_ms=100)
        fsm.evaluate([open_hand], timestamp_ms=200)
        double_res = fsm.evaluate([pinch], timestamp_ms=320)
        self.assertEqual(double_res["detectedGesture"], "DOUBLE_PINCH")
        self.assertEqual(double_res["mappedAction"], "double_click")

        # Two-hand spread
        h_left_1 = make_pose(True, True, True, True, wrist_x=0.40)
        h_right_1 = make_pose(True, True, True, True, wrist_x=0.60)
        fsm.evaluate([h_left_1, h_right_1], timestamp_ms=900)
        h_left_2 = make_pose(True, True, True, True, wrist_x=0.30)
        h_right_2 = make_pose(True, True, True, True, wrist_x=0.70)
        zoom_res = fsm.evaluate([h_left_2, h_right_2], timestamp_ms=940)
        self.assertEqual(zoom_res["detectedGesture"], "TWO_HAND_ZOOM")
        self.assertGreater(zoom_res["zoomDelta"], 0.1)

        # Emergency stop forces IDLE immediately
        stop_res = fsm.evaluate([pinch], timestamp_ms=1000, emergency_stopped=True)
        self.assertEqual(stop_res["state"], "IDLE")
        self.assertIsNone(stop_res["activeGesture"])

    def test_one_euro_filter_smooths_jitter(self) -> None:
        flt = OneEuroFilter2D(min_cutoff=1.0, beta=0.2)
        p1 = flt.filter(0.50, 0.50, 0)
        p2 = flt.filter(0.52, 0.50, 16)
        self.assertEqual(p1, (0.5, 0.5))
        self.assertGreater(p2[0], 0.50)
        self.assertLess(p2[0], 0.52)


if __name__ == "__main__":
    unittest.main()
