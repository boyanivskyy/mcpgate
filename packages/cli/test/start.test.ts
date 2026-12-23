import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

describe('mcpgate start CLI (stdio)', () => {
  test('serves MCP initialize, tools/list, and discover over clean stdio JSON-RPC', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'mcpgate-start-'));
    const configPath = join(tempRoot, '.mcp.json');
    const mockServerScript = resolve(import.meta.dir, 'fixtures/mock-audit-server.ts');
    const cliEntry = resolve(import.meta.dir, '../src/index.ts');

    writeFileSync(
      configPath,
      JSON.stringify({
        mcpServers: {
          suite: {
            command: process.execPath,
            args: ['run', mockServerScript],
          },
        },
      }),
      'utf8',
    );

    const proc = Bun.spawn(
      [process.execPath, 'run', cliEntry, 'start', '--config', configPath, '--db', ':memory:'],
      {
        stdin: 'pipe',
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );

    const reader = proc.stdout.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const readJsonLine = async (): Promise<Record<string, unknown>> => {
      while (true) {
        const newline = buffer.indexOf('\n');
        if (newline !== -1) {
          const line = buffer.slice(0, newline).replace(/\r$/, '');
          buffer = buffer.slice(newline + 1);
          if (line.trim().length > 0) {
            return JSON.parse(line) as Record<string, unknown>;
          }
        }
        const { value, done } = await reader.read();
        if (done) {
          throw new Error('Unexpected EOF from mcpgate start stdout');
        }
        buffer += decoder.decode(value, { stream: true });
      }
    };

    const send = (msg: Record<string, unknown>) => {
      proc.stdin.write(`${JSON.stringify(msg)}\n`);
    };

    try {
      send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'test-client', version: '0.1.0' },
        },
      });
      const initRes = await readJsonLine();
      const initResult = initRes.result as {
        instructions?: string;
        serverInfo?: { name: string };
      };
      expect(initResult.serverInfo?.name).toBe('toolward');
      expect(initResult.instructions).toContain('suite: 13 tools');

      send({ jsonrpc: '2.0', method: 'notifications/initialized' });

      send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
      const listRes = await readJsonLine();
      const tools = (listRes.result as { tools: Array<{ name: string }> }).tools;
      expect(tools.map((t) => t.name)).toEqual([
        'discover',
        'run_code',
        'call_tool',
        'inspect_handle',
      ]);

      send({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'discover',
          arguments: { query: 'email recipient', limit: 2 },
        },
      });
      const discRes = await readJsonLine();
      const content = (discRes.result as { content: Array<{ type: string; text: string }> })
        .content;
      expect(content[0]?.text).toContain('declare namespace mcp.suite');
      expect(content[0]?.text).toContain('send_email');

      // Verify `call_tool` over live stdio gateway
      send({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'call_tool',
          arguments: {
            server: 'suite',
            tool: 'fetch_issue',
            arguments: { owner: 'boyanivskyy', repo: 'mcpgate', issue_number: 1 },
          },
        },
      });
      const callRes = await readJsonLine();
      const callText = (callRes.result as { content: Array<{ type: string; text: string }> })
        .content[0]?.text;
      expect(callText).toContain('"tool":"fetch_issue"');

      // Verify `run_code` inside QuickJS-NG Wasm over live stdio gateway
      send({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'run_code',
          arguments: {
            code: `
              const res = await mcp.suite.fetch_issue({ owner: 'boyanivskyy', repo: 'mcpgate', issue_number: 9 });
              return { issueNumber: res.args.issue_number, ok: res.ok };
            `,
          },
        },
      });
      const runCodeRes = await readJsonLine();
      const structured = (
        runCodeRes.result as {
          structuredContent: { ok: boolean; value: { issueNumber: number; ok: boolean } };
        }
      ).structuredContent;
      expect(structured.ok).toBe(true);
      expect(structured.value).toEqual({ issueNumber: 9, ok: true });
    } finally {
      proc.kill();
      await proc.exited;
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
