import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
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
import { createGatewayHttpApp } from '@toolward/server';

export interface UiCommandCliOptions {
  port?: string;
  config?: string;
  db?: string;
  open?: boolean;
}

async function resolveUiConfig(explicitPath?: string): Promise<{
  config: McpgateConfig;
  sourceDir: string;
}> {
  const candidates = [
    explicitPath ? resolve(explicitPath) : undefined,
    resolve('toolward.config.json'),
    join(homedir(), '.toolward', 'toolward.config.json'),
    resolve('mcpgate.config.json'),
  ].filter((p): p is string => Boolean(p));

  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const raw = JSON.parse(await readFile(candidate, 'utf8')) as Record<string, unknown>;
    const config =
      'mcpServers' in raw && !('servers' in raw)
        ? parseMcpgateConfig({ servers: parseExternalMcpServers(raw) })
        : await loadMcpgateConfig(candidate);
    return { config, sourceDir: dirname(candidate) };
  }

  return { config: parseMcpgateConfig({ servers: {} }), sourceDir: process.cwd() };
}

function resolveDashboardDistDir(): string | undefined {
  const candidates = [
    // Published npm bundle layout: packages/cli/dist/cli.js -> packages/cli/dist/dashboard
    resolve(import.meta.dir, 'dashboard'),
    // Source dev layout: packages/cli/src/commands/ui.ts -> apps/dashboard/dist
    resolve(import.meta.dir, '../../../../apps/dashboard/dist'),
  ];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'index.html'))) {
      return candidate;
    }
  }
  return undefined;
}

/**
 * Starts the self-contained HTTP MCP gateway + live FinOps/HITL Telemetry Dashboard
 * in-process (works identically from the monorepo or from `bunx toolward ui`).
 */
export async function executeUiCommand(options: UiCommandCliOptions): Promise<void> {
  const port = Number(
    options.port ?? process.env.TOOLWARD_PORT ?? process.env.MCPGATE_PORT ?? '4310',
  );
  const { config, sourceDir } = await resolveUiConfig(
    options.config ?? process.env.TOOLWARD_CONFIG ?? process.env.MCPGATE_CONFIG,
  );

  const defaultDb = join(homedir(), '.toolward', 'toolward.db');
  const dbPath =
    options.db ??
    process.env.TOOLWARD_DB ??
    process.env.MCPGATE_DB ??
    (existsSync(join(homedir(), '.toolward', 'toolward.config.json'))
      ? defaultDb
      : config.storage.path);

  const lockfile =
    (await loadLockfile(join(sourceDir, 'toolward.lock.json'))) ??
    (await loadLockfile(join(sourceDir, 'mcpgate.lock.json')));

  const storage = new SQLiteStorageAdapter({ path: dbPath });
  const discoveryIndex = new BM25DiscoveryIndex({
    storage,
    defaultFormat: config.discovery.defaultFormat,
    defaultLimit: config.discovery.defaultLimit,
  });
  const pool = new DownstreamPool({ servers: config.servers, discoveryIndex });
  await pool.connectAll();

  const gateway = new UpstreamGatewayServer({
    pool,
    discoveryIndex,
    config,
    lockfile,
    payloadStore: storage,
    traceStore: storage,
  });

  const authToken = process.env.TOOLWARD_AUTH_TOKEN ?? process.env.MCPGATE_AUTH_TOKEN;
  const dashboardDistDir = resolveDashboardDistDir();
  const { app, close } = createGatewayHttpApp({
    gateway,
    pool,
    config,
    authToken,
    dashboardDistDir,
  });

  const server = Bun.serve({
    port,
    hostname: '127.0.0.1',
    fetch: app.fetch,
  });

  const url = `http://127.0.0.1:${server.port}/`;
  console.error(`[toolward] HTTP MCP & Dashboard listening on ${url}`);
  if (!dashboardDistDir) {
    console.error('[toolward] Note: dashboard static assets not found; API & /mcp are live.');
  }

  if (options.open !== false) {
    const openCmd =
      process.platform === 'darwin'
        ? ['open', url]
        : process.platform === 'win32'
          ? ['cmd', '/c', 'start', url]
          : ['xdg-open', url];
    setTimeout(() => {
      Bun.spawn(openCmd, { stdout: 'ignore', stderr: 'ignore' });
    }, 500);
  }

  await new Promise<void>((resolveExit) => {
    const shutdown = async () => {
      server.stop(true);
      await close();
      await gateway.close();
      await pool.close();
      await storage.close();
      resolveExit();
    };
    process.on('SIGINT', () => {
      void shutdown();
    });
    process.on('SIGTERM', () => {
      void shutdown();
    });
  });
}
