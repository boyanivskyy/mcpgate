import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import type { McpgateConfig } from '../config/schema';
import type { DownstreamPool } from '../downstream/pool';
import { ToolArgumentValidator } from '../downstream/validator';
import type { DiscoveryIndex } from '../index/discovery';
import { estimateJsonTokens } from '../index/tokenizer';
import { PassthroughTaintEngine, type TaintEngine } from '../security/taint';
import type { DiscoverFormat, ServerDirectoryEntry, ToolRecord } from '../types';

export interface UpstreamGatewayOptions {
  pool: DownstreamPool;
  discoveryIndex: DiscoveryIndex;
  config: McpgateConfig;
  taintEngine?: TaintEngine;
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

/**
 * Upstream MCP server exposing pinned downstream tools plus `discover` and `call_tool` meta-tools.
 */
export class UpstreamGatewayServer {
  private readonly pool: DownstreamPool;
  private readonly discoveryIndex: DiscoveryIndex;
  private readonly config: McpgateConfig;
  private readonly taintEngine: TaintEngine;
  private readonly validator: ToolArgumentValidator;
  private readonly serverInfo: { name: string; version: string };
  private readonly sessionId: string;
  private mcpServer?: Server;

  constructor(options: UpstreamGatewayOptions) {
    this.pool = options.pool;
    this.discoveryIndex = options.discoveryIndex;
    this.config = options.config;
    this.taintEngine = options.taintEngine ?? new PassthroughTaintEngine();
    this.validator = options.validator ?? new ToolArgumentValidator();
    this.serverInfo = options.serverInfo ?? {
      name: 'mcpgate',
      version: '0.1.0',
    };
    this.sessionId = options.sessionId ?? crypto.randomUUID();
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

    return [DISCOVER_TOOL_SCHEMA, CALL_TOOL_SCHEMA, ...pinned];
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

      if (toolName === 'call_tool') {
        return this.handleMetaCallTool(args);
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

  async close(): Promise<void> {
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

    const result = await this.discoveryIndex.discover({
      query: rawArgs.query,
      server: typeof rawArgs.server === 'string' ? rawArgs.server : undefined,
      format,
      limit,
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
    return this.executeDownstreamTool(server, tool, args);
  }

  private async executeDownstreamTool(
    server: string,
    tool: string,
    args: Record<string, unknown>,
  ): Promise<CallToolResult> {
    const toolRecord = this.pool.getTool(server, tool);
    if (!toolRecord) {
      return createErrorResult(
        `Downstream tool "${server}.${tool}" was not found. Run discover() to inspect available tools.`,
      );
    }

    const validation = this.validator.validate(toolRecord, args);
    if (!validation.valid) {
      return createErrorResult(validation.summary, {
        validationErrors: validation.errors,
      });
    }

    const serverConfig = this.config.servers[server];
    const configuredAction = serverConfig?.policies[tool] ?? serverConfig?.policies.default;

    const decision = this.taintEngine.evaluateCall({
      sessionId: this.sessionId,
      server,
      tool,
      capabilities: toolRecord.capabilities,
      configuredAction,
    });

    if (!decision.allowed) {
      return createErrorResult(
        decision.reason ?? `Execution blocked by policy (${decision.action}).`,
        { taintDecision: decision },
      );
    }

    try {
      const result = await this.pool.callTool(server, tool, args);
      return result as CallToolResult;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return createErrorResult(`Downstream execution failed for "${server}.${tool}": ${message}`);
    }
  }
}
