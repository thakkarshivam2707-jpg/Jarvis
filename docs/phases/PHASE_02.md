# Phase 2 Report — Camera and Computer Vision

**Phase:** 2 — Camera and Computer Vision  
**Status:** Implemented & Verified (Pending User Approval for Phase 3)

---

## 1. Objective
Deliver a strictly local-only webcam and 21-landmark hand tracking pipeline supporting 1-hand and 2-hand detection, finger orientation/extension computation, confidence scoring, camera calibration, and explicit camera lifecycle management—with zero cloud video upload and zero fake camera tracking.

## 2. Architecture & Files Added/Updated
- `public/mediapipe/wasm/` & `public/mediapipe/models/hand_landmarker.task` — Local-only MediaPipe WASM runtime and 7.5 MB HandLandmarker float16 model served directly from localhost.
- `src/vision/handGeometry.ts` — Pure 21-landmark orientation, palm span, heading angle, and 5-finger extension calculator.
- `src/vision/localHandTracker.ts` — Local `@mediapipe/tasks-vision` `HandLandmarker` wrapper supporting 1-hand & 2-hand detection with GPU/CPU delegate fallback.
- `src/pages/LiveCameraPage.tsx` — Explicit camera selector, hardware start/stop controls, live `<video>` + `<canvas>` 21-landmark skeleton & ROI overlay, FPS/latency telemetry, and calibration panel.
- `services/agent-core/jarvis_core/vision/` (`landmarks.py`, `camera_manager.py`) — Python local vision geometry, calibration, and lifecycle manager integrated into `SidecarRuntime` (`vision.start_camera`, `vision.stop_camera`, `vision.calibrate`, `vision.status`).
- `server/hostEngine.ts` & `server.ts` — Camera policy & Emergency Stop enforcement, calibration persistence, and audit logging.

## 3. Security & Privacy Guarantees
- **Explicit Activation Only:** Webcam remains powered off until the operator clicks **Start Local Camera**; `metadata.json` explicitly declares `camera` permission.
- **Zero Cloud Upload:** Video frames stay in local RAM (`<video>` + local WASM `HandLandmarker` / Python OpenCV RAM buffer). Only non-frame calibration thresholds and lifecycle audit records touch the local Host Bridge.
- **Emergency Stop Cutoff:** Triggering Emergency Stop (`Ctrl+Shift+Esc`, `Ctrl+Shift+X`, HUD, or Tray) immediately stops active `MediaStream` tracks and sidecar camera state and blocks reactivation until reset.

## 4. Test Results & Known Limitations
- **Python `unittest` (8/8 passing):** 4 Phase 1 security tests + 4 Phase 2 vision geometry, lifecycle, Emergency Stop, and calibration tests.
- **Vitest (8/8 passing):** 5 Phase 1 tests + 3 Phase 2 hand geometry, live sidecar camera lifecycle/cutoff, and calibration tests.
- **Typecheck & Build:** `tsc --noEmit` and `vite build` pass.
- **Known Limitation:** Live webcam rendering in browser requires a physical/virtual camera device attached to the client machine; when none is present, the UI reports hardware absence honestly without fabricating hand skeletons.

## 5. Acceptance Criteria
- [x] Webcam initializes only on explicit user toggle and releases cleanly on stop/unmount/Emergency Stop.
- [x] Real 1-hand and 2-hand 21-landmark detection, handedness, confidence scoring, and finger orientation implemented locally.
- [x] Calibration profile (neutral palm span, max hands, mirror toggle, detection/tracking confidence, ROI margin) persists and syncs with Python sidecar.
- [x] Zero continuous or raw webcam frame uploads to cloud AI.
