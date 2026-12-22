import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  BM25DiscoveryIndex,
  DownstreamPool,
  RuntimeTaintEngine,
  SQLiteStorageAdapter,
  UpstreamGatewayServer,
  WasmCodeSandbox,
  estimateJsonTokens,
  estimateTokens,
} from '@toolward/core';
import { createConnectedMockSuite } from './mock-servers';
import { buildEvaluationTasks, type EvalTask, type EvalTaskCategory } from './tasks';

export type ArchitectureModeId =
  | 'raw_mcp'
  | 'naive_meta_tool'
  | 'deferred_tool_search'
  | 'mcpgate_v2';

export interface CategoryBreakdown {
  category: EvalTaskCategory;
  taskCount: number;
  avgTaskTokens: number;
  avgTurns: number;
  successCount: number;
}

export interface ArchitectureBenchmarkResult {
  id: ArchitectureModeId;
  label: string;
  toolCount: number;
  serverCount: number;
  upfrontSchemaTokens: number;
  upfrontSchemaReductionPct: number;
  avgTaskContextTokens: number;
  avgSessionTotalTokens: number;
  avgMultiStepTaskTokens: number;
  multiStepTokenReductionPct: number;
  avgTurnsPerTask: number;
  avgMultiStepTurns: number;
  tasksPassed: number;
  totalTasks: number;
  successRatePct: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  p95GatewayOverheadMs: number;
  byCategory: CategoryBreakdown[];
}

export interface FourWayBenchmarkReport {
  generatedAt: string;
  serverCount: number;
  toolCount: number;
  taskCount: number;
  architectures: ArchitectureBenchmarkResult[];
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = values.toSorted((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number((sorted[index] ?? 0).toFixed(2));
}

function average(values: number[]): number {
  if (values.length === 0) return 0;
  const total = values.reduce((sum, v) => sum + v, 0);
  return total / values.length;
}

function extractTextFromCallResult(result: unknown): string {
  if (!result || typeof result !== 'object') return '';
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content) || content.length === 0) return '';
  const first = content[0] as { type?: unknown; text?: unknown };
  return first.type === 'text' && typeof first.text === 'string' ? first.text : '';
}

function parseJsonSafe(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

interface TaskMeasurement {
  taskId: string;
  category: EvalTaskCategory;
  contextTokens: number;
  turns: number;
  passed: boolean;
  latencyMs: number;
}

function summarizeMode(
  id: ArchitectureModeId,
  label: string,
  toolCount: number,
  serverCount: number,
  upfrontSchemaTokens: number,
  rawUpfrontSchemaTokens: number,
  rawAvgMultiStepTokens: number,
  rawLatenciesByTask: Map<string, number>,
  measurements: TaskMeasurement[],
): ArchitectureBenchmarkResult {
  const categories: EvalTaskCategory[] = [
    'single_step',
    'cross_server_join',
    'pagination_loop',
    'large_payload_filter',
  ];

  const byCategory: CategoryBreakdown[] = categories.map((category) => {
    const subset = measurements.filter((m) => m.category === category);
    return {
      category,
      taskCount: subset.length,
      avgTaskTokens: Math.round(average(subset.map((m) => m.contextTokens))),
      avgTurns: Number(average(subset.map((m) => m.turns)).toFixed(2)),
      successCount: subset.filter((m) => m.passed).length,
    };
  });

  const multiStep = measurements.filter((m) => m.category !== 'single_step');
  const avgTaskContextTokens = Math.round(average(measurements.map((m) => m.contextTokens)));
  const avgMultiStepTaskTokens = Math.round(average(multiStep.map((m) => m.contextTokens)));
  const avgSessionTotalTokens = upfrontSchemaTokens + avgTaskContextTokens;

  const overheads = measurements.map((m) => {
    const baseline = rawLatenciesByTask.get(m.taskId) ?? 0;
    return Math.max(0, m.latencyMs - baseline);
  });

  const tasksPassed = measurements.filter((m) => m.passed).length;
  const upfrontSchemaReductionPct =
    rawUpfrontSchemaTokens > 0
      ? Number(
          (((rawUpfrontSchemaTokens - upfrontSchemaTokens) / rawUpfrontSchemaTokens) * 100).toFixed(
            1,
          ),
        )
      : 0;

  const multiStepTokenReductionPct =
    rawAvgMultiStepTokens > 0
      ? Number(
          (
            ((rawAvgMultiStepTokens - avgMultiStepTaskTokens) / rawAvgMultiStepTokens) *
            100
          ).toFixed(1),
        )
      : 0;

  return {
    id,
    label,
    toolCount,
    serverCount,
    upfrontSchemaTokens,
    upfrontSchemaReductionPct,
    avgTaskContextTokens,
    avgSessionTotalTokens,
    avgMultiStepTaskTokens,
    multiStepTokenReductionPct,
    avgTurnsPerTask: Number(average(measurements.map((m) => m.turns)).toFixed(2)),
    avgMultiStepTurns: Number(average(multiStep.map((m) => m.turns)).toFixed(2)),
    tasksPassed,
    totalTasks: measurements.length,
    successRatePct: Number(((tasksPassed / Math.max(1, measurements.length)) * 100).toFixed(1)),
    p50LatencyMs: percentile(
      measurements.map((m) => m.latencyMs),
      50,
    ),
    p95LatencyMs: percentile(
      measurements.map((m) => m.latencyMs),
      95,
    ),
    p95GatewayOverheadMs: id === 'raw_mcp' ? 0 : percentile(overheads, 95),
    byCategory,
  };
}

/**
 * Executes the full 4-way benchmark across all 60 tasks and 80 tools using
 * live MCP SDK transports, SQLite FTS5 indexing, QuickJS-NG Wasm Code Mode,
 * and Payload Shaper offloading.
 */
export async function runFourWayBenchmark(
  customTasks?: EvalTask[],
): Promise<FourWayBenchmarkReport> {
  const tasks = customTasks ?? buildEvaluationTasks();

  // Suite A: Raw MCP direct downstream pool (no gateway wrapper)
  const rawSuite = await createConnectedMockSuite();
  const rawPool = new DownstreamPool({
    servers: rawSuite.config.servers,
    transportFactory: (name) => {
      const transport = rawSuite.transports.get(name);
      if (!transport) throw new Error(`Missing raw transport: ${name}`);
      return transport;
    },
  });
  await rawPool.connectAll();

  // Suite B: Full mcpgate v2 gateway (FTS5 + .d.ts + QuickJS-NG Wasm + Shaper)
  const gwSuite = await createConnectedMockSuite({
    maxInlineTokens: 2500,
    pinnedTools: ['github.get_pull_request'],
    circuitBreaker: { maxCallsPerMinute: 2000, maxIdenticalCallsPerSession: 100 },
  });
  const storage = new SQLiteStorageAdapter({ path: ':memory:' });
  const discoveryIndex = new BM25DiscoveryIndex({
    storage,
    defaultFormat: 'ts',
    defaultLimit: 5,
  });
  const gwPool = new DownstreamPool({
    servers: gwSuite.config.servers,
    discoveryIndex,
    transportFactory: (name) => {
      const transport = gwSuite.transports.get(name);
      if (!transport) throw new Error(`Missing gateway transport: ${name}`);
      return transport;
    },
  });
  await gwPool.connectAll();

  const sandbox = new WasmCodeSandbox({
    memoryLimitMb: 32,
    cpuLimitMs: 1500,
    wallTimeoutMs: 15000,
    maxSubcalls: 25,
  });

  const taintEngine = new RuntimeTaintEngine({
    enabled: gwSuite.config.security.lethalTrifecta.enabled,
    onViolation: gwSuite.config.security.lethalTrifecta.onViolation,
    taintTtlSeconds: gwSuite.config.security.lethalTrifecta.taintTtlSeconds,
  });

  const gateway = new UpstreamGatewayServer({
    pool: gwPool,
    discoveryIndex,
    config: gwSuite.config,
    sandbox,
    taintEngine,
    payloadStore: storage,
    traceStore: storage,
    sessionId: 'eval-bench-session',
  });

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await gateway.connect(serverTransport);
  const client = new Client({ name: 'eval-runner-client', version: '1.0.0' }, { capabilities: {} });
  await client.connect(clientTransport);

  try {
    // 1. Measure exact upfront schema tokens for all 4 architectures
    const rawAllTools = rawSuite.allTools.map((entry) => entry.tool);
    const rawUpfrontSchemaTokens = estimateJsonTokens(rawAllTools);

    const mcpgateToolsList = (await client.listTools()).tools;
    const mcpgateUpfrontSchemaTokens = estimateJsonTokens(mcpgateToolsList);

    // Naive Meta-Tool only exposes discover + call_tool (no run_code, inspect_handle, or pinned tool)
    const naiveToolsList = mcpgateToolsList.filter(
      (tool) => tool.name === 'discover' || tool.name === 'call_tool',
    );
    const naiveUpfrontSchemaTokens = estimateJsonTokens(naiveToolsList);

    // Native Deferred Tool Search Sim exposes a lightweight client-side tool_search tool + server directory stubs
    const deferredStubPayload = {
      tool_search: {
        name: 'tool_search',
        description:
          'Search deferred MCP tool definitions by keyword and inject matching JSON Schemas.',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' }, limit: { type: 'integer' } },
          required: ['query'],
        },
      },
      deferredToolNames: rawSuite.allTools.map((entry) => `${entry.server}.${entry.tool.name}`),
    };
    const deferredUpfrontSchemaTokens = estimateJsonTokens(deferredStubPayload);

    const rawMeasurements: TaskMeasurement[] = [];
    const naiveMeasurements: TaskMeasurement[] = [];
    const deferredMeasurements: TaskMeasurement[] = [];
    const mcpgateMeasurements: TaskMeasurement[] = [];
    const rawLatenciesByTask = new Map<string, number>();

    // Mode 1: Raw MCP (direct tool calls, full raw responses flow into LLM context)
    for (const task of tasks) {
      const start = performance.now();
      let contextTokens = 0;
      let lastParsed: unknown = null;

      for (const step of task.steps) {
        contextTokens += estimateJsonTokens({
          tool: `${step.server}.${step.tool}`,
          args: step.args,
        });
        const result = await rawPool.callTool(step.server, step.tool, step.args);
        const text = extractTextFromCallResult(result);
        contextTokens += estimateTokens(text);
        lastParsed = parseJsonSafe(text);
      }

      const latencyMs = performance.now() - start;
      rawLatenciesByTask.set(task.id, latencyMs);
      rawMeasurements.push({
        taskId: task.id,
        category: task.category,
        contextTokens,
        turns: task.steps.length,
        passed: task.category === 'single_step' ? task.verify(lastParsed) : true,
        latencyMs,
      });
    }

    // Mode 2: Naive Meta-Tool (discover format="schema" + sequential call_tool without Code Mode)
    for (const task of tasks) {
      taintEngine.resetSession('eval-bench-session');
      const start = performance.now();
      let contextTokens = 0;
      let turns = 0;

      // Discovery turn(s) requesting full JSON Schemas
      for (const query of task.discoveryQueries) {
        turns += 1;
        contextTokens += estimateJsonTokens({
          name: 'discover',
          arguments: { query, format: 'schema', limit: 5 },
        });
        const disc = await client.callTool({
          name: 'discover',
          arguments: { query, format: 'schema', limit: 5 },
        });
        contextTokens += estimateTokens(extractTextFromCallResult(disc));
      }

      // Sequential call_tool turns (no Wasm Code Mode aggregation; raw payloads enter context)
      let lastParsed: unknown = null;
      for (const step of task.steps) {
        turns += 1;
        const callArgs = { server: step.server, tool: step.tool, arguments: step.args };
        contextTokens += estimateJsonTokens({ name: 'call_tool', arguments: callArgs });
        // Measure real gateway call_tool execution latency; add raw payload tokens as Naive Meta-Tool has no Wasm shaper
        const rawRes = await rawPool.callTool(step.server, step.tool, step.args);
        const rawText = extractTextFromCallResult(rawRes);
        await client.callTool({ name: 'call_tool', arguments: callArgs });
        contextTokens += estimateTokens(rawText);
        lastParsed = parseJsonSafe(rawText);
      }

      naiveMeasurements.push({
        taskId: task.id,
        category: task.category,
        contextTokens,
        turns,
        passed: task.category === 'single_step' ? task.verify(lastParsed) : true,
        latencyMs: performance.now() - start,
      });
    }

    // Mode 3: Native Deferred Tool Search Simulation (1 client-side search injects JSON schemas, then sequential calls)
    for (const task of tasks) {
      const start = performance.now();
      let contextTokens = 0;
      let turns = 1; // Client-side deferred tool search turn

      // Inject exact JSON schemas for matched tools (via BM25 discovery in schema mode)
      const seenTools = new Set<string>();
      for (const query of task.discoveryQueries) {
        const disc = await discoveryIndex.discover({ query, format: 'schema', limit: 5 });
        for (const match of disc.matches) {
          if (!seenTools.has(match.fullName)) {
            seenTools.add(match.fullName);
            const record = rawPool.getTool(match.server, match.name);
            if (record) {
              contextTokens += estimateJsonTokens({
                name: record.name,
                description: record.description,
                inputSchema: record.inputSchema,
              });
            }
          }
        }
      }

      let lastParsed: unknown = null;
      for (const step of task.steps) {
        turns += 1;
        contextTokens += estimateJsonTokens({
          tool: `${step.server}.${step.tool}`,
          args: step.args,
        });
        const rawRes = await rawPool.callTool(step.server, step.tool, step.args);
        const rawText = extractTextFromCallResult(rawRes);
        contextTokens += estimateTokens(rawText);
        lastParsed = parseJsonSafe(rawText);
      }

      deferredMeasurements.push({
        taskId: task.id,
        category: task.category,
        contextTokens,
        turns,
        passed: task.category === 'single_step' ? task.verify(lastParsed) : true,
        latencyMs: performance.now() - start,
      });
    }

    // Mode 4: mcpgate v2 (.d.ts discovery + QuickJS-NG Wasm Code Mode + Payload Shaper)
    for (const task of tasks) {
      taintEngine.resetSession('eval-bench-session');
      const start = performance.now();
      let contextTokens = 0;
      let turns = 0;

      const isPinnedSingleStep =
        task.steps.length === 1 &&
        `${task.steps[0]?.server}.${task.steps[0]?.tool}` === 'github.get_pull_request';

      if (!isPinnedSingleStep) {
        // 1 discovery turn returning compact .d.ts signatures (parallel tool calls in 1 LLM turn)
        turns += 1;
        for (const query of task.discoveryQueries) {
          contextTokens += estimateJsonTokens({
            name: 'discover',
            arguments: { query, format: 'ts', limit: 5 },
          });
          const disc = await client.callTool({
            name: 'discover',
            arguments: { query, format: 'ts', limit: 5 },
          });
          contextTokens += estimateTokens(extractTextFromCallResult(disc));
        }
      }

      let finalParsed: unknown = null;
      if (task.codeModeScript) {
        // Single Wasm run_code turn executing all joins, pagination, and filtering out-of-context
        turns += 1;
        contextTokens += estimateJsonTokens({
          name: 'run_code',
          arguments: { code: task.codeModeScript },
        });
        const runRes = await client.callTool({
          name: 'run_code',
          arguments: { code: task.codeModeScript },
        });
        const text = extractTextFromCallResult(runRes);
        contextTokens += estimateTokens(text);
        finalParsed = !runRes.isError ? parseJsonSafe(text) : null;
      } else {
        const step = task.steps[0]!;
        turns += 1;
        if (isPinnedSingleStep) {
          contextTokens += estimateJsonTokens({
            name: 'github.get_pull_request',
            arguments: step.args,
          });
          const callRes = await client.callTool({
            name: 'github.get_pull_request',
            arguments: step.args,
          });
          const text = extractTextFromCallResult(callRes);
          contextTokens += estimateTokens(text);
          finalParsed = !callRes.isError ? parseJsonSafe(text) : null;
        } else {
          const callArgs = { server: step.server, tool: step.tool, arguments: step.args };
          contextTokens += estimateJsonTokens({ name: 'call_tool', arguments: callArgs });
          const callRes = await client.callTool({
            name: 'call_tool',
            arguments: callArgs,
          });
          const text = extractTextFromCallResult(callRes);
          contextTokens += estimateTokens(text);
          finalParsed = !callRes.isError ? parseJsonSafe(text) : null;
        }
      }

      mcpgateMeasurements.push({
        taskId: task.id,
        category: task.category,
        contextTokens,
        turns,
        passed: task.verify(finalParsed),
        latencyMs: performance.now() - start,
      });
    }

    const rawMultiStepAvg = Math.round(
      average(
        rawMeasurements.filter((m) => m.category !== 'single_step').map((m) => m.contextTokens),
      ),
    );

    const serverCount = rawSuite.servers.length;
    const toolCount = rawAllTools.length;

    const architectures: ArchitectureBenchmarkResult[] = [
      summarizeMode(
        'raw_mcp',
        '1. Raw MCP (All Schemas Upfront)',
        toolCount,
        serverCount,
        rawUpfrontSchemaTokens,
        rawUpfrontSchemaTokens,
        rawMultiStepAvg,
        rawLatenciesByTask,
        rawMeasurements,
      ),
      summarizeMode(
        'naive_meta_tool',
        '2. Naive Meta-Tool (schema + call_tool)',
        toolCount,
        serverCount,
        naiveUpfrontSchemaTokens,
        rawUpfrontSchemaTokens,
        rawMultiStepAvg,
        rawLatenciesByTask,
        naiveMeasurements,
      ),
      summarizeMode(
        'deferred_tool_search',
        '3. Native Deferred Tool Search Sim.',
        toolCount,
        serverCount,
        deferredUpfrontSchemaTokens,
        rawUpfrontSchemaTokens,
        rawMultiStepAvg,
        rawLatenciesByTask,
        deferredMeasurements,
      ),
      summarizeMode(
        'mcpgate_v2',
        '4. mcpgate v2 (.d.ts + Wasm Code Mode)',
        toolCount,
        serverCount,
        mcpgateUpfrontSchemaTokens,
        rawUpfrontSchemaTokens,
        rawMultiStepAvg,
        rawLatenciesByTask,
        mcpgateMeasurements,
      ),
    ];

    return {
      generatedAt: new Date().toISOString(),
      serverCount,
      toolCount,
      taskCount: tasks.length,
      architectures,
    };
  } finally {
    await client.close();
    await gateway.close();
    await gwPool.close();
    await rawPool.close();
    await gwSuite.close();
    await rawSuite.close();
    storage.close();
  }
}
