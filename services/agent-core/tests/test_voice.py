import unittest

from jarvis_core.voice.detector import detect_language_and_wake_word
from jarvis_core.voice.manager import VoiceLifecycleManager
from jarvis_core.voice.providers import (
    LANGUAGE_REGISTRY,
    LanguagePack,
    build_capability_matrix,
    register_language_pack,
)


class VoiceEngineTests(unittest.TestCase):
    def test_detects_all_14_target_languages_and_wake_word(self) -> None:
        samples = [
            ("Hey Jarvis open Visual Studio Code", "en-US", True, "open Visual Studio Code"),
            ("Jarvis कृपया विंडो बंद करो", "hi-IN", True, "कृपया विंडो बंद करो"),
            ("Jarvis bhai terminal kholo", "hi-Latn", True, "bhai terminal kholo"),
            ("જાર્વિસ ફાઇલ ખોલો", "gu-IN", False, "જાર્વિસ ફાઇલ ખોલો"),
            ("माझे विंडो बंद करा", "mr-IN", False, "माझे विंडो बंद करा"),
            ("ਕਿਰਪਾ ਕਰਕੇ ਵਿੰਡੋ ਖੋਲ੍ਹੋ", "pa-IN", False, "ਕਿਰਪਾ ਕਰਕੇ ਵਿੰਡੋ ਖੋਲ੍ਹੋ"),
            ("தயவுசெய்து சாளரத்தைத் திறக்கவும்", "ta-IN", False, "தயவுசெய்து சாளரத்தைத் திறக்கவும்"),
            ("దయచేసి విండోను తెరవండి", "te-IN", False, "దయచేసి విండోను తెరవండి"),
            ("অনুগ্রহ করে উইন্ডো খুলুন", "bn-IN", False, "অনুগ্রহ করে উইন্ডো খুলুন"),
            ("Hola Jarvis por favor abrir ventana", "es-ES", False, "Hola Jarvis por favor abrir ventana"),
            ("Bonjour merci pour la fenêtre", "fr-FR", False, "Bonjour merci pour la fenêtre"),
            ("Hallo danke für das Fenster", "de-DE", False, "Hallo danke für das Fenster"),
            ("مرحبا افتح النافذة", "ar-SA", False, "مرحبا افتح النافذة"),
            ("ウィンドウを開いてください", "ja-JP", False, "ウィンドウを開いてください"),
        ]
        for text, expected_lang, expected_wake, expected_cmd in samples:
            res = detect_language_and_wake_word(text, wake_phrase="jarvis")
            self.assertEqual(res["language"], expected_lang, f"Failed for sample: {text}")
            self.assertEqual(res["wakeWordDetected"], expected_wake)
            self.assertEqual(res["commandText"], expected_cmd)

    def test_honest_capability_matrix_reports_only_verified_engines(self) -> None:
        matrix_none = build_capability_matrix(browser_stt_available=False, browser_voices=[])
        self.assertEqual(len(matrix_none["languages"]), 14)
        for item in matrix_none["languages"]:
            if not matrix_none["engines"]["fasterWhisperInstalled"]:
                self.assertFalse(item["sttSupported"])
            if not matrix_none["engines"]["piperInstalled"] and not matrix_none["engines"]["sapi5Available"]:
                self.assertFalse(item["ttsSupported"])

        matrix_partial = build_capability_matrix(
            browser_stt_available=True,
            browser_voices=[{"name": "Google US English", "lang": "en-US", "localService": False}],
        )
        en_row = next(r for r in matrix_partial["languages"] if r["code"] == "en-US")
        gu_row = next(r for r in matrix_partial["languages"] if r["code"] == "gu-IN")
        self.assertTrue(en_row["sttSupported"])
        self.assertTrue(en_row["ttsSupported"])
        self.assertFalse(gu_row["ttsSupported"])

    def test_mic_lifecycle_respects_emergency_stop_and_extensible_registry(self) -> None:
        mgr = VoiceLifecycleManager()
        with self.assertRaises(PermissionError):
            mgr.start_mic("WAKE_WORD", "Headset Mic", emergency_stopped=True)

        started = mgr.start_mic("PUSH_TO_TALK", "USB Headset", emergency_stopped=False)
        self.assertTrue(started["micActive"])
        self.assertEqual(started["mode"], "PUSH_TO_TALK")
        stopped = mgr.stop_mic()
        self.assertFalse(stopped["micActive"])

        # Extensible provider registration without core rewrite
        ko = LanguagePack("ko-KR", "Korean", "한국어", "Hangul", ("ko",), "ko")
        try:
            register_language_pack(ko)
            self.assertIn("ko-KR", LANGUAGE_REGISTRY)
        finally:
            LANGUAGE_REGISTRY.pop("ko-KR", None)


if __name__ == "__main__":
    unittest.main()
