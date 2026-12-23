import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import type { McpgateLockfile } from '../config/lockfile';
import type { McpgateConfig } from '../config/schema';
import type { DownstreamPool } from '../downstream/pool';
import { ToolArgumentValidator } from '../downstream/validator';
import type { DiscoveryIndex } from '../index/discovery';
import { estimateJsonTokens } from '../index/tokenizer';
import type { SandboxExecutor } from '../sandbox/executor';
import { WasmCodeSandbox } from '../sandbox/quickjs-wasm';
import { CircuitBreaker, PolicyEngine } from '../security/policy';
import { scanToolForPoisoning } from '../security/scanner';
import { RuntimeTaintEngine, type TaintEngine } from '../security/taint';
import { inspectStoredHandle } from '../shaper/inspector';
import {
  InMemoryPayloadHandleStore,
  PayloadShaper,
  type PayloadHandleStore,
} from '../shaper/offload';
import { redactSecrets } from '../shaper/redactor';
import {
  TraceRecorder,
  type GatewayMetricsSnapshot,
  type RecordedDownstreamFixture,
  type TraceStore,
} from '../trace/recorder';
import type { DiscoverFormat, ServerDirectoryEntry, ToolRecord } from '../types';
import { ApprovalQueue, DualChannelHitlCoordinator } from './elicitation';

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
  servers: ReturnType<DownstreamPool['getStatuses']>;
}

export interface UpstreamGatewayOptions {
  pool: DownstreamPool;
  discoveryIndex: DiscoveryIndex;
  config: McpgateConfig;
  lockfile?: McpgateLockfile;
  sandbox?: SandboxExecutor;
  payloadStore?: PayloadHandleStore;
  traceStore?: TraceStore;
  traceRecorder?: TraceRecorder;
  taintEngine?: TaintEngine;
  policyEngine?: PolicyEngine;
  hitlCoordinator?: DualChannelHitlCoordinator;
  approvalQueue?: ApprovalQueue;
  validator?: ToolArgumentValidator;
  serverInfo?: { name: string; version: string };
  sessionId?: string;
}

const DISCOVER_TOOL_SCHEMA: Tool = {
  name: 'discover',
  description:
    'Search connected MCP tools by keyword and return compact TypeScript .d.ts signatures (default) or JSON schemas.',
  inputSchema: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Search keywords or task intent',
      },
      server: {
        type: 'string',
        description: 'Optional downstream server filter',
      },
      format: {
        type: 'string',
        enum: ['ts', 'schema'],
        default: 'ts',
        description: 'Output format: compact .d.ts ("ts") or JSON Schema ("schema")',
      },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 50,
        default: 5,
        description: 'Maximum number of matching tools to return',
      },
    },
    required: ['query'],
  },
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
  },
};

const RUN_CODE_TOOL_SCHEMA: Tool = {
  name: 'run_code',
  description:
    'Execute TypeScript/ES2022 async code in an isolated QuickJS-NG WebAssembly sandbox with mcp.<server>.<tool>(args) proxies so multi-step joins stay out of LLM context.',
  inputSchema: {
    type: 'object',
    properties: {
      code: {
        type: 'string',
        description:
          'Async TypeScript/JS function body using `await mcp.<server>.<tool>(args)` and `return result;`',
      },
      timeoutMs: {
        type: 'integer',
        minimum: 100,
        maximum: 120000,
        description: 'Optional wall-clock timeout override in milliseconds',
      },
    },
    required: ['code'],
  },
};

const CALL_TOOL_SCHEMA: Tool = {
  name: 'call_tool',
  description: 'Execute a downstream MCP tool after Ajv schema pre-validation.',
  inputSchema: {
    type: 'object',
    properties: {
      server: {
        type: 'string',
        description: 'Downstream server name',
      },
      tool: {
        type: 'string',
        description: 'Downstream tool name',
      },
      arguments: {
        type: 'object',
        description: 'Arguments matching the tool signature',
        additionalProperties: true,
      },
    },
    required: ['server', 'tool'],
  },
};

const INSPECT_HANDLE_TOOL_SCHEMA: Tool = {
  name: 'inspect_handle',
  description:
    'Read, filter, or slice an offloaded @handle_<id> payload using jsonPath, grep, offset, and limit.',
  inputSchema: {
    type: 'object',
    properties: {
      handle: {
        type: 'string',
        description: 'Offloaded payload handle (e.g. "@handle_7f3a9c12")',
      },
      jsonPath: {
        type: 'string',
        description: 'Optional JSONPath selector (e.g. "$.items[*].email")',
      },
      grep: {
        type: 'string',
        description: 'Optional case-insensitive substring filter',
      },
      offset: {
        type: 'integer',
        minimum: 0,
        description: 'Starting item or line offset',
      },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 500,
        description: 'Maximum items or lines to return',
      },
    },
    required: ['handle'],
  },
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
  },
};

/**
 * Formats a concise (~120-token) capability directory injected into MCP initialize `instructions`.
 */
export function buildCapabilityDirectoryInstructions(
  directory: ServerDirectoryEntry[],
  pinnedTools: string[],
): string {
  const lines: string[] = [
    'mcpgate MCP Gateway — progressive tool discovery active.',
    'Use `discover` to search tools (returns compact TypeScript .d.ts by default, or raw JSON Schema with format="schema") and `call_tool` to execute any downstream tool.',
  ];

  if (pinnedTools.length > 0) {
    lines.push(`Pinned direct tools: ${pinnedTools.join(', ')}`);
  }

  if (directory.length === 0) {
    lines.push('Connected servers: none indexed yet.');
  } else {
    lines.push('Connected servers:');
    for (const entry of directory) {
      const keywords = entry.keywords.length > 0 ? ` [${entry.keywords.join(', ')}]` : '';
      lines.push(`- ${entry.server}: ${entry.toolCount} tools${keywords}`);
    }
  }

  return lines.join('\n');
}

function isPinnedMatch(fullName: string, patterns: string[]): boolean {
  for (const pattern of patterns) {
    if (pattern === fullName) {
      return true;
    }
    if (pattern.endsWith('.*')) {
      const prefix = pattern.slice(0, -1);
      if (fullName.startsWith(prefix)) {
        return true;
      }
    }
  }
  return false;
}

function createErrorResult(message: string, details?: unknown): CallToolResult {
  const payload = details !== undefined ? { error: message, details } : { error: message };
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
    structuredContent: payload,
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function unwrapDownstreamPayload(result: CallToolResult): unknown {
  if (result.structuredContent !== undefined) {
    return result.structuredContent;
  }
  const content = result.content;
  if (!Array.isArray(content) || content.length === 0) {
    return null;
  }
  if (content.length === 1 && content[0]?.type === 'text') {
    const text = content[0].text;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return content;
}

/**
 * Upstream MCP server exposing pinned downstream tools plus `discover`, `run_code`, and `call_tool` meta-tools.
 */
const SEVERITY_RANK: Record<'low' | 'medium' | 'high' | 'critical', number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export class UpstreamGatewayServer {
  private readonly pool: DownstreamPool;
  private readonly discoveryIndex: DiscoveryIndex;
  private readonly config: McpgateConfig;
  private readonly lockfile?: McpgateLockfile;
  private readonly sandbox?: SandboxExecutor;
  private readonly payloadStore: PayloadHandleStore;
  private readonly payloadShaper: PayloadShaper;
  private readonly taintEngine: TaintEngine;
  private readonly policyEngine: PolicyEngine;
  private readonly hitlCoordinator: DualChannelHitlCoordinator;
  private readonly traceRecorder: TraceRecorder;
  private readonly validator: ToolArgumentValidator;
  private readonly serverInfo: { name: string; version: string };
  private readonly sessionId: string;
  private mcpServer?: Server;

  constructor(options: UpstreamGatewayOptions) {
    this.pool = options.pool;
    this.discoveryIndex = options.discoveryIndex;
    this.config = options.config;
    this.lockfile = options.lockfile;
    this.sandbox =
      options.sandbox ??
      (options.config.sandbox.enabled
        ? new WasmCodeSandbox({
            memoryLimitMb: options.config.sandbox.memoryLimitMb,
            cpuLimitMs: options.config.sandbox.cpuLimitMs,
            wallTimeoutMs: options.config.sandbox.wallTimeoutMs,
            maxSubcalls: options.config.sandbox.maxSubcalls,
          })
        : undefined);
    this.payloadStore = options.payloadStore ?? new InMemoryPayloadHandleStore();
    this.payloadShaper = new PayloadShaper({
      store: this.payloadStore,
      maxInlineTokens: options.config.shaping.maxInlineTokens,
      ttlSeconds: options.config.shaping.payloadTtlSeconds,
    });
    this.taintEngine =
      options.taintEngine ??
      new RuntimeTaintEngine({
        enabled: options.config.security.lethalTrifecta.enabled,
        onViolation: options.config.security.lethalTrifecta.onViolation,
        taintTtlSeconds: options.config.security.lethalTrifecta.taintTtlSeconds,
      });
    this.policyEngine =
      options.policyEngine ??
      new PolicyEngine({
        taintEngine: this.taintEngine,
        circuitBreaker: new CircuitBreaker({
          maxCallsPerMinute: options.config.security.circuitBreaker.maxCallsPerMinute,
          maxIdenticalCallsPerSession:
            options.config.security.circuitBreaker.maxIdenticalCallsPerSession,
        }),
        blockOutboundSecrets: options.config.shaping.redactSecrets,
      });
    this.hitlCoordinator =
      options.hitlCoordinator ??
      new DualChannelHitlCoordinator({
        preferMcpElicitation: options.config.security.hitl.preferMcpElicitation,
        dashboardFallback: options.config.security.hitl.dashboardFallback,
        approvalTimeoutMs: options.config.security.hitl.approvalTimeoutMs,
        queue: options.approvalQueue,
      });
    this.validator = options.validator ?? new ToolArgumentValidator();
    this.serverInfo = options.serverInfo ?? {
      name: 'toolward',
      version: '1.0.0',
    };
    this.sessionId = options.sessionId ?? crypto.randomUUID();
    this.traceRecorder =
      options.traceRecorder ??
      new TraceRecorder({
        sessionId: this.sessionId,
        store: options.traceStore,
      });
  }

  /**
   * Builds the current upstream MCP `tools/list` surface: meta-tools + configured pinned tools.
   */
  getExposedTools(): Tool[] {
    const pinnedPatterns = this.config.discovery.pinnedTools;
    const pinned: Tool[] = [];

    if (pinnedPatterns.length > 0) {
      for (const record of this.pool.listTools()) {
        if (isPinnedMatch(record.fullName, pinnedPatterns)) {
          pinned.push(this.toUpstreamPinnedTool(record));
        }
      }
    }

    const metaTools: Tool[] = [DISCOVER_TOOL_SCHEMA];
    if (this.sandbox && this.config.sandbox.enabled) {
      metaTools.push(RUN_CODE_TOOL_SCHEMA);
    }
    metaTools.push(CALL_TOOL_SCHEMA, INSPECT_HANDLE_TOOL_SCHEMA);

    return [...metaTools, ...pinned];
  }

  /**
   * Estimates the total upfront token footprint exposed on upstream `tools/list`.
   */
  getExposedSchemaTokens(): number {
    return this.getExposedTools().reduce(
      (sum, tool) =>
        sum +
        estimateJsonTokens({
          name: tool.name,
          description: tool.description ?? '',
          inputSchema: tool.inputSchema,
        }),
      0,
    );
  }

  private toUpstreamPinnedTool(record: ToolRecord): Tool {
    const { properties: rawProps, ...restSchema } = record.inputSchema;
    let normalizedProperties: Record<string, object> | undefined;
    if (rawProps) {
      normalizedProperties = {};
      for (const [key, propSchema] of Object.entries(rawProps)) {
        normalizedProperties[key] =
          typeof propSchema === 'boolean' ? (propSchema ? {} : { not: {} }) : propSchema;
      }
    }

    return {
      name: record.fullName,
      description: record.description,
      inputSchema: {
        ...restSchema,
        type: 'object',
        ...(normalizedProperties ? { properties: normalizedProperties } : {}),
      },
      annotations: record.annotations,
    };
  }

  /**
   * Creates (or returns) the configured MCP `Server` with up-to-date directory instructions.
   */
  async buildServer(): Promise<Server> {
    const directory = await this.discoveryIndex.getServerDirectory();
    const instructions = buildCapabilityDirectoryInstructions(
      directory,
      this.config.discovery.pinnedTools,
    );

    const server = new Server(this.serverInfo, {
      capabilities: { tools: {} },
      instructions,
    });

    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: this.getExposedTools(),
    }));

    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const toolName = request.params.name;
      const args = request.params.arguments ?? {};

      if (toolName === 'discover') {
        return this.handleDiscover(args);
      }

      if (toolName === 'run_code') {
        return this.handleRunCode(args);
      }

      if (toolName === 'call_tool') {
        return this.handleMetaCallTool(args);
      }

      if (toolName === 'inspect_handle') {
        return this.handleInspectHandle(args);
      }

      return this.handlePinnedToolCall(toolName, args);
    });

    this.mcpServer = server;
    return server;
  }

  async connect(transport: Transport): Promise<Server> {
    const server = await this.buildServer();
    await server.connect(transport);
    return server;
  }

  async connectStdio(): Promise<Server> {
    const transport = new StdioServerTransport();
    return this.connect(transport);
  }

  getApprovalQueue(): ApprovalQueue {
    return this.hitlCoordinator.queue;
  }

  getTraceRecorder(): TraceRecorder {
    return this.traceRecorder;
  }

  getLockfile(): McpgateLockfile | undefined {
    return this.lockfile;
  }

  async getFinOpsSnapshot(): Promise<FinOpsSnapshot> {
    const [totalTools, baselineSchemaTokens, aggregatedMetrics] = await Promise.all([
      this.discoveryIndex.getTotalToolCount(),
      this.discoveryIndex.getTotalSchemaTokens(),
      this.traceRecorder.getAggregatedMetrics(),
    ]);
    const exposedSchemaTokens = this.getExposedSchemaTokens();
    const schemaTokensSaved = Math.max(0, baselineSchemaTokens - exposedSchemaTokens);
    const schemaSavingsPercent =
      baselineSchemaTokens > 0
        ? Number(((schemaTokensSaved / baselineSchemaTokens) * 100).toFixed(1))
        : 0;

    return {
      traceId: this.traceRecorder.traceId,
      sessionId: this.sessionId,
      totalTools,
      baselineSchemaTokens,
      exposedSchemaTokens,
      schemaTokensSaved,
      schemaSavingsPercent,
      pendingApprovals: this.hitlCoordinator.queue.listPending().length,
      metrics: aggregatedMetrics,
      servers: this.pool.getStatuses(),
    };
  }

  async close(): Promise<void> {
    this.hitlCoordinator.dispose();
    await this.mcpServer?.close();
    this.mcpServer = undefined;
  }

  private async handleDiscover(rawArgs: Record<string, unknown>): Promise<CallToolResult> {
    if (typeof rawArgs.query !== 'string') {
      return createErrorResult('`query` must be a string.');
    }

    const formatRaw = rawArgs.format;
    let format: DiscoverFormat | undefined;
    if (formatRaw !== undefined) {
      if (formatRaw !== 'ts' && formatRaw !== 'schema') {
        return createErrorResult('`format` must be either "ts" or "schema".');
      }
      format = formatRaw;
    }

    let limit: number | undefined;
    if (rawArgs.limit !== undefined) {
      if (
        typeof rawArgs.limit !== 'number' ||
        !Number.isInteger(rawArgs.limit) ||
        rawArgs.limit < 1 ||
        rawArgs.limit > 50
      ) {
        return createErrorResult('`limit` must be an integer between 1 and 50.');
      }
      limit = rawArgs.limit;
    }

    if (rawArgs.server !== undefined && typeof rawArgs.server !== 'string') {
      return createErrorResult('`server` must be a string when provided.');
    }

    const startMs = performance.now();
    const result = await this.discoveryIndex.discover({
      query: rawArgs.query,
      server: typeof rawArgs.server === 'string' ? rawArgs.server : undefined,
      format,
      limit,
    });

    await this.traceRecorder.record({
      kind: 'discover',
      query: rawArgs.query,
      server: typeof rawArgs.server === 'string' ? rawArgs.server : undefined,
      ok: true,
      durationMs: Math.round(performance.now() - startMs),
      tokensSaved: Math.max(0, result.baselineSchemaTokens - result.returnedTokens),
      offloadTokensSaved: 0,
    });

    return {
      content: [{ type: 'text', text: result.content }],
      structuredContent: {
        format: result.format,
        query: result.query,
        totalIndexed: result.totalIndexed,
        returnedTokens: result.returnedTokens,
        baselineSchemaTokens: result.baselineSchemaTokens,
        matches: result.matches.map((m) => ({
          server: m.server,
          name: m.name,
          fullName: m.fullName,
          score: m.score,
          capabilities: m.capabilities,
        })),
      },
    };
  }

  private async handleRunCode(rawArgs: Record<string, unknown>): Promise<CallToolResult> {
    if (!this.sandbox || !this.config.sandbox.enabled) {
      return createErrorResult('Code Mode (`run_code`) is disabled in configuration.');
    }
    if (typeof rawArgs.code !== 'string' || rawArgs.code.trim().length === 0) {
      return createErrorResult('`code` must be a non-empty string.');
    }
    let timeoutMs: number | undefined;
    if (rawArgs.timeoutMs !== undefined) {
      if (
        typeof rawArgs.timeoutMs !== 'number' ||
        !Number.isInteger(rawArgs.timeoutMs) ||
        rawArgs.timeoutMs < 100
      ) {
        return createErrorResult('`timeoutMs` must be an integer >= 100.');
      }
      timeoutMs = rawArgs.timeoutMs;
    }

    const recordedFixtures: RecordedDownstreamFixture[] = [];
    const result = await this.sandbox.execute({
      code: rawArgs.code,
      timeoutMs,
      sessionId: this.sessionId,
      invokeTool: async (server, tool, toolArgs) => {
        const subStart = performance.now();
        const callResult = await this.executeDownstreamTool(server, tool, toolArgs, {
          skipOffload: true,
          suppressTrace: true,
        });
        const subDuration = Math.round(performance.now() - subStart);
        if (callResult.isError) {
          const errText =
            callResult.content[0]?.type === 'text'
              ? callResult.content[0].text
              : 'Downstream tool execution error';
          recordedFixtures.push({
            step: recordedFixtures.length + 1,
            server,
            tool,
            args: toolArgs,
            response: errText,
            isError: true,
            durationMs: subDuration,
            rawTokens: 0,
          });
          const details = (
            callResult.structuredContent as { details?: { policyBlocked?: boolean } } | undefined
          )?.details;
          if (details?.policyBlocked) {
            throw new Error(`POLICY_BLOCK: ${errText}`);
          }
          throw new Error(errText);
        }
        const unwrapped = unwrapDownstreamPayload(callResult);
        recordedFixtures.push({
          step: recordedFixtures.length + 1,
          server,
          tool,
          args: toolArgs,
          response: unwrapped,
          isError: false,
          durationMs: subDuration,
          rawTokens: estimateJsonTokens(unwrapped),
        });
        return unwrapped;
      },
      readHandle: async (handle, opts) => {
        const inspected = await inspectStoredHandle(this.payloadStore, {
          handle,
          jsonPath: typeof opts?.jsonPath === 'string' ? opts.jsonPath : undefined,
          grep: typeof opts?.grep === 'string' ? opts.grep : undefined,
          offset: typeof opts?.offset === 'number' ? opts.offset : undefined,
          limit: typeof opts?.limit === 'number' ? opts.limit : undefined,
        });
        return inspected.data;
      },
    });

    if (!result.ok) {
      await this.traceRecorder.record({
        kind: result.error?.code === 'POLICY_BLOCK' ? 'policy_block' : 'run_code',
        code: rawArgs.code,
        ok: false,
        durationMs: result.wallMs,
        tokensSaved: 0,
        offloadTokensSaved: 0,
        errorCode: result.error?.code,
        errorMessage: result.error?.message,
        subcalls: result.subcalls,
        fixtures: recordedFixtures,
      });

      return createErrorResult(
        `[${result.error?.code ?? 'RUNTIME'}] ${result.error?.message ?? 'Sandbox execution failed'}`,
        {
          error: result.error,
          logs: result.logs,
          subcalls: result.subcalls,
          cpuMs: result.cpuMs,
          wallMs: result.wallMs,
        },
      );
    }

    const sanitizedValue = this.config.shaping.redactSecrets
      ? redactSecrets(result.value ?? null).value
      : (result.value ?? null);
    const shaped = await this.payloadShaper.shape(sanitizedValue);
    const offloadTokensSaved = shaped.offloaded
      ? Math.max(0, shaped.originalTokens - shaped.envelope.returnedTokens)
      : 0;
    const finalPayload = shaped.offloaded ? shaped.envelope : sanitizedValue;
    const text =
      typeof finalPayload === 'string' ? finalPayload : JSON.stringify(finalPayload, null, 2);

    await this.traceRecorder.record({
      kind: 'run_code',
      code: rawArgs.code,
      ok: true,
      durationMs: result.wallMs,
      tokensSaved: result.intermediateTokensSaved,
      offloadTokensSaved,
      subcalls: result.subcalls,
      fixtures: recordedFixtures,
    });

    return {
      content: [{ type: 'text', text }],
      structuredContent: {
        ok: true,
        offloaded: shaped.offloaded,
        value: finalPayload,
        logs: result.logs,
        subcalls: result.subcalls,
        cpuMs: result.cpuMs,
        wallMs: result.wallMs,
        intermediateTokensSaved: result.intermediateTokensSaved,
      },
    };
  }

  private async handleInspectHandle(rawArgs: Record<string, unknown>): Promise<CallToolResult> {
    if (typeof rawArgs.handle !== 'string' || rawArgs.handle.trim().length === 0) {
      return createErrorResult('`handle` must be a non-empty string.');
    }

    const startMs = performance.now();
    try {
      const inspected = await inspectStoredHandle(this.payloadStore, {
        handle: rawArgs.handle,
        jsonPath: typeof rawArgs.jsonPath === 'string' ? rawArgs.jsonPath : undefined,
        grep: typeof rawArgs.grep === 'string' ? rawArgs.grep : undefined,
        offset: typeof rawArgs.offset === 'number' ? rawArgs.offset : undefined,
        limit: typeof rawArgs.limit === 'number' ? rawArgs.limit : undefined,
      });

      const text =
        typeof inspected.data === 'string'
          ? inspected.data
          : JSON.stringify(inspected.data, null, 2);

      await this.traceRecorder.record({
        kind: 'inspect_handle',
        args: rawArgs,
        ok: true,
        durationMs: Math.round(performance.now() - startMs),
        tokensSaved: 0,
        offloadTokensSaved: 0,
      });

      return {
        content: [{ type: 'text', text }],
        structuredContent: {
          handle: inspected.handle,
          totalCount: inspected.totalCount,
          returnedCount: inspected.returnedCount,
          offset: inspected.offset,
          data: inspected.data,
        },
      };
    } catch (error) {
      return createErrorResult(error instanceof Error ? error.message : String(error));
    }
  }

  private async handleMetaCallTool(rawArgs: Record<string, unknown>): Promise<CallToolResult> {
    if (typeof rawArgs.server !== 'string' || rawArgs.server.length === 0) {
      return createErrorResult('`server` must be a non-empty string.');
    }
    if (typeof rawArgs.tool !== 'string' || rawArgs.tool.length === 0) {
      return createErrorResult('`tool` must be a non-empty string.');
    }

    const toolArgs = rawArgs.arguments ?? {};
    if (!isPlainRecord(toolArgs)) {
      return createErrorResult('`arguments` must be a plain JSON object.');
    }

    return this.executeDownstreamTool(rawArgs.server, rawArgs.tool, toolArgs);
  }

  private async handlePinnedToolCall(
    fullName: string,
    args: Record<string, unknown>,
  ): Promise<CallToolResult> {
    const dotIndex = fullName.indexOf('.');
    if (dotIndex <= 0 || !isPinnedMatch(fullName, this.config.discovery.pinnedTools)) {
      return createErrorResult(
        `Unknown or unpinned upstream tool "${fullName}". Use discover() and call_tool().`,
      );
    }

    const server = fullName.slice(0, dotIndex);
    const tool = fullName.slice(dotIndex + 1);
    return this.executeDownstreamTool(server, tool, args, { eventKind: 'pinned_tool' });
  }

  private async executeDownstreamTool(
    server: string,
    tool: string,
    args: Record<string, unknown>,
    execOptions: {
      skipOffload?: boolean;
      suppressTrace?: boolean;
      eventKind?: 'call_tool' | 'pinned_tool';
    } = {},
  ): Promise<CallToolResult> {
    const startMs = performance.now();
    const kind = execOptions.eventKind ?? 'call_tool';
    const toolRecord = this.pool.getTool(server, tool);
    if (!toolRecord) {
      return createErrorResult(
        `Downstream tool "${server}.${tool}" was not found. Run discover() to inspect available tools.`,
      );
    }

    // 1. Lockfile SHA-256 rug-pull quarantine check
    if (this.config.security.enforceLockfile && this.lockfile) {
      const locked = this.lockfile.tools[toolRecord.fullName];
      if (locked && locked.schemaHash !== toolRecord.schemaHash) {
        const msg = `Tool "${toolRecord.fullName}" is quarantined: schema/description hash changed (${locked.schemaHash.slice(0, 12)} -> ${toolRecord.schemaHash.slice(0, 12)}). Run \`mcpgate lock diff\` and \`mcpgate lock approve\` after review.`;
        if (!execOptions.suppressTrace) {
          await this.traceRecorder.record({
            kind: 'policy_block',
            server,
            tool,
            args,
            ok: false,
            durationMs: Math.round(performance.now() - startMs),
            tokensSaved: 0,
            offloadTokensSaved: 0,
            errorCode: 'LOCKFILE_RUG_PULL',
            errorMessage: msg,
            capabilities: toolRecord.capabilities,
          });
        }
        return createErrorResult(msg, {
          policyBlocked: true,
          code: 'LOCKFILE_RUG_PULL',
          previousHash: locked.schemaHash,
          currentHash: toolRecord.schemaHash,
        });
      }
    }

    // 2. Tool-poisoning quarantine check
    const minSeverityRank = SEVERITY_RANK[this.config.security.blockPoisoningSeverity];
    const blockingFindings = scanToolForPoisoning(toolRecord).filter(
      (f) => SEVERITY_RANK[f.severity] >= minSeverityRank,
    );
    if (blockingFindings.length > 0) {
      const rules = blockingFindings.map((f) => `${f.rule} (${f.severity})`).join(', ');
      const msg = `Tool "${toolRecord.fullName}" is quarantined due to suspected tool poisoning: ${rules}.`;
      if (!execOptions.suppressTrace) {
        await this.traceRecorder.record({
          kind: 'policy_block',
          server,
          tool,
          args,
          ok: false,
          durationMs: Math.round(performance.now() - startMs),
          tokensSaved: 0,
          offloadTokensSaved: 0,
          errorCode: 'TOOL_POISONING',
          errorMessage: msg,
          capabilities: toolRecord.capabilities,
        });
      }
      return createErrorResult(msg, {
        policyBlocked: true,
        code: 'TOOL_POISONING',
        findings: blockingFindings,
      });
    }

    const validation = this.validator.validate(toolRecord, args);
    if (!validation.valid) {
      return createErrorResult(validation.summary, {
        validationErrors: validation.errors,
      });
    }

    const serverConfig = this.config.servers[server];
    const configuredAction = serverConfig?.policies[tool] ?? serverConfig?.policies.default;

    const decision = this.policyEngine.evaluate({
      sessionId: this.sessionId,
      server,
      tool,
      args,
      capabilities: toolRecord.capabilities,
      configuredAction,
    });

    if (!decision.allowed) {
      if (decision.action === 'approve') {
        const hitl = await this.hitlCoordinator.requestApproval(this.mcpServer, {
          sessionId: this.sessionId,
          server,
          tool,
          args,
          reason: decision.reason ?? `Tool "${server}.${tool}" requires operator approval.`,
          capabilities: toolRecord.capabilities,
          causalTrail: decision.taintDecision?.causalTrail,
        });

        if (!hitl.approved) {
          const denyMsg =
            hitl.reason ?? decision.reason ?? `Execution denied for "${server}.${tool}".`;
          if (!execOptions.suppressTrace) {
            await this.traceRecorder.record({
              kind: 'policy_block',
              server,
              tool,
              args,
              ok: false,
              durationMs: Math.round(performance.now() - startMs),
              tokensSaved: 0,
              offloadTokensSaved: 0,
              errorCode: decision.code,
              errorMessage: denyMsg,
              causalTrail: decision.taintDecision?.causalTrail,
              capabilities: toolRecord.capabilities,
            });
          }
          return createErrorResult(denyMsg, {
            policyBlocked: true,
            code: decision.code,
            action: decision.action,
            hitlChannel: hitl.channel,
            timedOut: hitl.timedOut,
            taintDecision: decision.taintDecision,
          });
        }

        if (this.taintEngine instanceof RuntimeTaintEngine) {
          this.taintEngine.recordApprovedCall({
            sessionId: this.sessionId,
            server,
            tool,
            capabilities: toolRecord.capabilities,
          });
        }
      } else {
        const blockMsg = decision.reason ?? `Execution blocked by policy (${decision.action}).`;
        if (!execOptions.suppressTrace) {
          await this.traceRecorder.record({
            kind: 'policy_block',
            server,
            tool,
            args,
            ok: false,
            durationMs: Math.round(performance.now() - startMs),
            tokensSaved: 0,
            offloadTokensSaved: 0,
            errorCode: decision.code,
            errorMessage: blockMsg,
            causalTrail: decision.taintDecision?.causalTrail,
            capabilities: toolRecord.capabilities,
          });
        }
        return createErrorResult(blockMsg, {
          policyBlocked: true,
          code: decision.code,
          action: decision.action,
          taintDecision: decision.taintDecision,
        });
      }
    }

    try {
      const rawResult = (await this.pool.callTool(server, tool, args)) as CallToolResult;
      const sanitizedResult = this.config.shaping.redactSecrets
        ? redactSecrets(rawResult).value
        : rawResult;

      if (execOptions.skipOffload || sanitizedResult.isError) {
        if (!execOptions.suppressTrace) {
          await this.traceRecorder.record({
            kind,
            server,
            tool,
            args,
            ok: !sanitizedResult.isError,
            durationMs: Math.round(performance.now() - startMs),
            tokensSaved: 0,
            offloadTokensSaved: 0,
            capabilities: toolRecord.capabilities,
          });
        }
        return sanitizedResult;
      }

      const unwrapped = unwrapDownstreamPayload(sanitizedResult);
      const shaped = await this.payloadShaper.shape(unwrapped);
      const offloadSaved = shaped.offloaded
        ? Math.max(0, shaped.originalTokens - shaped.envelope.returnedTokens)
        : 0;

      if (!execOptions.suppressTrace) {
        await this.traceRecorder.record({
          kind,
          server,
          tool,
          args,
          ok: true,
          durationMs: Math.round(performance.now() - startMs),
          tokensSaved: 0,
          offloadTokensSaved: offloadSaved,
          capabilities: toolRecord.capabilities,
        });
      }

      if (!shaped.offloaded) {
        return sanitizedResult;
      }

      return {
        content: [{ type: 'text', text: JSON.stringify(shaped.envelope, null, 2) }],
        structuredContent: shaped.envelope as unknown as Record<string, unknown>,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!execOptions.suppressTrace) {
        await this.traceRecorder.record({
          kind,
          server,
          tool,
          args,
          ok: false,
          durationMs: Math.round(performance.now() - startMs),
          tokensSaved: 0,
          offloadTokensSaved: 0,
          errorMessage: message,
          capabilities: toolRecord.capabilities,
        });
      }
      return createErrorResult(`Downstream execution failed for "${server}.${tool}": ${message}`);
    }
  }
}
