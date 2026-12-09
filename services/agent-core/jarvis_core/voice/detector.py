"""Deterministic multilingual language detection and wake-word spotting."""

from __future__ import annotations

import re
from typing import Any

from .providers import LANGUAGE_REGISTRY

_HINGLISH_TOKENS = {
    "bhai",
    "kya",
    "karo",
    "kholo",
    "batao",
    "mera",
    "meri",
    "mere",
    "yaar",
    "namaste",
    "aaj",
    "kal",
    "kaise",
    "chalu",
    "band",
    "samjhao",
    "likho",
    "sunao",
    "theek",
    "acha",
    "accha",
    "haan",
    "nahi",
    "krdo",
    "karde",
    "dikhao",
}

_MARATHI_TOKENS = {"आहे", "माझे", "तुम्ही", "मराठी", "काय", "करा", "नाही", "होय", "सांगा"}
_SPANISH_TOKENS = {"hola", "gracias", "favor", "ventana", "abrir", "español", "cómo", "qué", "cerrar"}
_FRENCH_TOKENS = {"bonjour", "merci", "fenêtre", "ouvrir", "français", "comment", "fermer", "salut"}
_GERMAN_TOKENS = {"hallo", "danke", "bitte", "fenster", "öffnen", "deutsch", "schließen", "guten"}


def _count_range(text: str, start: int, end: int) -> int:
    return sum(1 for ch in text if start <= ord(ch) <= end)


def detect_language_and_wake_word(
    text: str,
    wake_phrase: str = "jarvis",
    default_lang: str = "en-US",
) -> dict[str, Any]:
    clean = text.strip()
    phrase = (wake_phrase or "jarvis").strip().lower()
    phrase_pattern = r"(?:jarvis|jarvish)" if phrase == "jarvis" else re.escape(phrase)
    wake_regex = re.compile(
        rf"^(?:(?:hey|ok|okay|hi|hello|namaste)[\s,]+)?{phrase_pattern}[\s,:\-]*",
        re.IGNORECASE,
    )
    wake_match = wake_regex.match(clean)
    wake_detected = wake_match is not None
    command_text = wake_regex.sub("", clean, count=1).strip() if wake_match else clean
    sample = command_text or clean

    lang = default_lang if default_lang in LANGUAGE_REGISTRY else "en-US"
    confidence = 0.72

    guj = _count_range(sample, 0x0A80, 0x0AFF)
    pan = _count_range(sample, 0x0A00, 0x0A7F)
    tam = _count_range(sample, 0x0B80, 0x0BFF)
    tel = _count_range(sample, 0x0C00, 0x0C7F)
    ben = _count_range(sample, 0x0980, 0x09FF)
    ara = _count_range(sample, 0x0600, 0x06FF)
    dev = _count_range(sample, 0x0900, 0x097F)
    jp_kana = _count_range(sample, 0x3040, 0x30FF)
    cjk = _count_range(sample, 0x4E00, 0x9FFF)

    script_counts = [
        ("gu-IN", guj),
        ("pa-IN", pan),
        ("ta-IN", tam),
        ("te-IN", tel),
        ("bn-IN", ben),
        ("ar-SA", ara),
        ("ja-JP", jp_kana + cjk),
    ]
    best_script_lang, best_script_count = max(script_counts, key=lambda x: x[1])

    if best_script_count >= 2 or (best_script_count == 1 and len(sample) <= 6):
        lang = best_script_lang
        confidence = 0.96
    elif dev >= 2 or (dev == 1 and len(sample) <= 6):
        words = set(sample.split())
        if words & _MARATHI_TOKENS:
            lang = "mr-IN"
            confidence = 0.93
        else:
            lang = "hi-IN"
            confidence = 0.94
    else:
        tokens = set(re.findall(r"[\w'àâçéèêëîïôûùüÿñäöß]+", sample.lower()))
        if tokens & _HINGLISH_TOKENS:
            lang = "hi-Latn"
            confidence = 0.89
        elif (tokens & _SPANISH_TOKENS) or any(ch in sample for ch in "¿¡ñ"):
            lang = "es-ES"
            confidence = 0.88
        elif (tokens & _FRENCH_TOKENS) or any(ch in sample for ch in "œçéèêà"):
            lang = "fr-FR"
            confidence = 0.88
        elif (tokens & _GERMAN_TOKENS) or any(ch in sample for ch in "ßäöü"):
            lang = "de-DE"
            confidence = 0.88
        elif sample:
            lang = "en-US"
            confidence = 0.85

    pack = LANGUAGE_REGISTRY[lang]
    return {
        "language": pack.code,
        "languageName": pack.name,
        "script": pack.script,
        "confidence": round(confidence, 2),
        "wakeWordDetected": wake_detected,
        "commandText": command_text,
    }
