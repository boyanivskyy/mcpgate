import { existsSync, readdirSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseExternalMcpServers } from '../config/loader';
import type { ServerConfig } from '../config/schema';
import { estimateTokens } from '../index/tokenizer';
import { scanToolForPoisoning } from '../security/scanner';
import type { CapabilityTag, PoisoningFinding } from '../types';

export type HarnessName = 'antigravity' | 'claude' | 'cursor' | 'codex' | 'workspace';

export interface PluginAuditEntry {
  harness: HarnessName;
  name: string;
  path: string;
  enabled: boolean;
  mcpServerCount: number;
  mcpServers: string[];
  skillCount: number;
  ruleTokens: number;
  skillHeaderTokens: number;
  hookCount: number;
  capabilities: CapabilityTag[];
  poisoningFindings: PoisoningFinding[];
}

export interface RuleFileAuditEntry {
  harness: HarnessName;
  path: string;
  tokens: number;
}

export interface HarnessPluginScanResult {
  plugins: PluginAuditEntry[];
  pluginMcpSources: Array<{
    client: string;
    path: string;
    servers: Record<string, ServerConfig>;
  }>;
  ruleFiles: RuleFileAuditEntry[];
  totalAlwaysOnRuleTokens: number;
  codexServers: {
    path?: string;
    servers: Record<string, ServerConfig>;
  };
}

function inferPluginCapabilities(name: string, corpus: string): CapabilityTag[] {
  const tags = new Set<CapabilityTag>();
  const combined = `${name} ${corpus}`.toLowerCase();

  if (
    /\b(gmail|email|mail|playwright|browser|chrome|puppeteer|github|reddit|web|scrape|slack|discord|jira|linear|notion)\b/.test(
      combined,
    )
  ) {
    tags.add('untrustedInput');
  }

  if (
    /\b(gdrive|gdocs|gsheets|drive|docs|calendar|gcalendar|postgres|postgres|mysql|sqlite|supabase|stripe|database|vault|secret|credential|gmail|obsidian)\b/.test(
      combined,
    )
  ) {
    tags.add('sensitiveRead');
  }

  if (
    /\b(gmail|sendkit|email|smtp|slack|discord|webhook|twitter|github|calendar|share|publish|deploy|cloudflare|vercel|stripe|zapier|send)\b/.test(
      combined,
    )
  ) {
    tags.add('externalSink');
  }

  return [...tags];
}

function extractFrontmatterDescription(markdown: string): string {
  const match = markdown.match(/^---\s*\n([\s\S]*?)\n---/);
  if (!match?.[1]) {
    return markdown.slice(0, 400);
  }
  const descMatch = match[1].match(/description:\s*(?:"([^"]+)"|'([^']+)'|([^\n]+))/);
  return (descMatch?.[1] ?? descMatch?.[2] ?? descMatch?.[3] ?? match[1]).trim();
}

async function readJsonSafe(filePath: string): Promise<Record<string, unknown> | undefined> {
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

async function scanMarkdownDirTokens(
  dirPath: string,
): Promise<{ tokens: number; files: string[] }> {
  if (!existsSync(dirPath)) return { tokens: 0, files: [] };
  let tokens = 0;
  const files: string[] = [];
  for (const entry of readdirSync(dirPath)) {
    const fullPath = join(dirPath, entry);
    try {
      const st = statSync(fullPath);
      if (st.isFile() && /\.(md|mdc|txt)$/i.test(entry)) {
        const text = await readFile(fullPath, 'utf8');
        tokens += estimateTokens(text);
        files.push(fullPath);
      }
    } catch {
      // Ignore unreadable files during read-only scan.
    }
  }
  return { tokens, files };
}

async function scanPluginDirectory(
  harness: HarnessName,
  pluginDir: string,
  dirName: string,
  enabledOverride?: boolean,
): Promise<{
  entry: PluginAuditEntry;
  mcpSource?: { client: string; path: string; servers: Record<string, ServerConfig> };
}> {
  const manifest =
    (await readJsonSafe(join(pluginDir, 'plugin.json'))) ??
    (await readJsonSafe(join(pluginDir, '.claude-plugin', 'plugin.json'))) ??
    (await readJsonSafe(join(pluginDir, '.antigravity-plugin', 'plugin.json')));

  const pluginName =
    typeof manifest?.name === 'string' && manifest.name.trim().length > 0
      ? manifest.name.trim()
      : dirName;
  const defaultEnabled = manifest?.disabled !== true;
  const enabled = enabledOverride ?? defaultEnabled;

  // 1. Plugin-bundled MCP config
  const mcpConfigCandidates = [join(pluginDir, 'mcp_config.json'), join(pluginDir, '.mcp.json')];
  let mcpServers: Record<string, ServerConfig> = {};
  let mcpConfigPath: string | undefined;
  for (const candidate of mcpConfigCandidates) {
    const raw = await readJsonSafe(candidate);
    if (raw) {
      const parsed = parseExternalMcpServers(raw);
      if (Object.keys(parsed).length > 0) {
        mcpServers = parsed;
        mcpConfigPath = candidate;
        break;
      }
    }
  }

  // 2. Always-on rules inside plugin
  const rulesRes = await scanMarkdownDirTokens(join(pluginDir, 'rules'));

  // 3. Skills inside plugin (progressive disclosure headers + poisoning scan)
  const skillsDir = join(pluginDir, 'skills');
  let skillCount = 0;
  let skillHeaderTokens = 0;
  const corpusParts: string[] = [pluginName];
  const poisoningFindings: PoisoningFinding[] = [];

  if (existsSync(skillsDir)) {
    for (const sub of readdirSync(skillsDir)) {
      const skillFile = join(skillsDir, sub, 'SKILL.md');
      if (!existsSync(skillFile)) continue;
      try {
        const content = await readFile(skillFile, 'utf8');
        skillCount += 1;
        const desc = extractFrontmatterDescription(content);
        skillHeaderTokens += estimateTokens(`${sub}: ${desc}`);
        corpusParts.push(sub, desc);

        const findings = scanToolForPoisoning({
          server: `plugin:${pluginName}`,
          name: sub,
          description: desc,
          inputSchema: { type: 'object', properties: {} },
        });
        poisoningFindings.push(...findings);
      } catch {
        // Ignore unreadable skill files.
      }
    }
  }

  // 4. Hooks inside plugin
  const hooksJson =
    (await readJsonSafe(join(pluginDir, 'hooks.json'))) ??
    (await readJsonSafe(join(pluginDir, 'hooks', 'hooks.json')));
  const hookCount = hooksJson ? Object.keys(hooksJson).length : 0;

  const capabilities = enabled ? inferPluginCapabilities(pluginName, corpusParts.join(' ')) : [];

  const entry: PluginAuditEntry = {
    harness,
    name: pluginName,
    path: pluginDir,
    enabled,
    mcpServerCount: Object.keys(mcpServers).length,
    mcpServers: Object.keys(mcpServers),
    skillCount,
    ruleTokens: enabled ? rulesRes.tokens : 0,
    skillHeaderTokens: enabled ? skillHeaderTokens : 0,
    hookCount,
    capabilities,
    poisoningFindings,
  };

  const mcpSource =
    enabled && mcpConfigPath && Object.keys(mcpServers).length > 0
      ? {
          client: `${harness} plugin (${pluginName})`,
          path: mcpConfigPath,
          servers: mcpServers,
        }
      : undefined;

  return { entry, mcpSource };
}

/**
 * Lightweight parser for Codex CLI `~/.codex/config.toml` `[mcp_servers.<name>]` tables.
 */
export function parseCodexTomlMcpServers(tomlText: string): Record<string, ServerConfig> {
  const servers: Record<string, ServerConfig> = {};
  let currentName: string | undefined;
  let currentData: {
    command?: string;
    args: string[];
    url?: string;
    enabled: boolean;
  } = { args: [], enabled: true };

  const flush = () => {
    if (!currentName) return;
    if (currentData.url) {
      servers[currentName] = {
        transport: 'http',
        url: currentData.url,
        headers: {},
        enabled: currentData.enabled,
        capabilities: { defaultTags: [], toolTags: {} },
        policies: { default: 'allow' },
      };
    } else if (currentData.command) {
      servers[currentName] = {
        transport: 'stdio',
        command: currentData.command,
        args: currentData.args,
        env: {},
        enabled: currentData.enabled,
        capabilities: { defaultTags: [], toolTags: {} },
        policies: { default: 'allow' },
      };
    }
  };

  for (const rawLine of tomlText.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;

    const sectionMatch = line.match(/^\[mcp_servers\.([A-Za-z0-9_-]+)\]$/);
    if (sectionMatch?.[1]) {
      flush();
      currentName = sectionMatch[1];
      currentData = { args: [], enabled: true };
      continue;
    }

    if (line.startsWith('[')) {
      flush();
      currentName = undefined;
      continue;
    }

    if (!currentName) continue;

    const cmdMatch = line.match(/^command\s*=\s*"([^"]+)"/);
    if (cmdMatch?.[1]) {
      currentData.command = cmdMatch[1];
      continue;
    }
    const urlMatch = line.match(/^url\s*=\s*"([^"]+)"/);
    if (urlMatch?.[1]) {
      currentData.url = urlMatch[1];
      continue;
    }
    const enabledMatch = line.match(/^enabled\s*=\s*(true|false)/);
    if (enabledMatch?.[1]) {
      currentData.enabled = enabledMatch[1] === 'true';
      continue;
    }
    const argsMatch = line.match(/^args\s*=\s*\[(.*)\]/);
    if (argsMatch?.[1] !== undefined) {
      const items = [...argsMatch[1].matchAll(/"([^"]*)"|'([^']*)'/g)].map(
        (m) => m[1] ?? m[2] ?? '',
      );
      currentData.args = items;
    }
  }
  flush();

  return servers;
}

/**
 * Scans Antigravity, Claude Code, Cursor, Workspace, and Codex CLI plugins, rules, and MCP configs.
 */
export async function scanHarnessPluginsAndRules(options: {
  cwd: string;
  homeDir: string;
}): Promise<HarnessPluginScanResult> {
  const { cwd, homeDir } = options;
  const plugins: PluginAuditEntry[] = [];
  const pluginMcpSources: HarnessPluginScanResult['pluginMcpSources'] = [];
  const ruleFiles: RuleFileAuditEntry[] = [];

  // 1. Antigravity global plugins (~/.gemini/config/plugins/*) + enabled state from config.json
  const agyConfig = await readJsonSafe(join(homeDir, '.gemini', 'config', 'config.json'));
  const agyPluginStates =
    agyConfig?.plugins && typeof agyConfig.plugins === 'object'
      ? (agyConfig.plugins as Record<string, { enabled?: boolean }>)
      : {};

  const agyPluginRoots: Array<{ harness: HarnessName; dir: string }> = [
    { harness: 'antigravity', dir: join(homeDir, '.gemini', 'config', 'plugins') },
    { harness: 'workspace', dir: join(cwd, '.agents', 'plugins') },
  ];

  for (const root of agyPluginRoots) {
    if (!existsSync(root.dir)) continue;
    for (const dirName of readdirSync(root.dir)) {
      const fullDir = join(root.dir, dirName);
      try {
        if (!statSync(fullDir).isDirectory()) continue;
      } catch {
        continue;
      }
      const override = agyPluginStates[dirName]?.enabled;
      const { entry, mcpSource } = await scanPluginDirectory(
        root.harness,
        fullDir,
        dirName,
        override,
      );
      plugins.push(entry);
      if (mcpSource) {
        pluginMcpSources.push(mcpSource);
      }
    }
  }

  // 2. Claude Code installed plugins (~/.claude/plugins/installed_plugins.json)
  const claudeInstalledPath = join(homeDir, '.claude', 'plugins', 'installed_plugins.json');
  const claudeInstalled = await readJsonSafe(claudeInstalledPath);
  if (claudeInstalled) {
    const pluginMap =
      claudeInstalled.plugins && typeof claudeInstalled.plugins === 'object'
        ? (claudeInstalled.plugins as Record<string, unknown>)
        : claudeInstalled;

    for (const [key, value] of Object.entries(pluginMap)) {
      if (key === 'version') continue;
      const entries = Array.isArray(value) ? value : [value];
      for (const item of entries) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const installPath =
          typeof rec.installPath === 'string'
            ? rec.installPath
            : typeof rec.path === 'string'
              ? rec.path
              : undefined;
        if (!installPath || !existsSync(installPath)) continue;
        const enabledOverride = typeof rec.enabled === 'boolean' ? rec.enabled : true;
        const { entry, mcpSource } = await scanPluginDirectory(
          'claude',
          installPath,
          basename(installPath) || key,
          enabledOverride,
        );
        plugins.push(entry);
        if (mcpSource) {
          pluginMcpSources.push(mcpSource);
        }
      }
    }
  }

  // 3. Always-on rule files across workspace & harnesses
  const candidateRuleFiles: Array<{ harness: HarnessName; path: string }> = [
    { harness: 'workspace', path: join(cwd, 'AGENTS.md') },
    { harness: 'workspace', path: join(cwd, 'GEMINI.md') },
    { harness: 'claude', path: join(cwd, 'CLAUDE.md') },
    { harness: 'claude', path: join(homeDir, '.claude', 'CLAUDE.md') },
    { harness: 'cursor', path: join(cwd, '.cursorrules') },
  ];

  const seenRules = new Set<string>();
  for (const candidate of candidateRuleFiles) {
    const resolved = resolve(candidate.path);
    if (seenRules.has(resolved) || !existsSync(resolved)) continue;
    seenRules.add(resolved);
    try {
      const content = await readFile(resolved, 'utf8');
      if (content.trim().length === 0) continue;
      ruleFiles.push({
        harness: candidate.harness,
        path: resolved,
        tokens: estimateTokens(content),
      });
    } catch {
      // Skip unreadable files.
    }
  }

  const cursorRulesDir = await scanMarkdownDirTokens(join(cwd, '.cursor', 'rules'));
  for (const filePath of cursorRulesDir.files) {
    try {
      const content = await readFile(filePath, 'utf8');
      ruleFiles.push({
        harness: 'cursor',
        path: filePath,
        tokens: estimateTokens(content),
      });
    } catch {
      // Skip unreadable files.
    }
  }

  // 4. Codex CLI (~/.codex/config.toml)
  const codexPath = join(homeDir, '.codex', 'config.toml');
  let codexServers: Record<string, ServerConfig> = {};
  if (existsSync(codexPath)) {
    try {
      const toml = await readFile(codexPath, 'utf8');
      codexServers = parseCodexTomlMcpServers(toml);
    } catch {
      // Skip unreadable toml.
    }
  }

  const totalAlwaysOnRuleTokens =
    ruleFiles.reduce((sum, r) => sum + r.tokens, 0) +
    plugins.reduce((sum, p) => sum + p.ruleTokens + p.skillHeaderTokens, 0);

  return {
    plugins,
    pluginMcpSources,
    ruleFiles,
    totalAlwaysOnRuleTokens,
    codexServers: {
      path: Object.keys(codexServers).length > 0 ? codexPath : undefined,
      servers: codexServers,
    },
  };
}
