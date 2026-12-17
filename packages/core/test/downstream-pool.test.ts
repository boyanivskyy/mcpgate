import { describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { BM25DiscoveryIndex, DownstreamPool, SQLiteStorageAdapter } from '../src/index';

async function createHttpMockHandler(): Promise<{
  url: string;
  observedAuthHeaders: string[];
  fetchImpl: (url: string | URL, init?: RequestInit) => Promise<Response>;
  close: () => Promise<void>;
}> {
  const mcpServer = new Server(
    { name: 'mock-http-server', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );

  mcpServer.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: 'query_users',
        description: 'Query customer records from SQL database',
        inputSchema: {
          type: 'object',
          properties: {
            sql: { type: 'string', description: 'Read-only SQL query' },
          },
          required: ['sql'],
        },
        annotations: { readOnlyHint: true },
      },
      {
        name: 'send_alert',
        description: 'Send an outbound alert notification',
        inputSchema: {
          type: 'object',
          properties: {
            channel: { type: 'string' },
            text: { type: 'string' },
          },
          required: ['channel', 'text'],
        },
        annotations: { readOnlyHint: false },
      },
    ],
  }));

  mcpServer.setRequestHandler(CallToolRequestSchema, async (req) => {
    if (req.params.name === 'query_users') {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify([{ id: 1, email: 'ada@example.com' }]),
          },
        ],
      };
    }
    throw new Error(`Unexpected tool ${req.params.name}`);
  });

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: () => crypto.randomUUID(),
    enableJsonResponse: true,
  });
  await mcpServer.connect(transport);

  const observedAuthHeaders: string[] = [];
  const targetUrl = 'http://mock-http.local/mcp';

  const fetchImpl = async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const req = new Request(typeof input === 'string' ? input : input.toString(), init);
    if (req.url.startsWith('http://broken.local')) {
      throw new Error('ECONNREFUSED');
    }
    const auth = req.headers.get('authorization');
    if (auth) {
      observedAuthHeaders.push(auth);
    }
    return transport.handleRequest(req);
  };

  return {
    url: targetUrl,
    observedAuthHeaders,
    fetchImpl,
    close: async () => {
      await transport.close();
      await mcpServer.close();
    },
  };
}

describe('DownstreamPool', () => {
  test('connects to real stdio and Streamable HTTP servers, indexes tools, and handles errors', async () => {
    const storage = new SQLiteStorageAdapter({ path: ':memory:' });
    const discoveryIndex = new BM25DiscoveryIndex({ storage });
    const mockHttp = await createHttpMockHandler();

    const stdioScript = resolve(import.meta.dir, 'fixtures/stdio-mock-server.ts');
    const bunExecutable = process.execPath;

    const pool = new DownstreamPool({
      discoveryIndex,
      env: {
        SECRET_MOCK: 'secret-123',
        HTTP_TOKEN: 'bearer-xyz',
      },
      httpFetch: mockHttp.fetchImpl,
      servers: {
        localStdio: {
          transport: 'stdio',
          command: bunExecutable,
          args: ['run', stdioScript],
          env: { MOCK_TOKEN: '${env.SECRET_MOCK}' },
          enabled: true,
          capabilities: { defaultTags: ['sensitiveRead'], toolTags: {} },
          policies: {},
        },
        remoteHttp: {
          transport: 'http',
          url: mockHttp.url,
          headers: { Authorization: 'Bearer ${env.HTTP_TOKEN}' },
          enabled: true,
          capabilities: { defaultTags: [], toolTags: {} },
          policies: {},
        },
        broken: {
          transport: 'http',
          url: 'http://broken.local/mcp',
          headers: {},
          enabled: true,
          capabilities: { defaultTags: [], toolTags: {} },
          policies: {},
        },
      },
      connectTimeoutMs: 5000,
    });

    try {
      const statuses = await pool.connectAll();
      const byName = new Map(statuses.map((s) => [s.server, s]));

      expect(byName.get('localStdio')?.status).toBe('connected');
      expect(byName.get('localStdio')?.toolCount).toBe(1);
      expect(byName.get('remoteHttp')?.status).toBe('connected');
      expect(byName.get('remoteHttp')?.toolCount).toBe(2);
      expect(byName.get('broken')?.status).toBe('error');
      expect(mockHttp.observedAuthHeaders[0]).toBe('Bearer bearer-xyz');

      const stdioRes = await pool.callTool('localStdio', 'echo_env', {
        message: 'hello',
      });
      expect(stdioRes.content).toEqual([
        {
          type: 'text',
          text: JSON.stringify({ echoed: 'hello', tokenPresent: true }),
        },
      ]);

      const httpRes = await pool.callTool('remoteHttp', 'query_users', {
        sql: 'SELECT id FROM users',
      });
      expect(httpRes.content).toEqual([
        {
          type: 'text',
          text: JSON.stringify([{ id: 1, email: 'ada@example.com' }]),
        },
      ]);

      const queryHit = await discoveryIndex.discover({ query: 'customer sql' });
      expect(queryHit.matches[0]?.fullName).toBe('remoteHttp.query_users');
      expect(queryHit.matches[0]?.capabilities).toContain('sensitiveRead');

      const sinkTool = pool.getTool('remoteHttp', 'send_alert');
      expect(sinkTool?.capabilities).toContain('externalSink');
    } finally {
      await pool.close();
      await mockHttp.close();
      await storage.close();
    }
  });

  test('supports paginated listTools and reconnects when transport drops', async () => {
    let connectCount = 0;

    const makeServer = async (): Promise<[InMemoryTransport, Server]> => {
      connectCount += 1;
      const server = new Server(
        { name: 'paginated', version: '0.1.0' },
        { capabilities: { tools: {} } },
      );
      server.setRequestHandler(ListToolsRequestSchema, async (req) => {
        if (!req.params?.cursor) {
          return {
            tools: [
              {
                name: 'page_one',
                description: 'First page tool',
                inputSchema: { type: 'object', properties: {} },
              },
            ],
            nextCursor: 'p2',
          };
        }
        return {
          tools: [
            {
              name: 'page_two',
              description: 'Second page tool',
              inputSchema: { type: 'object', properties: {} },
            },
          ],
        };
      });
      server.setRequestHandler(CallToolRequestSchema, async (req) => ({
        content: [{ type: 'text', text: `called:${req.params.name}` }],
      }));
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await server.connect(serverTransport);
      return [clientTransport, server];
    };

    const activeServers: Server[] = [];
    const activeClientTransports: InMemoryTransport[] = [];

    const pool = new DownstreamPool({
      servers: {
        mem: {
          transport: 'stdio',
          command: 'unused',
          args: [],
          env: {},
          enabled: true,
          capabilities: { defaultTags: [], toolTags: {} },
          policies: {},
        },
      },
      transportFactory: async () => {
        const [ct, srv] = await makeServer();
        activeClientTransports.push(ct);
        activeServers.push(srv);
        return ct;
      },
    });

    try {
      const tools = await pool.connectServer('mem');
      expect(tools.map((t) => t.name)).toEqual(['page_one', 'page_two']);
      expect(connectCount).toBe(1);

      // Simulate dropped transport, then ensure callTool reconnects transparently.
      await activeClientTransports[0]?.close();
      const result = await pool.callTool('mem', 'page_one', {});
      expect(connectCount).toBe(2);
      expect(result.content).toEqual([{ type: 'text', text: 'called:page_one' }]);
    } finally {
      await pool.close();
      await Promise.all(activeServers.map((s) => s.close()));
    }
  });
});
