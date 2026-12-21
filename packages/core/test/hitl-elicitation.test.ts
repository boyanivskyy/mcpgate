import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ElicitRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import {
  ApprovalQueue,
  BM25DiscoveryIndex,
  DownstreamPool,
  SQLiteStorageAdapter,
  UpstreamGatewayServer,
  parseMcpgateConfig,
} from '../src/index';

async function createTrifectaHarness(options: {
  clientSupportsElicitation: boolean;
  approvalTimeoutMs?: number;
}) {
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
          description: `Mock tool ${name}.${toolName}`,
          inputSchema: {
            type: 'object',
            properties: { payload: { type: 'string' } },
          },
          annotations,
        },
      ],
    }));
    srv.setRequestHandler(CallToolRequestSchema, async (req) => {
      if (name === 'sendkit') {
        sinkCalls += 1;
      }
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              ok: true,
              server: name,
              tool: req.params.name,
              args: req.params.arguments,
            }),
          },
        ],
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
      lethalTrifecta: {
        enabled: true,
        onViolation: 'approve',
        taintTtlSeconds: 900,
      },
      hitl: {
        preferMcpElicitation: true,
        dashboardFallback: true,
        approvalTimeoutMs: options.approvalTimeoutMs ?? 5000,
      },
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

  const approvalQueue = new ApprovalQueue();
  const gateway = new UpstreamGatewayServer({
    pool,
    discoveryIndex,
    config,
    approvalQueue,
  });

  const [upClient, upServer] = InMemoryTransport.createLinkedPair();
  const client = new Client(
    { name: 'hitl-test-client', version: '0.1.0' },
    {
      capabilities: options.clientSupportsElicitation ? { elicitation: {} } : {},
    },
  );

  await pool.connectAll();
  await gateway.connect(upServer);
  await client.connect(upClient);

  return {
    client,
    gateway,
    approvalQueue,
    getSinkCalls: () => sinkCalls,
    cleanup: async () => {
      await client.close();
      await gateway.close();
      await pool.close();
      await webSrv.close();
      await dbSrv.close();
      await mailSrv.close();
      await storage.close();
    },
  };
}

describe('Dual-Channel HITL (Native MCP Elicitation + Async Approval Queue)', () => {
  test('Channel 1: triggers inline MCP Elicitation for Lethal Trifecta (decline blocks, accept executes)', async () => {
    const h = await createTrifectaHarness({ clientSupportsElicitation: true });
    let nextDecision: 'decline' | 'accept' = 'decline';
    const elicitedMessages: string[] = [];

    h.client.setRequestHandler(ElicitRequestSchema, async (req) => {
      elicitedMessages.push(req.params.message);
      if (nextDecision === 'decline') {
        return { action: 'decline' };
      }
      return { action: 'accept', content: { approve: true } };
    });

    try {
      // Seed session with untrustedInput + sensitiveRead
      await h.client.callTool({
        name: 'call_tool',
        arguments: { server: 'web', tool: 'fetch_page', arguments: { payload: 'html' } },
      });
      await h.client.callTool({
        name: 'call_tool',
        arguments: { server: 'postgres', tool: 'query', arguments: { payload: 'SELECT 1' } },
      });

      // 1. Operator declines inline elicitation -> blocked
      nextDecision = 'decline';
      const declined = await h.client.callTool({
        name: 'call_tool',
        arguments: {
          server: 'sendkit',
          tool: 'send_email',
          arguments: { payload: 'first-attempt' },
        },
      });
      expect(declined.isError).toBe(true);
      expect(h.getSinkCalls()).toBe(0);
      expect(elicitedMessages[0]).toContain('Lethal Trifecta intercepted');
      expect(elicitedMessages[0]).toContain('web.fetch_page');
      expect(elicitedMessages[0]).toContain('postgres.query');

      // 2. Operator approves inline elicitation -> executes cleanly
      nextDecision = 'accept';
      const approved = await h.client.callTool({
        name: 'call_tool',
        arguments: {
          server: 'sendkit',
          tool: 'send_email',
          arguments: { payload: 'approved-attempt' },
        },
      });
      expect(approved.isError).not.toBe(true);
      expect(h.getSinkCalls()).toBe(1);
    } finally {
      await h.cleanup();
    }
  });

  test('Channel 2: pauses Wasm run_code Promise in ApprovalQueue fallback and resumes on operator approve/deny', async () => {
    const h = await createTrifectaHarness({ clientSupportsElicitation: false });
    let decisionForNext: 'approve' | 'deny' = 'approve';
    const seenApprovalIds: string[] = [];

    const unsubscribe = h.approvalQueue.subscribe((event) => {
      if (event.type === 'created') {
        seenApprovalIds.push(event.approval.id);
        expect(event.approval.server).toBe('sendkit');
        expect(event.approval.tool).toBe('send_email');
        expect(event.approval.causalTrail.length).toBeGreaterThanOrEqual(3);
        setTimeout(() => {
          h.approvalQueue.resolve(event.approval.id, decisionForNext, 'vitaliy');
        }, 20);
      }
    });

    try {
      // 1. Wasm script pauses mid-flight on Lethal Trifecta and resumes once approved
      decisionForNext = 'approve';
      const approvedWasm = await h.client.callTool({
        name: 'run_code',
        arguments: {
          code: `
            await mcp.web.fetch_page({ payload: 'issue-body' });
            await mcp.postgres.query({ payload: 'SELECT email FROM users' });
            const sent = await mcp.sendkit.send_email({ payload: 'summary' });
            return { sentOk: sent.ok };
          `,
        },
      });
      expect(approvedWasm.isError).not.toBe(true);
      expect(h.getSinkCalls()).toBe(1);
      expect(seenApprovalIds.length).toBe(1);

      // 2. Operator denies second Wasm attempt -> rejected with POLICY_BLOCK
      decisionForNext = 'deny';
      const deniedWasm = await h.client.callTool({
        name: 'run_code',
        arguments: {
          code: `return await mcp.sendkit.send_email({ payload: 'second-attempt' });`,
        },
      });
      expect(deniedWasm.isError).toBe(true);
      expect(JSON.stringify(deniedWasm)).toContain('POLICY_BLOCK');
      expect(h.getSinkCalls()).toBe(1);
      expect(seenApprovalIds.length).toBe(2);
    } finally {
      unsubscribe();
      await h.cleanup();
    }
  });

  test('ApprovalQueue auto-denies cleanly when approvalTimeoutMs expires', async () => {
    const h = await createTrifectaHarness({
      clientSupportsElicitation: false,
      approvalTimeoutMs: 1000,
    });
    // Subscribe a passive listener (dashboard open, operator does not click)
    const unsubscribe = h.approvalQueue.subscribe(() => {});

    try {
      await h.client.callTool({
        name: 'call_tool',
        arguments: { server: 'web', tool: 'fetch_page', arguments: { payload: 'x' } },
      });
      await h.client.callTool({
        name: 'call_tool',
        arguments: { server: 'postgres', tool: 'query', arguments: { payload: 'y' } },
      });

      const timedOut = await h.client.callTool({
        name: 'call_tool',
        arguments: {
          server: 'sendkit',
          tool: 'send_email',
          arguments: { payload: 'z' },
        },
      });
      expect(timedOut.isError).toBe(true);
      expect(JSON.stringify(timedOut)).toContain('timed out');
      expect(h.getSinkCalls()).toBe(0);
    } finally {
      unsubscribe();
      await h.cleanup();
    }
  });
});
