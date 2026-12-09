"""Extensible STT/TTS language provider registry and honest engine probing."""

from __future__ import annotations

import importlib.util
import shutil
import sys
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any


class SttProvider(ABC):
    @property
    @abstractmethod
    def provider_id(self) -> str: ...

    @abstractmethod
    def supports_language(self, lang_code: str) -> bool: ...


class TtsProvider(ABC):
    @property
    @abstractmethod
    def provider_id(self) -> str: ...

    @abstractmethod
    def supports_language(self, lang_code: str) -> bool: ...


@dataclass(frozen=True)
class LanguagePack:
    code: str
    name: str
    native_name: str
    script: str
    bcp47_prefixes: tuple[str, ...]
    whisper_code: str


LANGUAGE_REGISTRY: dict[str, LanguagePack] = {}


def register_language_pack(pack: LanguagePack) -> None:
    """Register a language pack without modifying core recognition or UI logic."""
    LANGUAGE_REGISTRY[pack.code] = pack


for _pack in (
    LanguagePack("en-US", "English", "English", "Latin", ("en",), "en"),
    LanguagePack("hi-IN", "Hindi", "हिन्दी", "Devanagari", ("hi",), "hi"),
    LanguagePack("hi-Latn", "Hinglish", "Hinglish (Roman Hindi + EN)", "Latin/Romanized", ("en-in", "hi", "en"), "hi"),
    LanguagePack("gu-IN", "Gujarati", "ગુજરાતી", "Gujarati", ("gu",), "gu"),
    LanguagePack("mr-IN", "Marathi", "मराठी", "Devanagari", ("mr",), "mr"),
    LanguagePack("pa-IN", "Punjabi", "ਪੰਜਾਬੀ", "Gurmukhi", ("pa",), "pa"),
    LanguagePack("ta-IN", "Tamil", "தமிழ்", "Tamil", ("ta",), "ta"),
    LanguagePack("te-IN", "Telugu", "తెలుగు", "Telugu", ("te",), "te"),
    LanguagePack("bn-IN", "Bengali", "বাংলা", "Bengali", ("bn",), "bn"),
    LanguagePack("es-ES", "Spanish", "Español", "Latin", ("es",), "es"),
    LanguagePack("fr-FR", "French", "Français", "Latin", ("fr",), "fr"),
    LanguagePack("de-DE", "German", "Deutsch", "Latin", ("de",), "de"),
    LanguagePack("ar-SA", "Arabic", "العربية", "Arabic", ("ar",), "ar"),
    LanguagePack("ja-JP", "Japanese", "日本語", "Japanese", ("ja",), "ja"),
):
    register_language_pack(_pack)


def probe_local_engines() -> dict[str, bool]:
    """Inspect actually installed local speech engines without inventing support."""
    faster_whisper = importlib.util.find_spec("faster_whisper") is not None
    piper = shutil.which("piper") is not None or importlib.util.find_spec("piper") is not None
    sapi5 = False
    if sys.platform == "win32":
        sapi5 = (
            importlib.util.find_spec("win32com") is not None
            or importlib.util.find_spec("pyttsx3") is not None
        )
    return {
        "fasterWhisperInstalled": faster_whisper,
        "piperInstalled": piper,
        "sapi5Available": sapi5,
    }


def build_capability_matrix(
    browser_stt_available: bool = False,
    browser_voices: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Build an honest capability matrix combining local Python engines and browser speech probes."""
    local = probe_local_engines()
    voices = browser_voices or []
    voice_langs = [str(v.get("lang", "")).lower() for v in voices if isinstance(v, dict)]

    items: list[dict[str, Any]] = []
    for pack in LANGUAGE_REGISTRY.values():
        if local["fasterWhisperInstalled"]:
            stt_supported = True
            stt_provider = "faster-whisper (local)"
        elif browser_stt_available:
            stt_supported = True
            stt_provider = "web-speech-api"
        else:
            stt_supported = False
            stt_provider = "unavailable (install faster-whisper or use Chrome/Edge Web Speech)"

        matching_voices = [
            v
            for v in voice_langs
            if any(v == prefix or v.startswith(f"{prefix}-") for prefix in pack.bcp47_prefixes)
        ]
        if local["piperInstalled"]:
            tts_supported = True
            tts_provider = "piper (local)"
        elif local["sapi5Available"]:
            tts_supported = True
            tts_provider = "windows-sapi5"
        elif matching_voices:
            tts_supported = True
            tts_provider = f"web-speech-synthesis ({len(matching_voices)} voice)"
        else:
            tts_supported = False
            tts_provider = "unavailable (no voice pack detected)"

        notes = (
            "Ready for local STT & TTS."
            if stt_supported and tts_supported
            else (
                "STT ready; install OS/Piper voice pack for spoken TTS."
                if stt_supported
                else "Requires faster-whisper model or Chromium Web Speech host."
            )
        )

        items.append(
            {
                "code": pack.code,
                "name": pack.name,
                "nativeName": pack.native_name,
                "script": pack.script,
                "sttSupported": stt_supported,
                "sttProvider": stt_provider,
                "ttsSupported": tts_supported,
                "ttsProvider": tts_provider,
                "wakeWordSupported": True,
                "notes": notes,
            }
        )

    return {
        "engines": {
            **local,
            "browserSttAvailable": bool(browser_stt_available),
            "browserVoiceCount": len(voices),
        },
        "languages": items,
    }
