import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export interface UiCommandCliOptions {
  port?: string;
  config?: string;
  db?: string;
  open?: boolean;
}

/**
 * Starts the HTTP MCP gateway + live FinOps/HITL Telemetry Dashboard and opens it in the browser.
 */
export async function executeUiCommand(options: UiCommandCliOptions): Promise<void> {
  const repoRoot = resolve(import.meta.dir, '../../../..');
  const serverEntry = resolve(repoRoot, 'apps/server/src/index.ts');
  const dashboardDist = resolve(repoRoot, 'apps/dashboard/dist/index.html');
  const port = options.port ?? process.env.TOOLWARD_PORT ?? process.env.MCPGATE_PORT ?? '4310';

  const defaultConfig = join(homedir(), '.toolward', 'toolward.config.json');
  const defaultDb = join(homedir(), '.toolward', 'toolward.db');
  const configPath = options.config ?? (existsSync(defaultConfig) ? defaultConfig : undefined);
  const dbPath = options.db ?? (existsSync(defaultConfig) ? defaultDb : undefined);

  if (!existsSync(dashboardDist)) {
    console.log('Building dashboard assets (first run)...');
    const build = Bun.spawnSync([process.execPath, 'run', 'build:dashboard'], {
      cwd: repoRoot,
      stdout: 'inherit',
      stderr: 'inherit',
    });
    if (build.exitCode !== 0) {
      throw new Error('Failed to build dashboard UI.');
    }
  }

  const url = `http://127.0.0.1:${port}/`;
  console.log(`Starting toolward gateway & dashboard at ${url}`);

  const env: Record<string, string | undefined> = {
    ...process.env,
    TOOLWARD_PORT: port,
    MCPGATE_PORT: port,
  };
  if (configPath) {
    env.TOOLWARD_CONFIG = configPath;
    env.MCPGATE_CONFIG = configPath;
  }
  if (dbPath) {
    env.TOOLWARD_DB = dbPath;
    env.MCPGATE_DB = dbPath;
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
    }, 800);
  }

  const proc = Bun.spawn([process.execPath, 'run', serverEntry], {
    cwd: repoRoot,
    env,
    stdout: 'inherit',
    stderr: 'inherit',
  });

  await proc.exited;
}
