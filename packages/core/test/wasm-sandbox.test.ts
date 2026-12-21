import { describe, expect, test } from 'bun:test';
import { WasmCodeSandbox } from '../src/index';

describe('WasmCodeSandbox (QuickJS-NG WebAssembly)', () => {
  test('executes TypeScript with Promise.all joins, captures logs, and saves intermediate tokens', async () => {
    const sandbox = new WasmCodeSandbox({
      memoryLimitMb: 32,
      cpuLimitMs: 1000,
      wallTimeoutMs: 5000,
      maxSubcalls: 10,
    });

    const largeIssues = Array.from({ length: 40 }, (_, i) => ({
      id: i + 1,
      title: `Issue #${i + 1}: performance regression in worker pipeline`,
      priority: i < 3 ? 'P0' : 'P2',
      customerId: `cust_${(i % 5) + 1}`,
      body: 'Long issue diagnostic stack trace '.repeat(12),
    }));

    const customers = [
      { id: 'cust_1', name: 'Acme Corp', tier: 'enterprise' },
      { id: 'cust_2', name: 'Globex', tier: 'enterprise' },
      { id: 'cust_3', name: 'Initech', tier: 'pro' },
    ];

    const result = await sandbox.execute({
      code: `
        interface Issue { id: number; priority: string; customerId: string; title: string; }
        interface Customer { id: string; name: string; tier: string; }

        const [issues, custs] = await Promise.all([
          mcp.github.list_issues({ state: 'open' }) as Promise<Issue[]>,
          mcp.postgres.query_customers({ tier: 'enterprise' }) as Promise<Customer[]>,
        ]);

        console.log('fetched', issues.length, 'issues');
        const byId = new Map(custs.map((c) => [c.id, c.name]));
        const p0 = issues
          .filter((i) => i.priority === 'P0')
          .map((i) => ({ id: i.id, customer: byId.get(i.customerId) ?? 'unknown' }));
        return p0;
      `,
      invokeTool: async (server, tool) => {
        if (server === 'github' && tool === 'list_issues') return largeIssues;
        if (server === 'postgres' && tool === 'query_customers') return customers;
        throw new Error(`Unexpected ${server}.${tool}`);
      },
    });

    expect(result.ok).toBe(true);
    expect(result.value).toEqual([
      { id: 1, customer: 'Acme Corp' },
      { id: 2, customer: 'Globex' },
      { id: 3, customer: 'Initech' },
    ]);
    expect(result.logs).toEqual(['fetched 40 issues']);
    expect(result.subcalls.length).toBe(2);
    expect(result.intermediateTokensSaved).toBeGreaterThan(500);
  });

  test('provides zero ambient authority (no process, fetch, require, Bun, or raw bridge globals)', async () => {
    const sandbox = new WasmCodeSandbox();
    const res = await sandbox.execute({
      code: `
        return {
          hasProcess: typeof globalThis.process !== 'undefined',
          hasFetch: typeof globalThis.fetch !== 'undefined',
          hasRequire: typeof globalThis.require !== 'undefined',
          hasBun: typeof globalThis.Bun !== 'undefined',
          hasRawBridge: typeof globalThis.__mcpgate_call_tool__ !== 'undefined',
        };
      `,
      invokeTool: async () => null,
    });

    expect(res.ok).toBe(true);
    expect(res.value).toEqual({
      hasProcess: false,
      hasFetch: false,
      hasRequire: false,
      hasBun: false,
      hasRawBridge: false,
    });
  });

  test('halts infinite CPU loops via CPU_LIMIT without counting async I/O wait as CPU', async () => {
    const sandbox = new WasmCodeSandbox({
      cpuLimitMs: 120,
      wallTimeoutMs: 3000,
    });

    // 1. Pure CPU spin hits CPU_LIMIT
    const spinRes = await sandbox.execute({
      code: `while (true) {}`,
      invokeTool: async () => null,
    });
    expect(spinRes.ok).toBe(false);
    expect(spinRes.error?.code).toBe('CPU_LIMIT');

    // 2. Async I/O wait (200ms > 120ms cpuLimitMs) succeeds because I/O wait doesn't burn CPU gas
    const ioRes = await sandbox.execute({
      code: `return await mcp.slow.wait({});`,
      invokeTool: async () => {
        await Bun.sleep(200);
        return { done: true };
      },
    });
    expect(ioRes.ok).toBe(true);
    expect(ioRes.value).toEqual({ done: true });
    expect(ioRes.cpuMs).toBeLessThan(120);
  });

  test('enforces HEAP_LIMIT on memory bombs', async () => {
    const sandbox = new WasmCodeSandbox({
      memoryLimitMb: 8,
      cpuLimitMs: 1000,
    });

    const res = await sandbox.execute({
      code: `
        const bomb = new Uint8Array(12 * 1024 * 1024);
        return bomb.length;
      `,
      invokeTool: async () => null,
    });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('HEAP_LIMIT');
  });

  test('enforces SUBCALL_LIMIT on runaway tool loops', async () => {
    const sandbox = new WasmCodeSandbox({
      maxSubcalls: 3,
      wallTimeoutMs: 2000,
    });

    let calls = 0;
    const res = await sandbox.execute({
      code: `
        for (let i = 0; i < 10; i++) {
          await mcp.demo.ping({ i });
        }
        return 'never';
      `,
      invokeTool: async () => {
        calls += 1;
        return { ok: true };
      },
    });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('SUBCALL_LIMIT');
    expect(calls).toBe(3);
  });

  test('enforces wall-clock TIMEOUT when downstream hangs', async () => {
    const sandbox = new WasmCodeSandbox({
      wallTimeoutMs: 150,
    });

    const res = await sandbox.execute({
      code: `return await mcp.hang.forever({});`,
      invokeTool: () => new Promise(() => {}),
    });

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('TIMEOUT');
  });

  test('isolates prototype pollution across isolates and supports handles.read', async () => {
    const sandbox = new WasmCodeSandbox();

    const pollute = await sandbox.execute({
      code: `
        (Object.prototype as Record<string, unknown>).polluted = 'yes';
        return ({} as Record<string, unknown>).polluted;
      `,
      invokeTool: async () => null,
    });
    expect(pollute.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const cleanIsolate = await sandbox.execute({
      code: `
        const rows = await handles.read('@handle_abc', { limit: 2 }) as number[];
        return {
          polluted: ({} as Record<string, unknown>).polluted ?? null,
          sum: rows.reduce((a, b) => a + b, 0),
        };
      `,
      invokeTool: async () => null,
      readHandle: async (handle, opts) => {
        expect(handle).toBe('@handle_abc');
        expect(opts).toEqual({ limit: 2 });
        return [10, 25];
      },
    });

    expect(cleanIsolate.ok).toBe(true);
    expect(cleanIsolate.value).toEqual({ polluted: null, sum: 35 });
  });
});
