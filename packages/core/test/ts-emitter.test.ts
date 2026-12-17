import { describe, expect, test } from 'bun:test';
import {
  emitToolSignature,
  emitToolsDeclaration,
  estimateJsonTokens,
  estimateTokens,
} from '../src/index';

describe('ts-emitter', () => {
  test('emits compact TypeScript namespace declaration with nested types, enums, and optional fields', () => {
    const inputSchema = {
      type: 'object',
      properties: {
        owner: { type: 'string', description: 'Repository owner login' },
        repo: { type: 'string', description: 'Repository name' },
        state: {
          type: 'string',
          enum: ['open', 'closed', 'all'],
          description: 'Filter issues by state',
        },
        labels: {
          type: 'array',
          items: { type: 'string' },
          description: 'Label names',
        },
        per_page: { type: 'integer', minimum: 1, maximum: 100 },
        meta: {
          type: 'object',
          properties: {
            'x-trace-id': { type: 'string' },
            retries: { type: ['number', 'null'] },
          },
          required: ['x-trace-id'],
        },
      },
      required: ['owner', 'repo'],
    };

    const output = emitToolsDeclaration([
      {
        server: 'github',
        name: 'list_issues',
        description: 'List repository issues filtered by state and labels',
        inputSchema,
      },
    ]);

    expect(output).toContain('declare namespace mcp.github {');
    expect(output).toContain('/** List repository issues filtered by state and labels */');
    expect(output).toContain('owner: string;');
    expect(output).toContain('repo: string;');
    expect(output).toContain('state?: "open" | "closed" | "all";');
    expect(output).toContain('labels?: string[];');
    expect(output).toContain('per_page?: number;');
    expect(output).toContain('"x-trace-id": string;');
    expect(output).toContain('retries?: number | null;');
    expect(output).toContain('): Promise<unknown>;');

    const rawTokens = estimateJsonTokens({
      name: 'list_issues',
      description: 'List repository issues filtered by state and labels',
      inputSchema,
    });
    const tsTokens = estimateTokens(output);
    expect(tsTokens).toBeLessThan(rawTokens * 0.6);
  });

  test('handles local $ref definitions, combinators, tuples, and recursive cycle guards', () => {
    const schema = {
      type: 'object',
      $defs: {
        Node: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            next: { $ref: '#/$defs/Node' },
          },
          required: ['id'],
        },
      },
      properties: {
        root: { $ref: '#/$defs/Node' },
        pair: { type: 'array', items: [{ type: 'string' }, { type: 'number' }] },
        mode: {
          oneOf: [{ const: 'fast' }, { const: 'safe' }],
        },
      },
      required: ['root'],
    };

    const sig = emitToolSignature({
      server: 'graph',
      name: 'walk',
      description: 'Walk a graph',
      inputSchema: schema,
    });

    expect(sig).toContain('root: {');
    expect(sig).toContain('id: string;');
    expect(sig).toContain('next?: unknown;');
    expect(sig).toContain('pair?: [string, number];');
    expect(sig).toContain('mode?: "fast" | "safe";');
  });

  test('handles zero-param tools, reserved/hyphenated names, and strips JSDoc breakouts', () => {
    const dts = emitToolsDeclaration([
      {
        server: 'git-cli',
        name: 'delete',
        description: 'Remove item */ alert(1) /** safely',
        inputSchema: { type: 'object', properties: {} },
      },
    ]);

    expect(dts).toContain('declare namespace mcp.git_cli {');
    expect(dts).toContain('function delete_(): Promise<unknown>;');
    expect(dts).not.toContain('*/ alert');
  });
});
