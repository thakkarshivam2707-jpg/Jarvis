# Phase 8 — Screen Intelligence

**Document ID:** PHASE-08  
**Status:** Implemented & Verified  
**Depends on:** Phase 4 (Desktop Control & UIA), Phase 6 (AI Brain & Tool Orchestration)

---

## 1. Objectives & Deliverables

1. **Local Screen Analyzer & Honest Capability Probe (`services/agent-core/jarvis_core/screen/analyzer.py`):**
   - Inspects active runtime capture & OCR availability (`mss`, `dxcam`, `Pillow`, `pytesseract`, `tesseract`, `uiautomation`, browser `getDisplayMedia`, and server Cloud Vision readiness) without faking missing binaries.
   - Decodes real PNG/JPEG/WEBP frames (`inspect_image_bytes`), extracts dimensions and SHA-256 hashes, parses PNG embedded text chunks, runs local `pytesseract` when installed, and reads active-window metadata + UI Automation elements from `DesktopController`.
   - Extracts structured tables and numeric chart series (`extract_chart_or_table`) locally while tagging extracted text inside `<<<UNTRUSTED_DATA>>>` with prompt-injection detection and automated DLP secret redaction.

2. **Cloud Vision Consent Gate & Ephemeral Transmission Buffer (`server/hostEngine.ts`, `server/geminiBrain.ts`, `server.ts`):**
   - Added `/api/screen/capabilities`, `/api/screen/analyses`, `/api/screen/analyze`, and `/api/screen/propose-cloud` authenticated routes.
   - Blocks `CLOUD_VISION_CONSENTED` requests lacking explicit consent (`ERR_PERMISSION_DENIED`) and provides a 60-second `CLOUD_UPLOAD` `ApprovalRequest` queue displaying exact redacted image metadata, crop/mask counts, and DLP-scrubbed preview snippets prior to calling `gemini-4-hydrogen`.
   - Raw image bytes stay strictly in volatile memory (never written to `host-state.json`) and are purged immediately on denial, expiry, or Emergency Stop.
   - Unlocked `screen.analyze` in AI Brain `ToolRegistry` (`availableInPhase: 8`) for local-only screen context and chart/table DAG execution.

3. **Screen Intelligence Workspace (`src/pages/ScreenIntelligencePage.tsx`):**
   - Provides on-demand browser screen capture (`getDisplayMedia`, releasing the capture track immediately after grabbing one frame) plus local PNG/JPEG file inspection.
   - Interactive `<canvas>` privacy editor allowing center focus cropping and click-and-drag region blur masking before local analysis or Cloud Vision proposal.
   - Renders active window/UIA element grids, inline chart trend bars, structured tables, redacted OCR output, and explicit Cloud Vision approval controls.

---

## 2. Verification Summary

- **Python Unit Tests (`services/agent-core/tests/test_screen.py`):** Verified honest driver probes, PNG header/metadata/text-chunk parsing, chart/table extraction, DLP redaction, `UNTRUSTED_DATA` prompt-injection isolation, and Emergency Stop refusal.
- **TypeScript Integration Tests (`tests/phase8.screen.test.ts`):** Verified end-to-end local analysis with zero raw image disk persistence, `screen.analyze` AI Brain DAG execution, `ERR_PERMISSION_DENIED` blocking of unconsented cloud uploads, `CLOUD_UPLOAD` approval lifecycle, and Emergency Stop cancellation.

---

## 3. Next Gate

Awaiting explicit user approval to begin **Phase 9 — Automation Studio and Memory**.
