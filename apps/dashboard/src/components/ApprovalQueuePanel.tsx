import { useState } from 'react';
import type { PendingApproval } from '../types';

interface ApprovalQueuePanelProps {
  pending: PendingApproval[];
  onDecide: (id: string, decision: 'approve' | 'deny') => Promise<void>;
}

export function ApprovalQueuePanel({ pending, onDecide }: ApprovalQueuePanelProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleAction = async (id: string, decision: 'approve' | 'deny') => {
    setBusyId(id);
    try {
      await onDecide(id, decision);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      className={`panel-frame rounded-xl ${
        pending.length > 0 ? 'border-[#FFB020]/60 shadow-[0_0_24px_rgba(255,176,32,0.12)]' : ''
      }`}
    >
      <div className="flex items-center justify-between border-b border-[#1F2733] px-5 py-3.5">
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${
              pending.length > 0 ? 'animate-pulse bg-[#FFB020]' : 'bg-[#10F29A]'
            }`}
          />
          <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-[#E6EDF3]">
            HITL Approval Gate
          </h2>
        </div>
        <span className="font-mono-code rounded bg-[#1A212B] px-2 py-0.5 text-[11px] text-[#FFB020]">
          {pending.length} pending
        </span>
      </div>

      {pending.length === 0 ? (
        <div className="px-5 py-6 font-mono-code text-xs text-[#7D899B]">
          No paused tool calls. Lethal Trifecta escalations and{' '}
          <code className="text-[#E6EDF3]">approve</code>-gated sinks appear here live.
        </div>
      ) : (
        <div className="space-y-3 p-4">
          {pending.map((item) => (
            <div key={item.id} className="rounded-lg border border-[#FFB020]/40 bg-[#17130C] p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono-code text-xs font-semibold text-[#FFB020]">
                    {item.server}.{item.tool}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#E6EDF3]">{item.reason}</p>
                </div>
                <span className="font-mono-code text-[10px] text-[#9BA7B8]">{item.id}</span>
              </div>

              {item.causalTrail.length > 0 && (
                <div className="mt-3 space-y-1 border-t border-[#2E2618] pt-2.5 font-mono-code text-[11px]">
                  <div className="text-[10px] uppercase tracking-wider text-[#B69B66]">
                    Causal Taint Path
                  </div>
                  {item.causalTrail.map((step) => (
                    <div key={`${item.id}-${step.step}`} className="text-[#D6C6A5]">
                      {step.step}. {step.server}.{step.tool} [{step.tags.join(', ')}]
                    </div>
                  ))}
                </div>
              )}

              <pre className="mt-3 max-h-28 overflow-auto rounded bg-[#0C0F14] p-2.5 font-mono-code text-[11px] text-[#B9C5D4]">
                {JSON.stringify(item.redactedArgs, null, 2)}
              </pre>

              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void handleAction(item.id, 'approve')}
                  className="font-mono-code flex-1 cursor-pointer rounded bg-[#10F29A] px-3 py-1.5 text-xs font-semibold text-[#06150E] transition hover:bg-[#3BF7AE] disabled:opacity-50"
                >
                  Approve Call
                </button>
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void handleAction(item.id, 'deny')}
                  className="font-mono-code flex-1 cursor-pointer rounded border border-[#FF3B5C]/50 bg-[#FF3B5C]/15 px-3 py-1.5 text-xs font-semibold text-[#FF7A91] transition hover:bg-[#FF3B5C]/25 disabled:opacity-50"
                >
                  Deny &amp; Block
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
