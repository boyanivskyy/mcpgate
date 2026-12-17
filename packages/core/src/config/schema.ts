import { z } from 'zod';

export const capabilityTagSchema = z.enum(['untrustedInput', 'sensitiveRead', 'externalSink']);

export const policyActionSchema = z.enum(['allow', 'approve', 'deny']);

export const serverCapabilitiesConfigSchema = z.object({
  defaultTags: z.array(capabilityTagSchema).default([]),
  toolTags: z.record(z.string(), z.array(capabilityTagSchema)).default({}),
});

const serverBaseFields = {
  enabled: z.boolean().default(true),
  capabilities: serverCapabilitiesConfigSchema.prefault({}),
  policies: z.record(z.string(), policyActionSchema).default({}),
};

export const stdioServerConfigSchema = z.object({
  transport: z.literal('stdio'),
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
  cwd: z.string().optional(),
  ...serverBaseFields,
});

export const httpServerConfigSchema = z.object({
  transport: z.literal('http'),
  url: z.string().url(),
  headers: z.record(z.string(), z.string()).default({}),
  ...serverBaseFields,
});

export const serverConfigSchema = z.discriminatedUnion('transport', [
  stdioServerConfigSchema,
  httpServerConfigSchema,
]);

export const discoveryConfigSchema = z.object({
  mode: z.enum(['fts5', 'hybrid']).default('hybrid'),
  defaultFormat: z.enum(['ts', 'schema']).default('ts'),
  defaultLimit: z.number().int().min(1).max(50).default(5),
  pinnedTools: z.array(z.string().min(1)).default([]),
});

export const sandboxConfigSchema = z.object({
  enabled: z.boolean().default(true),
  memoryLimitMb: z.number().int().min(4).max(512).default(32),
  cpuLimitMs: z.number().int().min(50).max(30000).default(1000),
  wallTimeoutMs: z.number().int().min(100).max(120000).default(15000),
  maxSubcalls: z.number().int().min(1).max(200).default(25),
});

export const shapingConfigSchema = z.object({
  maxInlineTokens: z.number().int().min(100).max(100000).default(2500),
  payloadTtlSeconds: z.number().int().min(10).max(86400).default(3600),
  redactSecrets: z.boolean().default(true),
});

export const lethalTrifectaConfigSchema = z.object({
  enabled: z.boolean().default(true),
  onViolation: policyActionSchema.default('approve'),
  taintTtlSeconds: z.number().int().min(10).max(86400).default(900),
});

export const hitlConfigSchema = z.object({
  preferMcpElicitation: z.boolean().default(true),
  dashboardFallback: z.boolean().default(true),
  approvalTimeoutMs: z.number().int().min(1000).max(600000).default(120000),
});

export const circuitBreakerConfigSchema = z.object({
  maxCallsPerMinute: z.number().int().min(1).max(10000).default(40),
  maxIdenticalCallsPerSession: z.number().int().min(1).max(100).default(4),
});

export const securityConfigSchema = z.object({
  enforceLockfile: z.boolean().default(true),
  blockPoisoningSeverity: z.enum(['low', 'medium', 'high', 'critical']).default('high'),
  lethalTrifecta: lethalTrifectaConfigSchema.prefault({}),
  hitl: hitlConfigSchema.prefault({}),
  circuitBreaker: circuitBreakerConfigSchema.prefault({}),
});

export const storageConfigSchema = z.object({
  driver: z.enum(['sqlite', 'postgres']).default('sqlite'),
  path: z.string().default('.mcpgate/mcpgate.db'),
  connectionString: z.string().optional(),
});

export const mcpgateConfigSchema = z.object({
  discovery: discoveryConfigSchema.prefault({}),
  sandbox: sandboxConfigSchema.prefault({}),
  shaping: shapingConfigSchema.prefault({}),
  security: securityConfigSchema.prefault({}),
  storage: storageConfigSchema.prefault({}),
  servers: z.record(z.string(), serverConfigSchema).default({}),
});

export type StdioServerConfig = z.infer<typeof stdioServerConfigSchema>;
export type HttpServerConfig = z.infer<typeof httpServerConfigSchema>;
export type ServerConfig = z.infer<typeof serverConfigSchema>;
export type McpgateConfig = z.infer<typeof mcpgateConfigSchema>;
export type McpgateConfigInput = z.input<typeof mcpgateConfigSchema>;

/**
 * Loose schema for standard Claude Code / Cursor / Claude Desktop `mcpServers` entries.
 */
export const externalMcpServerEntrySchema = z
  .object({
    type: z.enum(['stdio', 'http', 'sse', 'streamable-http']).optional(),
    transport: z.enum(['stdio', 'http', 'sse', 'streamable-http']).optional(),
    command: z.string().optional(),
    args: z.array(z.string()).optional(),
    env: z.record(z.string(), z.string()).optional(),
    cwd: z.string().optional(),
    url: z.string().optional(),
    serverUrl: z.string().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    disabled: z.boolean().optional(),
  })
  .passthrough();

export const externalMcpConfigSchema = z
  .object({
    mcpServers: z.record(z.string(), externalMcpServerEntrySchema).default({}),
  })
  .passthrough();

export type ExternalMcpServerEntry = z.infer<typeof externalMcpServerEntrySchema>;
