import { Check, Copy, Smartphone } from 'lucide-react';
import { useMemo, useState } from 'react';
import { RemotePairingTicket } from '../../packages/shared-contracts/src/index';
import { buildPairingMatrix } from '../utils/companionCrypto';

interface PairingUriCardProps {
  ticket: RemotePairingTicket;
  onUseInCompanion?: (uri: string) => void;
}

export function PairingUriCard({ ticket, onUseInCompanion }: PairingUriCardProps) {
  const [copied, setCopied] = useState(false);
  const matrix = useMemo(() => buildPairingMatrix(ticket.companionUri), [ticket.companionUri]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(ticket.companionUri);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="p-3.5 rounded-lg border border-cyan-400/25 bg-[#050811] space-y-3 text-xs">
      <div className="flex flex-col sm:flex-row sm:items-start gap-3.5">
        <div
          className="p-2 rounded bg-white shrink-0 w-fit"
          aria-label={`Android pairing matrix for code ${ticket.pairCode}`}
        >
          <svg
            width={105}
            height={105}
            viewBox="0 0 21 21"
            shapeRendering="crispEdges"
            role="img"
            aria-label="Android pairing code matrix"
          >
            <rect width="21" height="21" fill="#ffffff" />
            {matrix.map((row, r) =>
              row.map((cell, c) =>
                cell ? <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#050811" /> : null
              )
            )}
          </svg>
        </div>

        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">Android Pairing Deep Link</span>
            <span className="font-mono text-cyan-300 font-semibold tabular-nums">
              {ticket.pairCode} · {ticket.consumed ? 'CONSUMED' : 'READY'}
            </span>
          </div>

          <div className="font-mono text-[11px] text-slate-300 break-all bg-[#0B1221] border border-white/10 rounded px-2.5 py-1.5">
            {ticket.companionUri}
          </div>

          <div className="font-mono text-[11px] text-slate-400 tabular-nums">
            ID: {ticket.id} · Expires: {new Date(ticket.expiresAt).toLocaleTimeString()}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-white/15 bg-[#0B1221] hover:bg-white/5 text-[11px] text-slate-200 whitespace-nowrap"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copied ? 'Copied URI' : 'Copy jarvis://pair URI'}
            </button>

            {onUseInCompanion && !ticket.consumed && (
              <button
                type="button"
                onClick={() => onUseInCompanion(ticket.companionUri)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-cyan-400/35 bg-cyan-500/15 hover:bg-cyan-500/25 text-[11px] font-medium text-cyan-100 whitespace-nowrap"
              >
                <Smartphone className="w-3 h-3" />
                Load into Android Console
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
