import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import {
  BM25DiscoveryIndex,
  DownstreamPool,
  SQLiteStorageAdapter,
  UpstreamGatewayServer,
  parseMcpgateConfig,
} from '../src/index';

function extractFirstText(result: Record<string, unknown>): string {
  const content = result.content;
  if (!Array.isArray(content) || content.length === 0) {
    return '';
  }
  const first = content[0] as { type?: unknown; text?: unknown };
  return first.type === 'text' && typeof first.text === 'string' ? first.text : '';
}

function buildMockToolSuite(prefix: string, count: number): Tool[] {
  const catalog: Array<{
    name: string;
    description: string;
    properties: Record<string, Record<string, unknown>>;
    required: string[];
    readOnlyHint: boolean;
  }> = [
    {
      name: 'list_issues',
      description:
        'List repository issues filtered by state, milestone, labels, assignee, and pagination cursor.',
      properties: {
        owner: { type: 'string', description: 'Repository owner login or org' },
        repo: { type: 'string', description: 'Repository slug name' },
        state: {
          type: 'string',
          enum: ['open', 'closed', 'all'],
          description: 'Filter issues by lifecycle state',
        },
        labels: {
          type: 'array',
          items: { type: 'string' },
          description: 'Filter by label names',
        },
        assignee: { type: 'string', description: 'Assigned user login' },
        per_page: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Maximum results per page',
        },
      },
      required: ['owner', 'repo'],
      readOnlyHint: true,
    },
    {
      name: 'get_pull_request',
      description:
        'Fetch full metadata, mergeability, diff stats, and review status for a pull request.',
      properties: {
        owner: { type: 'string', description: 'Repository owner' },
        repo: { type: 'string', description: 'Repository name' },
        pull_number: { type: 'integer', description: 'Pull request number' },
        include_files: {
          type: 'boolean',
          description: 'Include changed file paths and patch stats',
        },
      },
      required: ['owner', 'repo', 'pull_number'],
      readOnlyHint: true,
    },
    {
      name: 'create_comment',
      description: 'Create a markdown comment on an issue or pull request thread.',
      properties: {
        owner: { type: 'string', description: 'Repository owner' },
        repo: { type: 'string', description: 'Repository name' },
        issue_number: { type: 'integer', description: 'Target issue number' },
        body: { type: 'string', minLength: 1, description: 'Markdown body' },
      },
      required: ['owner', 'repo', 'issue_number', 'body'],
      readOnlyHint: false,
    },
  ];

  const tools: Tool[] = [];
  for (let i = 0; i < count; i += 1) {
    const template = catalog[i % catalog.length]!;
    const suffix = i < catalog.length ? '' : `_${i}`;
    tools.push({
      name: `${prefix}_${template.name}${suffix}`,
      description: `${template.description} (operation ${i + 1} for ${prefix})`,
      inputSchema: {
        type: 'object',
        properties: {
          ...template.properties,
          correlation_id: {
            type: 'string',
            description: 'Optional request trace identifier',
          },
          dry_run: {
            type: 'boolean',
            description: 'Validate request without mutating remote state',
          },
        },
        required: template.required,
      },
      annotations: { readOnlyHint: template.readOnlyHint },
    });
  }

  return tools;
}

describe('UpstreamGatewayServer end-to-end integration', () => {
  test('cuts upfront schema tokens >85%, supports .d.ts discovery, pinned tools, and Ajv pre-validation', async () => {
    const downstreamCalls: Array<{
      server: string;
      tool: string;
      args: unknown;
    }> = [];

    const createDownstreamServer = async (
      serverName: string,
      tools: Tool[],
    ): Promise<[InMemoryTransport, Server]> => {
      const srv = new Server(
        { name: `mock-${serverName}`, version: '0.1.0' },
        { capabilities: { tools: {} } },
      );

      srv.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
      srv.setRequestHandler(CallToolRequestSchema, async (req) => {
        downstreamCalls.push({
          server: serverName,
          tool: req.params.name,
          args: req.params.arguments,
        });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                ok: true,
                server: serverName,
                tool: req.params.name,
                args: req.params.arguments,
              }),
            },
          ],
        };
      });

      const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
      await srv.connect(serverSide);
      return [clientSide, srv];
    };

    const [githubClientTransport, githubServer] = await createDownstreamServer(
      'github',
      buildMockToolSuite('gh', 12),
    );
    const [postgresClientTransport, postgresServer] = await createDownstreamServer('postgres', [
      ...buildMockToolSuite('pg', 11),
      {
        name: 'execute_write',
        description: 'Execute a mutating SQL statement',
        inputSchema: {
          type: 'object',
          properties: {
            sql: { type: 'string', description: 'SQL statement' },
          },
          required: ['sql'],
        },
        annotations: { readOnlyHint: false, destructiveHint: true },
      },
    ]);

    const config = parseMcpgateConfig({
      discovery: {
        mode: 'fts5',
        defaultFormat: 'ts',
        defaultLimit: 4,
        pinnedTools: ['github.gh_get_pull_request'],
      },
      servers: {
        github: {
          transport: 'stdio',
          command: 'mock',
        },
        postgres: {
          transport: 'stdio',
          command: 'mock',
          policies: {
            execute_write: 'deny',
          },
        },
      },
    });

    const storage = new SQLiteStorageAdapter({ path: ':memory:' });
    const discoveryIndex = new BM25DiscoveryIndex({
      storage,
      defaultFormat: config.discovery.defaultFormat,
      defaultLimit: config.discovery.defaultLimit,
    });

    const pool = new DownstreamPool({
      servers: config.servers,
      discoveryIndex,
      transportFactory: (name) => {
        if (name === 'github') return githubClientTransport;
        if (name === 'postgres') return postgresClientTransport;
        throw new Error(`Unknown mock server ${name}`);
      },
    });

    const gateway = new UpstreamGatewayServer({
      pool,
      discoveryIndex,
      config,
    });

    const [upstreamClientTransport, upstreamServerTransport] = InMemoryTransport.createLinkedPair();
    const upstreamClient = new Client(
      { name: 'test-llm-host', version: '0.1.0' },
      { capabilities: {} },
    );

    try {
      await pool.connectAll();
      await gateway.connect(upstreamServerTransport);
      await upstreamClient.connect(upstreamClientTransport);

      // 1. Verify cold-start Server Capability Directory instructions
      const instructions = upstreamClient.getInstructions();
      expect(instructions).toContain('github: 12 tools');
      expect(instructions).toContain('postgres: 12 tools');
      expect(instructions).toContain('Pinned direct tools: github.gh_get_pull_request');

      // 2. Verify exposed tools surface and >85% upfront token reduction
      const listed = await upstreamClient.listTools();
      const toolNames = listed.tools.map((t) => t.name);
      expect(toolNames).toEqual([
        'discover',
        'run_code',
        'call_tool',
        'inspect_handle',
        'github.gh_get_pull_request',
      ]);

      const baselineTokens = await discoveryIndex.getTotalSchemaTokens();
      const gatewayTokens = gateway.getExposedSchemaTokens();
      const savingsPct = ((baselineTokens - gatewayTokens) / baselineTokens) * 100;
      expect(baselineTokens).toBeGreaterThan(2500);
      expect(savingsPct).toBeGreaterThan(80);

      // 3. Verify `discover` returns compact .d.ts by default and saves tokens over schema format
      const tsDiscover = await upstreamClient.callTool({
        name: 'discover',
        arguments: { query: 'issues labels state', server: 'github', limit: 2 },
      });
      const tsText = extractFirstText(tsDiscover);
      expect(tsText).toContain('declare namespace mcp.github {');
      expect(tsText).toContain('function gh_list_issues(');
      const tsStructured = tsDiscover.structuredContent as {
        format: string;
        returnedTokens: number;
        baselineSchemaTokens: number;
      };
      expect(tsStructured.format).toBe('ts');
      expect(tsStructured.returnedTokens).toBeLessThan(tsStructured.baselineSchemaTokens);

      // 4. Verify `discover` supports `format: "schema"`
      const schemaDiscover = await upstreamClient.callTool({
        name: 'discover',
        arguments: {
          query: 'issues labels state',
          server: 'github',
          format: 'schema',
          limit: 2,
        },
      });
      const schemaStructured = schemaDiscover.structuredContent as {
        format: string;
      };
      expect(schemaStructured.format).toBe('schema');

      // 5. Verify Ajv pre-validation rejects invalid arguments WITHOUT calling downstream
      const invalidCall = await upstreamClient.callTool({
        name: 'call_tool',
        arguments: {
          server: 'github',
          tool: 'gh_list_issues',
          arguments: {
            owner: 'boyanivskyy',
            // missing required `repo`, plus invalid enum `state`
            state: 'merged',
          },
        },
      });
      expect(invalidCall.isError).toBe(true);
      expect(downstreamCalls.length).toBe(0);
      const errText = extractFirstText(invalidCall);
      expect(errText).toContain('Missing required property "repo"');
      expect(errText).toContain('"open", "closed", "all"');

      // 6. Verify valid `call_tool` executes downstream and returns payload
      const validCall = await upstreamClient.callTool({
        name: 'call_tool',
        arguments: {
          server: 'github',
          tool: 'gh_list_issues',
          arguments: {
            owner: 'boyanivskyy',
            repo: 'mcpgate',
            state: 'open',
          },
        },
      });
      expect(validCall.isError).not.toBe(true);
      expect(downstreamCalls.length).toBe(1);
      expect(downstreamCalls[0]).toEqual({
        server: 'github',
        tool: 'gh_list_issues',
        args: { owner: 'boyanivskyy', repo: 'mcpgate', state: 'open' },
      });

      // 7. Verify pinned tool direct call works + validates via Ajv
      const pinnedInvalid = await upstreamClient.callTool({
        name: 'github.gh_get_pull_request',
        arguments: { owner: 'boyanivskyy', repo: 'mcpgate' },
      });
      expect(pinnedInvalid.isError).toBe(true);
      expect(downstreamCalls.length).toBe(1);

      const pinnedValid = await upstreamClient.callTool({
        name: 'github.gh_get_pull_request',
        arguments: { owner: 'boyanivskyy', repo: 'mcpgate', pull_number: 42 },
      });
      expect(pinnedValid.isError).not.toBe(true);
      expect(downstreamCalls.length).toBe(2);

      // 8. Verify policy `deny` blocks execution before downstream call
      const deniedCall = await upstreamClient.callTool({
        name: 'call_tool',
        arguments: {
          server: 'postgres',
          tool: 'execute_write',
          arguments: { sql: 'DROP TABLE users;' },
        },
      });
      expect(deniedCall.isError).toBe(true);
      expect(downstreamCalls.length).toBe(2);

      // 9. Verify `run_code` executes multi-tool TypeScript inside Wasm sandbox with policy & Ajv enforcement
      const codeRes = await upstreamClient.callTool({
        name: 'run_code',
        arguments: {
          code: `
            const [issues, pr] = await Promise.all([
              mcp.github.gh_list_issues({ owner: 'boyanivskyy', repo: 'mcpgate', state: 'open' }),
              mcp.github.gh_get_pull_request({ owner: 'boyanivskyy', repo: 'mcpgate', pull_number: 7 }),
            ]);
            return { ok: Boolean(issues && pr), count: 2 };
          `,
        },
      });
      expect(codeRes.isError).not.toBe(true);
      const codeStructured = codeRes.structuredContent as {
        ok: boolean;
        value: { ok: boolean; count: number };
        subcalls: Array<{ server: string; tool: string }>;
      };
      expect(codeStructured.ok).toBe(true);
      expect(codeStructured.value).toEqual({ ok: true, count: 2 });
      expect(codeStructured.subcalls.length).toBe(2);
      expect(downstreamCalls.length).toBe(4);

      // 10. Verify `run_code` blocks policy-denied downstream calls cleanly
      const blockedCode = await upstreamClient.callTool({
        name: 'run_code',
        arguments: {
          code: `return await mcp.postgres.execute_write({ sql: 'DELETE FROM users' });`,
        },
      });
      expect(blockedCode.isError).toBe(true);
      expect(extractFirstText(blockedCode)).toContain('POLICY_BLOCK');
      expect(downstreamCalls.length).toBe(4);
    } finally {
      await upstreamClient.close();
      await gateway.close();
      await pool.close();
      await githubServer.close();
      await postgresServer.close();
      await storage.close();
    }
  });
});
