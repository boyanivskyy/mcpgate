import type { JsonSchema, ToolRecord } from '../types';

const VALID_TS_IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const TS_RESERVED_WORDS = new Set([
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'import',
  'in',
  'instanceof',
  'new',
  'null',
  'return',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'as',
  'implements',
  'interface',
  'let',
  'package',
  'private',
  'protected',
  'public',
  'static',
  'yield',
  'any',
  'boolean',
  'number',
  'string',
  'symbol',
  'unknown',
  'never',
]);

interface EmitContext {
  rootSchema: JsonSchema;
  activeRefs: Set<string>;
}

/**
 * Sanitizes an arbitrary server or tool identifier into a valid TypeScript identifier.
 */
export function toSafeIdentifier(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_$]/g, '_');
  const prefixed = /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
  const nonEmpty = prefixed.length > 0 ? prefixed : '_tool';
  return TS_RESERVED_WORDS.has(nonEmpty) ? `${nonEmpty}_` : nonEmpty;
}

function formatPropertyKey(key: string): string {
  return VALID_TS_IDENTIFIER.test(key) ? key : JSON.stringify(key);
}

function sanitizeCommentText(raw: string, maxLength = 120): string {
  const collapsed = raw.replace(/\*\//g, '* /').replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) {
    return collapsed;
  }
  return `${collapsed.slice(0, maxLength - 3)}...`;
}

function resolveLocalRef(ref: string, rootSchema: JsonSchema): JsonSchema | boolean | undefined {
  if (!ref.startsWith('#/')) {
    return undefined;
  }
  const segments = ref
    .slice(2)
    .split('/')
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));

  let current: unknown = rootSchema;
  for (const segment of segments) {
    if (current === null || typeof current !== 'object' || Array.isArray(current)) {
      return undefined;
    }
    const record = current as Record<string, unknown>;
    if (!(segment in record)) {
      return undefined;
    }
    current = record[segment];
  }

  if (typeof current === 'boolean') {
    return current;
  }
  if (current !== null && typeof current === 'object' && !Array.isArray(current)) {
    return current as JsonSchema;
  }
  return undefined;
}

function wrapUnionMember(tsType: string): string {
  return tsType.includes('|') || tsType.includes('&') ? `(${tsType})` : tsType;
}

function emitLiteralList(values: unknown[]): string {
  if (values.length === 0) {
    return 'never';
  }
  return values.map((v) => JSON.stringify(v)).join(' | ');
}

function emitPrimitiveType(schemaType: string): string {
  switch (schemaType) {
    case 'string':
      return 'string';
    case 'number':
    case 'integer':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'null':
      return 'null';
    case 'array':
      return 'unknown[]';
    case 'object':
      return 'Record<string, unknown>';
    default:
      return 'unknown';
  }
}

function emitArrayType(schema: JsonSchema, indentLevel: number, ctx: EmitContext): string {
  if (Array.isArray(schema.items)) {
    const tupleParts = schema.items.map((item) => emitSchemaType(item, indentLevel, ctx));
    return `[${tupleParts.join(', ')}]`;
  }
  if (schema.items !== undefined) {
    const itemType = emitSchemaType(schema.items, indentLevel, ctx);
    return `${wrapUnionMember(itemType)}[]`;
  }
  return 'unknown[]';
}

function emitObjectType(schema: JsonSchema, indentLevel: number, ctx: EmitContext): string {
  const properties = schema.properties ?? {};
  const entries = Object.entries(properties);
  const additional = schema.additionalProperties;

  if (entries.length === 0) {
    if (additional !== undefined && additional !== false && additional !== true) {
      const valueType = emitSchemaType(additional, indentLevel, ctx);
      return `Record<string, ${valueType}>`;
    }
    return 'Record<string, unknown>';
  }

  const requiredSet = new Set(schema.required ?? []);
  const pad = '  '.repeat(indentLevel);
  const innerPad = '  '.repeat(indentLevel + 1);
  const lines: string[] = ['{'];

  for (const [key, propSchema] of entries) {
    const optionalMark = requiredSet.has(key) ? '' : '?';
    const propType = emitSchemaType(propSchema, indentLevel + 1, ctx);
    lines.push(`${innerPad}${formatPropertyKey(key)}${optionalMark}: ${propType};`);
  }

  if (additional !== undefined && additional !== false) {
    const extraType =
      additional === true ? 'unknown' : emitSchemaType(additional, indentLevel + 1, ctx);
    lines.push(`${innerPad}[key: string]: ${extraType};`);
  }

  lines.push(`${pad}}`);
  return lines.join('\n');
}

function emitCombinator(
  schemas: Array<JsonSchema | boolean>,
  operator: ' | ' | ' & ',
  indentLevel: number,
  ctx: EmitContext,
): string {
  const parts = schemas.map((sub) => wrapUnionMember(emitSchemaType(sub, indentLevel, ctx)));
  return parts.length > 0 ? parts.join(operator) : 'unknown';
}

function emitSchemaType(
  schema: JsonSchema | boolean,
  indentLevel: number,
  ctx: EmitContext,
): string {
  if (schema === true) {
    return 'unknown';
  }
  if (schema === false) {
    return 'never';
  }

  if (typeof schema.$ref === 'string') {
    if (ctx.activeRefs.has(schema.$ref)) {
      return 'unknown';
    }
    const target = resolveLocalRef(schema.$ref, ctx.rootSchema);
    if (target === undefined) {
      return 'unknown';
    }
    ctx.activeRefs.add(schema.$ref);
    const resolved = emitSchemaType(target, indentLevel, ctx);
    ctx.activeRefs.delete(schema.$ref);
    return resolved;
  }

  if (schema.const !== undefined) {
    return JSON.stringify(schema.const);
  }
  if (Array.isArray(schema.enum)) {
    return emitLiteralList(schema.enum);
  }
  if (Array.isArray(schema.anyOf)) {
    return emitCombinator(schema.anyOf, ' | ', indentLevel, ctx);
  }
  if (Array.isArray(schema.oneOf)) {
    return emitCombinator(schema.oneOf, ' | ', indentLevel, ctx);
  }
  if (Array.isArray(schema.allOf)) {
    return emitCombinator(schema.allOf, ' & ', indentLevel, ctx);
  }

  if (Array.isArray(schema.type)) {
    const types = schema.type.map((t) => emitTypedSchema({ ...schema, type: t }, indentLevel, ctx));
    return types.join(' | ');
  }

  if (typeof schema.type === 'string') {
    return emitTypedSchema(schema, indentLevel, ctx);
  }

  if (schema.properties !== undefined) {
    return emitObjectType(schema, indentLevel, ctx);
  }
  if (schema.items !== undefined) {
    return emitArrayType(schema, indentLevel, ctx);
  }

  return 'unknown';
}

function emitTypedSchema(schema: JsonSchema, indentLevel: number, ctx: EmitContext): string {
  switch (schema.type) {
    case 'object':
      return emitObjectType(schema, indentLevel, ctx);
    case 'array':
      return emitArrayType(schema, indentLevel, ctx);
    case 'string':
    case 'number':
    case 'integer':
    case 'boolean':
    case 'null':
      return emitPrimitiveType(schema.type);
    default:
      return 'unknown';
  }
}

function hasObjectParameters(schema: JsonSchema): boolean {
  const propCount = Object.keys(schema.properties ?? {}).length;
  const hasAdditional =
    schema.additionalProperties !== undefined && schema.additionalProperties !== false;
  const hasCombinator =
    Array.isArray(schema.anyOf) || Array.isArray(schema.oneOf) || Array.isArray(schema.allOf);
  return propCount > 0 || hasAdditional || hasCombinator;
}

/**
 * Compiles a single MCP tool definition into a compact TypeScript function signature.
 */
export function emitToolSignature(
  tool: Pick<ToolRecord, 'server' | 'name' | 'description' | 'inputSchema'>,
  indentLevel = 1,
): string {
  const pad = '  '.repeat(indentLevel);
  const safeName = toSafeIdentifier(tool.name);
  const nameNote = safeName !== tool.name ? `[mcp: ${tool.server}.${tool.name}] ` : '';
  const summary = sanitizeCommentText(`${nameNote}${tool.description}`);
  const commentLine = summary.length > 0 ? `${pad}/** ${summary} */\n` : '';

  const schema = tool.inputSchema;
  if (!hasObjectParameters(schema)) {
    return `${commentLine}${pad}function ${safeName}(): Promise<unknown>;`;
  }

  const ctx: EmitContext = {
    rootSchema: schema,
    activeRefs: new Set(),
  };
  const paramType = emitSchemaType(schema, indentLevel, ctx);
  return `${commentLine}${pad}function ${safeName}(input: ${paramType}): Promise<unknown>;`;
}

/**
 * Compiles a list of MCP tools grouped by server into compact `declare namespace mcp.<server>` blocks.
 */
export function emitToolsDeclaration(
  tools: Array<Pick<ToolRecord, 'server' | 'name' | 'description' | 'inputSchema'>>,
): string {
  if (tools.length === 0) {
    return '// No matching tools found.';
  }

  const byServer = new Map<
    string,
    Array<Pick<ToolRecord, 'server' | 'name' | 'description' | 'inputSchema'>>
  >();

  for (const tool of tools) {
    const existing = byServer.get(tool.server);
    if (existing) {
      existing.push(tool);
    } else {
      byServer.set(tool.server, [tool]);
    }
  }

  const blocks: string[] = [];
  for (const [server, serverTools] of byServer) {
    const safeServer = toSafeIdentifier(server);
    const header =
      safeServer !== server
        ? `// server: ${server}\ndeclare namespace mcp.${safeServer} {`
        : `declare namespace mcp.${safeServer} {`;
    const body = serverTools.map((tool) => emitToolSignature(tool, 1)).join('\n');
    blocks.push(`${header}\n${body}\n}`);
  }

  return blocks.join('\n\n');
}
