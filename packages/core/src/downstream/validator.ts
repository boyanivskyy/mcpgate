import Ajv, { type ErrorObject, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import type { JsonSchema, ToolRecord } from '../types';

export interface ValidationFieldError {
  path: string;
  keyword: string;
  message: string;
  expected?: unknown;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationFieldError[];
  summary: string;
}

function formatAjvError(err: ErrorObject): ValidationFieldError {
  const params = err.params as Record<string, unknown>;

  if (err.keyword === 'required' && typeof params.missingProperty === 'string') {
    const base = err.instancePath || '';
    return {
      path: `${base}/${params.missingProperty}`,
      keyword: err.keyword,
      message: `Missing required property "${params.missingProperty}"`,
      expected: params.missingProperty,
    };
  }

  if (err.keyword === 'additionalProperties' && typeof params.additionalProperty === 'string') {
    const base = err.instancePath || '';
    return {
      path: `${base}/${params.additionalProperty}`,
      keyword: err.keyword,
      message: `Unknown property "${params.additionalProperty}" is not allowed`,
    };
  }

  if (err.keyword === 'enum' && Array.isArray(params.allowedValues)) {
    return {
      path: err.instancePath || '/',
      keyword: err.keyword,
      message: `Value must be one of: ${params.allowedValues.map((v) => JSON.stringify(v)).join(', ')}`,
      expected: params.allowedValues,
    };
  }

  if (err.keyword === 'type' && typeof params.type === 'string') {
    return {
      path: err.instancePath || '/',
      keyword: err.keyword,
      message: `Expected type ${params.type}`,
      expected: params.type,
    };
  }

  if (err.keyword === 'format' && typeof params.format === 'string') {
    return {
      path: err.instancePath || '/',
      keyword: err.keyword,
      message: `Value must match format "${params.format}"`,
      expected: params.format,
    };
  }

  return {
    path: err.instancePath || '/',
    keyword: err.keyword,
    message: err.message ?? 'Validation failed',
  };
}

/**
 * Compiles and caches Ajv JSON Schema validators per tool schema hash,
 * returning structured field-level correction hints on invalid arguments.
 */
export class ToolArgumentValidator {
  private readonly ajv: Ajv;
  private readonly cache = new Map<string, ValidateFunction>();

  constructor() {
    this.ajv = new Ajv({
      strict: false,
      validateFormats: true,
      validateSchema: false,
      allErrors: true,
      coerceTypes: false,
    });
    addFormats(this.ajv);
  }

  private getOrCompile(cacheKey: string, schema: JsonSchema): ValidateFunction {
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const compiled = this.ajv.compile(schema);
    this.cache.set(cacheKey, compiled);
    return compiled;
  }

  validate(
    tool: Pick<ToolRecord, 'fullName' | 'schemaHash' | 'inputSchema'>,
    args: Record<string, unknown>,
  ): ValidationResult {
    const cacheKey = `${tool.fullName}:${tool.schemaHash}`;
    const validateFn = this.getOrCompile(cacheKey, tool.inputSchema);
    const valid = validateFn(args);

    if (valid) {
      return { valid: true, errors: [], summary: 'OK' };
    }

    const rawErrors = validateFn.errors ?? [];
    const errors = rawErrors.map(formatAjvError);
    const lines = errors.map((item) => `- ${item.path}: ${item.message}`);

    return {
      valid: false,
      errors,
      summary: `Invalid arguments for "${tool.fullName}":\n${lines.join('\n')}`,
    };
  }

  clearCache(): void {
    this.cache.clear();
  }
}
