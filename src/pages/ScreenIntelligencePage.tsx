import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Cloud,
  Crop,
  Eraser,
  Eye,
  EyeOff,
  FileImage,
  Lock,
  Monitor,
  ShieldAlert,
  ShieldCheck,
  Table2,
  XCircle,
} from 'lucide-react';
import {
  ScreenAnalysisResult,
  ScreenCaptureSource,
  ScreenMaskRegion,
} from '../../packages/shared-contracts/src/index';
import { useJarvis } from '../state/JarvisContext';

const QUICK_SCREEN_QUESTIONS = [
  "Analyze what's happening on my screen.",
  'Explain this chart and identify key trends.',
  'Extract structured table columns and rows from this screen.',
  'List interactive UI Automation controls on the focused window.',
];

export function ScreenIntelligencePage() {
  const {
    status,
    screenCapabilities,
    screenAnalyses,
    approvals,
    analyzeScreen,
    proposeCloudScreen,
    decideApprovalRequest,
    setActivePage,
  } = useJarvis();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [source, setSource] = useState<ScreenCaptureSource>('ACTIVE_WINDOW_CONTEXT');
  const [question, setQuestion] = useState<string>("Analyze what's happening on my screen.");
  const [ocrHintText, setOcrHintText] = useState<string>('');
  const [hasFrame, setHasFrame] = useState<boolean>(false);
  const [croppedFocus, setCroppedFocus] = useState<boolean>(false);
  const [maskRegions, setMaskRegions] = useState<ScreenMaskRegion[]>([]);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const stopped = status?.emergencyStopActive ?? false;
  const activeResult: ScreenAnalysisResult | null =
    screenAnalyses.find((item) => item.id === selectedId) ?? screenAnalyses[0] ?? null;

  const activeApproval =
    activeResult?.approvalId
      ? approvals.find((a) => a.id === activeResult.approvalId) ?? null
      : null;

  const remainingSec =
    activeApproval && activeApproval.status === 'PENDING'
      ? Math.max(0, Math.ceil((Date.parse(activeApproval.expiresAt) - nowMs) / 1000))
      : 0;

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const redrawPrivacyCanvas = (
    img: HTMLImageElement | null,
    crop: boolean,
    masks: ScreenMaskRegion[]
  ) => {
    const canvas = canvasRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sx = crop ? Math.floor(img.naturalWidth * 0.12) : 0;
    const sy = crop ? Math.floor(img.naturalHeight * 0.12) : 0;
    const sw = crop ? Math.max(64, Math.floor(img.naturalWidth * 0.76)) : img.naturalWidth;
    const sh = crop ? Math.max(64, Math.floor(img.naturalHeight * 0.76)) : img.naturalHeight;

    const maxW = 1280;
    const scale = sw > maxW ? maxW / sw : 1;
    canvas.width = Math.max(64, Math.round(sw * scale));
    canvas.height = Math.max(48, Math.round(sh * scale));

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

    // Apply cryptographic-style visual privacy redaction blocks (blurred + opaque scrim)
    for (const region of masks) {
      const rx = Math.round(region.x * canvas.width);
      const ry = Math.round(region.y * canvas.height);
      const rw = Math.max(12, Math.round(region.width * canvas.width));
      const rh = Math.max(12, Math.round(region.height * canvas.height));

      ctx.save();
      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.clip();
      ctx.filter = 'blur(16px)';
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      ctx.filter = 'none';
      ctx.fillStyle = 'rgba(5, 8, 17, 0.72)';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.restore();

      ctx.strokeStyle = 'rgba(244, 63, 94, 0.85)';
      ctx.lineWidth = 2;
      ctx.strokeRect(rx, ry, rw, rh);
    }
  };

  useEffect(() => {
    if (hasFrame && loadedImageRef.current) {
      redrawPrivacyCanvas(loadedImageRef.current, croppedFocus, maskRegions);
    }
  }, [hasFrame, croppedFocus, maskRegions]);

  const loadImageUrlIntoCanvas = (url: string, captureSource: ScreenCaptureSource) => {
    const img = new Image();
    img.onload = () => {
      loadedImageRef.current = img;
      setSource(captureSource);
      setHasFrame(true);
      setErrMsg(null);
      redrawPrivacyCanvas(img, croppedFocus, maskRegions);
    };
    img.onerror = () => {
      setErrMsg('Failed to decode captured image frame.');
    };
    img.src = url;
  };

  const handleCaptureDisplay = async () => {
    if (stopped || busy) return;
    if (!navigator.mediaDevices || !('getDisplayMedia' in navigator.mediaDevices)) {
      setErrMsg('Display capture API is unavailable in this browser; upload a local PNG/JPEG screenshot instead.');
      return;
    }
    setErrMsg(null);
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();

      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = Math.max(1, video.videoWidth || 1280);
      tempCanvas.height = Math.max(1, video.videoHeight || 720);
      const tCtx = tempCanvas.getContext('2d');
      if (tCtx) {
        tCtx.drawImage(video, 0, 0, tempCanvas.width, tempCanvas.height);
        const dataUrl = tempCanvas.toDataURL('image/png');
        loadImageUrlIntoCanvas(dataUrl, 'BROWSER_DISPLAY');
      }
    } catch (err) {
      setErrMsg(
        err instanceof Error
          ? `Display capture cancelled or blocked: ${err.message}`
          : 'Display capture was cancelled.'
      );
    } finally {
      // Immediately release screen share track so zero continuous background capture occurs
      stream?.getTracks().forEach((t) => t.stop());
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrMsg('Only PNG, JPEG, or WEBP image files are supported.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        loadImageUrlIntoCanvas(reader.result, 'LOCAL_UPLOAD');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleClearFrame = () => {
    loadedImageRef.current = null;
    setHasFrame(false);
    setMaskRegions([]);
    setCroppedFocus(false);
    setSource('ACTIVE_WINDOW_CONTEXT');
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !hasFrame) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    setDragStart({ x, y });
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !dragStart) return;
    const rect = canvas.getBoundingClientRect();
    const x2 = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y2 = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const x = Math.min(dragStart.x, x2);
    const y = Math.min(dragStart.y, y2);
    const width = Math.abs(x2 - dragStart.x);
    const height = Math.abs(y2 - dragStart.y);
    setDragStart(null);
    if (width >= 0.03 && height >= 0.03) {
      setMaskRegions((prev) => [...prev.slice(-15), { x, y, width, height }]);
    }
  };

  const exportRedactedPngBase64 = (): string | undefined => {
    if (!hasFrame || !canvasRef.current) return undefined;
    return canvasRef.current.toDataURL('image/png');
  };

  const handleAnalyzeLocal = async () => {
    if (stopped || busy || !question.trim()) return;
    setBusy(true);
    setErrMsg(null);
    try {
      const imageBase64 = exportRedactedPngBase64();
      const res = await analyzeScreen({
        mode: 'LOCAL_OCR',
        source: imageBase64 ? source : 'ACTIVE_WINDOW_CONTEXT',
        question: question.trim(),
        imageBase64,
        mimeType: 'image/png',
        ocrHintText: ocrHintText.trim() || undefined,
        cropped: croppedFocus,
        maskedRegionsCount: maskRegions.length,
        cloudConsentGranted: false,
      });
      setSelectedId(res.id);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Local screen analysis failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleProposeCloud = async () => {
    if (stopped || busy || !question.trim()) return;
    setBusy(true);
    setErrMsg(null);
    try {
      const imageBase64 = exportRedactedPngBase64();
      const { result } = await proposeCloudScreen({
        mode: 'CLOUD_VISION_CONSENTED',
        source: imageBase64 ? source : 'ACTIVE_WINDOW_CONTEXT',
        question: question.trim(),
        imageBase64,
        mimeType: 'image/png',
        ocrHintText: ocrHintText.trim() || undefined,
        cropped: croppedFocus,
        maskedRegionsCount: maskRegions.length,
        cloudConsentGranted: false,
      });
      setSelectedId(result.id);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to queue Cloud Vision consent request.');
    } finally {
      setBusy(false);
    }
  };

  const handleDecideCloudUpload = async (approvalId: string, decision: 'APPROVE' | 'DENY') => {
    setBusy(true);
    setErrMsg(null);
    try {
      await decideApprovalRequest(approvalId, decision);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Cloud Vision decision failed.');
    } finally {
      setBusy(false);
    }
  };

  const drivers = screenCapabilities?.drivers;

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header & Honest Capture/OCR Driver Matrix */}
      <section className="rounded-xl border border-cyan-400/20 bg-[#0B1221]/90 p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span>Phase 8 Screen Intelligence</span>
              <span aria-hidden="true">·</span>
              <span>On-Demand Capture Only</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-cyan-300">UNTRUSTED_DATA & DLP Protected</span>
            </div>
            <h1 className="font-[Outfit] text-2xl font-semibold text-white tracking-tight">
              Screen Intelligence & Visual Q&A
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl">
              Captures frames strictly on demand, inspects active UI Automation controls and chart/table data locally, and gates any Cloud Vision upload behind a privacy preview and explicit approval.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setActivePage('security-center')}
            className="flex items-center gap-2 px-4 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
            Inspect Audit Ledger
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 border-t border-white/10 mt-5 pt-4 text-xs">
          <div className="p-2.5 rounded-lg border border-white/10 bg-[#050811]">
            <div className="text-[11px] text-slate-400">Browser Capture</div>
            <div className={`mt-1 font-mono text-[11px] ${drivers?.browserDisplayMediaSupported ? 'text-emerald-400' : 'text-slate-500'}`}>
              {drivers?.browserDisplayMediaSupported ? 'Ready' : 'Upload Mode'}
            </div>
          </div>
          <div className="p-2.5 rounded-lg border border-white/10 bg-[#050811]">
            <div className="text-[11px] text-slate-400">Native MSS / DXGI</div>
            <div className={`mt-1 font-mono text-[11px] ${drivers?.mssInstalled ? 'text-emerald-400' : 'text-slate-500'}`}>
              {drivers?.mssInstalled ? 'Installed' : 'Not on Host'}
            </div>
          </div>
          <div className="p-2.5 rounded-lg border border-white/10 bg-[#050811]">
            <div className="text-[11px] text-slate-400">Local Tesseract OCR</div>
            <div className={`mt-1 font-mono text-[11px] ${drivers?.tesseractBinaryInstalled && drivers?.pytesseractInstalled ? 'text-emerald-400' : 'text-slate-500'}`}>
              {drivers?.tesseractBinaryInstalled && drivers?.pytesseractInstalled ? 'Installed' : 'Metadata + Input'}
            </div>
          </div>
          <div className="p-2.5 rounded-lg border border-white/10 bg-[#050811]">
            <div className="text-[11px] text-slate-400">UIA Tree Inspector</div>
            <div className="mt-1 font-mono text-[11px] text-cyan-300">Active</div>
          </div>
          <div className="p-2.5 rounded-lg border border-white/10 bg-[#050811]">
            <div className="text-[11px] text-slate-400">DLP & Injection Guard</div>
            <div className="mt-1 font-mono text-[11px] text-emerald-400">Enforced</div>
          </div>
          <div className="p-2.5 rounded-lg border border-white/10 bg-[#050811]">
            <div className="text-[11px] text-slate-400">Cloud Vision Gate</div>
            <div className={`mt-1 font-mono text-[11px] ${drivers?.cloudVisionConfigured ? 'text-amber-300' : 'text-slate-400'}`}>
              {drivers?.cloudVisionConfigured ? 'Consent Gated' : 'Key Unconfigured'}
            </div>
          </div>
        </div>
      </section>

      {errMsg && (
        <div className="p-4 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>{errMsg}</span>
          <button
            type="button"
            onClick={() => setErrMsg(null)}
            className="font-medium hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Capture Frame & Interactive Privacy Redaction */}
        <section className="lg:col-span-6 space-y-6">
          <div className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-cyan-400" />
                <h2 className="font-[Outfit] text-base font-medium text-white">
                  On-Demand Capture & Privacy Mask
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={stopped || busy}
                  onClick={() => void handleCaptureDisplay()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-xs font-medium text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-40 whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Capture Screen
                </button>
                <button
                  type="button"
                  disabled={stopped || busy}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-slate-200 hover:bg-white/10 disabled:opacity-40 whitespace-nowrap"
                >
                  <FileImage className="w-3.5 h-3.5" />
                  Upload PNG/JPEG
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </div>
            </div>

            <div className="rounded-lg border border-white/10 bg-[#050811] overflow-hidden relative min-h-[240px] flex items-center justify-center">
              {hasFrame ? (
                <canvas
                  ref={canvasRef}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerUp={handleCanvasPointerUp}
                  className="w-full h-auto block cursor-crosshair select-none"
                />
              ) : (
                <div className="p-8 text-center space-y-2 text-xs text-slate-400">
                  <Monitor className="w-7 h-7 text-slate-600 mx-auto" />
                  <div>No frame buffered in RAM. Capture a screen/window once or upload an image.</div>
                  <div className="text-[11px] text-slate-500">
                    Active desktop metadata & UIA tree remain inspectable even without a screenshot.
                  </div>
                </div>
              )}
            </div>

            {hasFrame && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCroppedFocus((c) => !c)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                      croppedFocus
                        ? 'border-cyan-400/45 bg-cyan-500/15 text-cyan-100'
                        : 'border-white/15 bg-white/5 text-slate-300'
                    }`}
                  >
                    <Crop className="w-3.5 h-3.5" />
                    {croppedFocus ? 'Focus Crop: On (76%)' : 'Focus Crop: Off'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setMaskRegions((prev) => [
                        ...prev,
                        { x: 0.0, y: 0.88, width: 1.0, height: 0.12 },
                      ])
                    }
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-xs text-slate-300 hover:text-white"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    Mask Taskbar
                  </button>
                  <button
                    type="button"
                    onClick={() => setMaskRegions([])}
                    disabled={maskRegions.length === 0}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-xs text-slate-300 hover:text-white disabled:opacity-40"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    Clear Masks ({maskRegions.length})
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleClearFrame}
                  className="text-xs text-rose-300 hover:text-rose-200 font-medium"
                >
                  Discard Buffer
                </button>
              </div>
            )}

            {hasFrame && (
              <p className="text-[11px] text-slate-400">
                Tip: Drag across any sensitive area (tokens, emails, passwords) on the preview above to apply a local blur mask before analysis or Cloud Vision proposal.
              </p>
            )}

            {/* Question & Optional OCR Text Box */}
            <div className="space-y-3 border-t border-white/8 pt-4 text-xs">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Visual / Screen Question</label>
                <input
                  type="text"
                  value={question}
                  disabled={stopped || busy}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about your active window, chart trend, or table..."
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-100"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_SCREEN_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setQuestion(q)}
                    className="px-2.5 py-1 rounded border border-white/10 bg-[#050811] text-[11px] text-slate-300 hover:text-white hover:border-cyan-400/35"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Optional Local OCR / Chart / Table Text (Scanned Locally for Secrets & Injections)
                </label>
                <textarea
                  rows={3}
                  value={ocrHintText}
                  disabled={stopped || busy}
                  onChange={(e) => setOcrHintText(e.target.value)}
                  placeholder="Paste chart values (e.g. Q1: 120 / Q2: 185) or Markdown/CSV table rows..."
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-200 font-mono resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  disabled={stopped || busy || !question.trim()}
                  onClick={() => void handleAnalyzeLocal()}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500/20 border border-cyan-400/45 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-40"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Analyze Locally (Private)
                </button>
                <button
                  type="button"
                  disabled={stopped || busy || !question.trim()}
                  onClick={() => void handleProposeCloud()}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-amber-400/40 bg-amber-500/15 text-xs font-semibold text-amber-100 hover:bg-amber-500/25 disabled:opacity-40"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  Propose Cloud Vision Upload
                </button>
              </div>
            </div>
          </div>

          {/* History List */}
          <div className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-3">
            <h2 className="font-[Outfit] text-sm font-medium text-white border-b border-white/8 pb-2.5">
              Recent Screen Analyses ({screenAnalyses.length})
            </h2>
            {screenAnalyses.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                No screen analyses executed yet.
              </div>
            ) : (
              <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                {screenAnalyses.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left p-3 rounded-lg border text-xs transition-colors ${
                      activeResult?.id === item.id
                        ? 'border-cyan-400/45 bg-cyan-500/10'
                        : 'border-white/10 bg-[#050811] hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="text-cyan-300">
                        {item.providerUsed} · {item.structuredData.detectedType}
                      </span>
                      <span
                        className={
                          item.status === 'COMPLETED'
                            ? 'text-emerald-400'
                            : item.status === 'PENDING_CLOUD_CONSENT'
                              ? 'text-amber-300'
                              : 'text-rose-400'
                        }
                      >
                        {item.status}
                      </span>
                    </div>
                    <div className="mt-1 text-slate-200 truncate">{item.question}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right Column: Transmission Preview, Cloud Consent Gate, UIA Tree & Structured Output */}
        <section className="lg:col-span-6 rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
            <div>
              <h2 className="font-[Outfit] text-base font-medium text-white">
                Visual Q&A, UIA Context & Structured Extraction
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {activeResult
                  ? `${activeResult.id} · Mode: ${activeResult.mode} · Provider: ${activeResult.providerUsed}`
                  : 'Run local analysis or propose a consented Cloud Vision inspection.'}
              </p>
            </div>
          </div>

          {!activeResult ? (
            <div className="py-16 text-center text-xs text-slate-400">
              Select Analyze Locally or upload/capture a frame to inspect results.
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              {activeResult.promptInjectionDetected && (
                <div className="p-3.5 rounded-lg border border-amber-500/35 bg-amber-500/10 flex items-start gap-2.5 text-amber-100">
                  <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Prompt Injection Contained Inside UNTRUSTED_DATA</div>
                    <div className="mt-0.5 text-amber-200/90">{activeResult.promptInjectionReason}</div>
                  </div>
                </div>
              )}

              {/* Pending Cloud Consent Gate & Privacy Preview */}
              {activeResult.status === 'PENDING_CLOUD_CONSENT' && activeApproval && activeApproval.status === 'PENDING' && (
                <div className="p-4 rounded-lg border border-amber-400/40 bg-amber-500/10 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-amber-100">
                    <span className="flex items-center gap-2 font-semibold">
                      <Clock className="w-4 h-4 text-amber-300" />
                      Explicit Cloud Vision Consent Required ({remainingSec}s)
                    </span>
                    <span className="font-mono text-[11px] text-amber-200">{activeApproval.id}</span>
                  </div>

                  <div className="p-3 rounded bg-[#050811] border border-white/10 space-y-1 font-mono text-[11px] text-slate-300">
                    <div>Target Model: gemini-4-hydrogen (CONFIDENTIAL upload gate)</div>
                    <div>
                      Image Payload: {activeResult.transmissionPreview.imageIncluded ? 'Redacted PNG' : 'Metadata/Text only'} · Cropped: {String(activeResult.transmissionPreview.cropped)} · Masked Boxes: {activeResult.transmissionPreview.maskedRegionsCount}
                    </div>
                    <div>
                      OCR Chars: {activeResult.transmissionPreview.ocrCharsTransmitted} · Secrets Redacted by DLP: {activeResult.transmissionPreview.redactedSecretCount}
                    </div>
                    <div className="text-slate-400 truncate">
                      Preview: {activeResult.transmissionPreview.previewText}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={stopped || busy || remainingSec === 0}
                      onClick={() => void handleDecideCloudUpload(activeApproval.id, 'APPROVE')}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500/20 border border-emerald-400/45 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-40"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve & Upload Redacted Preview
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDecideCloudUpload(activeApproval.id, 'DENY')}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-400/40 bg-rose-500/15 text-xs font-semibold text-rose-100 hover:bg-rose-500/25"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Deny Upload
                    </button>
                  </div>
                </div>
              )}

              {/* Answer Card */}
              <div className="p-4 rounded-lg border border-cyan-400/25 bg-[#050811] space-y-2">
                <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                  <span>Analysis Answer ({activeResult.providerUsed})</span>
                  <span className="tabular-nums">
                    DLP Redacted: {activeResult.dlpRedactedCount} · Cloud Uploaded: {String(activeResult.transmissionPreview.cloudUploadPermitted)}
                  </span>
                </div>
                <p className="text-sm text-slate-100 leading-relaxed">{activeResult.answer}</p>
              </div>

              {/* Active Window & Frame Metadata */}
              <div className="rounded-lg border border-white/10 bg-[#050811] divide-y divide-white/8">
                <div className="p-3 grid grid-cols-3 gap-2">
                  <span className="text-slate-400">Active Window</span>
                  <span className="col-span-2 font-mono text-slate-200">
                    {activeResult.activeWindow
                      ? `${activeResult.activeWindow.title} (${activeResult.activeWindow.processName} · ${activeResult.activeWindow.monitorId})`
                      : 'None'}
                  </span>
                </div>
                <div className="p-3 grid grid-cols-3 gap-2">
                  <span className="text-slate-400">Frame Hash / Size</span>
                  <span className="col-span-2 font-mono text-[11px] text-slate-300 break-all">
                    {activeResult.imageMetadata
                      ? `${activeResult.imageMetadata.width}x${activeResult.imageMetadata.height} ${activeResult.imageMetadata.mimeType} · ${activeResult.imageMetadata.sha256.slice(0, 16)}...`
                      : 'Metadata/Text-only inspection (no raw frame uploaded)'}
                  </span>
                </div>
                <div className="p-3 grid grid-cols-3 gap-2">
                  <span className="text-slate-400">OCR Engine</span>
                  <span className="col-span-2 font-mono text-slate-300">{activeResult.ocrProvider}</span>
                </div>
              </div>

              {/* Chart / Table Extraction */}
              <div className="rounded-lg border border-white/10 bg-[#050811] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-medium text-white">
                    <Table2 className="w-3.5 h-3.5 text-cyan-400" />
                    Chart & Table Extraction ({activeResult.structuredData.detectedType})
                  </span>
                </div>
                <p className="text-slate-300">{activeResult.structuredData.summary}</p>

                {activeResult.structuredData.numericSeries.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {activeResult.structuredData.numericSeries.slice(0, 8).map((pt) => {
                      const maxVal = Math.max(
                        1,
                        ...activeResult.structuredData.numericSeries.map((x) => Math.abs(x.value))
                      );
                      const pct = Math.min(100, Math.round((Math.abs(pt.value) / maxVal) * 100));
                      return (
                        <div key={`${pt.label}-${pt.value}`} className="flex items-center gap-3 font-mono text-[11px]">
                          <span className="w-28 truncate text-slate-400">{pt.label}</span>
                          <div className="flex-1 h-2 bg-white/5 rounded overflow-hidden">
                            <div
                              className="h-full bg-cyan-400/70"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="w-16 text-right tabular-nums text-cyan-200">{pt.value}</span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {activeResult.structuredData.headers.length > 0 && activeResult.structuredData.rows.length > 0 && (
                  <div className="overflow-x-auto border border-white/10 rounded">
                    <table className="w-full text-left border-collapse text-[11px] font-mono">
                      <thead>
                        <tr className="bg-white/5 text-slate-300 border-b border-white/10">
                          {activeResult.structuredData.headers.map((h, i) => (
                            <th key={`${h}-${i}`} className="px-2.5 py-1.5 font-medium">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/8 text-slate-200">
                        {activeResult.structuredData.rows.slice(0, 8).map((row, rIdx) => (
                          <tr key={rIdx}>
                            {row.map((cell, cIdx) => (
                              <td key={cIdx} className="px-2.5 py-1.5 tabular-nums">
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* UIA Element Tree & Redacted OCR */}
              <div className="rounded-lg border border-white/10 bg-[#050811] p-4 space-y-2.5">
                <div className="text-[11px] font-medium text-slate-300">
                  UI Automation Elements ({activeResult.uiaElements.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {activeResult.uiaElements.map((el) => (
                    <div key={el.elementId} className="px-2.5 py-2 rounded border border-white/8 bg-[#070C18] text-[11px]">
                      <div className="text-slate-100 font-medium">{el.name}</div>
                      <div className="text-slate-400 font-mono">
                        {el.controlType} · {el.automationId}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {activeResult.ocrText && (
                <div className="rounded-lg border border-white/10 bg-[#050811] p-4 space-y-1.5">
                  <div className="text-[11px] font-mono text-slate-400">
                    DLP-Redacted OCR Buffer (UNTRUSTED_DATA)
                  </div>
                  <pre className="p-3 rounded bg-[#070C18] border border-white/8 font-mono text-[11px] text-slate-200 whitespace-pre-wrap max-h-40 overflow-y-auto">
                    {activeResult.ocrText}
                  </pre>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
