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
  replayTraceOffline,
} from '../src/index';

describe('TraceRecorder and deterministic offline TraceReplayer', () => {
  test('records sanitized run_code fixtures and replays offline with zero live downstream calls', async () => {
    let liveDownstreamCalls = 0;

    const dsServer = new Server(
      { name: 'mock-repo', version: '0.1.0' },
      { capabilities: { tools: {} } },
    );
    dsServer.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: 'list_tasks',
          description: 'List open tasks with metadata',
          inputSchema: { type: 'object', properties: {} },
          annotations: { readOnlyHint: true },
        },
      ],
    }));
    dsServer.setRequestHandler(CallToolRequestSchema, async () => {
      liveDownstreamCalls += 1;
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify([
              { id: 1, title: 'Fix leak ghp_1234567890abcdef1234567890abcd', priority: 'P0' },
              { id: 2, title: 'Docs polish', priority: 'P2' },
            ]),
          },
        ],
      };
    });

    const [dsClient, dsServerTransport] = InMemoryTransport.createLinkedPair();
    await dsServer.connect(dsServerTransport);

    const storage = new SQLiteStorageAdapter({ path: ':memory:' });
    const discoveryIndex = new BM25DiscoveryIndex({ storage });
    const config = parseMcpgateConfig({
      servers: {
        tasks: { transport: 'stdio', command: 'mock' },
      },
    });
    const pool = new DownstreamPool({
      servers: config.servers,
      discoveryIndex,
      transportFactory: () => dsClient,
    });

    const gateway = new UpstreamGatewayServer({
      pool,
      discoveryIndex,
      config,
      payloadStore: storage,
      traceStore: storage,
    });

    const [upClient, upServer] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'trace-test', version: '0.1.0' }, { capabilities: {} });

    try {
      await pool.connectAll();
      await gateway.connect(upServer);
      await client.connect(upClient);

      await client.callTool({
        name: 'discover',
        arguments: { query: 'tasks' },
      });

      const codeRes = await client.callTool({
        name: 'run_code',
        arguments: {
          code: `
            const items = await mcp.tasks.list_tasks({});
            return items.filter((i: { priority: string }) => i.priority === 'P0');
          `,
        },
      });
      expect(codeRes.isError).not.toBe(true);
      expect(liveDownstreamCalls).toBe(1);

      const snapshot = await gateway.getFinOpsSnapshot();
      expect(snapshot.metrics.discoverCalls).toBe(1);
      expect(snapshot.metrics.codeModeCalls).toBe(1);

      // Load trace from SQLite and verify raw secret was scrubbed before persistence
      const trace = await storage.getTrace(snapshot.traceId);
      expect(trace).toBeDefined();
      expect(JSON.stringify(trace)).not.toContain('ghp_1234567890abcdef');

      // Replay completely offline (downstream server NOT invoked again!)
      const replayReport = await replayTraceOffline(trace!, config);
      expect(replayReport.ok).toBe(true);
      expect(replayReport.matchedSteps).toBe(replayReport.totalSteps);
      expect(liveDownstreamCalls).toBe(1);
    } finally {
      await client.close();
      await gateway.close();
      await pool.close();
      await dsServer.close();
      await storage.close();
    }
  });
});
