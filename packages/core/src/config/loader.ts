import { readFile } from 'node:fs/promises';
import {
  externalMcpConfigSchema,
  mcpgateConfigSchema,
  serverConfigSchema,
  type ExternalMcpServerEntry,
  type McpgateConfig,
  type ServerConfig,
} from './schema';

const PLACEHOLDER_REGEX = /\$\{(env|vault)\.([A-Za-z0-9_]+)\}/g;

/**
 * Parses and validates an in-memory mcpgate config object against the Zod schema.
 */
export function parseMcpgateConfig(raw: unknown): McpgateConfig {
  return mcpgateConfigSchema.parse(raw);
}

/**
 * Loads and validates a `mcpgate.config.json` file from disk.
 */
export async function loadMcpgateConfig(filePath: string): Promise<McpgateConfig> {
  const content = await readFile(filePath, 'utf8');
  const parsed: unknown = JSON.parse(content);
  return parseMcpgateConfig(parsed);
}

/**
 * Converts a single external `mcpServers` entry (Claude Code, Cursor, Claude Desktop)
 * into a normalized `ServerConfig`, or returns undefined if malformed/unusable.
 */
export function normalizeExternalServerEntry(
  entry: ExternalMcpServerEntry,
): ServerConfig | undefined {
  const enabled = entry.disabled !== true;
  const url = entry.url ?? entry.serverUrl;

  if (typeof url === 'string' && url.length > 0) {
    return serverConfigSchema.parse({
      transport: 'http',
      url,
      headers: entry.headers ?? {},
      enabled,
    });
  }

  if (typeof entry.command === 'string' && entry.command.length > 0) {
    return serverConfigSchema.parse({
      transport: 'stdio',
      command: entry.command,
      args: entry.args ?? [],
      env: entry.env ?? {},
      cwd: entry.cwd,
      enabled,
    });
  }

  return undefined;
}

/**
 * Parses an external MCP config JSON object (`{ mcpServers: ... }`) into a map of normalized servers.
 */
export function parseExternalMcpServers(raw: unknown): Record<string, ServerConfig> {
  const parsed = externalMcpConfigSchema.parse(raw);
  const servers: Record<string, ServerConfig> = {};

  for (const [name, entry] of Object.entries(parsed.mcpServers)) {
    const normalized = normalizeExternalServerEntry(entry);
    if (normalized) {
      servers[name] = normalized;
    }
  }

  return servers;
}

/**
 * Resolves `${env.KEY}` (and optional fallback `${vault.KEY}` from provided map) in config strings.
 */
export function resolvePlaceholders(
  input: string,
  env: Record<string, string | undefined> = process.env,
  vaultSecrets: Record<string, string> = {},
): string {
  return input.replace(PLACEHOLDER_REGEX, (match, source: string, key: string) => {
    if (source === 'env') {
      return env[key] ?? match;
    }
    if (source === 'vault') {
      return vaultSecrets[key] ?? env[key] ?? match;
    }
    return match;
  });
}

/**
 * Resolves placeholders across all string values in a string dictionary.
 */
export function resolveRecordPlaceholders(
  record: Record<string, string>,
  env: Record<string, string | undefined> = process.env,
  vaultSecrets: Record<string, string> = {},
): Record<string, string> {
  const resolved: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    resolved[key] = resolvePlaceholders(value, env, vaultSecrets);
  }
  return resolved;
}
