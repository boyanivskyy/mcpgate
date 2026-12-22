import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  BM25DiscoveryIndex,
  DownstreamPool,
  SQLiteStorageAdapter,
  UpstreamGatewayServer,
  createLockfileFromTools,
  parseMcpgateConfig,
} from '@toolward/core';
import { createGatewayHttpApp } from '../src/index';

describe('Hono Gateway Server (/mcp, /api/*, /api/stream SSE, HITL approval)', () => {
  test('handles Streamable HTTP MCP, pauses Wasm Lethal Trifecta via SSE + REST approval, and replays trace', async () => {
    let sinkCalls = 0;

    const makeMock = async (
      name: string,
      toolName: string,
      annotations: Record<string, unknown>,
    ): Promise<[InMemoryTransport, Server]> => {
      const srv = new Server({ name, version: '0.1.0' }, { capabilities: { tools: {} } });
      srv.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: [
          {
            name: toolName,
            description: `Mock ${name}.${toolName}`,
            inputSchema: {
              type: 'object',
              properties: { payload: { type: 'string' } },
            },
            annotations,
          },
        ],
      }));
      srv.setRequestHandler(CallToolRequestSchema, async () => {
        if (name === 'sendkit') sinkCalls += 1;
        return {
          content: [{ type: 'text', text: JSON.stringify({ ok: true, server: name }) }],
        };
      });
      const [ct, st] = InMemoryTransport.createLinkedPair();
      await srv.connect(st);
      return [ct, srv];
    };

    const [webCt, webSrv] = await makeMock('web', 'fetch_page', {
      readOnlyHint: true,
      openWorldHint: true,
    });
    const [dbCt, dbSrv] = await makeMock('postgres', 'query', {
      readOnlyHint: true,
    });
    const [mailCt, mailSrv] = await makeMock('sendkit', 'send_email', {
      readOnlyHint: false,
    });

    const config = parseMcpgateConfig({
      security: {
        lethalTrifecta: { enabled: true, onViolation: 'approve', taintTtlSeconds: 900 },
        hitl: { preferMcpElicitation: false, dashboardFallback: true, approvalTimeoutMs: 5000 },
      },
      servers: {
        web: {
          transport: 'stdio',
          command: 'mock',
          capabilities: { defaultTags: ['untrustedInput'] },
        },
        postgres: {
          transport: 'stdio',
          command: 'mock',
          capabilities: { defaultTags: ['sensitiveRead'] },
        },
        sendkit: {
          transport: 'stdio',
          command: 'mock',
          capabilities: { defaultTags: ['externalSink'] },
        },
      },
    });

    const storage = new SQLiteStorageAdapter({ path: ':memory:' });
    const discoveryIndex = new BM25DiscoveryIndex({ storage });
    const pool = new DownstreamPool({
      servers: config.servers,
      discoveryIndex,
      transportFactory: (name) => {
        if (name === 'web') return webCt;
        if (name === 'postgres') return dbCt;
        return mailCt;
      },
    });

    await pool.connectAll();
    const lockfile = createLockfileFromTools(pool.listTools());

    const gateway = new UpstreamGatewayServer({
      pool,
      discoveryIndex,
      config,
      lockfile,
      payloadStore: storage,
      traceStore: storage,
    });

    const { app, close } = createGatewayHttpApp({ gateway, pool, config });

    const appFetch = async (input: string | URL, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string' ? input : input.toString();
      return app.fetch(new Request(url, init));
    };

    const httpClient = new Client(
      { name: 'http-e2e-client', version: '0.1.0' },
      { capabilities: {} },
    );
    const httpTransport = new StreamableHTTPClientTransport(new URL('http://mcpgate.local/mcp'), {
      fetch: appFetch,
    });

    const sseAbort = new AbortController();

    try {
      // 1. Health & Lockfile endpoints
      const healthRes = await app.fetch(new Request('http://mcpgate.local/health'));
      expect(healthRes.status).toBe(200);
      const lockRes = await app.fetch(new Request('http://mcpgate.local/api/lockfile'));
      const lockJson = (await lockRes.json()) as { locked: boolean; ok: boolean };
      expect(lockJson.locked).toBe(true);
      expect(lockJson.ok).toBe(true);

      // 2. Open live SSE dashboard stream (attaches subscriber to ApprovalQueue + TraceRecorder)
      const sseRes = await app.fetch(
        new Request('http://mcpgate.local/api/stream', { signal: sseAbort.signal }),
      );
      expect(sseRes.status).toBe(200);
      expect(sseRes.headers.get('content-type')).toContain('text/event-stream');

      const sseReader = sseRes.body!.getReader();
      const firstChunk = await sseReader.read();
      expect(new TextDecoder().decode(firstChunk.value)).toContain('event: init');

      // 3. Connect Streamable HTTP MCP client and run `discover`
      await httpClient.connect(httpTransport);
      const disc = await httpClient.callTool({
        name: 'discover',
        arguments: { query: 'email postgres' },
      });
      expect(disc.isError).not.toBe(true);

      // 4. Launch Wasm `run_code` Lethal Trifecta over HTTP MCP — it pauses awaiting REST approval
      const codePromise = httpClient.callTool({
        name: 'run_code',
        arguments: {
          code: `
            await mcp.web.fetch_page({ payload: 'doc' });
            await mcp.postgres.query({ payload: 'SELECT 1' });
            const res = await mcp.sendkit.send_email({ payload: 'report' });
            return { sent: res.ok };
          `,
        },
      });

      // Poll `/api/approvals` until the pending approval appears
      let pendingId: string | undefined;
      for (let attempt = 0; attempt < 30; attempt += 1) {
        const apprRes = await app.fetch(new Request('http://mcpgate.local/api/approvals'));
        const apprJson = (await apprRes.json()) as {
          pending: Array<{ id: string; server: string; tool: string }>;
        };
        if (apprJson.pending.length > 0) {
          pendingId = apprJson.pending[0]!.id;
          expect(apprJson.pending[0]!.server).toBe('sendkit');
          expect(apprJson.pending[0]!.tool).toBe('send_email');
          break;
        }
        await Bun.sleep(15);
      }
      expect(pendingId).toBeDefined();
      expect(sinkCalls).toBe(0);

      // 5. Operator clicks Approve via REST API -> paused HTTP Wasm call resumes!
      const approveRes = await app.fetch(
        new Request(`http://mcpgate.local/api/approvals/${pendingId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision: 'approve', reviewer: 'vitaliy' }),
        }),
      );
      expect(approveRes.status).toBe(200);

      const codeResult = await codePromise;
      expect(codeResult.isError).not.toBe(true);
      expect(sinkCalls).toBe(1);

      // 6. Verify `/api/metrics` and `/api/traces/:id/replay`
      const metricsRes = await app.fetch(new Request('http://mcpgate.local/api/metrics'));
      const metrics = (await metricsRes.json()) as {
        traceId: string;
        totalTools: number;
        metrics: { discoverCalls: number; codeModeCalls: number };
      };
      expect(metrics.totalTools).toBe(3);
      expect(metrics.metrics.discoverCalls).toBe(1);
      expect(metrics.metrics.codeModeCalls).toBe(1);

      const tracesRes = await app.fetch(new Request('http://mcpgate.local/api/traces'));
      const tracesJson = (await tracesRes.json()) as {
        traces: Array<{ traceId: string }>;
      };
      expect(tracesJson.traces.length).toBe(1);

      const replayRes = await app.fetch(
        new Request(`http://mcpgate.local/api/traces/${metrics.traceId}/replay`, {
          method: 'POST',
        }),
      );
      expect(replayRes.status).toBe(200);
      const replayJson = (await replayRes.json()) as { totalSteps: number };
      expect(replayJson.totalSteps).toBeGreaterThanOrEqual(2);
    } finally {
      sseAbort.abort();
      await httpClient.close().catch(() => {});
      await close();
      await gateway.close();
      await pool.close();
      await webSrv.close();
      await dbSrv.close();
      await mailSrv.close();
      await storage.close();
    }
  });

  test('enforces Bearer token auth on /mcp and /api/* when authToken is configured (ChatGPT Remote Connector mode)', async () => {
    const config = parseMcpgateConfig({ servers: {} });
    const storage = new SQLiteStorageAdapter({ path: ':memory:' });
    const discoveryIndex = new BM25DiscoveryIndex({ storage });
    const pool = new DownstreamPool({ servers: {}, discoveryIndex });
    const gateway = new UpstreamGatewayServer({
      pool,
      discoveryIndex,
      config,
      payloadStore: storage,
      traceStore: storage,
    });
    const { app, close } = createGatewayHttpApp({
      gateway,
      pool,
      config,
      authToken: 'secret-remote-token-123',
    });

    try {
      const health = await app.fetch(new Request('http://mcpgate.local/health'));
      expect(health.status).toBe(200);

      const unauthMetrics = await app.fetch(new Request('http://mcpgate.local/api/metrics'));
      expect(unauthMetrics.status).toBe(401);

      const wrongMetrics = await app.fetch(
        new Request('http://mcpgate.local/api/metrics', {
          headers: { Authorization: 'Bearer wrong-token' },
        }),
      );
      expect(wrongMetrics.status).toBe(401);

      const okMetrics = await app.fetch(
        new Request('http://mcpgate.local/api/metrics', {
          headers: { Authorization: 'Bearer secret-remote-token-123' },
        }),
      );
      expect(okMetrics.status).toBe(200);

      const unauthMcp = await app.fetch(
        new Request('http://mcpgate.local/mcp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
        }),
      );
      expect(unauthMcp.status).toBe(401);
    } finally {
      await close();
      await gateway.close();
      await pool.close();
      await storage.close();
    }
  });
});
