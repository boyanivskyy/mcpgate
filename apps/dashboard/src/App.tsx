import { useCallback, useEffect, useState } from 'react';
import { ApprovalQueuePanel } from './components/ApprovalQueuePanel';
import { ExecutionWaterfall } from './components/ExecutionWaterfall';
import { FinOpsHero } from './components/FinOpsHero';
import { SecurityReplayPanel } from './components/SecurityReplayPanel';
import type {
  FinOpsSnapshot,
  LockfileStatus,
  PendingApproval,
  StoredTraceSummary,
  TraceEventRecord,
  TraceReplayReport,
} from './types';

async function requestTraceReplay(traceId: string): Promise<TraceReplayReport> {
  const res = await fetch(`/api/traces/${encodeURIComponent(traceId)}/replay`, {
    method: 'POST',
  });
  return (await res.json()) as TraceReplayReport;
}

export function App() {
  const [sseConnected, setSseConnected] = useState(false);
  const [metrics, setMetrics] = useState<FinOpsSnapshot | null>(null);
  const [events, setEvents] = useState<TraceEventRecord[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<PendingApproval[]>([]);
  const [lockfile, setLockfile] = useState<LockfileStatus | null>(null);
  const [traces, setTraces] = useState<StoredTraceSummary[]>([]);

  const refreshAuxiliary = useCallback(async () => {
    try {
      const [lockRes, tracesRes] = await Promise.all([
        fetch('/api/lockfile'),
        fetch('/api/traces'),
      ]);
      if (lockRes.ok) {
        setLockfile((await lockRes.json()) as LockfileStatus);
      }
      if (tracesRes.ok) {
        const body = (await tracesRes.json()) as { traces: StoredTraceSummary[] };
        setTraces(body.traces);
      }
    } catch {
      // Gateway may still be starting; SSE will keep retrying.
    }
  }, []);

  useEffect(() => {
    void refreshAuxiliary();

    const source = new EventSource('/api/stream');
    source.addEventListener('open', () => setSseConnected(true));
    source.addEventListener('error', () => setSseConnected(false));

    source.addEventListener('init', (ev: MessageEvent<string>) => {
      setSseConnected(true);
      const data = JSON.parse(ev.data) as {
        metrics: FinOpsSnapshot;
        recentEvents: TraceEventRecord[];
        pendingApprovals: PendingApproval[];
      };
      setMetrics(data.metrics);
      setEvents(data.recentEvents);
      setPendingApprovals(data.pendingApprovals);
    });

    source.addEventListener('trace_event', (ev: MessageEvent<string>) => {
      const data = JSON.parse(ev.data) as {
        event: TraceEventRecord;
        metrics: FinOpsSnapshot;
      };
      setMetrics(data.metrics);
      setEvents((prev) => [data.event, ...prev].slice(0, 100));
      void refreshAuxiliary();
    });

    source.addEventListener('approval_event', (ev: MessageEvent<string>) => {
      const data = JSON.parse(ev.data) as {
        pendingApprovals: PendingApproval[];
      };
      setPendingApprovals(data.pendingApprovals);
    });

    return () => {
      source.close();
    };
  }, [refreshAuxiliary]);

  const handleApprovalDecision = async (
    id: string,
    decision: 'approve' | 'deny',
  ): Promise<void> => {
    await fetch(`/api/approvals/${encodeURIComponent(id)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, reviewer: 'dashboard-operator' }),
    });
    const res = await fetch('/api/approvals');
    if (res.ok) {
      const body = (await res.json()) as { pending: PendingApproval[] };
      setPendingApprovals(body.pending);
    }
  };

  return (
    <div className="min-h-screen px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-[1380px] space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1F2733] pb-5">
          <div>
            <div className="flex items-center gap-3">
              <span className="font-mono-code rounded border border-[#10F29A]/40 bg-[#10F29A]/10 px-2 py-0.5 text-xs font-semibold text-[#10F29A]">
                toolward
              </span>
              <h1 className="text-xl font-bold tracking-tight text-[#E6EDF3]">
                Wasm Code-Mode &amp; Toxic-Flow Telemetry
              </h1>
            </div>
            <p className="mt-1 font-mono-code text-xs text-[#7D899B]">
              Session {metrics?.traceId ?? 'connecting…'} · Streamable HTTP MCP + Runtime Lethal
              Trifecta Firewall
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono-code text-[11px]">
            {(metrics?.servers ?? []).map((srv) => (
              <span
                key={srv.server}
                className={`rounded border px-2.5 py-1 ${
                  srv.status === 'connected'
                    ? 'border-[#1F2B38] bg-[#121821] text-[#C6D3E3]'
                    : 'border-[#FF3B5C]/40 bg-[#FF3B5C]/10 text-[#FF8FA3]'
                }`}
              >
                {srv.server} ({srv.toolCount})
              </span>
            ))}
            <span
              className={`flex items-center gap-1.5 rounded border px-2.5 py-1 ${
                sseConnected
                  ? 'border-[#10F29A]/40 bg-[#10F29A]/10 text-[#10F29A]'
                  : 'border-[#FFB020]/40 bg-[#FFB020]/10 text-[#FFB020]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  sseConnected ? 'bg-[#10F29A]' : 'animate-pulse bg-[#FFB020]'
                }`}
              />
              {sseConnected ? 'SSE LIVE' : 'CONNECTING'}
            </span>
          </div>
        </header>

        <FinOpsHero metrics={metrics} />

        <main className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <ExecutionWaterfall events={events} />
          </div>
          <aside className="space-y-6 lg:col-span-4">
            <ApprovalQueuePanel pending={pendingApprovals} onDecide={handleApprovalDecision} />
            <SecurityReplayPanel
              lockfile={lockfile}
              traces={traces}
              onReplayTrace={requestTraceReplay}
            />
          </aside>
        </main>
      </div>
    </div>
  );
}
