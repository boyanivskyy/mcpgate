import { useState } from 'react';
import type { LockfileStatus, StoredTraceSummary, TraceReplayReport } from '../types';

interface SecurityReplayPanelProps {
  lockfile: LockfileStatus | null;
  traces: StoredTraceSummary[];
  onReplayTrace: (traceId: string) => Promise<TraceReplayReport>;
}

export function SecurityReplayPanel({ lockfile, traces, onReplayTrace }: SecurityReplayPanelProps) {
  const [replayingId, setReplayingId] = useState<string | null>(null);
  const [lastReplay, setLastReplay] = useState<TraceReplayReport | null>(null);

  const runReplay = async (traceId: string) => {
    setReplayingId(traceId);
    try {
      const report = await onReplayTrace(traceId);
      setLastReplay(report);
    } finally {
      setReplayingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <section className="panel-frame rounded-xl p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-[#E6EDF3]">
            Lockfile Shield
          </h2>
          {lockfile?.locked ? (
            <span
              className={`font-mono-code rounded border px-2 py-0.5 text-[10px] font-semibold ${
                lockfile.ok
                  ? 'border-[#10F29A]/40 bg-[#10F29A]/15 text-[#10F29A]'
                  : 'border-[#FF3B5C]/50 bg-[#FF3B5C]/15 text-[#FF3B5C]'
              }`}
            >
              {lockfile.ok ? 'SHA-256 VERIFIED' : `${lockfile.mutated.length} RUG-PULL`}
            </span>
          ) : (
            <span className="font-mono-code rounded border border-[#2C3645] bg-[#161C25] px-2 py-0.5 text-[10px] text-[#7D899B]">
              NO LOCKFILE
            </span>
          )}
        </div>

        {lockfile && lockfile.mutated.length > 0 ? (
          <div className="mt-3 space-y-2 font-mono-code text-[11px]">
            {lockfile.mutated.map((m) => (
              <div
                key={m.fullName}
                className="rounded border border-[#FF3B5C]/40 bg-[#FF3B5C]/10 p-2.5"
              >
                <div className="font-semibold text-[#FF7A91]">{m.fullName}</div>
                <div className="mt-1 text-[#9BA7B8]">
                  {m.previousHash.slice(0, 10)} → {m.currentHash.slice(0, 10)}
                </div>
                {m.descriptionChanged && (
                  <div className="mt-1.5 space-y-0.5 text-[10px]">
                    <div className="text-[#FF8FA3]">- {m.previousDescription}</div>
                    <div className="text-[#10F29A]">+ {m.currentDescription}</div>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2.5 font-mono-code text-xs text-[#7D899B]">
            {lockfile?.locked
              ? `${lockfile.unchanged?.length ?? 0} locked tool schemas match SHA-256 digests.`
              : 'Run `toolward lock approve` to pin tool schema digests.'}
          </p>
        )}
      </section>

      <section className="panel-frame rounded-xl p-5">
        <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-[#E6EDF3]">
          Deterministic Trace Replay
        </h2>

        {traces.length === 0 ? (
          <p className="mt-2.5 font-mono-code text-xs text-[#7D899B]">
            No recorded traces persisted yet.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {traces.slice(0, 5).map((trace) => (
              <div
                key={trace.traceId}
                className="flex items-center justify-between gap-2 rounded border border-[#1E2632] bg-[#11161D] px-3 py-2"
              >
                <div className="min-w-0 font-mono-code">
                  <div className="truncate text-xs text-[#E6EDF3]">{trace.traceId}</div>
                  <div className="text-[10px] text-[#7D899B]">
                    {trace.eventCount} events · {trace.blockedCount} blocked
                  </div>
                </div>
                <button
                  type="button"
                  disabled={replayingId === trace.traceId}
                  onClick={() => void runReplay(trace.traceId)}
                  className="font-mono-code shrink-0 cursor-pointer rounded border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-2.5 py-1 text-[11px] text-[#38BDF8] transition hover:bg-[#38BDF8]/20 disabled:opacity-50"
                >
                  {replayingId === trace.traceId ? 'Running…' : 'Replay'}
                </button>
              </div>
            ))}
          </div>
        )}

        {lastReplay && (
          <div className="mt-3 rounded border border-[#1F2733] bg-[#0B0E12] p-3 font-mono-code text-[11px]">
            <div className="flex items-center justify-between">
              <span className="text-[#9BA7B8]">{lastReplay.traceId}</span>
              <span
                className={
                  lastReplay.ok ? 'font-semibold text-[#10F29A]' : 'font-semibold text-[#FF3B5C]'
                }
              >
                {lastReplay.ok ? 'PASS' : 'DRIFT'} ({lastReplay.matchedSteps}/
                {lastReplay.totalSteps})
              </span>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
