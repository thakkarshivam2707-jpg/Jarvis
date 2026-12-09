import React, { useState } from 'react';
import {
  Database,
  Download,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { MemoryCategory, MemoryItem } from '../../packages/shared-contracts/src/index';
import { useJarvis } from '../state/JarvisContext';

const CATEGORY_LABELS: Array<{ id: 'all' | MemoryCategory; label: string }> = [
  { id: 'all', label: 'All Entries' },
  { id: 'preference', label: 'Preferences' },
  { id: 'frequent_app', label: 'Frequent Apps' },
  { id: 'project_context', label: 'Project Context' },
  { id: 'instruction', label: 'Instructions' },
];

export function MemoryPage() {
  const {
    memoryItems,
    saveMemoryItem,
    deleteMemoryItem,
    purgeMemory,
    exportMemory,
    setActivePage,
  } = useJarvis();

  const [categoryFilter, setCategoryFilter] = useState<'all' | MemoryCategory>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [category, setCategory] = useState<MemoryCategory>('preference');
  const [keyName, setKeyName] = useState<string>('');
  const [content, setContent] = useState<string>('');
  const [confirmPurge, setConfirmPurge] = useState<boolean>(false);
  const [exportedPreview, setExportedPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const filtered = memoryItems.filter((item) => {
    if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      item.key.toLowerCase().includes(q) ||
      item.content.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
    );
  });

  const resetForm = () => {
    setEditingId(null);
    setCategory('preference');
    setKeyName('');
    setContent('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim() || !content.trim() || busy) return;
    setBusy(true);
    setErrMsg(null);
    try {
      await saveMemoryItem(
        {
          category,
          key: keyName.trim(),
          content: content.trim(),
          source: 'explicit_user',
          confidence: 1,
          dataClass: 'PERSONAL',
        },
        editingId ?? undefined
      );
      resetForm();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save memory item.');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (item: MemoryItem) => {
    setEditingId(item.id);
    setCategory(item.category);
    setKeyName(item.key);
    setContent(item.content);
    setErrMsg(null);
  };

  const handleExport = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      const res = await exportMemory();
      setExportedPreview(res.json);
      const blob = new Blob([res.json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'jarvis-memory-export.json';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to export memory.');
    } finally {
      setBusy(false);
    }
  };

  const handlePurgeAll = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      await purgeMemory();
      setConfirmPurge(false);
      setExportedPreview(null);
      resetForm();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to purge memory.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Header & Zero-Secret Governance */}
      <section className="rounded-xl border border-cyan-400/20 bg-[#0B1221]/90 p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span>Phase 9 Configurable Memory</span>
              <span aria-hidden="true">·</span>
              <span>User-Inspectable & Deletable</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-emerald-400">Zero-Secret DLP Enforced</span>
            </div>
            <h1 className="font-[Outfit] text-2xl font-semibold text-white tracking-tight">
              Memory Inspector, Export & Purge Controls
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl">
              Review, edit, export, or permanently delete saved user preferences, frequent applications, project context, and instructions. API keys, passwords, SSH private keys, and tokens are blocked automatically by the DLP guardrail.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleExport()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-200 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              Export JSON ({memoryItems.length})
            </button>
            {confirmPurge ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handlePurgeAll()}
                  className="px-3.5 py-2 rounded-lg bg-rose-500/25 border border-rose-500/50 text-xs font-semibold text-rose-100 whitespace-nowrap"
                >
                  Confirm Purge All
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmPurge(false)}
                  className="px-3 py-2 rounded-lg border border-white/15 text-xs text-slate-300 whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy || memoryItems.length === 0}
                onClick={() => setConfirmPurge(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-xs font-medium text-rose-200 disabled:opacity-40 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Purge All Memory
              </button>
            )}
          </div>
        </div>
      </section>

      {errMsg && (
        <div className="p-4 rounded-xl border border-rose-500/40 bg-rose-500/10 text-xs text-rose-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-300 shrink-0" />
            <span>{errMsg}</span>
          </div>
          <button type="button" onClick={() => setErrMsg(null)} className="font-medium hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Add / Edit Form + Security Notice */}
        <section className="lg:col-span-5 space-y-6">
          <form
            onSubmit={(e) => void handleSave(e)}
            className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-white/8 pb-3">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-cyan-400" />
                <h2 className="font-[Outfit] text-base font-medium text-white">
                  {editingId ? 'Edit Memory Entry' : 'Add Memory Entry'}
                </h2>
              </div>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-slate-400 hover:text-white"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as MemoryCategory)}
                className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-100"
              >
                <option value="preference">User Preference</option>
                <option value="frequent_app">Frequent Application</option>
                <option value="project_context">Project Context</option>
                <option value="instruction">Workflow / Agent Instruction</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Memory Key</label>
              <input
                type="text"
                required
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="e.g. active_repo_path or preferred_browser"
                className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-100 font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Content</label>
              <textarea
                rows={4}
                required
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Store non-secret preferences, project structure hints, or workspace conventions..."
                className="w-full px-3 py-2 rounded-lg bg-[#050811] border border-white/15 text-slate-100 resize-none"
              />
            </div>

            <div className="p-3 rounded-lg border border-white/10 bg-[#050811] flex items-start gap-2.5 text-[11px] text-slate-300">
              <Lock className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
              <span>
                Entries containing API keys, Bearer tokens, private keys, or password assignments are rejected with <span className="font-mono text-cyan-300">ERR_SECRET_DETECTED</span>.
              </span>
            </div>

            <button
              type="submit"
              disabled={busy || !keyName.trim() || !content.trim()}
              className="w-full py-2.5 rounded-lg bg-cyan-500/20 border border-cyan-400/45 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-40"
            >
              {editingId ? 'Update Memory Item' : 'Save to Inspectable Memory'}
            </button>
          </form>

          {exportedPreview && (
            <div className="rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-white">Latest JSON Export Preview</span>
                <button
                  type="button"
                  onClick={() => setExportedPreview(null)}
                  className="text-slate-400 hover:text-white"
                >
                  Close
                </button>
              </div>
              <pre className="p-3 rounded-lg bg-[#050811] border border-white/10 font-mono text-[11px] text-slate-200 max-h-56 overflow-y-auto whitespace-pre-wrap">
                {exportedPreview}
              </pre>
            </div>
          )}
        </section>

        {/* Right: Inspectable Memory Ledger */}
        <section className="lg:col-span-7 rounded-xl border border-white/10 bg-[#0B1221] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-white/8 pb-3">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-cyan-400" />
              <h2 className="font-[Outfit] text-base font-medium text-white">
                Stored Memory Records ({filtered.length})
              </h2>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search key or content..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-[#050811] border border-white/15 text-xs text-slate-100 w-full sm:w-56"
              />
            </div>
          </div>

          {/* Interactive Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-[#050811] border border-white/10">
            {CATEGORY_LABELS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === tab.id
                    ? 'bg-cyan-500/20 text-cyan-100 border border-cyan-400/35'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <div className="py-12 text-center space-y-2 text-xs text-slate-400">
              <div>No memory entries match this filter.</div>
              <button
                type="button"
                onClick={() => setActivePage('security-center')}
                className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-cyan-200 font-medium"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Inspect Memory Audit Trail
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filtered.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-lg border border-white/10 bg-[#050811] space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-mono text-sm font-medium text-cyan-200 truncate">
                        {item.key}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5 tabular-nums">
                        <span>{item.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.source}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.dataClass}</span>
                        <span aria-hidden="true">·</span>
                        <span>Updated {new Date(item.updatedAt).toLocaleString()}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEdit(item)}
                        className="px-2.5 py-1 rounded border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 whitespace-nowrap"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void deleteMemoryItem(item.id)}
                        className="px-2.5 py-1 rounded border border-rose-500/30 text-rose-300 hover:bg-rose-500/15 whitespace-nowrap"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                  <p className="text-slate-200 leading-relaxed whitespace-pre-wrap">{item.content}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
