# JARVIS Voice Engine Architecture (`VOICE_ENGINE.md`)

**Status:** Implemented across `src/voice/voiceController.ts`, `services/agent-core/jarvis_core/voice/manager.py`, `server/hostEngine.ts`, and `server/commandRouter.ts`.

---

## 1. End-to-End Voice Pipeline

1. **Audio Input Capture & Device Selection (`LocalVoicePipeline`):**
   - Selects configured microphone (`inputDeviceId` / `globalControls.activeMicrophone`) or Windows/system default.
   - Applies browser WebRTC constraints (`noiseSuppression`, `echoCancellation`, `autoGainControl`) plus an 85 Hz Web Audio high-pass filter.
   - Maintains a 16 kHz PCM ring buffer with ~480 ms pre-roll so wake words and commands are never clipped on attack.
2. **Local VAD & Acoustic Voiceprint Verification:**
   - Computes real-time RMS audio energy against `voiceConfig.vadThreshold` (tightened 2.4x while TTS is speaking to prevent speaker loopback).
   - Supports local acoustic speaker enrollment (`enrollSpeakerVoice` in `src/voice/voiceController.ts`): captures pitch (autocorrelation), spectral centroid, and frequency band energy profile, enforcing similarity verification when `requireSpeakerMatch` is enabled.
3. **Speech-to-Text & Language Detection (14 Languages):**
   - Primary browser Web Speech API (`SpeechRecognition`) with automatic seamless failover to server PCM WAV upload (`/api/voice/transcribe`) and local `faster-whisper` when available.
   - Detects English (`en-US`), Hindi (`hi-IN`), Hinglish (`hi-Latn`), Gujarati (`gu-IN`), Marathi, Punjabi, Tamil, Telugu, Bengali, Spanish, French, German, Arabic, and Japanese via Unicode script & lexical cues.
   - Reports verified runtime STT/TTS/wake-word support honestly in Settings (`GET/POST /api/voice/capabilities`).
4. **Canonical Intent & AI Routing:**
   - Recognized commands flow through `HostEngine.processVoiceCommand()` and `routeGlobalCommand()` (`server/commandRouter.ts`), sharing the exact same contextual, permission, and Win32 execution path as gestures and typed commands.
   - Supports Gemini intelligence when consented/configured plus local offline pattern fallback.
5. **TTS Response & Barge-In:**
   - Speaks responses in the detected/selected language via Windows/browser `speechSynthesis` or local audio output.
   - Speaking loudly above the VAD gate immediately cancels active playback (`onBargeIn()` / `interruptSpeech()`).

---

## 2. Background Listening & Bluetooth Headset Recovery

- **Cross-App & Cross-Tab Operation:** AudioWorklet/ScriptProcessor capture runs at the host shell/provider level (`JarvisContext.tsx`), persisting when switching tabs or minimizing to the System Tray (while `globalControls.backgroundOperation` and `globalControls.globalVoiceControl` are enabled).
- **Hot-Swap Auto-Recovery:**
  - `LocalVoicePipeline` binds `audioTrack.onended` and `navigator.mediaDevices` `devicechange`.
  - When a Bluetooth headset (e.g., AirPods, Buds, HFP/Hands-Free) drops or disconnects, it emits `DISCONNECTED` / `DEVICE_LOST` to `POST /api/voice/device-event` (`VoiceLifecycleManager`), falls back to `'System Default Microphone'`, and reports `RECONNECTED` once audio capture resumes.

---

## 3. Audio Security & Independent Switches

- **Untrusted Audio Rejection:** Calls specifying `audioOrigin: 'web_media' | 'tts_loopback' | 'system_audio' | 'speaker_feedback'` are blocked (`403` / `REJECTED`) before command routing so background YouTube/browser audio or TTS output cannot hijack desktop control.
- **Independent Switches:**
  - `globalVoiceControl`: Master switch for voice routing.
  - `wakeWordDetection`: Controls `"Jarvis"` wake spotting (`WAKE_WORD` mode). Disabling wake-word still permits `pushToTalk`.
  - `pushToTalk`: Allows manual/hotkey Push-to-Talk independently of wake-word spotting.
  - `activeMicrophone`: Selects route or `'None'` to mute microphone capture while keeping gesture control active.
- **Offline Emergency Stop:** Saying `"emergency stop"` or `"stop listening"` halts hardware and input injection immediately, even offline or when voice switches are constrained.
