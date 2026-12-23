import { createHash } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import {
  getDefaultEnvironment,
  StdioClientTransport,
} from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { FetchLike, Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { resolvePlaceholders, resolveRecordPlaceholders } from '../config/loader';
import type { McpgateConfig, ServerConfig } from '../config/schema';
import type { DiscoveryIndex } from '../index/discovery';
import { estimateJsonTokens } from '../index/tokenizer';
import { inferToolCapabilities } from '../security/taint';
import type { JsonSchema, ToolAnnotations, ToolRecord } from '../types';

export type DownstreamStatusState = 'connected' | 'disconnected' | 'error';

export interface DownstreamServerStatus {
  server: string;
  transport: 'stdio' | 'http';
  status: DownstreamStatusState;
  toolCount: number;
  error?: string;
}

export type DownstreamTransportFactory = (
  serverName: string,
  config: ServerConfig,
) => Transport | Promise<Transport>;

export interface DownstreamPoolOptions {
  servers: McpgateConfig['servers'];
  discoveryIndex?: DiscoveryIndex;
  clientInfo?: { name: string; version: string };
  env?: Record<string, string | undefined>;
  vaultSecrets?: Record<string, string>;
  connectTimeoutMs?: number;
  requestTimeoutMs?: number;
  transportFactory?: DownstreamTransportFactory;
  httpFetch?: FetchLike;
}

interface PoolEntry {
  name: string;
  config: ServerConfig;
  client?: Client;
  transport?: Transport;
  status: DownstreamStatusState;
  error?: string;
  tools: ToolRecord[];
}

export type DownstreamCallResult = Awaited<ReturnType<Client['callTool']>>;

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, val]) => val !== undefined)
    .toSorted(([a], [b]) => a.localeCompare(b));
  const serialized = entries.map(([key, val]) => `${JSON.stringify(key)}:${canonicalJson(val)}`);
  return `{${serialized.join(',')}}`;
}

/**
 * Computes a canonical SHA-256 hash over a tool's identity, description, and input schema.
 */
export function computeToolSchemaHash(
  server: string,
  name: string,
  description: string,
  inputSchema: JsonSchema,
): string {
  const payload = `${server}\0${name}\0${description}\0${canonicalJson(inputSchema)}`;
  return createHash('sha256').update(payload).digest('hex');
}

function normalizeAnnotations(
  raw: Record<string, unknown> | undefined,
): ToolAnnotations | undefined {
  if (!raw) {
    return undefined;
  }
  const annotations: ToolAnnotations = {};
  if (typeof raw.title === 'string') annotations.title = raw.title;
  if (typeof raw.readOnlyHint === 'boolean') {
    annotations.readOnlyHint = raw.readOnlyHint;
  }
  if (typeof raw.destructiveHint === 'boolean') {
    annotations.destructiveHint = raw.destructiveHint;
  }
  if (typeof raw.idempotentHint === 'boolean') {
    annotations.idempotentHint = raw.idempotentHint;
  }
  if (typeof raw.openWorldHint === 'boolean') {
    annotations.openWorldHint = raw.openWorldHint;
  }
  return Object.keys(annotations).length > 0 ? annotations : undefined;
}

/**
 * Manages connections, tool discovery, and lifecycle for downstream MCP servers
 * over `stdio` and `Streamable HTTP` transports.
 */
export class DownstreamPool {
  private readonly entries = new Map<string, PoolEntry>();
  private readonly discoveryIndex?: DiscoveryIndex;
  private readonly clientInfo: { name: string; version: string };
  private readonly env: Record<string, string | undefined>;
  private readonly vaultSecrets: Record<string, string>;
  private readonly connectTimeoutMs: number;
  private readonly requestTimeoutMs: number;
  private readonly transportFactory?: DownstreamTransportFactory;
  private readonly httpFetch?: FetchLike;

  constructor(options: DownstreamPoolOptions) {
    this.discoveryIndex = options.discoveryIndex;
    this.clientInfo = options.clientInfo ?? {
      name: 'toolward-pool',
      version: '1.0.0',
    };
    this.env = options.env ?? process.env;
    this.vaultSecrets = options.vaultSecrets ?? {};
    this.connectTimeoutMs = options.connectTimeoutMs ?? 15000;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 30000;
    this.transportFactory = options.transportFactory;
    this.httpFetch = options.httpFetch;

    for (const [name, config] of Object.entries(options.servers)) {
      this.entries.set(name, {
        name,
        config,
        status: 'disconnected',
        tools: [],
      });
    }
  }

  private createTransport(name: string, config: ServerConfig): Transport | Promise<Transport> {
    if (this.transportFactory) {
      return this.transportFactory(name, config);
    }

    if (config.transport === 'stdio') {
      const resolvedArgs = config.args.map((arg) =>
        resolvePlaceholders(arg, this.env, this.vaultSecrets),
      );
      const resolvedEnv = resolveRecordPlaceholders(config.env, this.env, this.vaultSecrets);
      return new StdioClientTransport({
        command: resolvePlaceholders(config.command, this.env, this.vaultSecrets),
        args: resolvedArgs,
        env: {
          ...getDefaultEnvironment(),
          ...resolvedEnv,
        },
        cwd: config.cwd ? resolvePlaceholders(config.cwd, this.env, this.vaultSecrets) : undefined,
        stderr: 'pipe',
      });
    }

    const resolvedUrl = resolvePlaceholders(config.url, this.env, this.vaultSecrets);
    const resolvedHeaders = resolveRecordPlaceholders(config.headers, this.env, this.vaultSecrets);
    return new StreamableHTTPClientTransport(new URL(resolvedUrl), {
      fetch: this.httpFetch,
      requestInit:
        Object.keys(resolvedHeaders).length > 0 ? { headers: resolvedHeaders } : undefined,
    });
  }

  async connectAll(): Promise<DownstreamServerStatus[]> {
    const enabledEntries = [...this.entries.values()].filter((entry) => entry.config.enabled);

    await Promise.allSettled(enabledEntries.map((entry) => this.connectServer(entry.name)));

    return this.getStatuses();
  }

  async connectServer(serverName: string): Promise<ToolRecord[]> {
    const entry = this.entries.get(serverName);
    if (!entry) {
      throw new Error(`Unknown downstream server: ${serverName}`);
    }
    if (!entry.config.enabled) {
      entry.status = 'disconnected';
      entry.tools = [];
      return [];
    }

    await this.disconnectEntry(entry);

    const client = new Client(this.clientInfo, { capabilities: {} });
    const transport = await this.createTransport(serverName, entry.config);

    transport.onclose = () => {
      if (entry.transport === transport) {
        entry.status = 'disconnected';
      }
    };
    transport.onerror = (err: Error) => {
      if (entry.transport === transport) {
        entry.status = 'error';
        entry.error = err.message;
      }
    };

    try {
      await client.connect(transport, { timeout: this.connectTimeoutMs });
      entry.client = client;
      entry.transport = transport;
      entry.status = 'connected';
      entry.error = undefined;

      return await this.refreshServerTools(serverName);
    } catch (error) {
      entry.status = 'error';
      entry.error = error instanceof Error ? error.message : String(error);
      await this.safeCloseTransport(client, transport);
      entry.client = undefined;
      entry.transport = undefined;
      throw error;
    }
  }

  async refreshServerTools(serverName: string): Promise<ToolRecord[]> {
    const entry = this.entries.get(serverName);
    if (!entry || !entry.client) {
      throw new Error(`Downstream server "${serverName}" is not connected`);
    }

    const rawTools: Awaited<ReturnType<Client['listTools']>>['tools'] = [];
    let cursor: string | undefined;

    do {
      const page = await entry.client.listTools(cursor ? { cursor } : undefined, {
        timeout: this.requestTimeoutMs,
      });
      rawTools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);

    const records: ToolRecord[] = rawTools.map((raw) => {
      const description = raw.description ?? '';
      const inputSchema = raw.inputSchema as JsonSchema;
      const annotations = normalizeAnnotations(
        raw.annotations as Record<string, unknown> | undefined,
      );
      const overrideTags = entry.config.capabilities.toolTags[raw.name];
      const capabilities = overrideTags
        ? [...overrideTags]
        : inferToolCapabilities(
            {
              server: serverName,
              name: raw.name,
              description,
              annotations,
            },
            entry.config.capabilities.defaultTags,
          );

      return {
        server: serverName,
        name: raw.name,
        fullName: `${serverName}.${raw.name}`,
        description,
        inputSchema,
        annotations,
        capabilities,
        schemaTokens: estimateJsonTokens({
          name: raw.name,
          description,
          inputSchema,
        }),
        schemaHash: computeToolSchemaHash(serverName, raw.name, description, inputSchema),
      };
    });

    entry.tools = records;
    if (this.discoveryIndex) {
      await this.discoveryIndex.indexServerTools(serverName, records);
    }

    return records;
  }

  async callTool(
    serverName: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<DownstreamCallResult> {
    const entry = this.entries.get(serverName);
    if (!entry) {
      throw new Error(`Unknown downstream server: ${serverName}`);
    }
    if (!entry.config.enabled) {
      throw new Error(`Downstream server "${serverName}" is disabled`);
    }

    if (entry.status !== 'connected' || !entry.client) {
      await this.connectServer(serverName);
    }

    if (!entry.client) {
      throw new Error(`Downstream server "${serverName}" failed to connect`);
    }

    try {
      return await entry.client.callTool({ name: toolName, arguments: args }, undefined, {
        timeout: this.requestTimeoutMs,
      });
    } catch (firstError) {
      // Attempt one clean reconnect when the downstream connection dropped mid-flight.
      if (entry.status !== 'connected') {
        await this.connectServer(serverName);
        if (entry.client) {
          return await entry.client.callTool({ name: toolName, arguments: args }, undefined, {
            timeout: this.requestTimeoutMs,
          });
        }
      }
      throw firstError;
    }
  }

  getTool(serverName: string, toolName: string): ToolRecord | undefined {
    const entry = this.entries.get(serverName);
    if (!entry) {
      return undefined;
    }
    return entry.tools.find((tool) => tool.name === toolName);
  }

  listTools(serverName?: string): ToolRecord[] {
    if (serverName !== undefined) {
      return [...(this.entries.get(serverName)?.tools ?? [])];
    }
    const all: ToolRecord[] = [];
    for (const entry of this.entries.values()) {
      all.push(...entry.tools);
    }
    return all;
  }

  getStatuses(): DownstreamServerStatus[] {
    const statuses: DownstreamServerStatus[] = [];
    for (const entry of this.entries.values()) {
      statuses.push({
        server: entry.name,
        transport: entry.config.transport,
        status: entry.status,
        toolCount: entry.tools.length,
        error: entry.error,
      });
    }
    return statuses;
  }

  private async safeCloseTransport(client?: Client, transport?: Transport): Promise<void> {
    try {
      await client?.close();
    } catch {
      // Ignore shutdown errors on already-closed downstream clients.
    }
    try {
      await transport?.close();
    } catch {
      // Ignore shutdown errors on already-closed downstream transports.
    }
  }

  private async disconnectEntry(entry: PoolEntry): Promise<void> {
    const client = entry.client;
    const transport = entry.transport;
    entry.client = undefined;
    entry.transport = undefined;
    entry.status = 'disconnected';
    await this.safeCloseTransport(client, transport);
  }

  async close(): Promise<void> {
    await Promise.allSettled(
      [...this.entries.values()].map((entry) => this.disconnectEntry(entry)),
    );
  }
}
