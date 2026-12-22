import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import {
  BM25DiscoveryIndex,
  DownstreamPool,
  SQLiteStorageAdapter,
  UpstreamGatewayServer,
  loadLockfile,
  loadMcpgateConfig,
  parseExternalMcpServers,
  parseMcpgateConfig,
  replayTraceOffline,
  verifyLockfile,
  type McpgateConfig,
} from '@toolward/core';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';

export interface GatewayHttpAppOptions {
  gateway: UpstreamGatewayServer;
  pool: DownstreamPool;
  config: McpgateConfig;
  dashboardDistDir?: string;
  /** Optional Bearer token protecting `/mcp` and `/api/*` for remote connectors (e.g. ChatGPT) */
  authToken?: string;
}

export interface GatewayHttpAppHandle {
  app: Hono;
  close: () => Promise<void>;
}

interface HttpSessionEntry {
  transport: WebStandardStreamableHTTPServerTransport;
  server: Server;
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function isAuthorizedBearer(authHeader: string | undefined, expectedToken: string): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return false;
  }
  const provided = Buffer.from(authHeader.slice('Bearer '.length));
  const expected = Buffer.from(expectedToken);
  if (provided.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(provided, expected);
}

/**
 * Builds the Hono HTTP application exposing:
 * - Streamable HTTP MCP endpoint (`/mcp`)
 * - FinOps telemetry, traces, replay, lockfile, and HITL approval REST API (`/api/*`)
 * - Live SSE event stream (`/api/stream`)
 * - Built React Dashboard static assets when present (`/*`)
 */
export function createGatewayHttpApp(options: GatewayHttpAppOptions): GatewayHttpAppHandle {
  const { gateway, pool, config, authToken } = options;
  const app = new Hono();
  const sessions = new Map<string, HttpSessionEntry>();

  app.use(
    '/api/*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  app.use(
    '/mcp',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization', 'Mcp-Session-Id', 'MCP-Protocol-Version'],
      exposeHeaders: ['Mcp-Session-Id'],
    }),
  );

  if (authToken && authToken.length > 0) {
    const requireAuth = async (
      c: {
        req: { method: string; header: (name: string) => string | undefined };
        json: (body: unknown, status?: 401) => Response;
      },
      next: () => Promise<void>,
    ) => {
      if (c.req.method === 'OPTIONS') {
        await next();
        return;
      }
      if (!isAuthorizedBearer(c.req.header('authorization'), authToken)) {
        return c.json({ error: 'Unauthorized: missing or invalid Bearer token' }, 401);
      }
      await next();
      return undefined;
    };

    app.use('/mcp', requireAuth);
    app.use('/api/*', requireAuth);
  }

  app.get('/health', (c) =>
    c.json({
      ok: true,
      service: 'mcpgate-server',
      traceId: gateway.getTraceRecorder().traceId,
    }),
  );

  // Streamable HTTP MCP Endpoint
  app.all('/mcp', async (c) => {
    const req = c.req.raw;
    const sessionId = req.headers.get('mcp-session-id');

    if (sessionId && sessions.has(sessionId)) {
      const existing = sessions.get(sessionId)!;
      return existing.transport.handleRequest(req);
    }

    const server = await gateway.buildServer();
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: () => crypto.randomUUID(),
      enableJsonResponse: true,
      onsessioninitialized: (sid) => {
        sessions.set(sid, { transport, server });
      },
      onsessionclosed: (sid) => {
        sessions.delete(sid);
      },
    });
    await server.connect(transport);
    return transport.handleRequest(req);
  });

  // FinOps & Gateway Status
  app.get('/api/metrics', async (c) => {
    const snapshot = await gateway.getFinOpsSnapshot();
    return c.json(snapshot);
  });

  app.get('/api/events', async (c) => {
    const rawLimit = Number(c.req.query('limit') ?? '50');
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(rawLimit, 200)) : 50;
    const events = await gateway.getTraceRecorder().getStore().listRecentEvents(limit);
    return c.json({ events });
  });

  // Recorded Traces & Offline Deterministic Replay
  app.get('/api/traces', async (c) => {
    const traces = await gateway.getTraceRecorder().getStore().listTraces(50);
    return c.json({ traces });
  });

  app.get('/api/traces/:id', async (c) => {
    const trace = await gateway.getTraceRecorder().getStore().getTrace(c.req.param('id'));
    if (!trace) {
      return c.json({ error: 'Trace not found' }, 404);
    }
    return c.json(trace);
  });

  app.post('/api/traces/:id/replay', async (c) => {
    const trace = await gateway.getTraceRecorder().getStore().getTrace(c.req.param('id'));
    if (!trace) {
      return c.json({ error: 'Trace not found' }, 404);
    }
    const report = await replayTraceOffline(trace, config);
    return c.json(report);
  });

  // HITL Approval Queue
  app.get('/api/approvals', (c) => {
    const pending = gateway.getApprovalQueue().listPending();
    return c.json({ pending });
  });

  app.post('/api/approvals/:id', async (c) => {
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => null)) as {
      decision?: unknown;
      reviewer?: unknown;
      note?: unknown;
    } | null;

    if (!body || (body.decision !== 'approve' && body.decision !== 'deny')) {
      return c.json({ error: 'Body must include decision: "approve" | "deny"' }, 400);
    }

    const resolved = gateway
      .getApprovalQueue()
      .resolve(
        id,
        body.decision,
        typeof body.reviewer === 'string' ? body.reviewer : 'dashboard-operator',
        typeof body.note === 'string' ? body.note : undefined,
      );

    if (!resolved) {
      return c.json({ error: 'Pending approval not found or already resolved' }, 404);
    }

    return c.json({ ok: true, id, decision: body.decision });
  });

  // Lockfile Rug-Pull Status
  app.get('/api/lockfile', (c) => {
    const lockfile = gateway.getLockfile();
    const liveTools = pool.listTools();
    if (!lockfile) {
      return c.json({
        locked: false,
        ok: true,
        toolCount: liveTools.length,
        mutated: [],
        added: [],
        removed: [],
      });
    }
    const report = verifyLockfile(liveTools, lockfile);
    return c.json({ locked: true, ...report });
  });

  // Real-time Server-Sent Events Stream for Live Dashboard
  app.get('/api/stream', (c) =>
    streamSSE(c, async (stream) => {
      const [metrics, recentEvents] = await Promise.all([
        gateway.getFinOpsSnapshot(),
        gateway.getTraceRecorder().getStore().listRecentEvents(30),
      ]);

      const seenEventIds = new Set(recentEvents.map((e) => e.id));

      await stream.writeSSE({
        event: 'init',
        data: JSON.stringify({
          metrics,
          recentEvents,
          pendingApprovals: gateway.getApprovalQueue().listPending(),
        }),
      });

      const unsubTrace = gateway.getTraceRecorder().subscribe((event) => {
        seenEventIds.add(event.id);
        void (async () => {
          const nextMetrics = await gateway.getFinOpsSnapshot();
          await stream.writeSSE({
            event: 'trace_event',
            data: JSON.stringify({ event, metrics: nextMetrics }),
          });
        })();
      });

      const unsubApproval = gateway.getApprovalQueue().subscribe((event) => {
        void stream.writeSSE({
          event: 'approval_event',
          data: JSON.stringify({
            event,
            pendingApprovals: gateway.getApprovalQueue().listPending(),
          }),
        });
      });

      // Poll shared SQLite store every 2s so stdio gateway & PreToolUse hook processes stream live into the UI.
      const dbSyncInterval = setInterval(() => {
        void (async () => {
          try {
            const latest = await gateway.getTraceRecorder().getStore().listRecentEvents(30);
            const unseen = latest.filter((ev) => !seenEventIds.has(ev.id)).toReversed();
            if (unseen.length === 0) return;
            const nextMetrics = await gateway.getFinOpsSnapshot();
            for (const ev of unseen) {
              seenEventIds.add(ev.id);
              await stream.writeSSE({
                event: 'trace_event',
                data: JSON.stringify({ event: ev, metrics: nextMetrics }),
              });
            }
          } catch {
            clearInterval(dbSyncInterval);
          }
        })();
      }, 2000);

      const heartbeat = setInterval(() => {
        void stream.writeSSE({
          event: 'ping',
          data: String(Date.now()),
        });
      }, 15_000);

      await new Promise<void>((resolveAbort) => {
        stream.onAbort(() => {
          clearInterval(dbSyncInterval);
          clearInterval(heartbeat);
          unsubTrace();
          unsubApproval();
          resolveAbort();
        });
      });
    }),
  );

  // Serve built React dashboard when available
  const distDir = options.dashboardDistDir ?? resolve(import.meta.dir, '../../dashboard/dist');

  if (existsSync(distDir)) {
    app.get('*', async (c) => {
      const urlPath = c.req.path === '/' ? '/index.html' : c.req.path;
      const safePath = resolve(distDir, `.${urlPath}`);
      if (!safePath.startsWith(distDir)) {
        return c.text('Forbidden', 403);
      }
      const target = existsSync(safePath) ? safePath : join(distDir, 'index.html');
      if (!existsSync(target)) {
        return c.text('Dashboard not built', 404);
      }
      const bytes = await readFile(target);
      const mime = CONTENT_TYPES[extname(target)] ?? 'application/octet-stream';
      return new Response(bytes, { headers: { 'Content-Type': mime } });
    });
  }

  return {
    app,
    close: async () => {
      for (const entry of sessions.values()) {
        await entry.transport.close().catch(() => {});
        await entry.server.close().catch(() => {});
      }
      sessions.clear();
    },
  };
}

/**
 * Keeps backwards compatibility with initial scaffold import.
 */
export function createApp(): Hono {
  const app = new Hono();
  app.get('/health', (c) => c.json({ ok: true, service: 'mcpgate-server' }));
  return app;
}

async function resolveStartupConfig(configPath?: string): Promise<{
  config: McpgateConfig;
  sourceDir: string;
}> {
  if (configPath && existsSync(resolve(configPath))) {
    const resolved = resolve(configPath);
    const raw = JSON.parse(await readFile(resolved, 'utf8')) as Record<string, unknown>;
    const config =
      'mcpServers' in raw && !('servers' in raw)
        ? parseMcpgateConfig({ servers: parseExternalMcpServers(raw) })
        : await loadMcpgateConfig(resolved);
    return { config, sourceDir: dirname(resolved) };
  }

  const defaultPath = existsSync(resolve('toolward.config.json'))
    ? resolve('toolward.config.json')
    : resolve('mcpgate.config.json');
  if (existsSync(defaultPath)) {
    return {
      config: await loadMcpgateConfig(defaultPath),
      sourceDir: dirname(defaultPath),
    };
  }

  return { config: parseMcpgateConfig({ servers: {} }), sourceDir: process.cwd() };
}

if (import.meta.main) {
  const port = Number(process.env.TOOLWARD_PORT ?? process.env.MCPGATE_PORT ?? '4310');
  const { config, sourceDir } = await resolveStartupConfig(
    process.env.TOOLWARD_CONFIG ?? process.env.MCPGATE_CONFIG,
  );
  const dbPath = process.env.TOOLWARD_DB ?? process.env.MCPGATE_DB ?? config.storage.path;
  const lockfile =
    (await loadLockfile(join(sourceDir, 'toolward.lock.json'))) ??
    (await loadLockfile(join(sourceDir, 'mcpgate.lock.json')));

  const storage = new SQLiteStorageAdapter({ path: dbPath });
  const discoveryIndex = new BM25DiscoveryIndex({
    storage,
    defaultFormat: config.discovery.defaultFormat,
    defaultLimit: config.discovery.defaultLimit,
  });
  const pool = new DownstreamPool({ servers: config.servers, discoveryIndex });
  await pool.connectAll();

  const gateway = new UpstreamGatewayServer({
    pool,
    discoveryIndex,
    config,
    lockfile,
    payloadStore: storage,
    traceStore: storage,
  });

  const authToken = process.env.TOOLWARD_AUTH_TOKEN ?? process.env.MCPGATE_AUTH_TOKEN;
  const { app, close } = createGatewayHttpApp({ gateway, pool, config, authToken });
  const server = Bun.serve({
    port,
    hostname: '127.0.0.1',
    fetch: app.fetch,
  });

  console.error(`[toolward] HTTP MCP & Dashboard listening on http://127.0.0.1:${server.port}`);

  const shutdown = async () => {
    server.stop(true);
    await close();
    await gateway.close();
    await pool.close();
    await storage.close();
    process.exit(0);
  };
  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}
