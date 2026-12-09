"""Voice lifecycle manager with Emergency Stop gating and capability tracking."""

from __future__ import annotations

from typing import Any

from .detector import detect_language_and_wake_word
from .providers import build_capability_matrix


class VoiceLifecycleManager:
    def __init__(self) -> None:
        self.mic_active = False
        self.mode = "OFF"
        self.device_label: str | None = None
        self.last_detected_language: str | None = None
        self.last_transcript: str | None = None

    def start_mic(self, mode: str, device_label: str, emergency_stopped: bool) -> dict[str, Any]:
        if emergency_stopped:
            raise PermissionError("ERR_EMERGENCY_STOP_ACTIVE: Microphone disabled while Emergency Stop is active.")
        self.mic_active = True
        self.mode = mode if mode in ("WAKE_WORD", "PUSH_TO_TALK") else "PUSH_TO_TALK"
        self.device_label = device_label or "System Default Microphone"
        return self.status()

    def stop_mic(self) -> dict[str, Any]:
        self.mic_active = False
        self.mode = "OFF"
        self.device_label = None
        return self.status()

    def status(self) -> dict[str, Any]:
        return {
            "micActive": self.mic_active,
            "mode": self.mode,
            "deviceLabel": self.device_label,
            "lastDetectedLanguage": self.last_detected_language,
            "lastTranscript": self.last_transcript,
        }

    def capabilities(
        self,
        browser_stt_available: bool = False,
        browser_voices: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        return build_capability_matrix(
            browser_stt_available=browser_stt_available,
            browser_voices=browser_voices,
        )

    def detect(
        self,
        text: str,
        wake_phrase: str = "jarvis",
        default_lang: str = "en-US",
    ) -> dict[str, Any]:
        res = detect_language_and_wake_word(
            text=text,
            wake_phrase=wake_phrase,
            default_lang=default_lang,
        )
        self.last_detected_language = res["language"]
        self.last_transcript = res["commandText"] or text
        return res
