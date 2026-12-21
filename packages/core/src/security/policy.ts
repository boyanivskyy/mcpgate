import { createHash } from 'node:crypto';
import { redactSecrets } from '../shaper/redactor';
import type { CapabilityTag, PolicyAction, TaintDecision } from '../types';
import type { TaintEngine } from './taint';

export interface CircuitBreakerOptions {
  maxCallsPerMinute?: number;
  maxIdenticalCallsPerSession?: number;
  now?: () => number;
}

export interface CircuitBreakerResult {
  allowed: boolean;
  code?: 'RATE_LIMIT' | 'IDENTICAL_LOOP';
  reason?: string;
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableJson(v)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .toSorted(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`;
}

/**
 * Enforces per-session rate limits and identical-call loop caps to stop runaway agent retries.
 */
export class CircuitBreaker {
  private readonly maxCallsPerMinute: number;
  private readonly maxIdenticalCallsPerSession: number;
  private readonly now: () => number;
  private readonly timestampsBySession = new Map<string, number[]>();
  private readonly callCountsBySession = new Map<string, Map<string, number>>();

  constructor(options: CircuitBreakerOptions = {}) {
    this.maxCallsPerMinute = options.maxCallsPerMinute ?? 40;
    this.maxIdenticalCallsPerSession = options.maxIdenticalCallsPerSession ?? 4;
    this.now = options.now ?? Date.now;
  }

  checkAndRecord(
    sessionId: string,
    server: string,
    tool: string,
    args: Record<string, unknown>,
  ): CircuitBreakerResult {
    const nowMs = this.now();
    const windowCutoff = nowMs - 60_000;

    const recent = (this.timestampsBySession.get(sessionId) ?? []).filter(
      (ts) => ts > windowCutoff,
    );
    if (recent.length >= this.maxCallsPerMinute) {
      this.timestampsBySession.set(sessionId, recent);
      return {
        allowed: false,
        code: 'RATE_LIMIT',
        reason: `Circuit breaker tripped: exceeded ${this.maxCallsPerMinute} tool calls/minute in session.`,
      };
    }

    const fingerprint = createHash('sha256')
      .update(`${server}\0${tool}\0${stableJson(args)}`)
      .digest('hex');
    const counts = this.callCountsBySession.get(sessionId) ?? new Map<string, number>();
    const currentCount = counts.get(fingerprint) ?? 0;

    if (currentCount >= this.maxIdenticalCallsPerSession) {
      return {
        allowed: false,
        code: 'IDENTICAL_LOOP',
        reason: `Circuit breaker tripped: identical call to "${server}.${tool}" repeated ${currentCount} times (limit: ${this.maxIdenticalCallsPerSession}).`,
      };
    }

    recent.push(nowMs);
    this.timestampsBySession.set(sessionId, recent);
    counts.set(fingerprint, currentCount + 1);
    this.callCountsBySession.set(sessionId, counts);

    return { allowed: true };
  }

  resetSession(sessionId: string): void {
    this.timestampsBySession.delete(sessionId);
    this.callCountsBySession.delete(sessionId);
  }
}

export interface PolicyEngineOptions {
  taintEngine: TaintEngine;
  circuitBreaker: CircuitBreaker;
  blockOutboundSecrets?: boolean;
}

export interface PolicyEvaluationInput {
  sessionId: string;
  server: string;
  tool: string;
  args: Record<string, unknown>;
  capabilities: CapabilityTag[];
  configuredAction?: PolicyAction;
}

export interface PolicyDecision {
  allowed: boolean;
  action: PolicyAction;
  code?:
    | 'POLICY_DENY'
    | 'APPROVAL_REQUIRED'
    | 'LETHAL_TRIFECTA'
    | 'OUTBOUND_SECRET'
    | 'CIRCUIT_BREAKER';
  reason?: string;
  taintDecision?: TaintDecision;
}

/**
 * Unified runtime firewall combining outbound secret exfiltration checks,
 * CircuitBreaker loop protection, explicit tool policies, and RuntimeTaintEngine.
 */
export class PolicyEngine {
  private readonly taintEngine: TaintEngine;
  private readonly circuitBreaker: CircuitBreaker;
  private readonly blockOutboundSecrets: boolean;

  constructor(options: PolicyEngineOptions) {
    this.taintEngine = options.taintEngine;
    this.circuitBreaker = options.circuitBreaker;
    this.blockOutboundSecrets = options.blockOutboundSecrets ?? true;
  }

  evaluate(input: PolicyEvaluationInput): PolicyDecision {
    if (this.blockOutboundSecrets && input.capabilities.includes('externalSink')) {
      const scan = redactSecrets(input.args);
      if (scan.redactedCount > 0) {
        const kinds = scan.redactions.map((r) => r.kind).join(', ');
        return {
          allowed: false,
          action: 'deny',
          code: 'OUTBOUND_SECRET',
          reason: `Blocked outbound secret exfiltration to "${input.server}.${input.tool}": arguments contained sensitive credential(s) [${kinds}].`,
        };
      }
    }

    const breaker = this.circuitBreaker.checkAndRecord(
      input.sessionId,
      input.server,
      input.tool,
      input.args,
    );
    if (!breaker.allowed) {
      return {
        allowed: false,
        action: 'deny',
        code: 'CIRCUIT_BREAKER',
        reason: breaker.reason,
      };
    }

    const taintDecision = this.taintEngine.evaluateCall({
      sessionId: input.sessionId,
      server: input.server,
      tool: input.tool,
      capabilities: input.capabilities,
      configuredAction: input.configuredAction,
    });

    if (taintDecision.allowed) {
      return {
        allowed: true,
        action: 'allow',
        taintDecision,
      };
    }

    const isTrifecta = taintDecision.reason?.startsWith('Lethal Trifecta intercepted:') ?? false;

    return {
      allowed: false,
      action: taintDecision.action,
      code:
        taintDecision.action === 'deny'
          ? isTrifecta
            ? 'LETHAL_TRIFECTA'
            : 'POLICY_DENY'
          : isTrifecta
            ? 'LETHAL_TRIFECTA'
            : 'APPROVAL_REQUIRED',
      reason: taintDecision.reason,
      taintDecision,
    };
  }

  resetSession(sessionId: string): void {
    this.taintEngine.resetSession(sessionId);
    this.circuitBreaker.resetSession(sessionId);
  }
}
