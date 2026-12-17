import { Hono } from 'hono';

/**
 * Hono gateway HTTP & SSE server entrypoint (expanded in Week 4).
 */
export function createApp(): Hono {
  const app = new Hono();
  app.get('/health', (c) => c.json({ ok: true, service: 'mcpgate-server' }));
  return app;
}
