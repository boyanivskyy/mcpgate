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
