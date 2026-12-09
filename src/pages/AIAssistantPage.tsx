import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Cloud,
  Cpu,
  Lock,
  Play,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Volume2,
  XCircle,
} from 'lucide-react';
import { AiPlan, AiProviderId } from '../../packages/shared-contracts/src/index';
import { useJarvis } from '../state/JarvisContext';

const QUICK_PROMPTS = [
  'Move Visual Studio Code to second monitor and maximize it',
  'Open notepad and type Hello from JARVIS',
  'Check open windows on my screen',
  "Analyze what's happening on my screen",
  'Suggest automation workflows and inspect my saved memory',
  'Check Android companion audio route and push alerts',
  'Run Phase 12 security audit and profiler check',
  'Move that window over there',
  'Run powershell git status',
];

export function AIAssistantPage() {
  const {
    status,
    settings,
    aiPlans,
    aiMessages,
    aiTools,
    ollamaAvailable,
    ollamaModels,
    voiceTranscript,
    voiceDetection,
    submitAiCommand,
    executePlan,
    rejectPlan,
    clearAiSession,
    decideApprovalRequest,
    speakText,
  } = useJarvis();

  const [prompt, setPrompt] = useState<string>('');
  const [provider, setProvider] = useState<AiProviderId>('local');
  const [cloudConsentGranted, setCloudConsentGranted] = useState<boolean>(false);
  const [showUntrustedDrawer, setShowUntrustedDrawer] = useState<boolean>(false);
  const [untrustedContext, setUntrustedContext] = useState<string>('');
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const stopped = status?.emergencyStopActive ?? false;
  const activePlan: AiPlan | null =
    aiPlans.find((p) => p.id === selectedPlanId) ?? aiPlans[0] ?? null;

  const handlePlanSubmit = async (customPrompt?: string) => {
    const text = (customPrompt ?? prompt).trim();
    if (!text || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      const plan = await submitAiCommand({
        prompt: text,
        provider,
        cloudConsentGranted,
        untrustedContext: untrustedContext.trim() || undefined,
      });
      setSelectedPlanId(plan.id);
      if (!customPrompt) {
        setPrompt('');
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to generate execution plan.');
    } finally {
      setBusy(false);
    }
  };

  const handleExecute = async (planId: string) => {
    setBusy(true);
    setActionError(null);
    try {
      await executePlan(planId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Plan execution error.');
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async (planId: string) => {
    setBusy(true);
    setActionError(null);
    try {
      await rejectPlan(planId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to reject plan.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproval = async (approvalId: string, decision: 'APPROVE' | 'DENY') => {
    setBusy(true);
    setActionError(null);
    try {
      await decideApprovalRequest(approvalId, decision);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Approval decision failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header & Provider Boundary Anchor */}
      <section className="rounded-xl border border-cyan-400/20 bg-[#0B1221]/90 p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span>Phase 6 Orchestration</span>
              <span aria-hidden="true">·</span>
              <span>Intent, DAG Planner & VerificationEngine</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-cyan-300">Max 10 Tools / Turn</span>
            </div>
            <h1 className="font-[Outfit] text-2xl font-semibold text-white tracking-tight">
              AI Assistant & Tool Orchestration
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl">
              Converts natural-language commands into permission-checked DAG execution steps. Every action passes Policy Engine gates, DLP secret scanning, and post-action verification.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setProvider('local')}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                provider === 'local'
                  ? 'border-cyan-400/45 bg-cyan-500/15 text-cyan-100'
                  : 'border-white/10 bg-[#050811] text-slate-300 hover:bg-white/5'
              }`}
            >
              <Cpu className="w-3.5 h-3.5 text-cyan-400" />
              Local Brain ({ollamaAvailable ? `Ollama: ${ollamaModels[0] ?? 'Ready'}` : 'Deterministic'})
            </button>
            <button
              type="button"
              onClick={() => setProvider('gemini-cloud')}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                provider === 'gemini-cloud'
                  ? 'border-violet-400/45 bg-violet-500/15 text-violet-100'
                  : 'border-white/10 bg-[#050811] text-slate-300 hover:bg-white/5'
              }`}
            >
              <Cloud className="w-3.5 h-3.5 text-violet-400" />
              Cloud Gemini (Opt-In)
            </button>
          </div>
        </div>

        {provider === 'gemini-cloud' && (
          <div className="mt-4 pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <label className="flex items-center gap-2.5 text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={cloudConsentGranted}
                onChange={(e) => setCloudConsentGranted(e.target.checked)}
                className="accent-violet-400"
              />
              <span>
                I explicitly consent to transmit DLP-scrubbed command metadata to Google Gemini (<span className="font-mono text-violet-300">gemini-4-hydrogen</span>).
              </span>
            </label>
            <span className="font-mono text-slate-400 shrink-0">
              {settings.cloudAiRequiresExplicitConsent ? 'Host Policy: Explicit Consent Enforced' : 'Consent Optional'}
            </span>
          </div>
        )}
      </section>

      {actionError && (
        <div className="p-4 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-200 hover:text-white font-medium"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Command Composer & Conversation + Active DAG Plan Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Conversation & Command Input */}
        <section className="lg:col-span-5 rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-white/8 pb-3">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-cyan-400" />
              <h2 className="font-[Outfit] text-base font-medium text-white">Operator Command Thread</h2>
            </div>
            <button
              type="button"
              onClick={() => void clearAiSession()}
              className="flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Session
            </button>
          </div>

          <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
            {aiMessages.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400 space-y-2">
                <p>Issue a natural-language desktop command below or pick a verification scenario.</p>
                <p className="text-[11px] text-slate-500">
                  No commands execute automatically without DAG planning and permission evaluation.
                </p>
              </div>
            ) : (
              aiMessages.map((msg) => (
                <div
                  key={msg.id}
                  onClick={() => msg.planId && setSelectedPlanId(msg.planId)}
                  className={`p-3 rounded-lg border text-xs space-y-1.5 cursor-pointer transition-colors ${
                    msg.role === 'user'
                      ? 'bg-[#070C18] border-white/10 text-slate-100'
                      : 'bg-cyan-950/20 border-cyan-400/20 text-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                    <span>{msg.role === 'user' ? 'Operator' : `JARVIS (${msg.provider})`}</span>
                    <div className="flex items-center gap-2">
                      {msg.role === 'assistant' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            speakText(msg.text);
                          }}
                          aria-label="Speak assistant summary"
                          className="text-slate-400 hover:text-cyan-300"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <span>{new Date(msg.timestamp).toLocaleTimeString()}</span>
                    </div>
                  </div>
                  <p className="leading-relaxed">{msg.text}</p>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handlePlanSubmit();
            }}
            className="space-y-3 border-t border-white/8 pt-3"
          >
            <textarea
              rows={3}
              value={prompt}
              disabled={stopped || busy}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                stopped
                  ? 'Emergency Stop active — reset host to resume planning'
                  : 'e.g. Move Visual Studio Code to second monitor and maximize it'
              }
              className="w-full px-3 py-2.5 rounded-lg bg-[#050811] border border-white/15 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50 resize-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowUntrustedDrawer((v) => !v)}
                  className="px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#050811] text-[11px] text-slate-300 hover:text-white"
                >
                  {showUntrustedDrawer ? 'Hide Untrusted Context' : 'Attach Untrusted Context'}
                </button>
                {(voiceDetection?.commandText || voiceTranscript) && (
                  <button
                    type="button"
                    onClick={() => setPrompt(voiceDetection?.commandText || voiceTranscript)}
                    className="px-2.5 py-1.5 rounded-lg border border-cyan-400/30 bg-cyan-500/10 text-[11px] text-cyan-200 hover:bg-cyan-500/20"
                  >
                    Use Voice Transcript
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={stopped || busy || !prompt.trim()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/45 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-40 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                {busy ? 'Planning...' : 'Generate Plan'}
              </button>
            </div>

            {showUntrustedDrawer && (
              <div className="space-y-1.5 pt-1">
                <label className="block text-[11px] text-amber-300 font-mono">
                  Passive Context (Wrapped as &lt;&lt;&lt;UNTRUSTED_DATA&gt;&gt;&gt;)
                </label>
                <textarea
                  rows={2}
                  value={untrustedContext}
                  onChange={(e) => setUntrustedContext(e.target.value)}
                  placeholder="Optional passive screen/clipboard snippet to test prompt-injection boundary isolation..."
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-amber-400/25 text-[11px] font-mono text-slate-200 resize-none"
                />
              </div>
            )}
          </form>

          <div className="border-t border-white/8 pt-3 space-y-2">
            <div className="text-[11px] text-slate-400">Verification Scenarios</div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  disabled={stopped || busy}
                  onClick={() => {
                    setPrompt(sample);
                    void handlePlanSubmit(sample);
                  }}
                  className="text-left px-2.5 py-1.5 rounded border border-white/10 bg-[#050811] hover:border-cyan-400/35 text-[11px] text-slate-300 hover:text-cyan-100 disabled:opacity-40 transition-colors"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Right Column: DAG Plan Inspector & Execution Verification */}
        <section className="lg:col-span-7 rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/8 pb-3">
            <div>
              <h2 className="font-[Outfit] text-base font-medium text-white">
                DAG Execution Plan & Verifier
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {activePlan
                  ? `Intent: ${activePlan.intent} · Provider: ${activePlan.providerUsed}`
                  : 'Generate a plan to inspect dependencies, risk tiers, and verification evidence.'}
              </p>
            </div>

            {activePlan && (
              <div className="flex items-center gap-2 shrink-0">
                {activePlan.status === 'DRAFT' && activePlan.steps.length > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={stopped || busy}
                      onClick={() => void handleExecute(activePlan.id)}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/45 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-40"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Execute Plan
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleReject(activePlan.id)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-slate-200 hover:bg-white/10"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject Plan
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {!activePlan ? (
            <div className="py-16 text-center text-xs text-slate-400">
              No active execution plan selected.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Security & Clarification Alerts */}
              {activePlan.injectionRiskDetected && (
                <div className="p-3.5 rounded-lg border border-amber-500/35 bg-amber-500/10 flex items-start gap-2.5 text-xs text-amber-200">
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Prompt Injection Defense Triggered</div>
                    <div className="text-amber-200/90 mt-0.5">{activePlan.injectionReason}</div>
                  </div>
                </div>
              )}

              {activePlan.needsClarification && activePlan.clarificationQuestion && (
                <div className="p-3.5 rounded-lg border border-cyan-400/35 bg-cyan-500/10 flex items-start gap-2.5 text-xs text-cyan-100">
                  <AlertTriangle className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Clarifying Question Needed</div>
                    <div className="mt-0.5">{activePlan.clarificationQuestion}</div>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-[#050811] border border-white/8">
                <span className="text-slate-400">Plan Status</span>
                <span className="font-mono font-semibold text-cyan-300">{activePlan.status}</span>
              </div>

              {activePlan.steps.length === 0 ? (
                <div className="p-4 rounded-lg border border-white/8 bg-[#050811] text-xs text-slate-300">
                  {activePlan.assistantSummary}
                </div>
              ) : (
                <div className="space-y-3">
                  {activePlan.steps.map((step, index) => (
                    <div
                      key={step.id}
                      className="rounded-lg border border-white/10 bg-[#050811] p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono text-slate-400 tabular-nums">
                            {index + 1}.
                          </span>
                          <span className="font-medium text-white">{step.title}</span>
                          <span className="font-mono text-[11px] text-cyan-300">
                            {step.toolName}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 font-mono text-[11px]">
                          <span className="text-slate-400">Tier {step.riskTier}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              step.permissionDecision === 'ALLOW'
                                ? 'text-emerald-400'
                                : step.permissionDecision === 'ASK'
                                  ? 'text-amber-300'
                                  : 'text-rose-400'
                            }
                          >
                            {step.permissionDecision}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-200">{step.status}</span>
                        </div>
                      </div>

                      <div className="text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
                        <span>{step.rationale}</span>
                        {step.dependsOn.length > 0 && (
                          <span className="font-mono text-slate-400 flex items-center gap-1">
                            After {step.dependsOn.join(', ')} <ArrowRight className="w-3 h-3" /> {step.id}
                          </span>
                        )}
                      </div>

                      {Object.keys(step.args).length > 0 && (
                        <pre className="p-2 rounded bg-[#070C18] border border-white/8 font-mono text-[11px] text-slate-300 overflow-x-auto">
                          {JSON.stringify(step.args)}
                        </pre>
                      )}

                      {step.status === 'AWAITING_APPROVAL' && step.approvalId && (
                        <div className="flex items-center justify-between gap-3 pt-1 border-t border-white/8">
                          <span className="text-[11px] text-amber-200 font-mono">
                            Approval Required ({step.approvalId})
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={stopped || busy}
                              onClick={() => void handleApproval(step.approvalId!, 'APPROVE')}
                              className="px-3 py-1 rounded border border-emerald-400/40 bg-emerald-500/15 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
                            >
                              Approve Step
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleApproval(step.approvalId!, 'DENY')}
                              className="px-3 py-1 rounded border border-rose-400/40 bg-rose-500/15 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25"
                            >
                              Deny Step
                            </button>
                          </div>
                        </div>
                      )}

                      {step.verification && (
                        <div
                          className={`flex items-start gap-2 pt-1.5 border-t border-white/8 text-[11px] ${
                            step.verification.verified ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {step.verification.verified ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          )}
                          <span>Verifier: {step.verification.evidence}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Typed Tool Registry Inspection */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6">
        <div className="flex items-center justify-between border-b border-white/8 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
            <h2 className="font-[Outfit] text-base font-medium text-white">
              Registered Agent Tools ({aiTools.length})
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-400">
            Schema-validated · Phase-gated · Policy-enforced
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/8 text-slate-400">
                <th className="py-2 pr-4 font-medium">Tool Name</th>
                <th className="py-2 pr-4 font-medium">Scope</th>
                <th className="py-2 pr-4 font-medium">Tier</th>
                <th className="py-2 pr-4 font-medium">Default Policy</th>
                <th className="py-2 font-medium">Availability</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {aiTools.map((tool) => (
                <tr key={tool.name} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 pr-4 font-mono text-cyan-300">{tool.name}</td>
                  <td className="py-2.5 pr-4 font-mono text-slate-300">{tool.scope}</td>
                  <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-200">Tier {tool.riskTier}</td>
                  <td className="py-2.5 pr-4 font-mono text-slate-200">{tool.defaultDecision}</td>
                  <td className="py-2.5 font-mono">
                    {tool.availableInPhase > (status?.phase ?? 11) ? (
                      <span className="inline-flex items-center gap-1 text-amber-300">
                        <Lock className="w-3 h-3" /> Locked (Phase {tool.availableInPhase})
                      </span>
                    ) : (
                      <span className="text-emerald-400">Active (Phase {tool.availableInPhase}+)</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
