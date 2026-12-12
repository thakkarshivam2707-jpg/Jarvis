import {
  VoiceConfig,
  VoiceProbePayload,
  VoiceSpeakerProfile,
} from '../../packages/shared-contracts/src/index';

export interface LiveAcousticFrame {
  pitchHz: number;
  spectralCentroidHz: number;
  bandProfile: number[];
}

function estimatePitchHz(samples: Float32Array, sampleRate: number): number {
  const minLag = Math.max(20, Math.floor(sampleRate / 380));
  const maxLag = Math.min(samples.length - 2, Math.floor(sampleRate / 70));
  let bestLag = -1;
  let bestCorr = 0;

  let energy = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] ?? 0;
    energy += s * s;
  }
  if (energy < 1e-6) return 155;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    for (let i = 0; i < samples.length - lag; i++) {
      corr += (samples[i] ?? 0) * (samples[i + lag] ?? 0);
    }
    const norm = corr / energy;
    if (norm > bestCorr) {
      bestCorr = norm;
      bestLag = lag;
    }
  }
  if (bestLag <= 0 || bestCorr < 0.25) return 155;
  return Math.max(65, Math.min(420, sampleRate / bestLag));
}

function extractAcousticFrame(
  analyser: AnalyserNode,
  timeSamples: Float32Array,
  freqData: Uint8Array<ArrayBuffer>,
  sampleRate: number
): LiveAcousticFrame {
  analyser.getByteFrequencyData(freqData);
  const binHz = sampleRate / (analyser.fftSize || 512);
  let weightedSum = 0;
  let totalMag = 0;
  const maxHz = 4200;
  const bands = new Array<number>(8).fill(0);
  const bandSpan = maxHz / 8;

  for (let i = 1; i < freqData.length; i++) {
    const hz = i * binHz;
    if (hz > maxHz) break;
    const mag = (freqData[i] ?? 0) / 255;
    weightedSum += hz * mag;
    totalMag += mag;
    const bIdx = Math.min(7, Math.floor(hz / bandSpan));
    bands[bIdx] = (bands[bIdx] ?? 0) + mag;
  }

  const bandNorm = Math.sqrt(bands.reduce((acc, v) => acc + v * v, 0)) || 1;
  const bandProfile = bands.map((v) => Number((v / bandNorm).toFixed(4)));
  const centroid = totalMag > 0.01 ? Math.max(150, Math.min(4500, weightedSum / totalMag)) : 650;
  const pitchHz = estimatePitchHz(timeSamples, sampleRate);

  return {
    pitchHz: Number(pitchHz.toFixed(1)),
    spectralCentroidHz: Number(centroid.toFixed(1)),
    bandProfile,
  };
}

export function compareVoiceSignatures(
  live: LiveAcousticFrame,
  enrolled: VoiceSpeakerProfile
): number {
  const len = Math.min(live.bandProfile.length, enrolled.bandProfile.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const a = live.bandProfile[i] ?? 0;
    const b = enrolled.bandProfile[i] ?? 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  const bandCos = normA > 0 && normB > 0 ? dot / (Math.sqrt(normA) * Math.sqrt(normB)) : 0.7;
  const pitchDiff = Math.abs(live.pitchHz - enrolled.pitchHz) / Math.max(120, enrolled.pitchHz);
  const pitchSim = Math.max(0, 1 - pitchDiff * 1.15);
  const centroidDiff =
    Math.abs(live.spectralCentroidHz - enrolled.spectralCentroidHz) / 1800;
  const centroidSim = Math.max(0, 1 - centroidDiff);

  const score = bandCos * 0.55 + pitchSim * 0.3 + centroidSim * 0.15;
  return Number(Math.max(0, Math.min(1, score)).toFixed(3));
}

export function averageAcousticFrames(frames: LiveAcousticFrame[]): LiveAcousticFrame | null {
  if (frames.length === 0) return null;
  const n = frames.length;
  const pitchHz = frames.reduce((s, f) => s + f.pitchHz, 0) / n;
  const centroid = frames.reduce((s, f) => s + f.spectralCentroidHz, 0) / n;
  const bandCount = frames[0]?.bandProfile.length ?? 8;
  const accum = new Array<number>(bandCount).fill(0);
  for (const f of frames) {
    for (let i = 0; i < bandCount; i++) {
      accum[i] = (accum[i] ?? 0) + (f.bandProfile[i] ?? 0);
    }
  }
  const norm = Math.sqrt(accum.reduce((s, v) => s + v * v, 0)) || 1;
  return {
    pitchHz: Number(pitchHz.toFixed(1)),
    spectralCentroidHz: Number(centroid.toFixed(1)),
    bandProfile: accum.map((v) => Number((v / norm).toFixed(4))),
  };
}

export async function enrollSpeakerVoice(options: {
  inputDeviceId?: string;
  samplePhrase: string;
  ownerLabel?: string;
  durationMs?: number;
  vadThreshold?: number;
  onProgress?: (pct: number, rms: number) => void;
}): Promise<VoiceSpeakerProfile> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone hardware API unavailable in this browser.');
  }
  const hasRealInput =
    Boolean(options.inputDeviceId) &&
    options.inputDeviceId !== 'default' &&
    !options.inputDeviceId?.startsWith('audioinput-');

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: hasRealInput ? { exact: options.inputDeviceId } : undefined,
        noiseSuppression: true,
        echoCancellation: true,
        autoGainControl: true,
      },
      video: false,
    });
  } catch {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => undefined);
  }

  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);

  const timeSamples = new Float32Array(analyser.fftSize);
  const freqData = new Uint8Array(analyser.frequencyBinCount);
  const frames: LiveAcousticFrame[] = [];
  const durationMs = options.durationMs ?? 3000;
  const gate = Math.max(0.006, (options.vadThreshold ?? 0.014) * 0.75);
  const startedAt = performance.now();

  try {
    await new Promise<void>((resolve) => {
      const sampleLoop = () => {
        const elapsed = performance.now() - startedAt;
        analyser.getFloatTimeDomainData(timeSamples);
        let sum = 0;
        for (let i = 0; i < timeSamples.length; i++) {
          const s = timeSamples[i] ?? 0;
          sum += s * s;
        }
        const rms = Math.sqrt(sum / timeSamples.length);
        if (rms >= gate) {
          frames.push(extractAcousticFrame(analyser, timeSamples, freqData, ctx.sampleRate));
        }
        options.onProgress?.(Math.min(100, Math.round((elapsed / durationMs) * 100)), rms);
        if (elapsed >= durationMs) {
          resolve();
          return;
        }
        requestAnimationFrame(sampleLoop);
      };
      requestAnimationFrame(sampleLoop);
    });
  } finally {
    for (const track of stream.getTracks()) track.stop();
    await ctx.close().catch(() => undefined);
  }

  const avg = averageAcousticFrames(frames);
  if (!avg || frames.length < 4) {
    throw new Error(
      `No clear voice detected. Please speak "${options.samplePhrase}" into your microphone and try again.`
    );
  }

  return {
    ownerLabel: options.ownerLabel || 'Primary User',
    enrolledAt: new Date().toISOString(),
    samplePhrase: options.samplePhrase,
    pitchHz: avg.pitchHz,
    spectralCentroidHz: avg.spectralCentroidHz,
    bandProfile: avg.bandProfile,
    similarityThreshold: 0.72,
  };
}

export function openExternalSearchUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const anchor = document.createElement('a');
    anchor.href = parsed.toString();
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return true;
  } catch {
    return false;
  }
}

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
  private recentAcousticFrames: Array<{ t: number; frame: LiveAcousticFrame }> = [];
  private deviceChangeHandler: (() => void) | null = null;
  private reconnecting = false;

  public getRecentAcousticSignature(): LiveAcousticFrame | null {
    const cutoff = performance.now() - 4500;
    const valid = this.recentAcousticFrames
      .filter((entry) => entry.t >= cutoff)
      .map((entry) => entry.frame);
    return averageAcousticFrames(valid);
  }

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
      onDeviceEvent?: (evt: {
        eventType: 'DISCONNECTED' | 'RECONNECTED' | 'DEVICE_LOST';
        deviceId: string;
        deviceLabel: string;
        isBluetooth: boolean;
      }) => void;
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
    const freqData = new Uint8Array(analyser.frequencyBinCount);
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
      const nowMs = performance.now();
      if (speechDetected && !this.isSpeaking()) {
        const frame = extractAcousticFrame(this.analyser, samples, freqData, ctx.sampleRate);
        this.recentAcousticFrames.push({ t: nowMs, frame });
        if (this.recentAcousticFrames.length > 40) {
          this.recentAcousticFrames.shift();
        }
      }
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

    const audioTrack = stream.getAudioTracks()[0];
    const trackLabel = audioTrack?.label || config.inputDeviceLabel;
    const trackDeviceId = audioTrack?.getSettings?.().deviceId || config.inputDeviceId || 'default';
    const isBt = /bluetooth|airpods|buds|headset|hands-free|hfp|wh-|wf-/i.test(trackLabel);

    const triggerDeviceRecovery = async (
      reason: 'DISCONNECTED' | 'DEVICE_LOST',
      lostLabel: string
    ) => {
      if (!this.active || this.reconnecting) return;
      this.reconnecting = true;
      callbacks.onDeviceEvent?.({
        eventType: reason,
        deviceId: trackDeviceId,
        deviceLabel: lostLabel,
        isBluetooth: isBt,
      });
      callbacks.onStatusNotice?.(
        `Audio device "${lostLabel}" disconnected — recovering fallback microphone...`
      );
      try {
        const nextLabel = await this.start(
          { ...config, inputDeviceId: 'default', inputDeviceLabel: 'System Default Microphone' },
          _mode,
          callbacks
        );
        callbacks.onDeviceEvent?.({
          eventType: 'RECONNECTED',
          deviceId: 'default',
          deviceLabel: nextLabel,
          isBluetooth: /bluetooth|airpods|buds|headset|hands-free/i.test(nextLabel),
        });
        callbacks.onStatusNotice?.(`Audio input recovered automatically (${nextLabel}).`);
      } catch {
        callbacks.onError(`Audio input "${lostLabel}" disconnected and no fallback microphone responded.`);
      } finally {
        this.reconnecting = false;
      }
    };

    if (audioTrack) {
      audioTrack.onended = () => {
        if (this.active) {
          void triggerDeviceRecovery('DEVICE_LOST', trackLabel);
        }
      };
    }

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      const onDeviceChange = async () => {
        if (!this.active || this.reconnecting) return;
        const tracks = this.stream?.getAudioTracks() ?? [];
        const ended = tracks.length === 0 || tracks.every((t) => t.readyState === 'ended');
        if (ended) {
          void triggerDeviceRecovery('DISCONNECTED', trackLabel);
        }
      };
      this.deviceChangeHandler = () => {
        void onDeviceChange();
      };
      navigator.mediaDevices.addEventListener('devicechange', this.deviceChangeHandler);
    }

    return trackLabel;
  }

  public stop(): void {
    this.active = false;
    if (
      this.deviceChangeHandler &&
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices?.removeEventListener
    ) {
      navigator.mediaDevices.removeEventListener('devicechange', this.deviceChangeHandler);
      this.deviceChangeHandler = null;
    }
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
        track.onended = null;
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
