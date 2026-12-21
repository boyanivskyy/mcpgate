import type { McpgateConfig } from '../config/schema';
import { WasmCodeSandbox } from '../sandbox/quickjs-wasm';
import { CircuitBreaker, PolicyEngine } from '../security/policy';
import { RuntimeTaintEngine } from '../security/taint';
import type { StoredTraceDetail, TraceEventRecord } from './recorder';

export interface ReplayStepOutcome {
  eventId: string;
  kind: TraceEventRecord['kind'];
  recordedOk: boolean;
  replayedOk: boolean;
  matched: boolean;
  detail: string;
}

export interface TraceReplayReport {
  traceId: string;
  ok: boolean;
  totalSteps: number;
  matchedSteps: number;
  mismatchedSteps: number;
  steps: ReplayStepOutcome[];
}

/**
 * Deterministically replays a recorded mcpgate session trace completely offline
 * against its captured downstream fixtures (zero external API side effects).
 */
export async function replayTraceOffline(
  trace: StoredTraceDetail,
  config: McpgateConfig,
): Promise<TraceReplayReport> {
  const replaySessionId = `replay_${trace.traceId}`;
  const taintEngine = new RuntimeTaintEngine({
    enabled: config.security.lethalTrifecta.enabled,
    onViolation: config.security.lethalTrifecta.onViolation,
    taintTtlSeconds: config.security.lethalTrifecta.taintTtlSeconds,
  });
  const policyEngine = new PolicyEngine({
    taintEngine,
    circuitBreaker: new CircuitBreaker({
      maxCallsPerMinute: config.security.circuitBreaker.maxCallsPerMinute,
      maxIdenticalCallsPerSession: config.security.circuitBreaker.maxIdenticalCallsPerSession,
    }),
    blockOutboundSecrets: config.shaping.redactSecrets,
  });

  const sandbox = new WasmCodeSandbox({
    memoryLimitMb: config.sandbox.memoryLimitMb,
    cpuLimitMs: config.sandbox.cpuLimitMs,
    wallTimeoutMs: config.sandbox.wallTimeoutMs,
    maxSubcalls: config.sandbox.maxSubcalls,
  });

  const steps: ReplayStepOutcome[] = [];

  for (const event of trace.events) {
    if (event.kind === 'run_code' && event.code) {
      const fixtures = [...(event.fixtures ?? [])];
      let fixtureCursor = 0;

      const execRes = await sandbox.execute({
        code: event.code,
        sessionId: replaySessionId,
        invokeTool: async (server, tool, args) => {
          const decision = policyEngine.evaluate({
            sessionId: replaySessionId,
            server,
            tool,
            args,
            capabilities: event.capabilities ?? [],
            configuredAction:
              config.servers[server]?.policies[tool] ?? config.servers[server]?.policies.default,
          });
          if (!decision.allowed) {
            throw new Error(`POLICY_BLOCK: ${decision.reason ?? decision.action}`);
          }

          const matchIdx = fixtures.findIndex(
            (f, idx) => idx >= fixtureCursor && f.server === server && f.tool === tool,
          );
          const fixture = matchIdx !== -1 ? fixtures[matchIdx] : fixtures[fixtureCursor];
          if (!fixture) {
            throw new Error(`No recorded fixture for replay call ${server}.${tool}`);
          }
          fixtureCursor = matchIdx !== -1 ? matchIdx + 1 : fixtureCursor + 1;
          if (fixture.isError) {
            throw new Error(
              typeof fixture.response === 'string'
                ? fixture.response
                : JSON.stringify(fixture.response),
            );
          }
          return fixture.response;
        },
      });

      const matched = execRes.ok === event.ok;
      steps.push({
        eventId: event.id,
        kind: event.kind,
        recordedOk: event.ok,
        replayedOk: execRes.ok,
        matched,
        detail: execRes.ok
          ? `Replayed run_code cleanly (${execRes.subcalls.length} fixture subcall(s), ${execRes.wallMs}ms)`
          : `Replayed run_code error [${execRes.error?.code ?? 'RUNTIME'}]: ${execRes.error?.message ?? 'failed'}`,
      });
      continue;
    }

    if (
      (event.kind === 'call_tool' ||
        event.kind === 'pinned_tool' ||
        event.kind === 'policy_block') &&
      event.server &&
      event.tool
    ) {
      const decision = policyEngine.evaluate({
        sessionId: replaySessionId,
        server: event.server,
        tool: event.tool,
        args: event.args ?? {},
        capabilities: event.capabilities ?? [],
        configuredAction:
          config.servers[event.server]?.policies[event.tool] ??
          config.servers[event.server]?.policies.default,
      });

      const replayedOk = decision.allowed;
      const recordedOk = event.kind === 'policy_block' ? false : event.ok;
      const matched = replayedOk === recordedOk;

      steps.push({
        eventId: event.id,
        kind: event.kind,
        recordedOk,
        replayedOk,
        matched,
        detail: replayedOk
          ? `Policy allowed ${event.server}.${event.tool}`
          : `Policy blocked ${event.server}.${event.tool} (${decision.code ?? decision.action})`,
      });
      continue;
    }

    steps.push({
      eventId: event.id,
      kind: event.kind,
      recordedOk: event.ok,
      replayedOk: event.ok,
      matched: true,
      detail: `Observed ${event.kind} event`,
    });
  }

  const matchedSteps = steps.filter((s) => s.matched).length;
  const mismatchedSteps = steps.length - matchedSteps;

  return {
    traceId: trace.traceId,
    ok: mismatchedSteps === 0,
    totalSteps: steps.length,
    matchedSteps,
    mismatchedSteps,
    steps,
  };
}
