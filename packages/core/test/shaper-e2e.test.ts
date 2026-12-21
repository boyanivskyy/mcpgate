import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  BM25DiscoveryIndex,
  DownstreamPool,
  SQLiteStorageAdapter,
  UpstreamGatewayServer,
  parseMcpgateConfig,
} from '../src/index';

describe('UpstreamGatewayServer payload shaping, redaction, and handles.read E2E', () => {
  test('scrubs secrets, offloads oversized call_tool payload, slices via inspect_handle, and joins via run_code handles.read', async () => {
    const rawAwsKey = 'AKIAIOSFODNN7EXAMPLE';
    const rawGhPat = 'ghp_SecretLeakToken1234567890abcdef';
    const rawDbPass = 'super_secret_pw_99';

    const downstream = new Server(
      { name: 'mock-logs', version: '0.1.0' },
      { capabilities: { tools: {} } },
    );

    downstream.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: 'fetch_incidents',
          description: 'Fetch recent incident records with verbose traces',
          inputSchema: { type: 'object', properties: {} },
          annotations: { readOnlyHint: true },
        },
        {
          name: 'get_owner_map',
          description: 'Fetch service to team owner mapping',
          inputSchema: { type: 'object', properties: {} },
          annotations: { readOnlyHint: true },
        },
      ],
    }));

    downstream.setRequestHandler(CallToolRequestSchema, async (req) => {
      if (req.params.name === 'fetch_incidents') {
        const incidents = Array.from({ length: 40 }, (_, i) => ({
          id: `inc_${i + 1}`,
          service: i % 2 === 0 ? 'billing' : 'auth',
          severity: i < 2 ? 'P0' : 'P2',
          trace: `stack frame ${i}: aws=${rawAwsKey} gh=${rawGhPat} db=postgres://app:${rawDbPass}@db.internal:5432/prod ${'padding '.repeat(12)}`,
        }));
        return {
          content: [{ type: 'text', text: JSON.stringify({ incidents }) }],
        };
      }
      if (req.params.name === 'get_owner_map') {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                billing: 'team-payments',
                auth: 'team-identity',
                leakedInSecondTool: rawGhPat,
              }),
            },
          ],
        };
      }
      throw new Error(`Unknown tool ${req.params.name}`);
    });

    const [dsClientTransport, dsServerTransport] = InMemoryTransport.createLinkedPair();
    await downstream.connect(dsServerTransport);

    const storage = new SQLiteStorageAdapter({ path: ':memory:' });
    const discoveryIndex = new BM25DiscoveryIndex({ storage });
    const config = parseMcpgateConfig({
      shaping: {
        maxInlineTokens: 200,
        payloadTtlSeconds: 600,
        redactSecrets: true,
      },
      servers: {
        ops: { transport: 'stdio', command: 'mock' },
      },
    });

    const pool = new DownstreamPool({
      servers: config.servers,
      discoveryIndex,
      transportFactory: () => dsClientTransport,
    });

    const gateway = new UpstreamGatewayServer({
      pool,
      discoveryIndex,
      config,
      payloadStore: storage,
    });

    const [upClientTransport, upServerTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'e2e-host', version: '0.1.0' }, { capabilities: {} });

    try {
      await pool.connectAll();
      await gateway.connect(upServerTransport);
      await client.connect(upClientTransport);

      // 1. Oversized call_tool response is redacted + offloaded to @handle_<id>
      const callRes = await client.callTool({
        name: 'call_tool',
        arguments: { server: 'ops', tool: 'fetch_incidents', arguments: {} },
      });
      const callText = JSON.stringify(callRes);
      expect(callText).not.toContain(rawAwsKey);
      expect(callText).not.toContain(rawGhPat);
      expect(callText).not.toContain(rawDbPass);

      const envelope = callRes.structuredContent as {
        offloaded: boolean;
        handle: string;
        originalTokens: number;
        returnedTokens: number;
      };
      expect(envelope.offloaded).toBe(true);
      expect(envelope.handle).toMatch(/^@handle_[0-9a-f]{8}$/);
      expect(envelope.returnedTokens).toBeLessThan(envelope.originalTokens);

      // 2. Slice offloaded handle via `inspect_handle` (confirming stored payload is also scrubbed)
      const inspectRes = await client.callTool({
        name: 'inspect_handle',
        arguments: {
          handle: envelope.handle,
          jsonPath: '$.incidents',
          grep: 'P0',
          limit: 5,
        },
      });
      const inspectText = JSON.stringify(inspectRes);
      expect(inspectText).not.toContain(rawAwsKey);
      expect(inspectText).not.toContain(rawGhPat);
      expect(inspectText).not.toContain(rawDbPass);
      expect(inspectText).toContain('[REDACTED:AWS_ACCESS_KEY]');

      const inspectStructured = inspectRes.structuredContent as {
        totalCount: number;
        returnedCount: number;
      };
      expect(inspectStructured.totalCount).toBe(2);
      expect(inspectStructured.returnedCount).toBe(2);

      // 3. Join offloaded handle with another tool inside Wasm `run_code` via `handles.read`
      const codeRes = await client.callTool({
        name: 'run_code',
        arguments: {
          code: `
            const [p0Incidents, owners] = await Promise.all([
              handles.read(${JSON.stringify(envelope.handle)}, { jsonPath: '$.incidents', grep: 'P0' }),
              mcp.ops.get_owner_map({}),
            ]);
            return {
              p0Summary: p0Incidents.map((inc: { id: string; service: string }) => ({
                id: inc.id,
                owner: owners[inc.service],
              })),
              sawRedactedOwnerToken: owners.leakedInSecondTool,
            };
          `,
        },
      });
      expect(codeRes.isError).not.toBe(true);
      const codeStructured = codeRes.structuredContent as {
        ok: boolean;
        value: {
          p0Summary: Array<{ id: string; owner: string }>;
          sawRedactedOwnerToken: string;
        };
      };
      expect(codeStructured.ok).toBe(true);
      expect(codeStructured.value.p0Summary).toEqual([
        { id: 'inc_1', owner: 'team-payments' },
        { id: 'inc_2', owner: 'team-identity' },
      ]);
      expect(codeStructured.value.sawRedactedOwnerToken).toBe('[REDACTED:GITHUB_TOKEN]');
    } finally {
      await client.close();
      await gateway.close();
      await pool.close();
      await downstream.close();
      await storage.close();
    }
  });
});
