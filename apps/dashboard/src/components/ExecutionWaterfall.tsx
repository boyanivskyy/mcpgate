import { useState } from 'react';
import type { TraceEventRecord } from '../types';

interface ExecutionWaterfallProps {
  events: TraceEventRecord[];
}

const KIND_STYLES: Record<TraceEventRecord['kind'], { label: string; badge: string }> = {
  discover: { label: 'DISCOVER', badge: 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/30' },
  run_code: { label: 'WASM CODE', badge: 'bg-[#10F29A]/15 text-[#10F29A] border-[#10F29A]/30' },
  call_tool: { label: 'CALL TOOL', badge: 'bg-[#A78BFA]/15 text-[#C4B5FD] border-[#A78BFA]/30' },
  pinned_tool: { label: 'PINNED', badge: 'bg-[#60A5FA]/15 text-[#93C5FD] border-[#60A5FA]/30' },
  inspect_handle: {
    label: 'INSPECT',
    badge: 'bg-[#2DD4BF]/15 text-[#5EEAD4] border-[#2DD4BF]/30',
  },
  policy_block: {
    label: 'BLOCKED',
    badge: 'bg-[#FF3B5C]/15 text-[#FF3B5C] border-[#FF3B5C]/40',
  },
  hitl_resolved: {
    label: 'HITL',
    badge: 'bg-[#FFB020]/15 text-[#FFB020] border-[#FFB020]/35',
  },
};

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-US', { hour12: false });
}

export function ExecutionWaterfall({ events }: ExecutionWaterfallProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'run_code' | 'policy_block'>('all');

  const visible = events.filter((ev) => {
    if (filter === 'all') return true;
    return ev.kind === filter;
  });

  return (
    <section className="panel-frame flex flex-col rounded-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2733] px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-[#E6EDF3]">
            Live Execution Waterfall
          </h2>
          <span className="font-mono-code rounded bg-[#1A212B] px-2 py-0.5 text-[11px] text-[#7D899B]">
            {visible.length} events
          </span>
        </div>

        <div className="flex items-center gap-1.5 font-mono-code text-[11px]">
          {(['all', 'run_code', 'policy_block'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`cursor-pointer rounded border px-2.5 py-1 transition ${
                filter === tab
                  ? 'border-[#10F29A]/50 bg-[#10F29A]/15 text-[#10F29A]'
                  : 'border-[#252F3D] bg-[#12171E] text-[#7D899B] hover:text-[#E6EDF3]'
              }`}
            >
              {tab === 'all' ? 'ALL' : tab === 'run_code' ? 'WASM' : 'THREATS'}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="px-5 py-12 text-center font-mono-code text-xs text-[#7D899B]">
          Waiting for MCP gateway traffic on <span className="text-[#E6EDF3]">/mcp</span> or stdio…
        </div>
      ) : (
        <ul className="divide-y divide-[#1A222D]">
          {visible.map((ev) => {
            const meta = KIND_STYLES[ev.kind];
            const isOpen = expandedId === ev.id;
            const title =
              ev.kind === 'discover'
                ? `query="${ev.query ?? ''}"`
                : ev.kind === 'run_code'
                  ? `Wasm isolate (${ev.subcalls?.length ?? 0} sub-calls)`
                  : ev.server && ev.tool
                    ? `${ev.server}.${ev.tool}`
                    : ev.kind;

            return (
              <li key={ev.id} className="transition hover:bg-[#141A22]">
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : ev.id)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-3 text-left"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="font-mono-code text-[11px] text-[#647082]">
                      {formatTime(ev.timestampMs)}
                    </span>
                    <span
                      className={`font-mono-code shrink-0 rounded border px-2 py-0.5 text-[10px] font-medium ${meta.badge}`}
                    >
                      {meta.label}
                    </span>
                    <span className="font-mono-code truncate text-xs text-[#E6EDF3]">{title}</span>
                  </div>

                  <div className="flex shrink-0 items-center gap-3 font-mono-code text-[11px]">
                    {ev.tokensSaved + ev.offloadTokensSaved > 0 && (
                      <span className="text-[#10F29A]">
                        -{(ev.tokensSaved + ev.offloadTokensSaved).toLocaleString()} tok
                      </span>
                    )}
                    <span className="text-[#7D899B]">{ev.durationMs}ms</span>
                    <span className="text-[#566173]">{isOpen ? '▾' : '▸'}</span>
                  </div>
                </button>

                {isOpen && (
                  <div className="space-y-3 border-t border-[#1A222D] bg-[#0B0E12] px-5 py-3.5 font-mono-code text-xs">
                    {ev.errorMessage && (
                      <div className="rounded border border-[#FF3B5C]/40 bg-[#FF3B5C]/10 px-3 py-2 text-[#FF8FA3]">
                        [{ev.errorCode ?? 'ERROR'}] {ev.errorMessage}
                      </div>
                    )}

                    {ev.code && (
                      <div>
                        <div className="mb-1 text-[10px] uppercase tracking-widest text-[#7D899B]">
                          Wasm Script
                        </div>
                        <pre className="overflow-x-auto rounded border border-[#1E2631] bg-[#0E1217] p-3 text-[11px] text-[#D1DCE8]">
                          {ev.code.trim()}
                        </pre>
                      </div>
                    )}

                    {ev.subcalls && ev.subcalls.length > 0 && (
                      <div>
                        <div className="mb-1.5 text-[10px] uppercase tracking-widest text-[#7D899B]">
                          Nested Wasm IPC Sub-Calls
                        </div>
                        <div className="space-y-1">
                          {ev.subcalls.map((sc, idx) => (
                            <div
                              key={`${ev.id}-sc-${idx}`}
                              className="flex items-center justify-between rounded bg-[#12171E] px-2.5 py-1.5 text-[11px]"
                            >
                              <span className="text-[#38BDF8]">
                                mcp.{sc.server}.{sc.tool}()
                              </span>
                              <span className="text-[#7D899B]">
                                {sc.rawTokens.toLocaleString()} raw tok · {sc.durationMs}ms
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {ev.causalTrail && ev.causalTrail.length > 0 && (
                      <div>
                        <div className="mb-1 text-[10px] uppercase tracking-widest text-[#FFB020]">
                          Causal Taint Trail
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {ev.causalTrail.map((step) => (
                            <span
                              key={`${ev.id}-ct-${step.step}`}
                              className="rounded border border-[#2A3342] bg-[#141A23] px-2 py-0.5 text-[#D1DCE8]"
                            >
                              {step.step}. {step.server}.{step.tool}{' '}
                              <span className="text-[#FFB020]">[{step.tags.join(',')}]</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
