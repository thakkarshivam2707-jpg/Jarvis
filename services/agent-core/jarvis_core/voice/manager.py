"""Persistent Global Voice Lifecycle Manager with Bluetooth recovery & audio-origin gating."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from .detector import detect_language_and_wake_word
from .providers import build_capability_matrix

_UNTRUSTED_ORIGINS = {"web_media", "tts_loopback", "system_audio", "speaker_feedback"}


class VoiceLifecycleManager:
    def __init__(self) -> None:
        self.mic_active = False
        self.mode = "OFF"
        self.device_id: str = "default"
        self.device_label: str | None = None
        self.last_detected_language: str | None = None
        self.last_transcript: str | None = None

        # Global background voice & Bluetooth recovery telemetry
        self.global_voice_control: bool = True
        self.wake_word_enabled: bool = True
        self.push_to_talk_enabled: bool = True
        self.bluetooth_device_active: bool = False
        self.reconnect_count: int = 0
        self.recovery_status: str = "IDLE"
        self.last_disconnect_reason: str | None = None
        self.last_recovered_at: str | None = None
        self.blocked_media_audio_count: int = 0

    def start_mic(
        self,
        mode: str,
        device_label: str,
        emergency_stopped: bool,
        device_id: str = "default",
        is_bluetooth: bool = False,
    ) -> dict[str, Any]:
        if emergency_stopped:
            raise PermissionError("ERR_EMERGENCY_STOP_ACTIVE: Microphone disabled while Emergency Stop is active.")
        self.mic_active = True
        self.mode = mode if mode in ("WAKE_WORD", "PUSH_TO_TALK") else "PUSH_TO_TALK"
        self.device_id = device_id or "default"
        self.device_label = device_label or "System Default Microphone"
        self.bluetooth_device_active = bool(is_bluetooth) or ("bluetooth" in self.device_label.lower())
        self.recovery_status = "READY"
        return self.status()

    def stop_mic(self) -> dict[str, Any]:
        self.mic_active = False
        self.mode = "OFF"
        self.device_label = None
        self.bluetooth_device_active = False
        self.recovery_status = "IDLE"
        return self.status()

    def validate_audio_origin(self, audio_origin: str | None) -> None:
        origin = (audio_origin or "microphone").strip().lower()
        if origin in _UNTRUSTED_ORIGINS:
            self.blocked_media_audio_count += 1
            raise PermissionError(
                f"ERR_UNTRUSTED_AUDIO_ORIGIN: Rejected audio from '{origin}'. Only verified user microphone/PTT input is authorized."
            )

    def handle_device_event(
        self,
        *,
        event_type: str,
        device_id: str = "default",
        device_label: str = "System Default Microphone",
        is_bluetooth: bool = False,
        fallback_device_id: str = "default",
        fallback_device_label: str = "System Default Microphone",
        emergency_stopped: bool = False,
    ) -> dict[str, Any]:
        kind = event_type.strip().upper()
        if kind in ("DISCONNECTED", "DEVICE_LOST"):
            self.last_disconnect_reason = f"Audio input lost ({device_label or device_id})"
            if emergency_stopped:
                self.mic_active = False
                self.recovery_status = "BLOCKED_EMERGENCY_STOP"
                return self.status()
            # Graceful hot-swap auto-recovery onto default/fallback microphone without crashing
            self.reconnect_count += 1
            self.device_id = fallback_device_id or "default"
            self.device_label = fallback_device_label or "System Default Microphone"
            self.bluetooth_device_active = "bluetooth" in self.device_label.lower()
            self.mic_active = True
            self.recovery_status = "FALLBACK_ACTIVE"
            self.last_recovered_at = datetime.now(timezone.utc).isoformat()
            return self.status()

        if kind in ("RECONNECTED", "SWITCHED", "BLUETOOTH_READY"):
            if emergency_stopped:
                self.mic_active = False
                self.recovery_status = "BLOCKED_EMERGENCY_STOP"
                return self.status()
            self.device_id = device_id or "default"
            self.device_label = device_label or "System Default Microphone"
            self.bluetooth_device_active = bool(is_bluetooth) or ("bluetooth" in self.device_label.lower())
            self.mic_active = True
            self.reconnect_count += 1
            self.recovery_status = "READY"
            self.last_recovered_at = datetime.now(timezone.utc).isoformat()
            return self.status()

        raise ValueError(f"Unsupported voice device event '{event_type}'")

    def status(self) -> dict[str, Any]:
        return {
            "micActive": self.mic_active,
            "mode": self.mode,
            "deviceId": self.device_id,
            "deviceLabel": self.device_label,
            "bluetoothDeviceActive": self.bluetooth_device_active,
            "globalVoiceControl": self.global_voice_control,
            "wakeWordEnabled": self.wake_word_enabled,
            "pushToTalkEnabled": self.push_to_talk_enabled,
            "reconnectCount": self.reconnect_count,
            "recoveryStatus": self.recovery_status,
            "lastDisconnectReason": self.last_disconnect_reason,
            "lastRecoveredAt": self.last_recovered_at,
            "blockedMediaAudioCount": self.blocked_media_audio_count,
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
        audio_origin: str = "microphone",
    ) -> dict[str, Any]:
        self.validate_audio_origin(audio_origin)
        res = detect_language_and_wake_word(
            text=text,
            wake_phrase=wake_phrase,
            default_lang=default_lang,
        )
        self.last_detected_language = res["language"]
        self.last_transcript = res["commandText"] or text
        return res
