import { randomUUID } from 'node:crypto';
import { redactSecrets } from '../shaper/redactor';
import type { CapabilityTag, TaintDecision } from '../types';

export type TraceEventKind =
  | 'discover'
  | 'call_tool'
  | 'pinned_tool'
  | 'run_code'
  | 'inspect_handle'
  | 'policy_block'
  | 'hitl_resolved';

export interface RecordedDownstreamFixture {
  step: number;
  server: string;
  tool: string;
  args: Record<string, unknown>;
  response: unknown;
  isError: boolean;
  durationMs: number;
  rawTokens: number;
}

export interface TraceEventRecord {
  id: string;
  traceId: string;
  sessionId: string;
  timestampMs: number;
  kind: TraceEventKind;
  server?: string;
  tool?: string;
  query?: string;
  code?: string;
  args?: Record<string, unknown>;
  ok: boolean;
  durationMs: number;
  tokensSaved: number;
  offloadTokensSaved: number;
  errorCode?: string;
  errorMessage?: string;
  subcalls?: Array<{
    server: string;
    tool: string;
    durationMs: number;
    rawTokens: number;
  }>;
  causalTrail?: TaintDecision['causalTrail'];
  capabilities?: CapabilityTag[];
  fixtures?: RecordedDownstreamFixture[];
}

export interface StoredTraceSummary {
  traceId: string;
  sessionId: string;
  createdAt: number;
  updatedAt: number;
  eventCount: number;
  blockedCount: number;
  intermediateTokensSaved: number;
  offloadTokensSaved: number;
}

export interface StoredTraceDetail extends StoredTraceSummary {
  events: TraceEventRecord[];
}

export interface TraceStore {
  saveTraceEvent(event: TraceEventRecord): Promise<void>;
  listTraces(limit?: number): Promise<StoredTraceSummary[]>;
  getTrace(traceId: string): Promise<StoredTraceDetail | undefined>;
  listRecentEvents(limit?: number): Promise<TraceEventRecord[]>;
}

export interface GatewayMetricsSnapshot {
  totalEvents: number;
  discoverCalls: number;
  codeModeCalls: number;
  directToolCalls: number;
  inspectHandleCalls: number;
  blockedThreats: number;
  intermediateTokensSaved: number;
  offloadTokensSaved: number;
  p95DurationMs: number;
}

export type TraceEventListener = (event: TraceEventRecord) => void;

/**
 * In-memory TraceStore fallback for ephemeral or unit-test sessions.
 */
export class InMemoryTraceStore implements TraceStore {
  private readonly eventsByTrace = new Map<string, TraceEventRecord[]>();
  private readonly allEvents: TraceEventRecord[] = [];

  async saveTraceEvent(event: TraceEventRecord): Promise<void> {
    this.allEvents.push(event);
    const list = this.eventsByTrace.get(event.traceId) ?? [];
    list.push(event);
    this.eventsByTrace.set(event.traceId, list);
  }

  async listTraces(limit = 50): Promise<StoredTraceSummary[]> {
    const summaries: StoredTraceSummary[] = [];
    for (const [traceId, events] of this.eventsByTrace) {
      const first = events[0];
      const last = events[events.length - 1];
      if (!first || !last) continue;
      summaries.push({
        traceId,
        sessionId: first.sessionId,
        createdAt: first.timestampMs,
        updatedAt: last.timestampMs,
        eventCount: events.length,
        blockedCount: events.filter((e) => e.kind === 'policy_block').length,
        intermediateTokensSaved: events.reduce((s, e) => s + e.tokensSaved, 0),
        offloadTokensSaved: events.reduce((s, e) => s + e.offloadTokensSaved, 0),
      });
    }
    return summaries.toSorted((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
  }

  async getTrace(traceId: string): Promise<StoredTraceDetail | undefined> {
    const events = this.eventsByTrace.get(traceId);
    if (!events || events.length === 0) {
      return undefined;
    }
    const first = events[0]!;
    const last = events[events.length - 1]!;
    return {
      traceId,
      sessionId: first.sessionId,
      createdAt: first.timestampMs,
      updatedAt: last.timestampMs,
      eventCount: events.length,
      blockedCount: events.filter((e) => e.kind === 'policy_block').length,
      intermediateTokensSaved: events.reduce((s, e) => s + e.tokensSaved, 0),
      offloadTokensSaved: events.reduce((s, e) => s + e.offloadTokensSaved, 0),
      events: [...events],
    };
  }

  async listRecentEvents(limit = 100): Promise<TraceEventRecord[]> {
    return this.allEvents.slice(-limit).toReversed();
  }
}

function computeP95(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = values.toSorted((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  return Math.round(sorted[index] ?? 0);
}

/**
 * Records sanitized session traces, downstream fixtures, and live FinOps telemetry
 * without ever persisting raw secrets.
 */
export class TraceRecorder {
  readonly traceId: string;
  private readonly sessionId: string;
  private readonly store: TraceStore;
  private readonly listeners = new Set<TraceEventListener>();
  private readonly durations: number[] = [];
  private metrics: Omit<GatewayMetricsSnapshot, 'p95DurationMs'> = {
    totalEvents: 0,
    discoverCalls: 0,
    codeModeCalls: 0,
    directToolCalls: 0,
    inspectHandleCalls: 0,
    blockedThreats: 0,
    intermediateTokensSaved: 0,
    offloadTokensSaved: 0,
  };

  constructor(options: { sessionId: string; traceId?: string; store?: TraceStore }) {
    this.sessionId = options.sessionId;
    this.traceId = options.traceId ?? `trace_${randomUUID().slice(0, 10)}`;
    this.store = options.store ?? new InMemoryTraceStore();
  }

  subscribe(listener: TraceEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async record(
    input: Omit<TraceEventRecord, 'id' | 'traceId' | 'sessionId' | 'timestampMs'>,
  ): Promise<TraceEventRecord> {
    const sanitized = redactSecrets(input).value;
    const event: TraceEventRecord = {
      id: `evt_${randomUUID().slice(0, 8)}`,
      traceId: this.traceId,
      sessionId: this.sessionId,
      timestampMs: Date.now(),
      ...sanitized,
    };

    this.metrics.totalEvents += 1;
    if (event.kind === 'discover') this.metrics.discoverCalls += 1;
    if (event.kind === 'run_code') this.metrics.codeModeCalls += 1;
    if (event.kind === 'call_tool' || event.kind === 'pinned_tool') {
      this.metrics.directToolCalls += 1;
    }
    if (event.kind === 'inspect_handle') this.metrics.inspectHandleCalls += 1;
    if (event.kind === 'policy_block') this.metrics.blockedThreats += 1;
    this.metrics.intermediateTokensSaved += event.tokensSaved;
    this.metrics.offloadTokensSaved += event.offloadTokensSaved;

    this.durations.push(event.durationMs);
    if (this.durations.length > 500) {
      this.durations.shift();
    }

    await this.store.saveTraceEvent(event);

    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Isolate subscriber errors from request path.
      }
    }

    return event;
  }

  getMetrics(): GatewayMetricsSnapshot {
    return {
      ...this.metrics,
      p95DurationMs: computeP95(this.durations),
    };
  }

  /**
   * Computes metrics aggregated across persisted store events (including other stdio/hook processes
   * writing to the same SQLite database).
   */
  async getAggregatedMetrics(limit = 500): Promise<GatewayMetricsSnapshot> {
    const events = await this.store.listRecentEvents(limit);
    if (events.length === 0) {
      return this.getMetrics();
    }

    let discoverCalls = 0;
    let codeModeCalls = 0;
    let directToolCalls = 0;
    let inspectHandleCalls = 0;
    let blockedThreats = 0;
    let intermediateTokensSaved = 0;
    let offloadTokensSaved = 0;
    const durations: number[] = [];

    for (const event of events) {
      if (event.kind === 'discover') discoverCalls += 1;
      if (event.kind === 'run_code') codeModeCalls += 1;
      if (event.kind === 'call_tool' || event.kind === 'pinned_tool') directToolCalls += 1;
      if (event.kind === 'inspect_handle') inspectHandleCalls += 1;
      if (event.kind === 'policy_block') blockedThreats += 1;
      intermediateTokensSaved += event.tokensSaved;
      offloadTokensSaved += event.offloadTokensSaved;
      durations.push(event.durationMs);
    }

    return {
      totalEvents: events.length,
      discoverCalls,
      codeModeCalls,
      directToolCalls,
      inspectHandleCalls,
      blockedThreats,
      intermediateTokensSaved,
      offloadTokensSaved,
      p95DurationMs: computeP95(durations),
    };
  }

  getStore(): TraceStore {
    return this.store;
  }
}
