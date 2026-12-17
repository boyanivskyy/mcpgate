/**
 * Capability tags used by the runtime Lethal Trifecta taint engine.
 */
export type CapabilityTag = 'untrustedInput' | 'sensitiveRead' | 'externalSink';

/**
 * Policy action for a downstream tool invocation.
 */
export type PolicyAction = 'allow' | 'approve' | 'deny';

/**
 * MCP tool behavior annotations defined by the Model Context Protocol specification.
 */
export interface ToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

/**
 * JSON Schema object compatible with MCP tool `inputSchema` definitions.
 */
export interface JsonSchema {
  type?: string | string[];
  description?: string;
  properties?: Record<string, JsonSchema | boolean>;
  required?: string[];
  items?: JsonSchema | boolean | Array<JsonSchema | boolean>;
  enum?: unknown[];
  const?: unknown;
  anyOf?: Array<JsonSchema | boolean>;
  oneOf?: Array<JsonSchema | boolean>;
  allOf?: Array<JsonSchema | boolean>;
  additionalProperties?: boolean | JsonSchema;
  default?: unknown;
  format?: string;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  $defs?: Record<string, JsonSchema | boolean>;
  definitions?: Record<string, JsonSchema | boolean>;
  $ref?: string;
  [key: string]: unknown;
}

/**
 * Normalized tool record stored in the discovery index.
 */
export interface ToolRecord {
  server: string;
  name: string;
  fullName: string;
  description: string;
  inputSchema: JsonSchema;
  annotations?: ToolAnnotations;
  capabilities: CapabilityTag[];
  schemaTokens: number;
  schemaHash: string;
}

/**
 * Summary of a downstream server's indexed capabilities for cold-start instruction injection.
 */
export interface ServerDirectoryEntry {
  server: string;
  toolCount: number;
  keywords: string[];
  capabilities: CapabilityTag[];
}

/**
 * Output format for progressive tool discovery.
 */
export type DiscoverFormat = 'ts' | 'schema';

/**
 * Query parameters for progressive tool discovery.
 */
export interface DiscoverQuery {
  query: string;
  server?: string;
  format?: DiscoverFormat;
  limit?: number;
}

/**
 * Tool match returned from storage search before formatting.
 */
export interface ToolSearchHit {
  tool: ToolRecord;
  score: number;
}

/**
 * Formatted response returned by DiscoveryIndex.
 */
export interface DiscoverResult {
  format: DiscoverFormat;
  query: string;
  totalIndexed: number;
  matches: Array<{
    server: string;
    name: string;
    fullName: string;
    score: number;
    declaration?: string;
    inputSchema?: JsonSchema;
    description: string;
    capabilities: CapabilityTag[];
  }>;
  content: string;
  returnedTokens: number;
  baselineSchemaTokens: number;
}

/**
 * Execution telemetry returned by a SandboxExecutor implementation (Week 2+).
 */
export interface SandboxExecutionResult {
  ok: boolean;
  value?: unknown;
  logs: string[];
  subcalls: Array<{
    server: string;
    tool: string;
    durationMs: number;
    rawTokens: number;
  }>;
  cpuMs: number;
  wallMs: number;
  intermediateTokensSaved: number;
  error?: {
    code: 'CPU_LIMIT' | 'HEAP_LIMIT' | 'TIMEOUT' | 'SUBCALL_LIMIT' | 'POLICY_BLOCK' | 'RUNTIME';
    message: string;
  };
}

/**
 * Decision returned by TaintEngine for a downstream tool call.
 */
export interface TaintDecision {
  allowed: boolean;
  action: PolicyAction;
  taintState: {
    untrusted: boolean;
    sensitive: boolean;
  };
  causalTrail: Array<{
    step: number;
    server: string;
    tool: string;
    tags: CapabilityTag[];
  }>;
  reason?: string;
}

/**
 * Static poisoning finding detected on a tool description or schema.
 */
export interface PoisoningFinding {
  server: string;
  tool: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  rule: string;
  message: string;
}
