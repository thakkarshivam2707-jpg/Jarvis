"""Local-first Screen Intelligence analyzer with honest OCR/capture probes, table/chart parsing, and DLP safety."""

from __future__ import annotations

import base64
import hashlib
import importlib.util
import io
import re
import shutil
import struct
import sys
from typing import Any

from ..brain.planner import detect_prompt_injection, wrap_untrusted_data
from ..security import redact_secrets


def _has_module(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def _parse_png_dimensions_and_text(data: bytes) -> tuple[int, int, str]:
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("ERR_VALIDATION_FAILED: Invalid PNG signature.")
    offset = 8
    width = 0
    height = 0
    embedded_texts: list[str] = []
    while offset + 8 <= len(data):
        length = struct.unpack(">I", data[offset : offset + 4])[0]
        chunk_type = data[offset + 4 : offset + 8]
        chunk_start = offset + 8
        chunk_end = chunk_start + length
        if chunk_end + 4 > len(data):
            break
        chunk_data = data[chunk_start:chunk_end]
        if chunk_type == b"IHDR" and len(chunk_data) >= 8:
            width, height = struct.unpack(">II", chunk_data[:8])
        elif chunk_type == b"tEXt" and b"\x00" in chunk_data:
            _, text_bytes = chunk_data.split(b"\x00", 1)
            decoded = text_bytes.decode("latin-1", errors="replace").strip()
            if decoded:
                embedded_texts.append(decoded)
        elif chunk_type == b"iTXt" and b"\x00" in chunk_data:
            parts = chunk_data.split(b"\x00")
            if parts:
                decoded = parts[-1].decode("utf-8", errors="replace").strip()
                if decoded:
                    embedded_texts.append(decoded)
        elif chunk_type == b"IEND":
            break
        offset = chunk_end + 4
    if width <= 0 or height <= 0:
        raise ValueError("ERR_VALIDATION_FAILED: PNG IHDR header missing or invalid dimensions.")
    return width, height, "\n".join(embedded_texts)


def _parse_jpeg_dimensions(data: bytes) -> tuple[int, int]:
    if len(data) < 4 or data[:2] != b"\xff\xd8":
        raise ValueError("ERR_VALIDATION_FAILED: Invalid JPEG signature.")
    i = 2
    while i + 4 < len(data):
        if data[i] != 0xFF:
            i += 1
            continue
        while i < len(data) and data[i] == 0xFF:
            i += 1
        if i >= len(data):
            break
        marker = data[i]
        i += 1
        if marker in (0xD8, 0xD9, 0x01) or (0xD0 <= marker <= 0xD7):
            continue
        if i + 2 > len(data):
            break
        seg_len = struct.unpack(">H", data[i : i + 2])[0]
        if seg_len < 2 or i + seg_len > len(data):
            break
        if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
            if i + 7 <= len(data):
                height, width = struct.unpack(">HH", data[i + 3 : i + 7])
                if width > 0 and height > 0:
                    return width, height
        i += seg_len
    raise ValueError("ERR_VALIDATION_FAILED: JPEG frame dimensions could not be parsed.")


def _parse_webp_dimensions(data: bytes) -> tuple[int, int]:
    if len(data) < 30 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise ValueError("ERR_VALIDATION_FAILED: Invalid WEBP signature.")
    chunk = data[12:16]
    if chunk == b"VP8X" and len(data) >= 30:
        w = 1 + int.from_bytes(data[24:27], "little")
        h = 1 + int.from_bytes(data[27:30], "little")
        return w, h
    if chunk == b"VP8L" and len(data) >= 25:
        bits = int.from_bytes(data[21:25], "little")
        w = (bits & 0x3FFF) + 1
        h = ((bits >> 14) & 0x3FFF) + 1
        return w, h
    if chunk == b"VP8 " and len(data) >= 30:
        w = struct.unpack("<H", data[26:28])[0] & 0x3FFF
        h = struct.unpack("<H", data[28:30])[0] & 0x3FFF
        if w > 0 and h > 0:
            return w, h
    raise ValueError("ERR_VALIDATION_FAILED: Unsupported WEBP header.")


def inspect_image_bytes(image_base64: str, mime_type: str = "image/png") -> tuple[bytes, dict[str, Any], str]:
    cleaned = image_base64.strip()
    detected_mime = mime_type
    if cleaned.startswith("data:"):
        header, sep, b64_part = cleaned.partition(",")
        if not sep:
            raise ValueError("ERR_VALIDATION_FAILED: Malformed image data URL.")
        m = re.match(r"^data:(image/(?:png|jpeg|webp));base64$", header.strip(), re.IGNORECASE)
        if not m:
            raise ValueError("ERR_VALIDATION_FAILED: Only PNG, JPEG, or WEBP base64 images are accepted.")
        detected_mime = m.group(1).lower()
        cleaned = b64_part

    try:
        raw = base64.b64decode(cleaned, validate=True)
    except Exception as exc:
        raise ValueError("ERR_VALIDATION_FAILED: Image payload is not valid base64.") from exc

    if len(raw) < 16 or len(raw) > 4_000_000:
        raise ValueError("ERR_VALIDATION_FAILED: Image byte size must be between 16 bytes and 4 MB.")

    embedded_text = ""
    if raw[:8] == b"\x89PNG\r\n\x1a\n":
        detected_mime = "image/png"
        width, height, embedded_text = _parse_png_dimensions_and_text(raw)
    elif raw[:2] == b"\xff\xd8":
        detected_mime = "image/jpeg"
        width, height = _parse_jpeg_dimensions(raw)
    elif raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        detected_mime = "image/webp"
        width, height = _parse_webp_dimensions(raw)
    else:
        raise ValueError("ERR_VALIDATION_FAILED: Unrecognized image binary format (PNG/JPEG/WEBP expected).")

    sha256_hex = hashlib.sha256(raw).hexdigest()
    return raw, {
        "width": width,
        "height": height,
        "mimeType": detected_mime,
        "sha256": sha256_hex,
        "byteLength": len(raw),
    }, embedded_text


def _try_local_tesseract_ocr(raw_bytes: bytes) -> tuple[str, str | None]:
    if not (_has_module("PIL") and _has_module("pytesseract") and shutil.which("tesseract")):
        return "", None
    try:
        from PIL import Image  # type: ignore
        import pytesseract  # type: ignore

        img = Image.open(io.BytesIO(raw_bytes))
        text = pytesseract.image_to_string(img) or ""
        return text.strip(), "pytesseract-local"
    except Exception:
        return "", None


def extract_chart_or_table(text: str) -> dict[str, Any]:
    lines = [ln.strip() for ln in (text or "").splitlines() if ln.strip()]
    if not lines:
        return {
            "detectedType": "NONE",
            "headers": [],
            "rows": [],
            "numericSeries": [],
            "summary": "No structured chart or table rows extracted from current text context.",
        }

    # 1. Detect delimited table (pipe '|', tab, or CSV with >= 2 rows and >= 2 cols)
    table_rows: list[list[str]] = []
    for ln in lines:
        if "|" in ln and not re.fullmatch(r"[\|\-\s:]+", ln):
            cols = [c.strip() for c in ln.strip("|").split("|")]
            if len(cols) >= 2:
                table_rows.append(cols)
        elif "\t" in ln:
            cols = [c.strip() for c in ln.split("\t") if c.strip()]
            if len(cols) >= 2:
                table_rows.append(cols)
        elif "," in ln and ln.count(",") >= 1 and not ln.endswith("."):
            cols = [c.strip() for c in ln.split(",")]
            if 2 <= len(cols) <= 10:
                table_rows.append(cols)

    # 2. Extract numeric chart series e.g. "Q1: 42", "Latency 18.5 ms", "CPU = 64%"
    numeric_series: list[dict[str, Any]] = []
    for ln in lines:
        m = re.match(r"^([A-Za-z0-9_./\-\s]{1,28}?)[\s:=]+\$?(-?\d+(?:\.\d+)?)\s*%?(?:\s*[A-Za-z/]{1,8})?$", ln)
        if m:
            label = m.group(1).strip()
            try:
                val = float(m.group(2))
                numeric_series.append({"label": label, "value": round(val, 4)})
            except ValueError:
                pass

    if len(table_rows) >= 2:
        headers = table_rows[0]
        rows = table_rows[1:20]
        return {
            "detectedType": "TABLE",
            "headers": headers,
            "rows": rows,
            "numericSeries": numeric_series[:20],
            "summary": f"Detected structured table with {len(headers)} columns and {len(rows)} data rows.",
        }

    if len(numeric_series) >= 2:
        vals = [pt["value"] for pt in numeric_series]
        first_v, last_v = vals[0], vals[-1]
        delta = round(last_v - first_v, 4)
        trend = "increasing" if delta > 0 else ("decreasing" if delta < 0 else "flat")
        peak = max(numeric_series, key=lambda p: p["value"])
        trough = min(numeric_series, key=lambda p: p["value"])
        return {
            "detectedType": "CHART",
            "headers": ["Series", "Value"],
            "rows": [[pt["label"], str(pt["value"])] for pt in numeric_series[:20]],
            "numericSeries": numeric_series[:20],
            "summary": (
                f"Detected {len(numeric_series)}-point numeric series ({trend}: {first_v} -> {last_v}; "
                f"peak {peak['label']}={peak['value']}, low {trough['label']}={trough['value']})."
            ),
        }

    if any(tok in "\n".join(lines).lower() for tok in ("traceback", "error:", "def ", "function ", "select ", "const ", "import ", "ps ")):
        return {
            "detectedType": "CODE_TERMINAL",
            "headers": [],
            "rows": [],
            "numericSeries": [],
            "summary": f"Detected code/terminal text block ({len(lines)} lines).",
        }

    return {
        "detectedType": "DOCUMENT",
        "headers": [],
        "rows": [],
        "numericSeries": [],
        "summary": f"Detected prose/UI text ({len(lines)} lines).",
    }


class ScreenIntelligenceAnalyzer:
    def capabilities(
        self,
        browser_display_media: bool = False,
        cloud_vision_configured: bool = False,
    ) -> dict[str, Any]:
        mss_ok = _has_module("mss")
        dxcam_ok = _has_module("dxcam")
        pil_ok = _has_module("PIL")
        tess_bin = shutil.which("tesseract") is not None
        pytess_ok = _has_module("pytesseract")
        uia_ok = sys.platform == "win32" or _has_module("uiautomation")

        notes: list[str] = []
        if not (mss_ok or dxcam_ok):
            notes.append("Native OS mss/dxcam packages not installed on this host; use browser Display Capture or upload a local screenshot.")
        if not (tess_bin and pytess_ok and pil_ok):
            notes.append("Tesseract OCR binary/bindings unavailable; local analysis uses active UIA tree, PNG text metadata, and operator-supplied/browser OCR text.")
        notes.append("Cloud vision calls remain locked until explicit per-request user consent and DLP secret redaction pass.")

        return {
            "drivers": {
                "mssInstalled": mss_ok,
                "dxcamInstalled": dxcam_ok,
                "pillowInstalled": pil_ok,
                "tesseractBinaryInstalled": tess_bin,
                "pytesseractInstalled": pytess_ok,
                "uiautomationInstalled": uia_ok,
                "browserDisplayMediaSupported": bool(browser_display_media),
                "cloudVisionModel": "gemini-4-hydrogen",
                "cloudVisionConfigured": bool(cloud_vision_configured),
            },
            "platform": sys.platform,
            "notes": notes,
        }

    def analyze_local(
        self,
        source: str,
        question: str,
        desktop_snapshot: dict[str, Any],
        image_base64: str | None = None,
        mime_type: str = "image/png",
        ocr_hint_text: str | None = None,
        cropped: bool = False,
        masked_regions_count: int = 0,
        emergency_stopped: bool = False,
    ) -> dict[str, Any]:
        if emergency_stopped:
            raise PermissionError("ERR_EMERGENCY_STOP_ACTIVE: Screen capture and analysis are blocked during Emergency Stop.")

        windows = desktop_snapshot.get("windows", [])
        focused_win = next((w for w in windows if w.get("focused")), windows[0] if windows else None)
        active_window = None
        if focused_win:
            active_window = {
                "hwnd": str(focused_win.get("hwnd", "")),
                "title": str(focused_win.get("title", "")),
                "processName": str(focused_win.get("processName", "")),
                "monitorId": str(focused_win.get("monitorId", "")),
                "bounds": {
                    "x": int(focused_win.get("x", 0)),
                    "y": int(focused_win.get("y", 0)),
                    "width": int(focused_win.get("width", 0)),
                    "height": int(focused_win.get("height", 0)),
                },
            }

        uia_elements = desktop_snapshot.get("uiaElements", [])
        image_meta: dict[str, Any] | None = None
        ocr_parts: list[str] = []
        ocr_provider = "uia-active-window"

        if source == "NATIVE_DESKTOP" and not image_base64:
            if not _has_module("mss"):
                raise ValueError(
                    "ERR_VALIDATION_FAILED: Native OS capture requires 'mss' on a desktop session; capture via Browser Display or upload a local PNG/JPEG."
                )
            import mss  # type: ignore

            try:
                with mss.mss() as sct:
                    mon = sct.monitors[1] if len(sct.monitors) > 1 else sct.monitors[0]
                    shot = sct.grab(mon)
                    raw_png = mss.tools.to_png(shot.rgb, shot.size)
                    image_base64 = base64.b64encode(raw_png).decode("ascii")
            except Exception as exc:
                raise ValueError(f"ERR_VALIDATION_FAILED: Native OS screen capture failed ({exc}).") from exc

        if image_base64:
            raw_bytes, parsed_meta, embedded_text = inspect_image_bytes(image_base64, mime_type)
            image_meta = {
                **parsed_meta,
                "cropped": bool(cropped),
                "maskedRegionsCount": int(masked_regions_count),
            }
            tess_text, tess_name = _try_local_tesseract_ocr(raw_bytes)
            if tess_text and tess_name:
                ocr_parts.append(tess_text)
                ocr_provider = tess_name
            if embedded_text:
                ocr_parts.append(embedded_text)
                if ocr_provider == "uia-active-window":
                    ocr_provider = "png-metadata-and-uia"

        if ocr_hint_text and ocr_hint_text.strip():
            ocr_parts.append(ocr_hint_text.strip())
            if ocr_provider == "uia-active-window":
                ocr_provider = "operator-ocr-and-uia"

        combined_raw_ocr = "\n".join(part for part in ocr_parts if part).strip()
        ocr_scan = redact_secrets(combined_raw_ocr)
        question_scan = redact_secrets(question.strip())

        injection_detected, injection_reason = detect_prompt_injection(
            prompt=question_scan.sanitized,
            untrusted_context=ocr_scan.sanitized,
        )
        _ = wrap_untrusted_data(ocr_scan.sanitized)

        structured = extract_chart_or_table(ocr_scan.sanitized)

        # Build honest, grounded local Q&A response
        q_lower = question_scan.sanitized.lower()
        answer_lines: list[str] = []
        if active_window:
            answer_lines.append(
                f"Focused window: '{active_window['title']}' ({active_window['processName']}) on {active_window['monitorId']} "
                f"[{active_window['bounds']['width']}x{active_window['bounds']['height']}]."
            )
        if image_meta:
            privacy_note = (
                f", cropped={image_meta['cropped']}, maskedRegions={image_meta['maskedRegionsCount']}"
            )
            answer_lines.append(
                f"Captured frame: {image_meta['width']}x{image_meta['height']} {image_meta['mimeType']} "
                f"({image_meta['byteLength']} bytes{privacy_note})."
            )
        if uia_elements:
            ui_names = ", ".join(str(el.get("name", "")) for el in uia_elements[:5])
            answer_lines.append(f"Detected {len(uia_elements)} UI Automation elements ({ui_names}).")

        if structured["detectedType"] in ("CHART", "TABLE"):
            answer_lines.append(structured["summary"])
        elif any(tok in q_lower for tok in ("chart", "graph", "table", "metric", "trend")):
            if ocr_scan.sanitized:
                answer_lines.append(structured["summary"])
            else:
                answer_lines.append(
                    "No chart/table OCR text was provided or detected locally; paste OCR values, upload a chart PNG/JPEG, or grant Cloud Vision consent."
                )

        if ocr_scan.sanitized and structured["detectedType"] not in ("CHART", "TABLE"):
            preview_lines = ocr_scan.sanitized.splitlines()[:3]
            answer_lines.append(f"Extracted screen text snippet: {' / '.join(preview_lines)[:260]}")

        if ocr_scan.redacted_count + question_scan.redacted_count > 0:
            answer_lines.append(
                f"DLP redacted {ocr_scan.redacted_count + question_scan.redacted_count} sensitive credential pattern(s)."
            )
        if injection_detected:
            answer_lines.append(f"Security notice: {injection_reason}")

        return {
            "activeWindow": active_window,
            "uiaElements": uia_elements,
            "imageMetadata": image_meta,
            "ocrText": ocr_scan.sanitized,
            "ocrProvider": ocr_provider,
            "dlpRedactedCount": ocr_scan.redacted_count + question_scan.redacted_count,
            "promptInjectionDetected": injection_detected,
            "promptInjectionReason": injection_reason,
            "structuredData": structured,
            "answer": " ".join(answer_lines).strip(),
        }
