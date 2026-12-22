import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseExternalMcpServers, parseMcpgateConfig } from '../config/loader';
import type { ServerConfig } from '../config/schema';
import { DownstreamPool, type DownstreamTransportFactory } from '../downstream/pool';
import { BM25DiscoveryIndex } from '../index/bm25';
import { SQLiteStorageAdapter } from '../storage/sqlite';
import { UpstreamGatewayServer } from '../upstream/server';
import {
  analyzeLethalTrifecta,
  findPlaintextSecretsInServers,
  scanToolsForPoisoning,
  type LethalTrifectaSummary,
  type SecretConfigFinding,
} from '../security/scanner';
import {
  scanHarnessPluginsAndRules,
  type PluginAuditEntry,
  type RuleFileAuditEntry,
} from './plugins';
import type { PoisoningFinding, ToolRecord } from '../types';

export interface DiscoveredConfigSource {
  client: string;
  path: string;
  servers: Record<string, ServerConfig>;
}

export interface DoctorServerAudit {
  server: string;
  sourceClient: string;
  sourcePath: string;
  transport: 'stdio' | 'http';
  enabled: boolean;
  status: 'connected' | 'error' | 'skipped';
  toolCount: number;
  schemaTokens: number;
  error?: string;
}

export interface DoctorAuditOptions {
  cwd?: string;
  homeDir?: string;
  platform?: NodeJS.Platform;
  configPaths?: string[];
  offline?: boolean;
  includePlugins?: boolean;
  timeoutMs?: number;
  inputRatePerMillionUsd?: number;
  transportFactory?: DownstreamTransportFactory;
}

export interface DoctorReport {
  configFilesScanned: Array<{ client: string; path: string; serverCount: number }>;
  emptyOrMissingConfigs: string[];
  plugins: PluginAuditEntry[];
  ruleFiles: RuleFileAuditEntry[];
  alwaysOnRuleTokens: number;
  servers: DoctorServerAudit[];
  totalTools: number;
  baselineSchemaTokens: number;
  mcpgateUpfrontTokens: number;
  tokensSavedPerTurn: number;
  savingsPercent: number;
  inputRatePerMillionUsd: number;
  baselineCostPerTurnUsd: number;
  mcpgateCostPerTurnUsd: number;
  savedPerTurnUsd: number;
  savedPer100TurnsUsd: number;
  poisoningFindings: PoisoningFinding[];
  secretFindings: SecretConfigFinding[];
  lethalTrifecta: LethalTrifectaSummary;
}

interface ConfigCandidate {
  client: string;
  path: string;
}

function getDefaultConfigCandidates(
  cwd: string,
  homeDir: string,
  platform: NodeJS.Platform,
): ConfigCandidate[] {
  const candidates: ConfigCandidate[] = [
    { client: 'Project .mcp.json', path: join(cwd, '.mcp.json') },
    { client: 'Project Cursor', path: join(cwd, '.cursor', 'mcp.json') },
    { client: 'toolward', path: join(cwd, 'toolward.config.json') },
    { client: 'mcpgate', path: join(cwd, 'mcpgate.config.json') },
    { client: 'Claude Code', path: join(homeDir, '.claude.json') },
    {
      client: 'Claude Code Settings',
      path: join(homeDir, '.claude', 'settings.json'),
    },
    { client: 'Cursor', path: join(homeDir, '.cursor', 'mcp.json') },
    { client: 'Antigravity', path: join(homeDir, '.gemini', 'config', 'mcp_config.json') },
  ];

  if (platform === 'darwin') {
    candidates.push({
      client: 'Claude Desktop',
      path: join(homeDir, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json'),
    });
  } else if (platform === 'win32') {
    const appData = process.env.APPDATA ?? join(homeDir, 'AppData', 'Roaming');
    candidates.push({
      client: 'Claude Desktop',
      path: join(appData, 'Claude', 'claude_desktop_config.json'),
    });
  } else {
    candidates.push({
      client: 'Claude Desktop',
      path: join(homeDir, '.config', 'Claude', 'claude_desktop_config.json'),
    });
  }

  return candidates;
}

function extractServersFromJson(raw: unknown, cwd: string): Record<string, ServerConfig> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }

  const record = raw as Record<string, unknown>;
  if ('servers' in record && !('mcpServers' in record)) {
    return parseMcpgateConfig(record).servers;
  }

  const merged: Record<string, ServerConfig> = {};

  if ('mcpServers' in record) {
    Object.assign(merged, parseExternalMcpServers(record));
  }

  // Claude Code stores per-project MCP configs inside ~/.claude.json under `projects[path].mcpServers`.
  if (
    'projects' in record &&
    record.projects !== null &&
    typeof record.projects === 'object' &&
    !Array.isArray(record.projects)
  ) {
    const resolvedCwd = resolve(cwd);
    const projects = record.projects as Record<string, unknown>;
    const projectEntry = projects[resolvedCwd] ?? projects[cwd];
    if (
      projectEntry !== null &&
      typeof projectEntry === 'object' &&
      !Array.isArray(projectEntry) &&
      'mcpServers' in projectEntry
    ) {
      Object.assign(merged, parseExternalMcpServers(projectEntry));
    }
  }

  return merged;
}

/**
 * Discovers and parses local MCP client configurations strictly read-only.
 */
export async function discoverLocalMcpConfigs(
  options: Pick<DoctorAuditOptions, 'cwd' | 'homeDir' | 'platform' | 'configPaths'> = {},
): Promise<DiscoveredConfigSource[]> {
  const cwd = options.cwd ?? process.cwd();
  const homeDir = options.homeDir ?? homedir();
  const platform = options.platform ?? process.platform;

  const candidates: ConfigCandidate[] = options.configPaths?.length
    ? options.configPaths.map((p) => ({
        client: 'Explicit Config',
        path: resolve(cwd, p),
      }))
    : getDefaultConfigCandidates(cwd, homeDir, platform);

  const seenPaths = new Set<string>();
  const discovered: DiscoveredConfigSource[] = [];

  for (const candidate of candidates) {
    const normalizedPath = resolve(candidate.path);
    if (seenPaths.has(normalizedPath) || !existsSync(normalizedPath)) {
      continue;
    }
    seenPaths.add(normalizedPath);

    try {
      const content = await readFile(normalizedPath, 'utf8');
      const parsed: unknown = JSON.parse(content);
      const servers = extractServersFromJson(parsed, cwd);
      if (Object.keys(servers).length > 0) {
        discovered.push({
          client: candidate.client,
          path: normalizedPath,
          servers,
        });
      }
    } catch {
      // Skip unreadable or invalid JSON config files during read-only discovery.
    }
  }

  return discovered;
}

/**
 * Runs a read-only audit of configured MCP servers, quantifying token waste, $/turn cost,
 * tool-poisoning signals, hardcoded secrets, and Lethal Trifecta exposure.
 */
export async function runDoctorAudit(options: DoctorAuditOptions = {}): Promise<DoctorReport> {
  const rate = options.inputRatePerMillionUsd ?? 3.0;
  const timeoutMs = options.timeoutMs ?? 5000;
  const cwd = options.cwd ?? process.cwd();
  const homeDir = options.homeDir ?? homedir();
  const sources = await discoverLocalMcpConfigs(options);

  const emptyOrMissingConfigs: string[] = [];
  if (options.configPaths?.length) {
    const foundPaths = new Set(sources.map((s) => resolve(s.path)));
    for (const rawPath of options.configPaths) {
      const normalized = resolve(cwd, rawPath);
      if (!foundPaths.has(normalized)) {
        emptyOrMissingConfigs.push(normalized);
      }
    }
  }

  const shouldScanPlugins = options.includePlugins ?? !options.configPaths?.length;
  const harnessScan = shouldScanPlugins
    ? await scanHarnessPluginsAndRules({ cwd, homeDir })
    : {
        plugins: [] as PluginAuditEntry[],
        pluginMcpSources: [],
        ruleFiles: [] as RuleFileAuditEntry[],
        totalAlwaysOnRuleTokens: 0,
        codexServers: { servers: {} as Record<string, ServerConfig> },
      };

  const allSources: DiscoveredConfigSource[] = [...sources, ...harnessScan.pluginMcpSources];
  if (harnessScan.codexServers.path && Object.keys(harnessScan.codexServers.servers).length > 0) {
    allSources.push({
      client: 'Codex CLI',
      path: harnessScan.codexServers.path,
      servers: harnessScan.codexServers.servers,
    });
  }

  const mergedServers: Record<string, ServerConfig> = {};
  const serverOrigin = new Map<string, { client: string; path: string }>();

  for (const source of allSources) {
    for (const [name, config] of Object.entries(source.servers)) {
      if (name in mergedServers) {
        continue;
      }
      mergedServers[name] = config;
      serverOrigin.set(name, { client: source.client, path: source.path });
    }
  }

  const secretFindings = findPlaintextSecretsInServers(mergedServers);
  const storage = new SQLiteStorageAdapter({ path: ':memory:' });
  const discoveryIndex = new BM25DiscoveryIndex({ storage });
  const gatewayConfig = parseMcpgateConfig({ servers: mergedServers });
  const gateway = new UpstreamGatewayServer({
    pool: new DownstreamPool({ servers: {} }),
    discoveryIndex,
    config: gatewayConfig,
  });
  const mcpgateUpfrontTokens = gateway.getExposedSchemaTokens();

  const pool = new DownstreamPool({
    servers: mergedServers,
    discoveryIndex,
    connectTimeoutMs: timeoutMs,
    requestTimeoutMs: timeoutMs,
    transportFactory: options.transportFactory,
  });

  let liveTools: ToolRecord[] = [];
  const serverAudits: DoctorServerAudit[] = [];

  try {
    if (!options.offline && Object.keys(mergedServers).length > 0) {
      const statuses = await pool.connectAll();
      liveTools = pool.listTools();

      for (const status of statuses) {
        const origin = serverOrigin.get(status.server)!;
        const config = mergedServers[status.server]!;
        const serverTools = pool.listTools(status.server);
        const schemaTokens = serverTools.reduce((sum, tool) => sum + tool.schemaTokens, 0);

        serverAudits.push({
          server: status.server,
          sourceClient: origin.client,
          sourcePath: origin.path,
          transport: status.transport,
          enabled: config.enabled,
          status: config.enabled
            ? status.status === 'connected'
              ? 'connected'
              : 'error'
            : 'skipped',
          toolCount: status.toolCount,
          schemaTokens,
          error: status.error,
        });
      }
    } else {
      for (const [name, config] of Object.entries(mergedServers)) {
        const origin = serverOrigin.get(name)!;
        serverAudits.push({
          server: name,
          sourceClient: origin.client,
          sourcePath: origin.path,
          transport: config.transport,
          enabled: config.enabled,
          status: 'skipped',
          toolCount: 0,
          schemaTokens: 0,
        });
      }
    }

    const baselineSchemaTokens = liveTools.reduce((sum, tool) => sum + tool.schemaTokens, 0);
    const hasLiveTools = liveTools.length > 0;
    const effectiveUpfrontTokens = hasLiveTools ? mcpgateUpfrontTokens : 0;
    const tokensSavedPerTurn = hasLiveTools
      ? Math.max(0, baselineSchemaTokens - effectiveUpfrontTokens)
      : 0;
    const savingsPercent =
      baselineSchemaTokens > 0
        ? Number(((tokensSavedPerTurn / baselineSchemaTokens) * 100).toFixed(1))
        : 0;

    const baselineCostPerTurnUsd = (baselineSchemaTokens / 1_000_000) * rate;
    const mcpgateCostPerTurnUsd = (effectiveUpfrontTokens / 1_000_000) * rate;
    const savedPerTurnUsd = Math.max(0, baselineCostPerTurnUsd - mcpgateCostPerTurnUsd);

    const pluginPoisoningFindings = harnessScan.plugins.flatMap((p) => p.poisoningFindings);
    const poisoningFindings = [...scanToolsForPoisoning(liveTools), ...pluginPoisoningFindings];

    // Combine MCP server capabilities with enabled CLI-backed plugin capabilities for cross-plugin Trifecta analysis
    const trifectaServers: Record<string, ServerConfig> = { ...mergedServers };
    for (const plugin of harnessScan.plugins) {
      if (!plugin.enabled || plugin.capabilities.length === 0) continue;
      const key = `plugin:${plugin.harness}/${plugin.name}`;
      if (!(key in trifectaServers)) {
        trifectaServers[key] = {
          transport: 'stdio',
          command: plugin.name,
          args: [],
          env: {},
          enabled: true,
          capabilities: { defaultTags: plugin.capabilities, toolTags: {} },
          policies: { default: 'allow' },
        };
      }
    }
    const lethalTrifecta = analyzeLethalTrifecta(liveTools, trifectaServers);

    return {
      configFilesScanned: allSources.map((s) => ({
        client: s.client,
        path: s.path,
        serverCount: Object.keys(s.servers).length,
      })),
      emptyOrMissingConfigs,
      plugins: harnessScan.plugins,
      ruleFiles: harnessScan.ruleFiles,
      alwaysOnRuleTokens: harnessScan.totalAlwaysOnRuleTokens,
      servers: serverAudits,
      totalTools: liveTools.length,
      baselineSchemaTokens,
      mcpgateUpfrontTokens: effectiveUpfrontTokens,
      tokensSavedPerTurn,
      savingsPercent,
      inputRatePerMillionUsd: rate,
      baselineCostPerTurnUsd,
      mcpgateCostPerTurnUsd,
      savedPerTurnUsd,
      savedPer100TurnsUsd: savedPerTurnUsd * 100,
      poisoningFindings,
      secretFindings,
      lethalTrifecta,
    };
  } finally {
    await pool.close();
    await gateway.close();
    await storage.close();
  }
}
