import type { CapabilityTag, TaintDecision, ToolRecord } from '../types';

/**
 * Runtime Lethal Trifecta taint-tracking contract.
 * Week 1 provides capability inference and a permissive/passthrough default;
 * Week 3 adds stateful session/script taint FSM enforcement and HITL escalation.
 */
export interface TaintEngine {
  evaluateCall(params: {
    sessionId: string;
    server: string;
    tool: string;
    capabilities: CapabilityTag[];
    configuredAction?: 'allow' | 'approve' | 'deny';
  }): TaintDecision;

  resetSession(sessionId: string): void;
}

/**
 * Baseline Week 1 TaintEngine that tracks observed capability trails and respects explicit `deny` policies.
 * Week 3 replaces/extends this with full Lethal Trifecta runtime escalation and HITL gating.
 */
export class PassthroughTaintEngine implements TaintEngine {
  private readonly sessionTrails = new Map<
    string,
    Array<{ step: number; server: string; tool: string; tags: CapabilityTag[] }>
  >();

  evaluateCall(params: {
    sessionId: string;
    server: string;
    tool: string;
    capabilities: CapabilityTag[];
    configuredAction?: 'allow' | 'approve' | 'deny';
  }): TaintDecision {
    const trail = this.sessionTrails.get(params.sessionId) ?? [];
    trail.push({
      step: trail.length + 1,
      server: params.server,
      tool: params.tool,
      tags: [...params.capabilities],
    });
    this.sessionTrails.set(params.sessionId, trail);

    const untrusted = trail.some((entry) => entry.tags.includes('untrustedInput'));
    const sensitive = trail.some((entry) => entry.tags.includes('sensitiveRead'));

    if (params.configuredAction === 'deny') {
      return {
        allowed: false,
        action: 'deny',
        taintState: { untrusted, sensitive },
        causalTrail: [...trail],
        reason: `Tool "${params.server}.${params.tool}" is blocked by policy (deny).`,
      };
    }

    return {
      allowed: true,
      action: params.configuredAction ?? 'allow',
      taintState: { untrusted, sensitive },
      causalTrail: [...trail],
    };
  }

  resetSession(sessionId: string): void {
    this.sessionTrails.delete(sessionId);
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
