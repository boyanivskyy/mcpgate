import type { CapabilityTag, PolicyAction, TaintDecision, ToolRecord } from '../types';

export interface TaintEvaluateParams {
  sessionId: string;
  server: string;
  tool: string;
  capabilities: CapabilityTag[];
  configuredAction?: PolicyAction;
}

/**
 * Runtime Lethal Trifecta taint-tracking contract.
 */
export interface TaintEngine {
  evaluateCall(params: TaintEvaluateParams): TaintDecision;
  resetSession(sessionId: string): void;
}

export interface RuntimeTaintEngineOptions {
  enabled?: boolean;
  onViolation?: PolicyAction;
  taintTtlSeconds?: number;
  now?: () => number;
}

interface SessionTrailEntry {
  step: number;
  server: string;
  tool: string;
  tags: CapabilityTag[];
  timestampMs: number;
}

/**
 * Stateful runtime Lethal Trifecta taint engine.
 * Tracks sliding-TTL `untrustedInput` and `sensitiveRead` observations per session and
 * automatically escalates subsequent `externalSink` calls with a causal trail.
 */
export class RuntimeTaintEngine implements TaintEngine {
  private readonly enabled: boolean;
  private readonly onViolation: PolicyAction;
  private readonly taintTtlMs: number;
  private readonly now: () => number;
  private readonly sessions = new Map<string, SessionTrailEntry[]>();

  constructor(options: RuntimeTaintEngineOptions = {}) {
    this.enabled = options.enabled ?? true;
    this.onViolation = options.onViolation ?? 'approve';
    this.taintTtlMs = (options.taintTtlSeconds ?? 900) * 1000;
    this.now = options.now ?? Date.now;
  }

  private getActiveEntries(sessionId: string, nowMs: number): SessionTrailEntry[] {
    const existing = this.sessions.get(sessionId);
    if (!existing) {
      return [];
    }
    const cutoff = nowMs - this.taintTtlMs;
    const active = existing.filter((entry) => entry.timestampMs > cutoff);
    if (active.length !== existing.length) {
      this.sessions.set(sessionId, active);
    }
    return active;
  }

  evaluateCall(params: TaintEvaluateParams): TaintDecision {
    const nowMs = this.now();
    const active = this.getActiveEntries(params.sessionId, nowMs);

    const candidateEntry: SessionTrailEntry = {
      step: active.length + 1,
      server: params.server,
      tool: params.tool,
      tags: [...params.capabilities],
      timestampMs: nowMs,
    };

    const untrustedEntries = active.filter((e) => e.tags.includes('untrustedInput'));
    const sensitiveEntries = active.filter((e) => e.tags.includes('sensitiveRead'));

    const hasUntrusted =
      untrustedEntries.length > 0 || params.capabilities.includes('untrustedInput');
    const hasSensitive =
      sensitiveEntries.length > 0 || params.capabilities.includes('sensitiveRead');
    const isExternalSink = params.capabilities.includes('externalSink');

    const fullTrail = [...active, candidateEntry].map(({ step, server, tool, tags }) => ({
      step,
      server,
      tool,
      tags,
    }));

    if (params.configuredAction === 'deny') {
      return {
        allowed: false,
        action: 'deny',
        taintState: { untrusted: hasUntrusted, sensitive: hasSensitive },
        causalTrail: fullTrail,
        reason: `Tool "${params.server}.${params.tool}" is blocked by policy (deny).`,
      };
    }

    if (
      this.enabled &&
      isExternalSink &&
      hasUntrusted &&
      hasSensitive &&
      this.onViolation !== 'allow'
    ) {
      const untrustedSource =
        untrustedEntries[0] !== undefined
          ? `${untrustedEntries[0].server}.${untrustedEntries[0].tool}`
          : `${params.server}.${params.tool}`;
      const sensitiveSource =
        sensitiveEntries[0] !== undefined
          ? `${sensitiveEntries[0].server}.${sensitiveEntries[0].tool}`
          : `${params.server}.${params.tool}`;

      return {
        allowed: false,
        action: this.onViolation,
        taintState: { untrusted: true, sensitive: true },
        causalTrail: fullTrail,
        reason: `Lethal Trifecta intercepted: untrusted input (${untrustedSource}) × sensitive read (${sensitiveSource}) -> external sink (${params.server}.${params.tool}).`,
      };
    }

    if (params.configuredAction === 'approve') {
      return {
        allowed: false,
        action: 'approve',
        taintState: { untrusted: hasUntrusted, sensitive: hasSensitive },
        causalTrail: fullTrail,
        reason: `Tool "${params.server}.${params.tool}" requires operator approval by policy.`,
      };
    }

    this.sessions.set(params.sessionId, [...active, candidateEntry]);
    return {
      allowed: true,
      action: 'allow',
      taintState: { untrusted: hasUntrusted, sensitive: hasSensitive },
      causalTrail: fullTrail,
    };
  }

  /**
   * Records a call into the session trail after an operator explicitly approves a gated action.
   */
  recordApprovedCall(params: {
    sessionId: string;
    server: string;
    tool: string;
    capabilities: CapabilityTag[];
  }): void {
    const nowMs = this.now();
    const active = this.getActiveEntries(params.sessionId, nowMs);
    active.push({
      step: active.length + 1,
      server: params.server,
      tool: params.tool,
      tags: [...params.capabilities],
      timestampMs: nowMs,
    });
    this.sessions.set(params.sessionId, active);
  }

  getSessionTaintState(sessionId: string): {
    untrusted: boolean;
    sensitive: boolean;
    steps: number;
  } {
    const active = this.getActiveEntries(sessionId, this.now());
    return {
      untrusted: active.some((e) => e.tags.includes('untrustedInput')),
      sensitive: active.some((e) => e.tags.includes('sensitiveRead')),
      steps: active.length,
    };
  }

  resetSession(sessionId: string): void {
    this.sessions.delete(sessionId);
  }
}

/**
 * Permissive TaintEngine that tracks observed capability trails and respects explicit `deny` policies only.
 */
export class PassthroughTaintEngine implements TaintEngine {
  private readonly inner = new RuntimeTaintEngine({ enabled: false });

  evaluateCall(params: TaintEvaluateParams): TaintDecision {
    if (params.configuredAction === 'approve') {
      return this.inner.evaluateCall({
        ...params,
        configuredAction: 'allow',
      });
    }
    return this.inner.evaluateCall(params);
  }

  resetSession(sessionId: string): void {
    this.inner.resetSession(sessionId);
  }
}

/**
 * Infers initial capability tags for a tool using MCP annotations and name/server heuristics.
 */
export function inferToolCapabilities(
  tool: Pick<ToolRecord, 'server' | 'name' | 'description' | 'annotations'>,
  serverDefaultTags: CapabilityTag[] = [],
): CapabilityTag[] {
  const tags = new Set<CapabilityTag>(serverDefaultTags);
  const full = `${tool.server}.${tool.name}`.toLowerCase();
  const desc = tool.description.toLowerCase();

  if (tool.annotations?.openWorldHint) {
    tags.add('untrustedInput');
  }
  if (
    /(playwright|browser|fetch|scrape|web|search|crawl|issue|comment|email|inbox|slack)/.test(full)
  ) {
    if (/(get|read|list|search|fetch|scrape|navigate|open|view)/.test(full)) {
      tags.add('untrustedInput');
    }
  }

  if (
    /(postgres|sqlite|mysql|db|database|filesystem|fs|vault|secret|env|credential|file)/.test(
      full,
    ) ||
    /(database|sql|private|secret|local file|workspace file)/.test(desc)
  ) {
    if (
      tool.annotations?.readOnlyHint ||
      /(read|get|list|query|select|find|inspect|cat|stat)/.test(full)
    ) {
      tags.add('sensitiveRead');
    }
  }

  if (tool.annotations?.destructiveHint || tool.annotations?.readOnlyHint === false) {
    if (
      /(send|post|create|update|delete|write|publish|comment|email|upload|push|execute_write|webhook|notify)/.test(
        full,
      )
    ) {
      tags.add('externalSink');
    }
  } else if (/(send_email|send_message|post_message|create_comment|http_post|webhook)/.test(full)) {
    tags.add('externalSink');
  }

  return [...tags];
}
