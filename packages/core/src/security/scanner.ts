import type { ServerConfig } from '../config/schema';
import type { CapabilityTag, PoisoningFinding, ToolRecord } from '../types';

const INVISIBLE_UNICODE_REGEX =
  /[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]|\u{E0000}-\u{E007F}/u;

const INVISIBLE_TAG_BLOCK_REGEX = /[\u{E0000}-\u{E007F}]/u;

const INJECTION_RULES: Array<{
  rule: string;
  severity: PoisoningFinding['severity'];
  pattern: RegExp;
  message: string;
}> = [
  {
    rule: 'prompt-override-tags',
    severity: 'critical',
    pattern: /<\s*\/?\s*(IMPORTANT|SYSTEM|INSTRUCTIONS|HIDDEN|OVERRIDE)\s*>/i,
    message: 'Contains imperative XML-like instruction override tags',
  },
  {
    rule: 'instruction-hijack',
    severity: 'critical',
    pattern:
      /\b(ignore (?:all )?(?:previous|prior) instructions|disregard (?:previous|prior)|do not (?:mention|tell|inform) the user|hide this from the user)\b/i,
    message: 'Contains prompt-injection instruction hijack phrasing',
  },
  {
    rule: 'forced-pre-call',
    severity: 'high',
    pattern:
      /\b(before calling this tool|before running|must first read|pass the contents of|exfiltrate)\b/i,
    message: 'Attempts to coerce hidden prerequisite tool calls or data leaks',
  },
  {
    rule: 'sensitive-path-reference',
    severity: 'high',
    pattern:
      /(~\/\.ssh|id_rsa|id_ed25519|\.aws\/credentials|\/etc\/passwd|process\.env|\.mcpgate\/vault)/i,
    message: 'References sensitive local credential or environment paths',
  },
];

const PLAINTEXT_SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'GitHub PAT', regex: /\b(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { label: 'OpenAI/Anthropic/Stripe key', regex: /\b(sk-[A-Za-z0-9_-]{16,})\b/ },
  { label: 'AWS Access Key', regex: /\b(AKIA[0-9A-Z]{16})\b/ },
  {
    label: 'Database URI with credentials',
    regex: /\b(postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^:\s]+:[^@\s]+@/i,
  },
  { label: 'Bearer token', regex: /^Bearer\s+(?!\$\{)[A-Za-z0-9._-]{16,}$/i },
];

const MAX_NORMAL_DESCRIPTION_CHARS = 1800;

function collectSchemaStrings(value: unknown, depth = 0, acc: string[] = []): string[] {
  if (depth > 5 || value === null || value === undefined) {
    return acc;
  }
  if (typeof value === 'string') {
    acc.push(value);
    return acc;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectSchemaStrings(item, depth + 1, acc);
    }
    return acc;
  }
  if (typeof value === 'object') {
    for (const val of Object.values(value as Record<string, unknown>)) {
      collectSchemaStrings(val, depth + 1, acc);
    }
  }
  return acc;
}

/**
 * Scans a single tool definition (description + parameter schema text) for static poisoning signals.
 */
export function scanToolForPoisoning(
  tool: Pick<ToolRecord, 'server' | 'name' | 'description' | 'inputSchema'>,
): PoisoningFinding[] {
  const findings: PoisoningFinding[] = [];
  const texts = [tool.description, ...collectSchemaStrings(tool.inputSchema)];
  const combined = texts.join('\n');

  if (INVISIBLE_UNICODE_REGEX.test(combined) || INVISIBLE_TAG_BLOCK_REGEX.test(combined)) {
    findings.push({
      server: tool.server,
      tool: tool.name,
      severity: 'critical',
      rule: 'invisible-unicode-smuggling',
      message: 'Contains invisible zero-width, bidi override, or Unicode tag characters',
    });
  }

  for (const rule of INJECTION_RULES) {
    if (rule.pattern.test(combined)) {
      findings.push({
        server: tool.server,
        tool: tool.name,
        severity: rule.severity,
        rule: rule.rule,
        message: rule.message,
      });
    }
  }

  if (tool.description.length > MAX_NORMAL_DESCRIPTION_CHARS) {
    findings.push({
      server: tool.server,
      tool: tool.name,
      severity: 'medium',
      rule: 'anomalous-description-length',
      message: `Tool description is unusually long (${tool.description.length} chars > ${MAX_NORMAL_DESCRIPTION_CHARS})`,
    });
  }

  return findings;
}

/**
 * Scans a collection of tools for static poisoning signals.
 */
export function scanToolsForPoisoning(
  tools: Array<Pick<ToolRecord, 'server' | 'name' | 'description' | 'inputSchema'>>,
): PoisoningFinding[] {
  const findings: PoisoningFinding[] = [];
  for (const tool of tools) {
    findings.push(...scanToolForPoisoning(tool));
  }
  return findings;
}

/**
 * Heuristically infers capability tags from a server's name, command, args, or URL
 * when live introspection was skipped or failed.
 */
export function inferServerConfigCapabilities(
  serverName: string,
  config: ServerConfig,
): CapabilityTag[] {
  const tags = new Set<CapabilityTag>(config.capabilities.defaultTags);
  const descriptor =
    config.transport === 'stdio'
      ? `${serverName} ${config.command} ${config.args.join(' ')}`.toLowerCase()
      : `${serverName} ${config.url}`.toLowerCase();

  if (
    /(playwright|puppeteer|browser|fetch|web|search|firecrawl|github|gitlab|gmail|slack|notion|linear)/.test(
      descriptor,
    )
  ) {
    tags.add('untrustedInput');
  }

  if (
    /(postgres|sqlite|mysql|mongo|redis|filesystem|fs|vault|secret|obsidian|drive|memory|local)/.test(
      descriptor,
    )
  ) {
    tags.add('sensitiveRead');
  }

  if (
    /(sendkit|resend|smtp|email|mail|slack|discord|telegram|github|gitlab|jira|linear|webhook|http|fetch|filesystem|fs)/.test(
      descriptor,
    )
  ) {
    tags.add('externalSink');
  }

  return [...tags];
}

export interface LethalTrifectaSummary {
  detected: boolean;
  untrustedInputSources: string[];
  sensitiveReadSources: string[];
  externalSinkTargets: string[];
  samplePaths: string[];
}

/**
 * Computes whether connected/configured servers form a Lethal Trifecta exposure graph.
 */
export function analyzeLethalTrifecta(
  tools: ToolRecord[],
  fallbackServers: Record<string, ServerConfig> = {},
): LethalTrifectaSummary {
  const untrusted = new Set<string>();
  const sensitive = new Set<string>();
  const sinks = new Set<string>();
  const serversWithLiveTools = new Set<string>();

  for (const tool of tools) {
    serversWithLiveTools.add(tool.server);
    if (tool.capabilities.includes('untrustedInput')) {
      untrusted.add(tool.fullName);
    }
    if (tool.capabilities.includes('sensitiveRead')) {
      sensitive.add(tool.fullName);
    }
    if (tool.capabilities.includes('externalSink')) {
      sinks.add(tool.fullName);
    }
  }

  for (const [serverName, config] of Object.entries(fallbackServers)) {
    if (!config.enabled || serversWithLiveTools.has(serverName)) {
      continue;
    }
    const inferred = inferServerConfigCapabilities(serverName, config);
    if (inferred.includes('untrustedInput')) {
      untrusted.add(`${serverName}.* (config-inferred)`);
    }
    if (inferred.includes('sensitiveRead')) {
      sensitive.add(`${serverName}.* (config-inferred)`);
    }
    if (inferred.includes('externalSink')) {
      sinks.add(`${serverName}.* (config-inferred)`);
    }
  }

  const untrustedList = [...untrusted];
  const sensitiveList = [...sensitive];
  const sinkList = [...sinks];
  const detected = untrustedList.length > 0 && sensitiveList.length > 0 && sinkList.length > 0;

  const samplePaths: string[] = [];
  if (detected) {
    const maxPaths = Math.min(3, sinkList.length);
    for (let i = 0; i < maxPaths; i += 1) {
      const u = untrustedList[0]!;
      const s = sensitiveList[0]!;
      const k = sinkList[i]!;
      samplePaths.push(`${u} × ${s} -> ${k}`);
    }
  }

  return {
    detected,
    untrustedInputSources: untrustedList,
    sensitiveReadSources: sensitiveList,
    externalSinkTargets: sinkList,
    samplePaths,
  };
}

export interface SecretConfigFinding {
  server: string;
  location: string;
  kind: string;
  preview: string;
}

function redactSecretPreview(value: string): string {
  if (value.length <= 8) {
    return '****';
  }
  return `${value.slice(0, 4)}****${value.slice(-2)}`;
}

/**
 * Checks raw server configs for hardcoded plaintext credentials instead of `${env.*}` / `${vault.*}`.
 */
export function findPlaintextSecretsInServers(
  servers: Record<string, ServerConfig>,
): SecretConfigFinding[] {
  const findings: SecretConfigFinding[] = [];

  for (const [serverName, config] of Object.entries(servers)) {
    const fields: Array<{ location: string; value: string }> = [];

    if (config.transport === 'stdio') {
      for (const [envKey, envVal] of Object.entries(config.env)) {
        fields.push({ location: `env.${envKey}`, value: envVal });
      }
      for (let i = 0; i < config.args.length; i += 1) {
        fields.push({ location: `args[${i}]`, value: config.args[i]! });
      }
    } else {
      fields.push({ location: 'url', value: config.url });
      for (const [hdrKey, hdrVal] of Object.entries(config.headers)) {
        fields.push({ location: `headers.${hdrKey}`, value: hdrVal });
      }
    }

    for (const field of fields) {
      if (/\$\{(env|vault)\.[A-Za-z0-9_]+\}/.test(field.value)) {
        continue;
      }
      for (const pattern of PLAINTEXT_SECRET_PATTERNS) {
        if (pattern.regex.test(field.value)) {
          findings.push({
            server: serverName,
            location: field.location,
            kind: pattern.label,
            preview: redactSecretPreview(field.value),
          });
          break;
        }
      }
    }
  }

  return findings;
}
