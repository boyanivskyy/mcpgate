import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import {
  BM25DiscoveryIndex,
  DownstreamPool,
  SQLiteStorageAdapter,
  UpstreamGatewayServer,
  loadLockfile,
  loadMcpgateConfig,
  parseExternalMcpServers,
  parseMcpgateConfig,
  type McpgateConfig,
} from '@toolward/core';
import { readFile } from 'node:fs/promises';

export interface StartCommandCliOptions {
  config?: string;
  db?: string;
  lockfile?: string;
}

async function resolveGatewayConfig(
  explicitConfigPath?: string,
): Promise<{ config: McpgateConfig; sourcePath: string }> {
  if (explicitConfigPath) {
    const resolved = resolve(explicitConfigPath);
    const raw = JSON.parse(await readFile(resolved, 'utf8')) as Record<string, unknown>;
    if ('mcpServers' in raw && !('servers' in raw)) {
      return {
        config: parseMcpgateConfig({ servers: parseExternalMcpServers(raw) }),
        sourcePath: resolved,
      };
    }
    return {
      config: await loadMcpgateConfig(resolved),
      sourcePath: resolved,
    };
  }

  const defaultToolwardPath = resolve('toolward.config.json');
  if (existsSync(defaultToolwardPath)) {
    return {
      config: await loadMcpgateConfig(defaultToolwardPath),
      sourcePath: defaultToolwardPath,
    };
  }

  const homeToolwardPath = join(homedir(), '.toolward', 'toolward.config.json');
  if (existsSync(homeToolwardPath)) {
    return {
      config: await loadMcpgateConfig(homeToolwardPath),
      sourcePath: homeToolwardPath,
    };
  }

  const defaultGatePath = resolve('mcpgate.config.json');
  if (existsSync(defaultGatePath)) {
    return {
      config: await loadMcpgateConfig(defaultGatePath),
      sourcePath: defaultGatePath,
    };
  }

  const fallbackMcpPath = resolve('.mcp.json');
  if (existsSync(fallbackMcpPath)) {
    const raw = JSON.parse(await readFile(fallbackMcpPath, 'utf8')) as Record<string, unknown>;
    return {
      config: parseMcpgateConfig({ servers: parseExternalMcpServers(raw) }),
      sourcePath: fallbackMcpPath,
    };
  }

  throw new Error(
    'No toolward.config.json found. Run `toolward setup` first or pass --config <path>.',
  );
}

/**
 * Starts the upstream mcpgate MCP server on stdio, logging diagnostics strictly to stderr.
 */
export async function executeStartCommand(options: StartCommandCliOptions): Promise<void> {
  const { config, sourcePath } = await resolveGatewayConfig(options.config);
  const dbPath = options.db ?? config.storage.path;

  const storage = new SQLiteStorageAdapter({ path: dbPath });
  const discoveryIndex = new BM25DiscoveryIndex({
    storage,
    defaultFormat: config.discovery.defaultFormat,
    defaultLimit: config.discovery.defaultLimit,
  });

  const pool = new DownstreamPool({
    servers: config.servers,
    discoveryIndex,
  });

  const statuses = await pool.connectAll();
  const connectedCount = statuses.filter((s) => s.status === 'connected').length;
  const totalTools = await discoveryIndex.getTotalToolCount();

  const lockfilePath = options.lockfile ?? resolve(dirname(sourcePath), 'mcpgate.lock.json');
  const lockfile = await loadLockfile(lockfilePath);

  const gateway = new UpstreamGatewayServer({
    pool,
    discoveryIndex,
    config,
    lockfile,
    payloadStore: storage,
    traceStore: storage,
  });

  const shutdown = async () => {
    await gateway.close();
    await pool.close();
    await storage.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });

  await gateway.connectStdio();
  console.error(
    `[mcpgate] stdio gateway ready (${sourcePath}) — ${connectedCount}/${statuses.length} server(s), ${totalTools} tool(s) indexed.`,
  );
}
