import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { scanHarnessPluginsAndRules } from '../doctor/plugins';
import { SQLiteStorageAdapter } from '../storage/sqlite';
import { installMcpgateIntoConfig, restoreMcpgateConfigs } from './installer';
import { parseExternalMcpServers, parseMcpgateConfig } from './loader';
import { exportHarnessPlugin } from './plugin-export';
import type { McpgateConfig, ServerConfig } from './schema';

export type SetupHarnessTarget = 'antigravity' | 'claude' | 'cursor' | 'codex';

export interface OneCommandSetupOptions {
  homeDir?: string;
  cwd?: string;
  only?: SetupHarnessTarget[];
  dryRun?: boolean;
  onViolation?: 'ask' | 'deny';
  bunBin?: string;
  cliEntryPath?: string;
}

export interface HarnessSetupAction {
  harness: SetupHarnessTarget;
  status: 'installed' | 'would_install' | 'skipped';
  detail: string;
  path?: string;
}

export interface SetupStateManifest {
  version: 1;
  installedAt: string;
  configPath: string;
  dbPath: string;
  backupDir: string;
  removedDirsOnUndo: string[];
  claudeSettingsPath?: string;
  claudeHookCommand?: string;
  codexSnippetPath?: string;
}

export interface OneCommandSetupResult {
  dryRun: boolean;
  toolwardHome: string;
  configPath: string;
  dbPath: string;
  importedServers: string[];
  actions: HarnessSetupAction[];
}

export interface ToolwardStatusReport {
  configured: boolean;
  configPath: string;
  dbPath: string;
  configuredServerCount: number;
  harnesses: Array<{
    harness: SetupHarnessTarget;
    detected: boolean;
    active: boolean;
    detail: string;
  }>;
  pluginCount: number;
  telemetry: {
    tracesCount: number;
    recentEventsCount: number;
    blockedCount: number;
    tokensSaved: number;
  };
}

export interface OneCommandUndoResult {
  removedPaths: string[];
  restoredConfigs: Array<{ originalPath: string; backupPath: string }>;
  cleanedClaudeHook: boolean;
}

async function readJsonRecord(filePath: string): Promise<Record<string, unknown> | undefined> {
  if (!existsSync(filePath)) return undefined;
  try {
    const raw = await readFile(filePath, 'utf8');
    if (raw.trim().length === 0) return undefined;
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function buildHookCommand(
  bunBin: string,
  cliEntryPath: string | undefined,
  harness: 'antigravity' | 'claude',
  dbPath: string,
  onViolation: 'ask' | 'deny',
): string {
  const launcher = cliEntryPath
    ? `${bunBin} run ${JSON.stringify(resolve(cliEntryPath))}`
    : 'toolward';
  return `${launcher} hook evaluate --harness ${harness} --db ${JSON.stringify(dbPath)} --on-violation ${onViolation}`;
}

/**
 * Zero-flag 1-command onboarding: auto-detects installed harnesses (Antigravity, Claude Code,
 * Cursor, Codex CLI), creates `~/.toolward/toolward.config.json`, wires plugins & PreToolUse
 * firewall hooks, and saves full reversible state for `toolward undo`.
 */
export async function runOneCommandSetup(
  options: OneCommandSetupOptions = {},
): Promise<OneCommandSetupResult> {
  const homeDir = resolve(options.homeDir ?? homedir());
  const cwd = resolve(options.cwd ?? process.cwd());
  const toolwardHome = join(homeDir, '.toolward');
  const configPath = join(toolwardHome, 'toolward.config.json');
  const dbPath = join(toolwardHome, 'toolward.db');
  const backupDir = join(toolwardHome, 'backup');
  const statePath = join(toolwardHome, 'setup-state.json');
  const onViolation = options.onViolation ?? 'ask';
  const bunBin = options.bunBin ?? process.execPath;
  const dryRun = options.dryRun === true;
  const allowSet = options.only?.length ? new Set(options.only) : undefined;
  const shouldConfigure = (h: SetupHarnessTarget) => !allowSet || allowSet.has(h);

  // 1. Load existing toolward config (if any) and import discovered servers read-only
  let existingConfig: McpgateConfig = parseMcpgateConfig({
    storage: { driver: 'sqlite', path: dbPath },
    security: {
      enforceLockfile: false,
      lethalTrifecta: { enabled: true, onViolation: 'approve', taintTtlSeconds: 900 },
    },
    servers: {},
  });

  const existingRaw = await readJsonRecord(configPath);
  if (existingRaw) {
    existingConfig = parseMcpgateConfig(existingRaw);
  }

  const importedServers: Record<string, ServerConfig> = { ...existingConfig.servers };
  const harnessScan = await scanHarnessPluginsAndRules({ cwd, homeDir });

  // Import Codex TOML servers (read-only)
  for (const [name, cfg] of Object.entries(harnessScan.codexServers.servers)) {
    if (name !== 'toolward' && name !== 'mcpgate' && !(name in importedServers)) {
      importedServers[name] = cfg;
    }
  }

  // Import existing Antigravity mcp_config.json servers (if any)
  const agyMcpRaw = await readJsonRecord(join(homeDir, '.gemini', 'config', 'mcp_config.json'));
  if (agyMcpRaw) {
    for (const [name, cfg] of Object.entries(parseExternalMcpServers(agyMcpRaw))) {
      if (name !== 'toolward' && name !== 'mcpgate' && !(name in importedServers)) {
        importedServers[name] = cfg;
      }
    }
  }

  const finalConfig: McpgateConfig = {
    ...existingConfig,
    storage: { ...existingConfig.storage, path: dbPath },
    servers: importedServers,
  };

  if (!dryRun) {
    await mkdir(toolwardHome, { recursive: true });
    await writeFile(configPath, `${JSON.stringify(finalConfig, null, 2)}\n`, 'utf8');
  }

  const actions: HarnessSetupAction[] = [];
  const state: SetupStateManifest = {
    version: 1,
    installedAt: new Date().toISOString(),
    configPath,
    dbPath,
    backupDir,
    removedDirsOnUndo: [],
  };

  // 2. Antigravity — native plugin (~/.gemini/config/plugins/toolward)
  const agyConfigDir = join(homeDir, '.gemini', 'config');
  if (shouldConfigure('antigravity') && existsSync(agyConfigDir)) {
    const agyPluginDir = join(agyConfigDir, 'plugins', 'toolward');
    if (dryRun) {
      actions.push({
        harness: 'antigravity',
        status: 'would_install',
        path: agyPluginDir,
        detail: 'Install native Antigravity plugin (MCP gateway + PreToolUse firewall hook)',
      });
    } else {
      await exportHarnessPlugin({
        harness: 'antigravity',
        outputDir: agyPluginDir,
        mcpgateConfigPath: configPath,
        dbPath,
        gatewayCommand: bunBin,
        cliEntryPath: options.cliEntryPath,
        onViolation,
        includeHooks: true,
      });
      state.removedDirsOnUndo.push(agyPluginDir);
      actions.push({
        harness: 'antigravity',
        status: 'installed',
        path: agyPluginDir,
        detail:
          'Installed native plugin (MCP gateway + PreToolUse firewall for gmail/gdrive/shell)',
      });
    }
  } else if (shouldConfigure('antigravity')) {
    actions.push({
      harness: 'antigravity',
      status: 'skipped',
      detail: 'Antigravity config (~/.gemini/config) not detected',
    });
  }

  // 3. Claude Code — plugin bundle + idempotent PreToolUse hook in ~/.claude/settings.json
  const claudeDir = join(homeDir, '.claude');
  const claudeJsonPath = join(homeDir, '.claude.json');
  if (shouldConfigure('claude') && (existsSync(claudeDir) || existsSync(claudeJsonPath))) {
    const claudePluginDir = join(toolwardHome, 'plugins', 'claude');
    const claudeSettingsPath = join(claudeDir, 'settings.json');
    const hookCmd = buildHookCommand(bunBin, options.cliEntryPath, 'claude', dbPath, onViolation);

    if (dryRun) {
      actions.push({
        harness: 'claude',
        status: 'would_install',
        path: claudeSettingsPath,
        detail: 'Export Claude plugin + attach PreToolUse firewall hook in ~/.claude/settings.json',
      });
    } else {
      await exportHarnessPlugin({
        harness: 'claude',
        outputDir: claudePluginDir,
        mcpgateConfigPath: configPath,
        dbPath,
        gatewayCommand: bunBin,
        cliEntryPath: options.cliEntryPath,
        onViolation,
        includeHooks: true,
      });
      state.removedDirsOnUndo.push(claudePluginDir);

      // Attach PreToolUse hook cleanly (idempotent) to ~/.claude/settings.json
      const settings = (await readJsonRecord(claudeSettingsPath)) ?? {};
      const hooksObj =
        settings.hooks && typeof settings.hooks === 'object' && !Array.isArray(settings.hooks)
          ? { ...(settings.hooks as Record<string, unknown>) }
          : {};
      const existingPre = Array.isArray(hooksObj.PreToolUse)
        ? [...(hooksObj.PreToolUse as Array<Record<string, unknown>>)]
        : [];

      const alreadyWired = existingPre.some((group) =>
        JSON.stringify(group).includes('hook evaluate'),
      );
      if (!alreadyWired) {
        existingPre.push({
          matcher: '*',
          hooks: [{ type: 'command', command: hookCmd, timeout: 10 }],
        });
        hooksObj.PreToolUse = existingPre;
        settings.hooks = hooksObj;
        await mkdir(dirname(claudeSettingsPath), { recursive: true });
        await writeFile(claudeSettingsPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
      }
      state.claudeSettingsPath = claudeSettingsPath;
      state.claudeHookCommand = hookCmd;

      actions.push({
        harness: 'claude',
        status: 'installed',
        path: claudeSettingsPath,
        detail: 'Attached PreToolUse firewall hook + exported Claude plugin bundle',
      });
    }
  } else if (shouldConfigure('claude')) {
    actions.push({
      harness: 'claude',
      status: 'skipped',
      detail: 'Claude Code (~/.claude) not detected',
    });
  }

  // 4. Cursor — migrate & rewire ~/.cursor/mcp.json if it has downstream servers
  const cursorMcpPath = join(homeDir, '.cursor', 'mcp.json');
  const cursorRaw = await readJsonRecord(cursorMcpPath);
  const cursorServers = cursorRaw ? parseExternalMcpServers(cursorRaw) : {};
  const cursorMigrable = Object.keys(cursorServers).filter(
    (k) => k !== 'toolward' && k !== 'mcpgate',
  );
  if (shouldConfigure('cursor') && cursorMigrable.length > 0) {
    if (dryRun) {
      actions.push({
        harness: 'cursor',
        status: 'would_install',
        path: cursorMcpPath,
        detail: `Migrate ${cursorMigrable.length} Cursor MCP server(s) with backup`,
      });
    } else {
      const gatewayArgs = options.cliEntryPath
        ? ['run', resolve(options.cliEntryPath), 'start', '--config', configPath]
        : ['toolward', 'start', '--config', configPath];
      await installMcpgateIntoConfig({
        targetConfigPath: cursorMcpPath,
        mcpgateConfigPath: configPath,
        backupDir,
        gatewayCommand: options.cliEntryPath ? bunBin : 'bunx',
        gatewayArgs,
      });
      actions.push({
        harness: 'cursor',
        status: 'installed',
        path: cursorMcpPath,
        detail: `Migrated ${cursorMigrable.length} Cursor MCP server(s) behind toolward (backup saved)`,
      });
    }
  } else if (shouldConfigure('cursor')) {
    actions.push({
      harness: 'cursor',
      status: 'skipped',
      detail: existsSync(cursorMcpPath)
        ? 'Cursor mcp.json already wrapped or has 0 servers'
        : 'Cursor (~/.cursor/mcp.json) not detected',
    });
  }

  // 5. Codex CLI — generate ready-to-paste snippet if ~/.codex exists
  const codexDir = join(homeDir, '.codex');
  if (shouldConfigure('codex') && existsSync(codexDir)) {
    const codexOut = join(toolwardHome, 'plugins', 'codex');
    if (dryRun) {
      actions.push({
        harness: 'codex',
        status: 'would_install',
        path: join(codexOut, 'codex-mcp-snippet.toml'),
        detail: 'Generate Codex CLI [mcp_servers.toolward] TOML snippet',
      });
    } else {
      await exportHarnessPlugin({
        harness: 'codex',
        outputDir: codexOut,
        mcpgateConfigPath: configPath,
        gatewayCommand: bunBin,
        cliEntryPath: options.cliEntryPath,
      });
      state.removedDirsOnUndo.push(codexOut);
      state.codexSnippetPath = join(codexOut, 'codex-mcp-snippet.toml');
      actions.push({
        harness: 'codex',
        status: 'installed',
        path: state.codexSnippetPath,
        detail: 'Generated Codex TOML snippet (imported existing Codex MCP servers)',
      });
    }
  } else if (shouldConfigure('codex')) {
    actions.push({
      harness: 'codex',
      status: 'skipped',
      detail: 'Codex CLI (~/.codex) not detected',
    });
  }

  if (!dryRun) {
    await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  }

  return {
    dryRun,
    toolwardHome,
    configPath,
    dbPath,
    importedServers: Object.keys(importedServers),
    actions,
  };
}

/**
 * Returns live status of toolward across harnesses and SQLite telemetry.
 */
export async function getToolwardStatus(
  options: {
    homeDir?: string;
    cwd?: string;
  } = {},
): Promise<ToolwardStatusReport> {
  const homeDir = resolve(options.homeDir ?? homedir());
  const cwd = resolve(options.cwd ?? process.cwd());
  const toolwardHome = join(homeDir, '.toolward');
  const configPath = join(toolwardHome, 'toolward.config.json');
  const dbPath = join(toolwardHome, 'toolward.db');

  const rawCfg = await readJsonRecord(configPath);
  const configured = Boolean(rawCfg);
  const configuredServerCount = rawCfg ? Object.keys(parseMcpgateConfig(rawCfg).servers).length : 0;

  const agyDetected = existsSync(join(homeDir, '.gemini', 'config'));
  const agyActive = existsSync(
    join(homeDir, '.gemini', 'config', 'plugins', 'toolward', 'plugin.json'),
  );

  const claudeDetected =
    existsSync(join(homeDir, '.claude')) || existsSync(join(homeDir, '.claude.json'));
  const claudeSettings = await readJsonRecord(join(homeDir, '.claude', 'settings.json'));
  const claudeActive = Boolean(
    claudeSettings && JSON.stringify(claudeSettings).includes('hook evaluate'),
  );

  const cursorMcpPath = join(homeDir, '.cursor', 'mcp.json');
  const cursorDetected = existsSync(cursorMcpPath);
  const cursorRaw = await readJsonRecord(cursorMcpPath);
  const cursorActive = Boolean(
    cursorRaw?.mcpServers &&
    typeof cursorRaw.mcpServers === 'object' &&
    ('toolward' in (cursorRaw.mcpServers as Record<string, unknown>) ||
      'mcpgate' in (cursorRaw.mcpServers as Record<string, unknown>)),
  );

  const codexDetected = existsSync(join(homeDir, '.codex'));
  const codexActive = existsSync(join(toolwardHome, 'plugins', 'codex', 'codex-mcp-snippet.toml'));

  let tracesCount = 0;
  let recentEventsCount = 0;
  let blockedCount = 0;
  let tokensSaved = 0;

  if (existsSync(dbPath)) {
    const storage = new SQLiteStorageAdapter({ path: dbPath });
    try {
      const traces = await storage.listTraces(100);
      const events = await storage.listRecentEvents(200);
      tracesCount = traces.length;
      recentEventsCount = events.length;
      blockedCount = events.filter((e) => e.kind === 'policy_block').length;
      tokensSaved = events.reduce((sum, e) => sum + e.tokensSaved + e.offloadTokensSaved, 0);
    } finally {
      await storage.close();
    }
  }

  const pluginScan = await scanHarnessPluginsAndRules({ cwd, homeDir });

  return {
    configured,
    configPath,
    dbPath,
    configuredServerCount,
    harnesses: [
      {
        harness: 'antigravity',
        detected: agyDetected,
        active: agyActive,
        detail: agyActive ? 'Plugin + PreToolUse hook active' : 'Not installed',
      },
      {
        harness: 'claude',
        detected: claudeDetected,
        active: claudeActive,
        detail: claudeActive ? 'PreToolUse firewall hook active' : 'Not installed',
      },
      {
        harness: 'cursor',
        detected: cursorDetected,
        active: cursorActive,
        detail: cursorActive ? 'mcp.json routed through toolward' : 'Not installed',
      },
      {
        harness: 'codex',
        detected: codexDetected,
        active: codexActive,
        detail: codexActive ? 'TOML snippet generated' : 'Not installed',
      },
    ],
    pluginCount: pluginScan.plugins.length,
    telemetry: {
      tracesCount,
      recentEventsCount,
      blockedCount,
      tokensSaved,
    },
  };
}

/**
 * Cleanly reverses `toolward setup` in 1 command: removes installed plugin folders,
 * strips the toolward hook from Claude settings, and restores all backed-up configs.
 */
export async function runOneCommandUndo(
  options: {
    homeDir?: string;
  } = {},
): Promise<OneCommandUndoResult> {
  const homeDir = resolve(options.homeDir ?? homedir());
  const toolwardHome = join(homeDir, '.toolward');
  const statePath = join(toolwardHome, 'setup-state.json');
  const backupDir = join(toolwardHome, 'backup');

  const rawState = await readJsonRecord(statePath);
  const state = rawState as unknown as SetupStateManifest | undefined;

  const removedPaths: string[] = [];
  const dirsToRemove = new Set<string>([
    ...(state?.removedDirsOnUndo ?? []),
    join(homeDir, '.gemini', 'config', 'plugins', 'toolward'),
    join(homeDir, '.gemini', 'config', 'plugins', 'mcpgate'),
  ]);

  for (const dirPath of dirsToRemove) {
    if (existsSync(dirPath)) {
      await rm(dirPath, { recursive: true, force: true });
      removedPaths.push(dirPath);
    }
  }

  let cleanedClaudeHook = false;
  const claudeSettingsPath = state?.claudeSettingsPath ?? join(homeDir, '.claude', 'settings.json');
  const claudeSettings = await readJsonRecord(claudeSettingsPath);
  if (
    claudeSettings?.hooks &&
    typeof claudeSettings.hooks === 'object' &&
    !Array.isArray(claudeSettings.hooks)
  ) {
    const hooksObj = { ...(claudeSettings.hooks as Record<string, unknown>) };
    if (Array.isArray(hooksObj.PreToolUse)) {
      const before = hooksObj.PreToolUse.length;
      const filtered = hooksObj.PreToolUse.filter(
        (group) => !JSON.stringify(group).includes('hook evaluate'),
      );
      if (filtered.length !== before) {
        if (filtered.length === 0) {
          delete hooksObj.PreToolUse;
        } else {
          hooksObj.PreToolUse = filtered;
        }
        claudeSettings.hooks = hooksObj;
        await writeFile(claudeSettingsPath, `${JSON.stringify(claudeSettings, null, 2)}\n`, 'utf8');
        cleanedClaudeHook = true;
      }
    }
  }

  const restored = await restoreMcpgateConfigs({ backupDir: state?.backupDir ?? backupDir });

  if (existsSync(statePath)) {
    await rm(statePath, { force: true });
    removedPaths.push(statePath);
  }

  return {
    removedPaths,
    restoredConfigs: restored.restored,
    cleanedClaudeHook,
  };
}
