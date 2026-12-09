import { VoiceConfig, VoiceProbePayload } from '../../packages/shared-contracts/src/index';

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string; confidence: number };
  }>;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export interface AudioDeviceOption {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
}

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function probeBrowserVoiceCapabilities(): VoiceProbePayload {
  const browserSttAvailable = getSpeechRecognitionCtor() !== null;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return { browserSttAvailable, browserVoices: [] };
  }
  const voices = window.speechSynthesis.getVoices().map((v) => ({
    name: v.name,
    lang: v.lang,
    localService: v.localService,
  }));
  return { browserSttAvailable, browserVoices: voices };
}

export async function listAudioDevices(): Promise<AudioDeviceOption[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const list = await navigator.mediaDevices.enumerateDevices();
    return list
      .filter(
        (d): d is MediaDeviceInfo & { kind: 'audioinput' | 'audiooutput' } =>
          (d.kind === 'audioinput' || d.kind === 'audiooutput') && Boolean(d.deviceId)
      )
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label:
          d.label ||
          (d.kind === 'audioinput' ? `Microphone ${idx + 1}` : `Speaker / Headset ${idx + 1}`),
        kind: d.kind,
      }));
  } catch {
    return [];
  }
}

function downsampleTo16kInt16(input: Float32Array, sourceRate: number): Int16Array {
  const targetRate = 16000;
  if (sourceRate <= targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i] ?? 0));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = sourceRate / targetRate;
  const newLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < newLength) {
    const nextOffsetBuffer = Math.min(input.length, Math.round((offsetResult + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
      accum += input[i] ?? 0;
      count += 1;
    }
    const sample = count > 0 ? Math.max(-1, Math.min(1, accum / count)) : 0;
    out[offsetResult] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

function encodeWavBase64(chunks: Int16Array[], sampleRate = 16000): string {
  let totalSamples = 0;
  for (const c of chunks) {
    totalSamples += c.length;
  }
  const dataBytes = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (const c of chunks) {
    for (let i = 0; i < c.length; i++) {
      view.setInt16(offset, c[i] ?? 0, true);
      offset += 2;
    }
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export class LocalVoicePipeline {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private rafId: number | null = null;
  private recognition: SpeechRecognitionInstance | null = null;
  private restartTimer: number | null = null;
  private active = false;
  private browserSttDisabled = false;
  private lastBrowserTranscriptAt = 0;
  private replyAudio: HTMLAudioElement | null = null;
  private replyAudioPlaying = false;

  public async start(
    config: VoiceConfig,
    _mode: 'WAKE_WORD' | 'PUSH_TO_TALK',
    callbacks: {
      onTelemetry: (rms: number, speechDetected: boolean) => void;
      onTranscript: (text: string, isFinal: boolean) => void;
      onAudioUtterance?: (wavBase64: string, mimeType: 'audio/wav') => void;
      onBargeIn: () => void;
      onError: (message: string) => void;
      onStatusNotice?: (notice: string | null) => void;
    }
  ): Promise<string> {
    this.stop();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Browser audio capture API is unavailable in this environment.');
    }

    const hasRealInputId =
      Boolean(config.inputDeviceId) &&
      config.inputDeviceId !== 'default' &&
      !config.inputDeviceId.startsWith('audioinput-');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: hasRealInputId ? { exact: config.inputDeviceId } : undefined,
          noiseSuppression: config.noiseSuppression,
          echoCancellation: config.echoCancellation,
          autoGainControl: config.autoGainControl,
        },
        video: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const name = err instanceof Error ? err.name : '';
      if (name === 'OverconstrainedError' || (hasRealInputId && name === 'NotFoundError')) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } catch (fallbackErr) {
          const fbMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
          const fbName = fallbackErr instanceof Error ? fallbackErr.name : '';
          if (fbName === 'NotAllowedError' || /permission denied|not allowed/i.test(fbMsg)) {
            throw new Error(
              'Microphone permission was denied by the browser or preview frame. Allow microphone access in browser site settings, or use the text command tester.'
            );
          }
          throw new Error(fbMsg || 'Unable to access microphone.');
        }
      } else if (name === 'NotAllowedError' || /permission denied|not allowed/i.test(msg)) {
        throw new Error(
          'Microphone permission was denied by the browser or preview frame. Allow microphone access in browser site settings, or use the text command tester.'
        );
      } else if (name === 'NotFoundError') {
        throw new Error('No microphone hardware detected on this device.');
      } else {
        throw new Error(msg || 'Unable to access microphone.');
      }
    }

    this.stream = stream;
    this.active = true;
    this.browserSttDisabled = false;
    this.lastBrowserTranscriptAt = 0;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => undefined);
    }
    const source = ctx.createMediaStreamSource(stream);
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = config.noiseSuppression ? 85 : 20;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;

    // PCM VAD utterance capture node (kept muted via zero gain so audio never echoes to speakers)
    const processor = ctx.createScriptProcessor(2048, 1, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;

    source.connect(highpass);
    highpass.connect(analyser);
    highpass.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);

    this.audioCtx = ctx;
    this.analyser = analyser;
    this.processor = processor;
    this.silentGain = silentGain;

    // 16kHz PCM ring buffer (~480ms pre-roll) + utterance accumulator
    const preRollChunks: Int16Array[] = [];
    const maxPreRollSamples = 16000 * 0.5;
    let preRollSamples = 0;
    let capturingUtterance = false;
    let utteranceChunks: Int16Array[] = [];
    let utteranceSamples = 0;
    let utteranceStartAt = 0;
    let lastSpeechAt = 0;

    const flushUtterance = (nowMs: number) => {
      capturingUtterance = false;
      const chunks = utteranceChunks;
      const sampleCount = utteranceSamples;
      utteranceChunks = [];
      utteranceSamples = 0;
      const durationMs = nowMs - utteranceStartAt;
      // Only send segments >= 380ms and >= 4500 samples that weren't just handled by Web SpeechRecognition
      if (durationMs < 380 || sampleCount < 4500) {
        return;
      }
      const webRecHandled = !this.browserSttDisabled && nowMs - this.lastBrowserTranscriptAt < 1800;
      if (!webRecHandled && callbacks.onAudioUtterance) {
        const wavBase64 = encodeWavBase64(chunks, 16000);
        callbacks.onAudioUtterance(wavBase64, 'audio/wav');
      }
    };

    processor.onaudioprocess = (ev) => {
      if (!this.active) return;
      const floatSamples = ev.inputBuffer.getChannelData(0);
      let sum = 0;
      for (let i = 0; i < floatSamples.length; i++) {
        const s = floatSamples[i] ?? 0;
        sum += s * s;
      }
      const rms = Math.sqrt(sum / floatSamples.length);
      const nowMs = performance.now();

      // Avoid recording our own TTS output unless genuine loud barge-in occurs
      const speakingNow = this.isSpeaking();
      const gate = speakingNow ? Math.max(config.vadThreshold * 2.4, 0.045) : config.vadThreshold;
      const isSpeech = rms >= gate;

      const pcm16 = downsampleTo16kInt16(floatSamples, ctx.sampleRate);

      if (!capturingUtterance) {
        preRollChunks.push(pcm16);
        preRollSamples += pcm16.length;
        while (preRollSamples > maxPreRollSamples && preRollChunks.length > 1) {
          const removed = preRollChunks.shift();
          preRollSamples -= removed?.length ?? 0;
        }
        if (isSpeech) {
          capturingUtterance = true;
          utteranceChunks = [...preRollChunks];
          utteranceSamples = preRollSamples;
          utteranceStartAt = nowMs;
          lastSpeechAt = nowMs;
        }
      } else {
        utteranceChunks.push(pcm16);
        utteranceSamples += pcm16.length;
        if (isSpeech) {
          lastSpeechAt = nowMs;
        }
        const silenceMs = nowMs - lastSpeechAt;
        const totalMs = nowMs - utteranceStartAt;
        if (silenceMs >= 850 || totalMs >= 9000) {
          flushUtterance(nowMs);
        }
      }
    };

    const samples = new Float32Array(analyser.fftSize);
    const tick = () => {
      if (!this.active || !this.analyser) return;
      this.analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i] ?? 0;
        sum += s * s;
      }
      const rms = Math.sqrt(sum / samples.length);
      const speechDetected = rms >= config.vadThreshold;
      if (speechDetected && config.bargeInEnabled && this.isSpeaking()) {
        this.stopSpeaking();
        callbacks.onBargeIn();
      }
      callbacks.onTelemetry(Number(rms.toFixed(4)), speechDetected);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);

    const RecCtor = getSpeechRecognitionCtor();
    if (!RecCtor) {
      this.browserSttDisabled = true;
      callbacks.onStatusNotice?.('Browser SpeechRecognition unavailable — using local VAD audio capture.');
    } else {
      const startRecognition = () => {
        if (!this.active || this.browserSttDisabled) return;
        try {
          const rec = new RecCtor();
          rec.continuous = true;
          rec.interimResults = true;
          rec.lang = config.selectedLanguage === 'hi-Latn' ? 'en-IN' : config.selectedLanguage;
          let lastBufferedInterim = '';
          let sawFinalInSession = false;

          rec.onresult = (ev) => {
            this.lastBrowserTranscriptAt = performance.now();
            let transcript = '';
            let isFinal = false;
            for (let i = ev.resultIndex; i < ev.results.length; i++) {
              const r = ev.results[i];
              if (r?.[0]?.transcript) {
                transcript += r[0].transcript;
                if (r.isFinal) isFinal = true;
              }
            }
            const cleaned = transcript.trim();
            if (cleaned) {
              lastBufferedInterim = cleaned;
              if (isFinal) {
                sawFinalInSession = true;
                lastBufferedInterim = '';
              }
              callbacks.onTranscript(cleaned, isFinal);
            }
          };

          rec.onerror = (ev) => {
            if (ev.error === 'no-speech' || ev.error === 'aborted') {
              return;
            }
            if (ev.error === 'network' || ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
              // Seamlessly fall back to our VAD WAV capture -> server transcription pipeline without alarming error banners
              this.browserSttDisabled = true;
              try {
                rec.stop();
              } catch {
                // ignore
              }
              this.recognition = null;
              callbacks.onStatusNotice?.('Switched automatically to VAD Audio Capture + Server Speech Engine.');
              return;
            }
            callbacks.onError(`Speech notice: ${ev.error}`);
          };

          rec.onend = () => {
            if (!sawFinalInSession && lastBufferedInterim) {
              callbacks.onTranscript(lastBufferedInterim, true);
              lastBufferedInterim = '';
            }
            if (this.active && !this.browserSttDisabled) {
              this.restartTimer = window.setTimeout(() => {
                if (this.active && !this.browserSttDisabled) {
                  startRecognition();
                }
              }, 240);
            }
          };

          rec.start();
          this.recognition = rec;
        } catch {
          this.browserSttDisabled = true;
          callbacks.onStatusNotice?.('Using VAD Audio Capture + Server Speech Engine.');
        }
      };

      startRecognition();
    }

    const trackLabel = stream.getAudioTracks()[0]?.label || config.inputDeviceLabel;
    return trackLabel;
  }

  public stop(): void {
    this.active = false;
    if (this.restartTimer !== null) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore stop errors
      }
      this.recognition = null;
    }
    if (this.processor) {
      try {
        this.processor.disconnect();
      } catch {
        // ignore
      }
      this.processor.onaudioprocess = null;
      this.processor = null;
    }
    if (this.silentGain) {
      try {
        this.silentGain.disconnect();
      } catch {
        // ignore
      }
      this.silentGain = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
    this.analyser = null;
  }

  public isSpeaking(): boolean {
    const synthSpeaking =
      typeof window !== 'undefined' && 'speechSynthesis' in window
        ? window.speechSynthesis.speaking
        : false;
    return synthSpeaking || this.replyAudioPlaying;
  }

  public stopSpeaking(): void {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (this.replyAudio) {
      this.replyAudio.pause();
      this.replyAudio.src = '';
      this.replyAudio = null;
    }
    this.replyAudioPlaying = false;
  }

  public speak(
    text: string,
    config: VoiceConfig,
    langOverride?: string,
    onStateChange?: (speaking: boolean) => void,
    audioFallback?: { audioBase64?: string | null; audioMimeType?: string | null }
  ): boolean {
    this.stopSpeaking();

    if (audioFallback?.audioBase64) {
      try {
        const mime = audioFallback.audioMimeType || 'audio/wav';
        const audio = new Audio(`data:${mime};base64,${audioFallback.audioBase64}`);
        audio.playbackRate = config.speakingSpeed;
        this.replyAudio = audio;
        this.replyAudioPlaying = true;
        onStateChange?.(true);
        audio.onended = () => {
          this.replyAudioPlaying = false;
          this.replyAudio = null;
          onStateChange?.(false);
        };
        audio.onerror = () => {
          this.replyAudioPlaying = false;
          this.replyAudio = null;
          onStateChange?.(false);
        };
        void audio.play().catch(() => {
          this.replyAudioPlaying = false;
          onStateChange?.(false);
        });
        return true;
      } catch {
        this.replyAudioPlaying = false;
      }
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return false;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    const targetLang =
      (langOverride || config.selectedLanguage) === 'hi-Latn'
        ? 'en-IN'
        : langOverride || config.selectedLanguage;
    utterance.lang = targetLang;
    utterance.rate = config.speakingSpeed;

    const voices = window.speechSynthesis.getVoices();
    const prefix = targetLang.split('-')[0]?.toLowerCase() ?? 'en';
    const selected =
      (config.preferredVoiceName
        ? voices.find((v) => v.name === config.preferredVoiceName)
        : undefined) ??
      voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(prefix));

    if (selected) {
      utterance.voice = selected;
    }

    utterance.onstart = () => onStateChange?.(true);
    utterance.onend = () => onStateChange?.(false);
    utterance.onerror = () => onStateChange?.(false);

    window.speechSynthesis.speak(utterance);
    onStateChange?.(true);
    return true;
  }
}
