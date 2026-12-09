import React, { useState } from 'react';
import { CheckCircle2, Plus, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { PermissionDecision } from '../../packages/shared-contracts/src/index';
import { ipcClient } from '../services/ipcClient';
import { useJarvis } from '../state/JarvisContext';

export function SecurityCenterPage() {
  const { policies, auditLogs, createPolicy, removePolicy, verifyChain } = useJarvis();

  const [moduleFilter, setModuleFilter] = useState('all');
  const [outcomeFilter, setOutcomeFilter] = useState('all');
  const [chainVerification, setChainVerification] = useState<{
    valid: boolean;
    checkedRows: number;
    brokenAtSeq: number | null;
  } | null>(null);

  // Add policy form
  const [scope, setScope] = useState('');
  const [targetPattern, setTargetPattern] = useState('*');
  const [decision, setDecision] = useState<PermissionDecision>('ASK');
  const [maxDataClass, setMaxDataClass] = useState<'PUBLIC' | 'PERSONAL' | 'CONFIDENTIAL'>('PERSONAL');
  const [policyError, setPolicyError] = useState<string | null>(null);

  // DLP tester
  const [dlpInput, setDlpInput] = useState('DEBUG: Authorization: Bearer eyJhbGciOiJIUzI1NiIs and api_key=sk-demoSecretKey1234567890');
  const [dlpResult, setDlpResult] = useState<{
    sanitized: string;
    redactedCount: number;
    matchedTypes: string[];
  } | null>(null);

  const handleVerifyChain = async () => {
    const res = await verifyChain();
    setChainVerification(res);
  };

  const handleAddPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setPolicyError(null);
    try {
      await createPolicy({ scope, targetPattern, decision, maxDataClass });
      setScope('');
      setTargetPattern('*');
    } catch (err) {
      setPolicyError(err instanceof Error ? err.message : 'Unable to add policy');
    }
  };

  const handleDlpScan = async () => {
    const res = await ipcClient.runDlpScan(dlpInput);
    setDlpResult(res);
  };

  const filteredLogs = auditLogs.filter((entry) => {
    if (moduleFilter !== 'all' && entry.module !== moduleFilter) return false;
    if (outcomeFilter !== 'all' && entry.outcome !== outcomeFilter) return false;
    return true;
  });

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Data Classification & Chain Verification */}
      <section className="rounded-xl border border-cyan-400/20 bg-[#0B1221] p-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-5 border-b border-white/10">
          <div>
            <h1 className="font-[Outfit] text-xl font-semibold text-white">Security Center & Governance</h1>
            <p className="text-xs text-slate-400 mt-1">
              Permission Engine v1, 4-tier data classification, DLP redactor, and SHA-256 hash-chained audit ledger.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleVerifyChain()}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 hover:bg-cyan-500/25 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="w-4 h-4" />
            Verify Audit Chain
          </button>
        </div>

        {chainVerification && (
          <div
            className={`mt-4 p-3 rounded-lg border text-xs flex items-center gap-2.5 ${
              chainVerification.valid
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            {chainVerification.valid ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <ShieldAlert className="w-4 h-4 shrink-0" />
            )}
            <span className="font-mono tabular-nums">
              {chainVerification.valid
                ? `Hash chain intact across ${chainVerification.checkedRows} audit entries.`
                : `Hash chain break detected at sequence #${chainVerification.brokenAtSeq}.`}
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-5 pt-5 text-xs">
          <div className="space-y-1">
            <div className="font-mono font-semibold text-cyan-300">PUBLIC</div>
            <p className="text-slate-400">Open documentation & public research. Cloud AI permitted when enabled.</p>
          </div>
          <div className="space-y-1">
            <div className="font-mono font-semibold text-blue-300">PERSONAL</div>
            <p className="text-slate-400">User preferences, workflows, app telemetry. Processed locally by default.</p>
          </div>
          <div className="space-y-1">
            <div className="font-mono font-semibold text-amber-300">CONFIDENTIAL</div>
            <p className="text-slate-400">Local source code, screenshots, terminal logs. Explicit approval required for cloud.</p>
          </div>
          <div className="space-y-1">
            <div className="font-mono font-semibold text-rose-300">SECRET</div>
            <p className="text-slate-400">Credentials, API keys, SSH keys. Blocked from AI memory, logs, and cloud egress.</p>
          </div>
        </div>
      </section>

      {/* Permission Policies */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-5">
        <div>
          <h2 className="font-[Outfit] text-lg font-medium text-white">Permission Policy Matrix</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Defines scope authorization rules evaluated by the host before any tool runs.
          </p>
        </div>

        <form onSubmit={(e) => void handleAddPolicy(e)} className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <input
            type="text"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            placeholder="Scope (e.g. fs.project.read)"
            className="md:col-span-2 px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            required
          />
          <input
            type="text"
            value={targetPattern}
            onChange={(e) => setTargetPattern(e.target.value)}
            placeholder="Target pattern"
            className="px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            required
          />
          <div className="flex gap-2">
            <select
              value={decision}
              onChange={(e) => setDecision(e.target.value as PermissionDecision)}
              aria-label="Policy decision"
              className="flex-1 px-2.5 py-2 rounded-lg bg-[#050811] border border-white/15 text-xs text-white focus:outline-none focus:border-cyan-400"
            >
              <option value="ASK">ASK</option>
              <option value="ALLOW">ALLOW</option>
              <option value="DENY">DENY</option>
            </select>
            <select
              value={maxDataClass}
              onChange={(e) => setMaxDataClass(e.target.value as 'PUBLIC' | 'PERSONAL' | 'CONFIDENTIAL')}
              aria-label="Max data classification"
              className="flex-1 px-2.5 py-2 rounded-lg bg-[#050811] border border-white/15 text-xs text-white focus:outline-none focus:border-cyan-400"
            >
              <option value="PUBLIC">PUBLIC</option>
              <option value="PERSONAL">PERSONAL</option>
              <option value="CONFIDENTIAL">CONFIDENTIAL</option>
            </select>
          </div>
          <button
            type="submit"
            className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Policy
          </button>
        </form>

        {policyError && <p className="text-xs text-rose-400">{policyError}</p>}

        <div className="overflow-x-auto border-t border-white/8 pt-3">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/8 text-slate-400">
                <th className="py-2 pr-4 font-medium">Scope</th>
                <th className="py-2 pr-4 font-medium">Target Pattern</th>
                <th className="py-2 pr-4 font-medium">Decision</th>
                <th className="py-2 pr-4 font-medium">Max Data Class</th>
                <th className="py-2 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {policies.map((pol) => (
                <tr key={pol.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 pr-4 font-mono text-cyan-300">{pol.scope}</td>
                  <td className="py-2.5 pr-4 font-mono text-slate-300">{pol.targetPattern}</td>
                  <td className="py-2.5 pr-4 font-mono font-semibold text-white">{pol.decision}</td>
                  <td className="py-2.5 pr-4 font-mono text-slate-300">{pol.maxDataClass}</td>
                  <td className="py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => void removePolicy(pol.id)}
                      aria-label={`Delete policy ${pol.scope}`}
                      className="p-1.5 text-slate-400 hover:text-rose-400 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* DLP Scrubber Verifier */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-[Outfit] text-lg font-medium text-white">DLP Secret Scrubber Verification</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Test automatic redaction applied before logs or AI memory are persisted (input is scanned in memory only).
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleDlpScan()}
            className="px-4 py-2 rounded-lg border border-cyan-400/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-xs font-medium text-cyan-200 transition-colors whitespace-nowrap"
          >
            Run Redaction Scan
          </button>
        </div>

        <textarea
          rows={2}
          value={dlpInput}
          onChange={(e) => setDlpInput(e.target.value)}
          className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 font-mono text-xs text-slate-200 focus:outline-none focus:border-cyan-400"
        />

        {dlpResult && (
          <div className="border-t border-white/8 pt-3 space-y-1.5 text-xs">
            <div className="text-slate-400 font-mono tabular-nums">
              Redacted {dlpResult.redactedCount} secret(s) · Types: {dlpResult.matchedTypes.join(', ') || 'None'}
            </div>
            <div className="font-mono text-emerald-300 bg-[#050811] p-3 rounded-lg border border-white/10 break-all">
              {dlpResult.sanitized}
            </div>
          </div>
        )}
      </section>

      {/* Full Audit Log */}
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h2 className="font-[Outfit] text-lg font-medium text-white">Audit Log History</h2>
          <div className="flex items-center gap-2">
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              aria-label="Filter by module"
              className="px-3 py-1.5 rounded-lg bg-[#050811] border border-white/15 text-xs text-slate-200"
            >
              <option value="all">All Modules</option>
              <option value="security">security</option>
              <option value="ipc">ipc</option>
              <option value="permissions">permissions</option>
              <option value="remote">remote</option>
              <option value="automation">automation</option>
              <option value="memory">memory</option>
              <option value="settings">settings</option>
            </select>
            <select
              value={outcomeFilter}
              onChange={(e) => setOutcomeFilter(e.target.value)}
              aria-label="Filter by outcome"
              className="px-3 py-1.5 rounded-lg bg-[#050811] border border-white/15 text-xs text-slate-200"
            >
              <option value="all">All Outcomes</option>
              <option value="SUCCESS">SUCCESS</option>
              <option value="DENIED">DENIED</option>
              <option value="FAILED">FAILED</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/8 text-slate-400">
                <th className="py-2 pr-4 font-medium">Seq</th>
                <th className="py-2 pr-4 font-medium">Actor</th>
                <th className="py-2 pr-4 font-medium">Module</th>
                <th className="py-2 pr-4 font-medium">Action</th>
                <th className="py-2 pr-4 font-medium">Outcome</th>
                <th className="py-2 font-medium text-right">Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filteredLogs.map((row) => (
                <tr key={row.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-300">#{row.seq}</td>
                  <td className="py-2.5 pr-4 font-mono text-slate-300">{row.actor}</td>
                  <td className="py-2.5 pr-4 font-mono text-cyan-300">{row.module}</td>
                  <td className="py-2.5 pr-4 font-mono text-slate-200">{row.action}</td>
                  <td className="py-2.5 pr-4 font-mono text-slate-200">{row.outcome}</td>
                  <td className="py-2.5 font-mono tabular-nums text-slate-400 text-right">
                    {row.entryHash.slice(0, 14)}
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
