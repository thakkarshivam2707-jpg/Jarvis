import { Lock, ShieldCheck } from 'lucide-react';
import { PageManifestItem } from '../../packages/shared-contracts/src/index';
import { useJarvis } from '../state/JarvisContext';

export function ModuleGatePage({ item }: { item: PageManifestItem }) {
  const { setActivePage } = useJarvis();

  return (
    <div className="max-w-4xl space-y-6">
      <section className="rounded-xl border border-white/10 bg-[#0B1221] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-white/8 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span>{item.section}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-cyan-300">Scheduled for Phase {item.enabledInPhase}</span>
            </div>
            <h1 className="font-[Outfit] text-2xl font-semibold text-white">{item.label}</h1>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono text-amber-300 shrink-0">
            <Lock className="w-4 h-4" />
            <span>Phase {item.enabledInPhase} Module Locked in Phase 1</span>
          </div>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">{item.summary}</p>

        <div className="border-t border-white/8 pt-4 space-y-3">
          <h2 className="font-[Outfit] text-sm font-medium text-white">
            Planned Phase {item.enabledInPhase} Deliverables & Security Gates
          </h2>
          <ul className="space-y-2 text-xs text-slate-300">
            {item.phaseDeliverables.map((deliv) => (
              <li key={deliv} className="flex items-center gap-2.5">
                <ShieldCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>{deliv}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="border-t border-white/8 pt-4 flex items-center justify-between text-xs text-slate-400">
          <span>No placeholder tracking or simulated AI output is active on this screen during Phase 1.</span>
          <button
            type="button"
            onClick={() => setActivePage('security-center')}
            className="text-cyan-300 hover:text-cyan-200 font-medium whitespace-nowrap"
          >
            Inspect Security Policies
          </button>
        </div>
      </section>
    </div>
  );
}
