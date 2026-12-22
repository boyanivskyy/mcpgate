import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  DownstreamPool,
  approveLockfileChanges,
  formatLockfileDiff,
  loadLockfile,
  loadMcpgateConfig,
  parseExternalMcpServers,
  parseMcpgateConfig,
  saveLockfile,
  verifyLockfile,
  type McpgateConfig,
  type ToolRecord,
} from '@toolward/core';

export interface LockCommandCliOptions {
  config?: string;
  lockfile: string;
  tool?: string[];
  json?: boolean;
  timeout?: string;
}

async function resolveConfig(explicitPath?: string): Promise<McpgateConfig> {
  const candidate =
    explicitPath ??
    (existsSync(resolve('mcpgate.config.json')) ? 'mcpgate.config.json' : '.mcp.json');
  const resolved = resolve(candidate);
  const raw = JSON.parse(await readFile(resolved, 'utf8')) as Record<string, unknown>;
  if ('mcpServers' in raw && !('servers' in raw)) {
    return parseMcpgateConfig({ servers: parseExternalMcpServers(raw) });
  }
  return loadMcpgateConfig(resolved);
}

async function fetchLiveTools(config: McpgateConfig, timeoutMs: number): Promise<ToolRecord[]> {
  const pool = new DownstreamPool({
    servers: config.servers,
    connectTimeoutMs: timeoutMs,
    requestTimeoutMs: timeoutMs,
  });
  try {
    await pool.connectAll();
    return pool.listTools();
  } finally {
    await pool.close();
  }
}

export async function executeLockApprove(options: LockCommandCliOptions): Promise<void> {
  const timeoutMs = Number(options.timeout ?? '5000');
  const config = await resolveConfig(options.config);
  const tools = await fetchLiveTools(config, timeoutMs);
  const existing = await loadLockfile(options.lockfile);
  const next = approveLockfileChanges(tools, existing, options.tool);
  await saveLockfile(options.lockfile, next);
  console.log(
    `Approved ${Object.keys(next.tools).length} tool(s) in ${resolve(options.lockfile)}.`,
  );
}

export async function executeLockVerify(options: LockCommandCliOptions): Promise<boolean> {
  const timeoutMs = Number(options.timeout ?? '5000');
  const lockfile = await loadLockfile(options.lockfile);
  if (!lockfile) {
    throw new Error(
      `Lockfile not found at ${resolve(options.lockfile)}. Run \`mcpgate lock approve\` first.`,
    );
  }
  const config = await resolveConfig(options.config);
  const tools = await fetchLiveTools(config, timeoutMs);
  const report = verifyLockfile(tools, lockfile);

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatLockfileDiff(report));
  }

  return report.ok;
}
