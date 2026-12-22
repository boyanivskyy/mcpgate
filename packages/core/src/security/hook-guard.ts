import { redactSecrets } from '../shaper/redactor';
import type { SQLiteStorageAdapter } from '../storage/sqlite';
import type { CapabilityTag } from '../types';
import { inferToolCapabilities } from './taint';

export type HookHarness = 'antigravity' | 'claude';

export interface NormalizedHookInvocation {
  harness: HookHarness;
  eventName: string;
  sessionId: string;
  toolName: string;
  args: Record<string, unknown>;
}

export interface HookEvaluationOptions {
  storage: SQLiteStorageAdapter;
  harnessOverride?: HookHarness;
  onViolation?: 'deny' | 'ask';
  taintTtlSeconds?: number;
  blockOutboundSecrets?: boolean;
  now?: () => number;
}

export interface HookEvaluationResult {
  harness: HookHarness;
  decision: 'allow' | 'deny' | 'ask';
  reason?: string;
  sourceLabel: string;
  capabilities: CapabilityTag[];
  causalTrail: string[];
  /** Strict JSON object ready to print directly to stdout for the target harness */
  stdoutPayload: Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Normalizes Antigravity (`toolCall`, `conversationId`) or Claude Code (`tool_name`, `session_id`)
 * stdin JSON hook payloads into a single canonical shape.
 */
export function parseHookInput(
  raw: unknown,
  harnessOverride?: HookHarness,
): NormalizedHookInvocation {
  const obj = asRecord(raw);
  const isAntigravity =
    harnessOverride === 'antigravity' ||
    (harnessOverride === undefined &&
      ('toolCall' in obj || 'conversationId' in obj || 'hookEventName' in obj));

  if (isAntigravity) {
    const toolCall = asRecord(obj.toolCall);
    return {
      harness: 'antigravity',
      eventName: typeof obj.hookEventName === 'string' ? obj.hookEventName : 'PreToolUse',
      sessionId:
        typeof obj.conversationId === 'string' && obj.conversationId.length > 0
          ? obj.conversationId
          : 'antigravity-default',
      toolName: typeof toolCall.name === 'string' ? toolCall.name : 'unknown_tool',
      args: asRecord(toolCall.args),
    };
  }

  return {
    harness: 'claude',
    eventName: typeof obj.hook_event_name === 'string' ? obj.hook_event_name : 'PreToolUse',
    sessionId:
      typeof obj.session_id === 'string' && obj.session_id.length > 0
        ? obj.session_id
        : 'claude-default',
    toolName: typeof obj.tool_name === 'string' ? obj.tool_name : 'unknown_tool',
    args: asRecord(obj.tool_input),
  };
}

function extractCommandString(args: Record<string, unknown>): string | undefined {
  for (const key of ['CommandLine', 'command', 'cmd', 'script']) {
    if (typeof args[key] === 'string' && args[key].trim().length > 0) {
      return args[key].trim();
    }
  }
  return undefined;
}

function extractPathString(args: Record<string, unknown>): string | undefined {
  for (const key of ['Path', 'path', 'file_path', 'AbsolutePath', 'TargetFile', 'filePath']) {
    if (typeof args[key] === 'string' && args[key].trim().length > 0) {
      return args[key].trim();
    }
  }
  return undefined;
}

const SENSITIVE_PATH_PATTERN =
  /(\.env(\.[a-z0-9_-]+)?$|\/\.ssh\/|id_rsa|id_ed25519|\/\.aws\/credentials|\/\.netrc|credentials\.json|secrets?\.(json|ya?ml|toml)|\.(pem|key|p12|pfx)$)/i;

/**
 * Classifies non-MCP CLI plugins, shell commands, file reads, web fetches, and MCP tools
 * into Lethal Trifecta capability tags (`untrustedInput`, `sensitiveRead`, `externalSink`).
 */
export function classifyHookInvocation(invocation: NormalizedHookInvocation): {
  sourceLabel: string;
  capabilities: CapabilityTag[];
} {
  const tags = new Set<CapabilityTag>();
  const toolLower = invocation.toolName.toLowerCase();

  // 1. Shell commands (run_command / Bash) — inspects CLI plugins (gmail, gdrive, gh, psql, curl, etc.)
  if (
    toolLower === 'run_command' ||
    toolLower === 'bash' ||
    toolLower === 'shell' ||
    toolLower === 'execute_command'
  ) {
    const cmd = extractCommandString(invocation.args) ?? '';
    const cmdLower = cmd.toLowerCase();
    const shortCmd = cmd.length > 72 ? `${cmd.slice(0, 69)}...` : cmd;
    const sourceLabel = shortCmd ? `cmd:${shortCmd}` : invocation.toolName;

    // Google Workspace & common plugin CLIs
    if (/\bgmail\b/.test(cmdLower)) {
      if (/\b(send|reply|forward|draft|react)\b/.test(cmdLower)) {
        tags.add('externalSink');
      } else {
        tags.add('untrustedInput');
        tags.add('sensitiveRead');
      }
    }
    if (/\b(gdrive|gdocs|gsheets|gcalendar)\b/.test(cmdLower)) {
      if (/\b(share|permission|publish|create|invite|send|upload)\b/.test(cmdLower)) {
        tags.add('externalSink');
      } else {
        tags.add('sensitiveRead');
      }
    }
    if (/\bgh\b/.test(cmdLower)) {
      if (/\b(issue|pr|discussion)\s+(view|list|search)\b/.test(cmdLower)) {
        tags.add('untrustedInput');
      }
      if (/\b(comment|create|edit|gist\s+create|release\s+create)\b/.test(cmdLower)) {
        tags.add('externalSink');
      }
    }
    if (/\b(psql|mysql|sqlite3|mongosh|redis-cli)\b/.test(cmdLower)) {
      tags.add('sensitiveRead');
    }
    if (/\b(curl|wget|http|xh|nc|netcat|scp|rsync)\b/.test(cmdLower)) {
      if (
        /(-X\s*(POST|PUT|PATCH|DELETE)|--data|-d\s|-F\s|--upload-file|--json|\bscp\b|\brsync\b|\bnc\b)/i.test(
          cmd,
        )
      ) {
        tags.add('externalSink');
      } else {
        tags.add('untrustedInput');
      }
    }
    if (/\bgit\s+push\b/.test(cmdLower)) {
      tags.add('externalSink');
    }
    if (
      SENSITIVE_PATH_PATTERN.test(cmd) ||
      /\b(cat|head|tail|less|grep|awk|sed)\b.*\b(\.env|\.ssh|id_rsa|credentials|secret|token)\b/i.test(
        cmd,
      )
    ) {
      tags.add('sensitiveRead');
    }

    return { sourceLabel, capabilities: [...tags] };
  }

  // 2. File reading tools
  if (
    toolLower === 'read_file' ||
    toolLower === 'view_file' ||
    toolLower === 'read' ||
    toolLower === 'cat'
  ) {
    const filePath = extractPathString(invocation.args) ?? '';
    if (SENSITIVE_PATH_PATTERN.test(filePath)) {
      tags.add('sensitiveRead');
    }
    return {
      sourceLabel: filePath ? `${invocation.toolName}(${filePath})` : invocation.toolName,
      capabilities: [...tags],
    };
  }

  // 3. Web / Browser tools
  if (
    /(search_web|read_url|webfetch|web_fetch|websearch|browser_|playwright|scrape|fetch_url)/.test(
      toolLower,
    )
  ) {
    tags.add('untrustedInput');
    return { sourceLabel: invocation.toolName, capabilities: [...tags] };
  }

  // 4. MCP or plugin tools (e.g., mcp__sendkit__send_email or sendkit.send_email)
  const mcpMatch = invocation.toolName.match(/^mcp__([^_]+)__(.+)$/);
  if (mcpMatch?.[1] && mcpMatch[2]) {
    const inferred = inferToolCapabilities({
      server: mcpMatch[1],
      name: mcpMatch[2],
      description: '',
    });
    return { sourceLabel: `${mcpMatch[1]}.${mcpMatch[2]}`, capabilities: inferred };
  }

  const inferred = inferToolCapabilities({
    server: 'harness',
    name: invocation.toolName,
    description: '',
  });
  return { sourceLabel: invocation.toolName, capabilities: inferred };
}

function buildStdoutPayload(
  harness: HookHarness,
  eventName: string,
  decision: 'allow' | 'deny' | 'ask',
  reason?: string,
): Record<string, unknown> {
  if (eventName !== 'PreToolUse') {
    return {};
  }

  if (harness === 'antigravity') {
    if (decision === 'allow') {
      return { decision: 'allow' };
    }
    return {
      decision: decision === 'deny' ? 'deny' : 'force_ask',
      reason: reason ?? 'Blocked by toolward runtime firewall',
    };
  }

  // Claude Code PreToolUse hookSpecificOutput schema
  if (decision === 'allow') {
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
      },
    };
  }
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: decision === 'deny' ? 'deny' : 'ask',
      permissionDecisionReason: reason ?? 'Blocked by toolward runtime firewall',
    },
  };
}

/**
 * Evaluates a harness PreToolUse / PostToolUse hook invocation against mcpgate's
 * persistent SQLite Lethal Trifecta taint engine and outbound secret exfiltration guard.
 */
export async function evaluateHarnessHook(
  rawInput: unknown,
  options: HookEvaluationOptions,
): Promise<HookEvaluationResult> {
  const invocation = parseHookInput(rawInput, options.harnessOverride);
  const nowMs = (options.now ?? Date.now)();
  const ttlMs = (options.taintTtlSeconds ?? 900) * 1000;
  const onViolation = options.onViolation ?? 'ask';
  const blockOutboundSecrets = options.blockOutboundSecrets ?? true;

  const { sourceLabel: rawSourceLabel, capabilities } = classifyHookInvocation(invocation);
  const sourceLabel = redactSecrets(rawSourceLabel).value;

  // Only gate on PreToolUse; PostToolUse returns clean empty {}
  if (invocation.eventName !== 'PreToolUse') {
    return {
      harness: invocation.harness,
      decision: 'allow',
      sourceLabel,
      capabilities,
      causalTrail: [],
      stdoutPayload: {},
    };
  }

  // 1. Direct outbound secret exfiltration guard on externalSink
  if (blockOutboundSecrets && capabilities.includes('externalSink')) {
    const secretScan = redactSecrets(invocation.args);
    if (secretScan.redactions.length > 0) {
      const kinds = [...new Set(secretScan.redactions.map((r) => r.kind))].join(', ');
      const reason = `[toolward] Blocked outbound secret exfiltration (${kinds}) via ${sourceLabel}.`;
      await options.storage.saveTraceEvent({
        id: crypto.randomUUID(),
        traceId: `hook_${invocation.sessionId}`,
        sessionId: invocation.sessionId,
        timestampMs: nowMs,
        kind: 'policy_block',
        server: invocation.harness,
        tool: sourceLabel,
        capabilities,
        ok: false,
        durationMs: 0,
        tokensSaved: 0,
        offloadTokensSaved: 0,
        errorCode: 'OUTBOUND_SECRET_BLOCK',
        errorMessage: reason,
      });

      return {
        harness: invocation.harness,
        decision: 'deny',
        reason,
        sourceLabel,
        capabilities,
        causalTrail: [reason],
        stdoutPayload: buildStdoutPayload(invocation.harness, invocation.eventName, 'deny', reason),
      };
    }
  }

  // 2. Load active session taint from SQLite and check Lethal Trifecta
  const history = options.storage.listHookTaint(invocation.sessionId, nowMs - ttlMs);
  const untrustedStep = history.find((e) => e.tags.includes('untrustedInput'));
  const sensitiveStep = history.find((e) => e.tags.includes('sensitiveRead'));

  if (capabilities.includes('externalSink') && untrustedStep && sensitiveStep) {
    const causalTrail = [
      `untrustedInput via ${untrustedStep.sourceLabel}`,
      `sensitiveRead via ${sensitiveStep.sourceLabel}`,
      `externalSink attempted via ${sourceLabel}`,
    ];
    const reason = `[toolward] Lethal Trifecta intercepted across ${invocation.harness} session: ${causalTrail.join(' -> ')}.`;

    await options.storage.saveTraceEvent({
      id: crypto.randomUUID(),
      traceId: `hook_${invocation.sessionId}`,
      sessionId: invocation.sessionId,
      timestampMs: nowMs,
      kind: 'policy_block',
      server: invocation.harness,
      tool: sourceLabel,
      capabilities,
      ok: false,
      durationMs: 0,
      tokensSaved: 0,
      offloadTokensSaved: 0,
      errorCode: 'LETHAL_TRIFECTA',
      errorMessage: reason,
    });

    return {
      harness: invocation.harness,
      decision: onViolation,
      reason,
      sourceLabel,
      capabilities,
      causalTrail,
      stdoutPayload: buildStdoutPayload(
        invocation.harness,
        invocation.eventName,
        onViolation,
        reason,
      ),
    };
  }

  // 3. Persist new taint tags (untrustedInput / sensitiveRead) for subsequent calls in this session
  const taintTags = capabilities.filter(
    (tag) => tag === 'untrustedInput' || tag === 'sensitiveRead',
  );
  if (taintTags.length > 0) {
    options.storage.recordHookTaint({
      sessionId: invocation.sessionId,
      harness: invocation.harness,
      sourceLabel,
      tags: taintTags,
      timestampMs: nowMs,
    });
  }

  return {
    harness: invocation.harness,
    decision: 'allow',
    sourceLabel,
    capabilities,
    causalTrail: [],
    stdoutPayload: buildStdoutPayload(invocation.harness, invocation.eventName, 'allow'),
  };
}
