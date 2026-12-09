import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Workflow,
  XCircle,
} from 'lucide-react';
import {
  WorkflowCondition,
  WorkflowConditionKind,
  WorkflowDefinition,
  WorkflowStep,
  WorkflowStepType,
  WorkflowTriggerType,
  WorkflowVerificationType,
} from '../../packages/shared-contracts/src/index';
import { useJarvis } from '../state/JarvisContext';

interface StepDraft {
  id: string;
  title: string;
  type: WorkflowStepType;
  action: string;
  target: string;
  shell: string;
  command: string;
  question: string;
  delayMs: number;
  delayBeforeMs: number;
  verificationType: WorkflowVerificationType;
  verificationTarget: string;
}

function stepToDraft(step: WorkflowStep): StepDraft {
  const args = (step.params.args as Record<string, unknown> | undefined) ?? {};
  return {
    id: step.id,
    title: step.title,
    type: step.type,
    action: String(step.params.action ?? 'window.maximize'),
    target: String(
      args.hwnd ?? args.executable ?? step.params.target ?? step.verification?.target ?? 'code.exe'
    ),
    shell: String(step.params.shell ?? 'git'),
    command: String(step.params.command ?? 'git status'),
    question: String(step.params.question ?? "Analyze what's happening on my screen."),
    delayMs: Number(step.params.delayMs ?? 150),
    delayBeforeMs: step.delayBeforeMs ?? 0,
    verificationType: step.verification?.type ?? 'NONE',
    verificationTarget: step.verification?.target ?? '',
  };
}

function draftToStep(d: StepDraft): WorkflowStep {
  let params: Record<string, unknown> = {};
  if (d.type === 'DESKTOP_ACTION') {
    if (d.action === 'app.launch') {
      params = { action: 'app.launch', args: { executable: d.target || 'notepad.exe' } };
    } else if (d.action === 'window.move_to_monitor') {
      params = {
        action: 'window.move_to_monitor',
        args: { hwnd: d.target || '0x002B04', monitorId: 'mon_2' },
      };
    } else {
      params = { action: d.action, args: { hwnd: d.target || '0x002B04' } };
    }
  } else if (d.type === 'DELAY') {
    params = { delayMs: Math.max(0, Math.min(10000, d.delayMs)) };
  } else if (d.type === 'SCREEN_ANALYZE') {
    params = { question: d.question || "Analyze what's happening on my screen." };
  } else if (d.type === 'TERMINAL_PROPOSE') {
    params = {
      shell: d.shell || 'git',
      command: d.command || 'git status',
      purpose: d.title,
    };
  } else if (d.type === 'VERIFY_WINDOW') {
    params = { target: d.target || 'code.exe' };
  }

  return {
    id: d.id,
    title: d.title.trim() || 'Workflow step',
    type: d.type,
    params,
    delayBeforeMs: Math.max(0, Math.min(10000, d.delayBeforeMs)),
    verification: {
      type: d.verificationType,
      target: d.verificationTarget.trim(),
    },
  };
}

export function AutomationStudioPage() {
  const {
    status,
    workflows,
    workflowRuns,
    proactiveSuggestions,
    approvals,
    createWorkflow,
    updateWorkflow,
    toggleWorkflowPause,
    deleteWorkflow,
    runWorkflow,
    pauseWorkflowRun,
    resumeWorkflowRun,
    cancelWorkflowRun,
    refreshSuggestions,
    decideApprovalRequest,
    setActivePage,
  } = useJarvis();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState<string>('Custom Morning Workspace');
  const [description, setDescription] = useState<string>(
    'Verify active editor, run a deterministic delay, and inspect screen context locally.'
  );
  const [triggerType, setTriggerType] = useState<WorkflowTriggerType>('MANUAL');
  const [triggerTarget, setTriggerTarget] = useState<string>('code.exe');
  const [conditions, setConditions] = useState<WorkflowCondition[]>([
    { id: 'c_1', kind: 'EMERGENCY_STOP_CLEAR', value: '' },
    { id: 'c_2', kind: 'APP_RUNNING', value: 'code.exe' },
  ]);
  const [steps, setSteps] = useState<StepDraft[]>([
    {
      id: 'st_1',
      title: 'Verify VS Code active',
      type: 'VERIFY_WINDOW',
      action: 'window.focus',
      target: 'code.exe',
      shell: 'git',
      command: 'git status',
      question: "Analyze what's happening on my screen.",
      delayMs: 150,
      delayBeforeMs: 0,
      verificationType: 'WINDOW_EXISTS',
      verificationTarget: 'code.exe',
    },
    {
      id: 'st_2',
      title: 'Inspect workspace screen',
      type: 'SCREEN_ANALYZE',
      action: 'window.focus',
      target: 'code.exe',
      shell: 'git',
      command: 'git status',
      question: "Analyze what's happening on my screen.",
      delayMs: 150,
      delayBeforeMs: 100,
      verificationType: 'SCREEN_NON_EMPTY',
      verificationTarget: '',
    },
  ]);

  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [dismissedSugIds, setDismissedSugIds] = useState<string[]>([]);
  const [busy, setBusy] = useState<boolean>(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const stopped = status?.emergencyStopActive ?? false;
  const visibleSuggestions = proactiveSuggestions.filter((s) => !dismissedSugIds.includes(s.id));
  const activeRun =
    workflowRuns.find((r) => r.id === selectedRunId) ?? workflowRuns[0] ?? null;

  const loadWorkflowIntoEditor = (wf: WorkflowDefinition) => {
    setEditingId(wf.id);
    setName(wf.name);
    setDescription(wf.description);
    setTriggerType(wf.trigger.type);
    setTriggerTarget(wf.trigger.target);
    setConditions(wf.conditions.length > 0 ? wf.conditions : []);
    setSteps(wf.steps.map(stepToDraft));
    setErrMsg(null);
  };

  const resetEditor = () => {
    setEditingId(null);
    setName('Custom Morning Workspace');
    setDescription('Verify active editor, run a deterministic delay, and inspect screen context locally.');
    setTriggerType('MANUAL');
    setTriggerTarget('code.exe');
    setConditions([{ id: 'c_1', kind: 'EMERGENCY_STOP_CLEAR', value: '' }]);
    setSteps([
      {
        id: 'st_1',
        title: 'Verify VS Code active',
        type: 'VERIFY_WINDOW',
        action: 'window.focus',
        target: 'code.exe',
        shell: 'git',
        command: 'git status',
        question: "Analyze what's happening on my screen.",
        delayMs: 150,
        delayBeforeMs: 0,
        verificationType: 'WINDOW_EXISTS',
        verificationTarget: 'code.exe',
      },
    ]);
  };

  const handleSaveWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || steps.length === 0 || busy) return;
    setBusy(true);
    setErrMsg(null);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        enabled: true,
        paused: false,
        trigger: { type: triggerType, target: triggerTarget.trim() },
        conditions,
        steps: steps.map(draftToStep),
      };
      if (editingId) {
        await updateWorkflow(editingId, payload);
      } else {
        await createWorkflow(payload);
      }
      resetEditor();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save workflow.');
    } finally {
      setBusy(false);
    }
  };

  const handleRun = async (id: string) => {
    setBusy(true);
    setErrMsg(null);
    try {
      const run = await runWorkflow(id, 'manual');
      setSelectedRunId(run.id);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Workflow run failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSuggestionDraft = async (sugId: string) => {
    const sug = visibleSuggestions.find((s) => s.id === sugId);
    if (!sug) return;
    setBusy(true);
    setErrMsg(null);
    try {
      await createWorkflow(sug.draftWorkflow);
      setDismissedSugIds((prev) => [...prev, sugId]);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save suggested workflow.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header */}
      <section className="rounded-xl border border-cyan-400/20 bg-[#0B1221]/90 p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span>Phase 9 Automation Studio</span>
              <span aria-hidden="true">·</span>
              <span>Deterministic Runner</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-cyan-300 tabular-nums">
                {workflows.length} Workflows / {workflowRuns.length} Runs
              </span>
            </div>
            <h1 className="font-[Outfit] text-2xl font-semibold text-white tracking-tight">
              Workflow Automation & Verification Engine
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl">
              Build reusable trigger, condition, delay, action, and verification sequences. Terminal and sensitive actions pause cleanly for explicit approval, and proactive suggestions never execute automatically.
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void refreshSuggestions()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />
              Refresh Suggestions
            </button>
            <button
              type="button"
              onClick={() => setActivePage('security-center')}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
              Security Ledger
            </button>
          </div>
        </div>
      </section>

      {errMsg && (
        <div className="p-4 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>{errMsg}</span>
          <button type="button" onClick={() => setErrMsg(null)} className="font-medium hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      {/* Non-Intrusive Proactive Suggestions (Never Auto-Executed) */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-white/8 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <h2 className="font-[Outfit] text-sm font-medium text-white">
              Proactive Draft Suggestions (Draft Only · Never Auto-Executed)
            </h2>
          </div>
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {visibleSuggestions.length} available
          </span>
        </div>

        {stopped ? (
          <div className="py-4 text-xs text-rose-300">
            Proactive suggestions paused while Emergency Stop is active.
          </div>
        ) : visibleSuggestions.length === 0 ? (
          <div className="py-4 text-xs text-slate-400">
            No pending workflow drafts right now. Suggestions appear when desktop context or memory hints match repeatable routines.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {visibleSuggestions.map((sug) => (
              <div
                key={sug.id}
                className="p-4 rounded-lg border border-white/10 bg-[#050811] flex flex-col justify-between gap-3 text-xs"
              >
                <div className="space-y-1.5">
                  <div className="text-sm font-medium text-white">{sug.title}</div>
                  <div className="text-[11px] text-cyan-300 font-mono">{sug.sourceContext}</div>
                  <p className="text-slate-300 leading-relaxed">{sug.rationale}</p>
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSaveSuggestionDraft(sug.id)}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-xs font-medium text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-40 whitespace-nowrap"
                  >
                    Save as Draft Workflow
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedSugIds((prev) => [...prev, sug.id])}
                    className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-xs text-slate-300 hover:text-white whitespace-nowrap"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Workflows List + Builder */}
        <section className="lg:col-span-6 space-y-6">
          <div className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-white/8 pb-3">
              <div className="flex items-center gap-2">
                <Workflow className="w-4 h-4 text-cyan-400" />
                <h2 className="font-[Outfit] text-base font-medium text-white">
                  Saved Workflows ({workflows.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={resetEditor}
                className="text-xs text-cyan-300 hover:text-cyan-200 font-medium whitespace-nowrap"
              >
                New Workflow
              </button>
            </div>

            {workflows.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No workflows defined yet. Use the builder below to create your first automation.
              </div>
            ) : (
              <div className="space-y-2.5">
                {workflows.map((wf) => (
                  <div
                    key={wf.id}
                    className="p-4 rounded-lg border border-white/10 bg-[#050811] space-y-2.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-white truncate">{wf.name}</div>
                        <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                          Trigger: {wf.trigger.type}
                          {wf.trigger.target ? ` (${wf.trigger.target})` : ''} · {wf.conditions.length} condition(s) · {wf.steps.length} step(s)
                        </div>
                      </div>
                      <span
                        className={`font-mono text-[11px] shrink-0 ${
                          wf.paused ? 'text-amber-300' : wf.enabled ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        {wf.paused ? 'PAUSED' : wf.enabled ? 'ACTIVE' : 'DISABLED'}
                      </span>
                    </div>

                    {wf.description && <p className="text-slate-300">{wf.description}</p>}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={stopped || busy || wf.paused || !wf.enabled}
                        onClick={() => void handleRun(wf.id)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-40 whitespace-nowrap"
                      >
                        <Play className="w-3 h-3" />
                        Run Now
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void toggleWorkflowPause(wf.id, !wf.paused)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 whitespace-nowrap"
                      >
                        {wf.paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                        {wf.paused ? 'Unpause' : 'Pause'}
                      </button>
                      <button
                        type="button"
                        onClick={() => loadWorkflowIntoEditor(wf)}
                        className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 whitespace-nowrap"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void deleteWorkflow(wf.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/30 text-rose-300 hover:bg-rose-500/15 whitespace-nowrap"
                      >
                        <Trash2 className="w-3 h-3" />
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Workflow Editor */}
          <form
            onSubmit={(e) => void handleSaveWorkflow(e)}
            className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-white/8 pb-3">
              <h2 className="font-[Outfit] text-base font-medium text-white">
                {editingId ? 'Edit Workflow' : 'Create Reusable Workflow'}
              </h2>
              {editingId && (
                <button
                  type="button"
                  onClick={resetEditor}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Workflow Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Trigger Event</label>
                <select
                  value={triggerType}
                  onChange={(e) => setTriggerType(e.target.value as WorkflowTriggerType)}
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-100"
                >
                  <option value="MANUAL">Manual Run</option>
                  <option value="APP_OPENED">When Application Opens</option>
                  <option value="WINDOW_FOCUSED">When Window Focuses</option>
                  <option value="SCHEDULE_DAILY">Daily Schedule (HH:MM)</option>
                  <option value="SCREEN_CONTEXT">Screen Context Match</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Trigger Target</label>
                <input
                  type="text"
                  value={triggerTarget}
                  onChange={(e) => setTriggerTarget(e.target.value)}
                  placeholder="e.g. code.exe or 09:00"
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Description</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-100"
                />
              </div>
            </div>

            {/* Conditions */}
            <div className="space-y-2 border-t border-white/8 pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-300">
                  Deterministic Guard Conditions ({conditions.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setConditions((prev) => [
                      ...prev,
                      { id: `c_${Date.now()}`, kind: 'APP_RUNNING', value: 'code.exe' },
                    ])
                  }
                  className="flex items-center gap-1 text-[11px] text-cyan-300 hover:text-cyan-200"
                >
                  <Plus className="w-3 h-3" />
                  Add Condition
                </button>
              </div>
              {conditions.map((cond, idx) => (
                <div key={cond.id} className="flex items-center gap-2">
                  <select
                    value={cond.kind}
                    onChange={(e) =>
                      setConditions((prev) =>
                        prev.map((c, i) =>
                          i === idx ? { ...c, kind: e.target.value as WorkflowConditionKind } : c
                        )
                      )
                    }
                    className="px-2.5 py-1.5 rounded bg-[#050811] border border-white/15 text-slate-100"
                  >
                    <option value="EMERGENCY_STOP_CLEAR">Emergency Stop Clear</option>
                    <option value="APP_RUNNING">App Running</option>
                    <option value="WINDOW_PRESENT">Window Title Present</option>
                    <option value="TIME_AFTER">Time After (HH:MM)</option>
                  </select>
                  <input
                    type="text"
                    value={cond.value}
                    onChange={(e) =>
                      setConditions((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, value: e.target.value } : c))
                      )
                    }
                    placeholder="Value (e.g. code.exe or 09:00)"
                    className="flex-1 px-2.5 py-1.5 rounded bg-[#050811] border border-white/15 text-slate-100 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setConditions((prev) => prev.filter((_, i) => i !== idx))}
                    className="px-2 py-1.5 text-rose-300 hover:text-rose-200"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            {/* Steps */}
            <div className="space-y-2.5 border-t border-white/8 pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-300">
                  Ordered Execution Steps & Verifications ({steps.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSteps((prev) => [
                      ...prev,
                      {
                        id: `st_${Date.now()}`,
                        title: `Step ${prev.length + 1}`,
                        type: 'DELAY',
                        action: 'window.focus',
                        target: 'code.exe',
                        shell: 'git',
                        command: 'git status',
                        question: "Analyze what's happening on my screen.",
                        delayMs: 150,
                        delayBeforeMs: 0,
                        verificationType: 'NONE',
                        verificationTarget: '',
                      },
                    ])
                  }
                  className="flex items-center gap-1 text-[11px] text-cyan-300 hover:text-cyan-200"
                >
                  <Plus className="w-3 h-3" />
                  Add Step
                </button>
              </div>

              {steps.map((st, idx) => (
                <div key={st.id} className="p-3 rounded-lg border border-white/10 bg-[#050811] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-cyan-300">Step {idx + 1}</span>
                    {steps.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-[11px] text-rose-300 hover:text-rose-200"
                      >
                        Remove Step
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={st.title}
                      onChange={(e) =>
                        setSteps((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                        )
                      }
                      placeholder="Step title"
                      className="px-2.5 py-1.5 rounded bg-[#0B1221] border border-white/15 text-slate-100"
                    />
                    <select
                      value={st.type}
                      onChange={(e) =>
                        setSteps((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, type: e.target.value as WorkflowStepType } : item
                          )
                        )
                      }
                      className="px-2.5 py-1.5 rounded bg-[#0B1221] border border-white/15 text-slate-100"
                    >
                      <option value="VERIFY_WINDOW">Verify Window State</option>
                      <option value="DESKTOP_ACTION">Desktop Control Action</option>
                      <option value="DELAY">Deterministic Delay</option>
                      <option value="SCREEN_ANALYZE">Local Screen Intelligence</option>
                      <option value="TERMINAL_PROPOSE">Propose Terminal Command (10-Step)</option>
                    </select>
                  </div>

                  {st.type === 'DELAY' && (
                    <div className="flex items-center gap-2">
                      <span className="text-slate-400">Delay (ms):</span>
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        value={st.delayMs}
                        onChange={(e) =>
                          setSteps((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, delayMs: Number(e.target.value) } : item
                            )
                          )
                        }
                        className="w-28 px-2.5 py-1 rounded bg-[#0B1221] border border-white/15 text-slate-100 font-mono tabular-nums"
                      />
                    </div>
                  )}

                  {st.type === 'DESKTOP_ACTION' && (
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={st.action}
                        onChange={(e) =>
                          setSteps((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, action: e.target.value } : item))
                          )
                        }
                        className="px-2.5 py-1 rounded bg-[#0B1221] border border-white/15 text-slate-100 font-mono"
                      >
                        <option value="window.focus">window.focus</option>
                        <option value="window.maximize">window.maximize</option>
                        <option value="window.minimize">window.minimize</option>
                        <option value="window.move_to_monitor">window.move_to_monitor</option>
                        <option value="app.launch">app.launch</option>
                      </select>
                      <input
                        type="text"
                        value={st.target}
                        onChange={(e) =>
                          setSteps((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, target: e.target.value } : item))
                          )
                        }
                        placeholder="hwnd or executable"
                        className="px-2.5 py-1 rounded bg-[#0B1221] border border-white/15 text-slate-100 font-mono"
                      />
                    </div>
                  )}

                  {st.type === 'TERMINAL_PROPOSE' && (
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={st.shell}
                        onChange={(e) =>
                          setSteps((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, shell: e.target.value } : item))
                          )
                        }
                        placeholder="shell (git/python)"
                        className="px-2.5 py-1 rounded bg-[#0B1221] border border-white/15 text-slate-100 font-mono"
                      />
                      <input
                        type="text"
                        value={st.command}
                        onChange={(e) =>
                          setSteps((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, command: e.target.value } : item))
                          )
                        }
                        placeholder="exact command"
                        className="col-span-2 px-2.5 py-1 rounded bg-[#0B1221] border border-white/15 text-slate-100 font-mono"
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <select
                      value={st.verificationType}
                      onChange={(e) =>
                        setSteps((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, verificationType: e.target.value as WorkflowVerificationType }
                              : item
                          )
                        )
                      }
                      className="px-2.5 py-1 rounded bg-[#0B1221] border border-white/15 text-slate-300"
                    >
                      <option value="NONE">Verify: None</option>
                      <option value="WINDOW_EXISTS">Verify: Window Exists</option>
                      <option value="WINDOW_FOCUSED">Verify: Window Focused</option>
                      <option value="SCREEN_NON_EMPTY">Verify: Screen Context</option>
                    </select>
                    <input
                      type="text"
                      value={st.verificationTarget}
                      onChange={(e) =>
                        setSteps((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, verificationTarget: e.target.value } : item
                          )
                        )
                      }
                      placeholder="Verification target (e.g. code.exe)"
                      className="px-2.5 py-1 rounded bg-[#0B1221] border border-white/15 text-slate-200 font-mono"
                    />
                  </div>
                </div>
              ))}
            </div>

            <button
              type="submit"
              disabled={busy || !name.trim()}
              className="w-full py-2.5 rounded-lg bg-cyan-500/20 border border-cyan-400/45 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-40"
            >
              {editingId ? 'Save Workflow Changes' : 'Save Reusable Workflow'}
            </button>
          </form>
        </section>

        {/* Right Column: Live Execution History & Step Controls */}
        <section className="lg:col-span-6 space-y-6">
          <div className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-white/8 pb-3">
              <h2 className="font-[Outfit] text-base font-medium text-white">
                Execution Trace & Run Controls
              </h2>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                {workflowRuns.length} logged runs
              </span>
            </div>

            {activeRun ? (
              <div className="space-y-4 text-xs">
                <div className="p-4 rounded-lg border border-white/10 bg-[#050811] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-white">{activeRun.workflowName}</span>
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        activeRun.status === 'SUCCESS'
                          ? 'text-emerald-400'
                          : activeRun.status === 'RUNNING' || activeRun.status === 'AWAITING_APPROVAL'
                            ? 'text-amber-300'
                            : activeRun.status === 'PAUSED'
                              ? 'text-cyan-300'
                              : 'text-rose-400'
                      }`}
                    >
                      {activeRun.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    {activeRun.id} · Trigger: {activeRun.triggerSource} · {activeRun.conditionSummary}
                  </div>

                  {(activeRun.status === 'RUNNING' ||
                    activeRun.status === 'PAUSED' ||
                    activeRun.status === 'AWAITING_APPROVAL') && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {activeRun.status === 'RUNNING' && (
                        <button
                          type="button"
                          onClick={() => void pauseWorkflowRun(activeRun.id)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-400/40 bg-cyan-500/15 text-cyan-100 whitespace-nowrap"
                        >
                          <Pause className="w-3.5 h-3.5" />
                          Pause Run
                        </button>
                      )}
                      {activeRun.status === 'PAUSED' && (
                        <button
                          type="button"
                          disabled={stopped}
                          onClick={() => void resumeWorkflowRun(activeRun.id)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 text-emerald-100 disabled:opacity-40 whitespace-nowrap"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Resume Run
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void cancelWorkflowRun(activeRun.id)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-100 whitespace-nowrap"
                      >
                        <Square className="w-3.5 h-3.5" />
                        Cancel Run
                      </button>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  {activeRun.stepLogs.map((sl, i) => {
                    const pendingApr =
                      sl.approvalId && sl.status === 'AWAITING_APPROVAL'
                        ? approvals.find((a) => a.id === sl.approvalId && a.status === 'PENDING')
                        : undefined;
                    return (
                      <div
                        key={sl.stepId}
                        className="p-3.5 rounded-lg border border-white/10 bg-[#050811] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-100">
                            {i + 1}. {sl.title}
                          </span>
                          <span className="font-mono text-[11px] text-cyan-300">{sl.status}</span>
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          Type: {sl.type}
                          {sl.verificationPassed !== null
                            ? ` · Verified: ${String(sl.verificationPassed)}`
                            : ''}
                        </div>
                        <div className="text-slate-300">{sl.detail}</div>
                        {pendingApr && (
                          <div className="flex items-center gap-2 pt-1 border-t border-white/8">
                            <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                            <span className="text-amber-200 truncate flex-1">
                              Approval {pendingApr.id} ({pendingApr.requestType})
                            </span>
                            <button
                              type="button"
                              disabled={stopped}
                              onClick={() => void decideApprovalRequest(pendingApr.id, 'APPROVE')}
                              className="flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/20 border border-emerald-400/40 text-emerald-100"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => void decideApprovalRequest(pendingApr.id, 'DENY')}
                              className="flex items-center gap-1 px-2.5 py-1 rounded bg-rose-500/20 border border-rose-400/40 text-rose-100"
                            >
                              <XCircle className="w-3 h-3" />
                              Deny
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="py-12 text-center text-xs text-slate-400">
                Select Run Now on any workflow to inspect step-by-step execution and verification.
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-3">
            <h2 className="font-[Outfit] text-sm font-medium text-white border-b border-white/8 pb-2.5">
              Recent Execution History ({workflowRuns.length})
            </h2>
            {workflowRuns.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">No workflow runs recorded yet.</div>
            ) : (
              <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1 text-xs">
                {workflowRuns.map((run) => (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => setSelectedRunId(run.id)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors ${
                      activeRun?.id === run.id
                        ? 'border-cyan-400/45 bg-cyan-500/10'
                        : 'border-white/10 bg-[#050811] hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="text-slate-200 truncate">{run.workflowName}</span>
                      <span
                        className={
                          run.status === 'SUCCESS'
                            ? 'text-emerald-400'
                            : run.status === 'FAILED' || run.status === 'CANCELLED'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                        }
                      >
                        {run.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 flex items-center justify-between font-mono tabular-nums">
                      <span>{run.id}</span>
                      <span>{new Date(run.startedAt).toLocaleTimeString()}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {stopped && (
        <div className="p-4 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs text-rose-200 flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>Emergency Stop is engaged. New runs, pending pauses, and proactive drafts remain locked.</span>
        </div>
      )}
    </div>
  );
}
