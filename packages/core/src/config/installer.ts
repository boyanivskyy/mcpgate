import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { parseExternalMcpServers, parseMcpgateConfig } from './loader';
import type { McpgateConfig, ServerConfig } from './schema';

export interface BackupRecord {
  originalPath: string;
  backupPath: string;
  installedAt: string;
}

export interface BackupManifest {
  version: 1;
  records: BackupRecord[];
}

export interface InstallOptions {
  targetConfigPath: string;
  mcpgateConfigPath: string;
  backupDir: string;
  gatewayCommand?: string;
  gatewayArgs?: string[];
  dryRun?: boolean;
}

export interface InstallResult {
  targetConfigPath: string;
  mcpgateConfigPath: string;
  backupPath?: string;
  migratedServers: string[];
  dryRun: boolean;
}

export interface RestoreResult {
  restored: Array<{ originalPath: string; backupPath: string }>;
  remainingRecords: number;
}

function getManifestPath(backupDir: string): string {
  return join(backupDir, 'manifest.json');
}

async function readManifest(backupDir: string): Promise<BackupManifest> {
  const manifestPath = getManifestPath(backupDir);
  if (!existsSync(manifestPath)) {
    return { version: 1, records: [] };
  }
  const raw = await readFile(manifestPath, 'utf8');
  return JSON.parse(raw) as BackupManifest;
}

async function writeManifest(backupDir: string, manifest: BackupManifest): Promise<void> {
  await mkdir(backupDir, { recursive: true });
  await writeFile(getManifestPath(backupDir), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

/**
 * Backs up a client MCP config file, migrates its `mcpServers` into `mcpgate.config.json`,
 * and rewires the client config to launch `mcpgate start`.
 */
export async function installMcpgateIntoConfig(options: InstallOptions): Promise<InstallResult> {
  const targetPath = resolve(options.targetConfigPath);
  const mcpgatePath = resolve(options.mcpgateConfigPath);
  const backupDir = resolve(options.backupDir);

  if (!existsSync(targetPath)) {
    throw new Error(`Target MCP config file not found: ${targetPath}`);
  }

  const originalRaw = await readFile(targetPath, 'utf8');
  const parsedTarget = JSON.parse(originalRaw) as Record<string, unknown>;
  const extracted = parseExternalMcpServers(parsedTarget);

  const migratedEntries: Record<string, ServerConfig> = {};
  for (const [name, cfg] of Object.entries(extracted)) {
    if (name === 'mcpgate') {
      continue;
    }
    migratedEntries[name] = cfg;
  }

  const migratedServers = Object.keys(migratedEntries);
  if (migratedServers.length === 0) {
    throw new Error(`No downstream mcpServers found to migrate in ${targetPath}`);
  }

  let existingGateConfig: McpgateConfig = parseMcpgateConfig({ servers: {} });
  if (existsSync(mcpgatePath)) {
    const existingRaw = await readFile(mcpgatePath, 'utf8');
    existingGateConfig = parseMcpgateConfig(JSON.parse(existingRaw));
  }

  const mergedGateConfig: McpgateConfig = {
    ...existingGateConfig,
    servers: {
      ...existingGateConfig.servers,
      ...migratedEntries,
    },
  };

  const gatewayCommand = options.gatewayCommand ?? 'bunx';
  const gatewayArgs = options.gatewayArgs ?? ['mcpgate', 'start', '--config', mcpgatePath];

  const rewrittenTarget: Record<string, unknown> = {
    ...parsedTarget,
    mcpServers: {
      mcpgate: {
        command: gatewayCommand,
        args: gatewayArgs,
      },
    },
  };

  if (options.dryRun) {
    return {
      targetConfigPath: targetPath,
      mcpgateConfigPath: mcpgatePath,
      migratedServers,
      dryRun: true,
    };
  }

  await mkdir(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeBase = basename(targetPath).replace(/[^A-Za-z0-9._-]/g, '_');
  const backupPath = join(backupDir, `${safeBase}.${stamp}.bak.json`);
  await writeFile(backupPath, originalRaw, 'utf8');

  const manifest = await readManifest(backupDir);
  manifest.records.push({
    originalPath: targetPath,
    backupPath,
    installedAt: new Date().toISOString(),
  });
  await writeManifest(backupDir, manifest);

  await mkdir(dirname(mcpgatePath), { recursive: true });
  await writeFile(mcpgatePath, `${JSON.stringify(mergedGateConfig, null, 2)}\n`, 'utf8');

  await writeFile(targetPath, `${JSON.stringify(rewrittenTarget, null, 2)}\n`, 'utf8');

  return {
    targetConfigPath: targetPath,
    mcpgateConfigPath: mcpgatePath,
    backupPath,
    migratedServers,
    dryRun: false,
  };
}

/**
 * Restores one or all client MCP config files from `.mcpgate/backup/manifest.json`.
 */
export async function restoreMcpgateConfigs(options: {
  backupDir: string;
  targetConfigPath?: string;
}): Promise<RestoreResult> {
  const backupDir = resolve(options.backupDir);
  const manifest = await readManifest(backupDir);
  const filterPath = options.targetConfigPath ? resolve(options.targetConfigPath) : undefined;

  const restored: Array<{ originalPath: string; backupPath: string }> = [];
  const remaining: BackupRecord[] = [];

  // Process newest backups last-in-first-out so repeated installs roll back to latest pre-install state.
  const latestByOriginal = new Map<string, BackupRecord>();
  for (const record of manifest.records) {
    if (filterPath && record.originalPath !== filterPath) {
      remaining.push(record);
      continue;
    }
    latestByOriginal.set(record.originalPath, record);
  }

  for (const [originalPath, record] of latestByOriginal) {
    if (!existsSync(record.backupPath)) {
      throw new Error(`Backup file missing: ${record.backupPath}`);
    }
    const content = await readFile(record.backupPath, 'utf8');
    await mkdir(dirname(originalPath), { recursive: true });
    await writeFile(originalPath, content, 'utf8');
    restored.push({ originalPath, backupPath: record.backupPath });
  }

  await writeManifest(backupDir, {
    version: 1,
    records: remaining,
  });

  return {
    restored,
    remainingRecords: remaining.length,
  };
}
