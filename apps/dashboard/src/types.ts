export type CapabilityTag = 'untrustedInput' | 'sensitiveRead' | 'externalSink';

export interface DownstreamStatus {
  server: string;
  transport: 'stdio' | 'http';
  status: 'connected' | 'disconnected' | 'error';
  toolCount: number;
  error?: string;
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

export interface FinOpsSnapshot {
  traceId: string;
  sessionId: string;
  totalTools: number;
  baselineSchemaTokens: number;
  exposedSchemaTokens: number;
  schemaTokensSaved: number;
  schemaSavingsPercent: number;
  pendingApprovals: number;
  metrics: GatewayMetricsSnapshot;
  servers: DownstreamStatus[];
}

export interface CausalStep {
  step: number;
  server: string;
  tool: string;
  tags: CapabilityTag[];
}

export interface TraceEventRecord {
  id: string;
  traceId: string;
  sessionId: string;
  timestampMs: number;
  kind:
    | 'discover'
    | 'call_tool'
    | 'pinned_tool'
    | 'run_code'
    | 'inspect_handle'
    | 'policy_block'
    | 'hitl_resolved';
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
  causalTrail?: CausalStep[];
}

export interface PendingApproval {
  id: string;
  sessionId: string;
  server: string;
  tool: string;
  redactedArgs: Record<string, unknown>;
  reason: string;
  capabilities: CapabilityTag[];
  causalTrail: CausalStep[];
  createdAt: number;
  expiresAt: number;
}

export interface LockfileStatus {
  locked: boolean;
  ok: boolean;
  toolCount?: number;
  unchanged?: string[];
  mutated: Array<{
    fullName: string;
    previousHash: string;
    currentHash: string;
    previousDescription: string;
    currentDescription: string;
    descriptionChanged: boolean;
    schemaChanged: boolean;
  }>;
  added: Array<{ fullName: string }>;
  removed: Array<{ fullName: string }>;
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

export interface TraceReplayReport {
  traceId: string;
  ok: boolean;
  totalSteps: number;
  matchedSteps: number;
  mismatchedSteps: number;
  steps: Array<{
    eventId: string;
    kind: string;
    matched: boolean;
    detail: string;
  }>;
}
