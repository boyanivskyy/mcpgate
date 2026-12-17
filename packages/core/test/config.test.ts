import { describe, expect, test } from 'bun:test';
import {
  parseExternalMcpServers,
  parseMcpgateConfig,
  resolvePlaceholders,
  resolveRecordPlaceholders,
} from '../src/index';

describe('config schema and loader', () => {
  test('populates nested defaults for minimal mcpgate config', () => {
    const parsed = parseMcpgateConfig({
      servers: {
        github: {
          transport: 'stdio',
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-github'],
        },
      },
    });

    expect(parsed.discovery.defaultFormat).toBe('ts');
    expect(parsed.discovery.defaultLimit).toBe(5);
    expect(parsed.sandbox.memoryLimitMb).toBe(32);
    expect(parsed.shaping.maxInlineTokens).toBe(2500);
    expect(parsed.security.lethalTrifecta.enabled).toBe(true);
    expect(parsed.security.lethalTrifecta.onViolation).toBe('approve');
    expect(parsed.storage.driver).toBe('sqlite');
    expect(parsed.servers.github?.enabled).toBe(true);
  });

  test('rejects invalid transport URL or missing command', () => {
    expect(() =>
      parseMcpgateConfig({
        servers: {
          brokenHttp: { transport: 'http', url: 'not-a-url' },
        },
      }),
    ).toThrow();

    expect(() =>
      parseMcpgateConfig({
        servers: {
          brokenStdio: { transport: 'stdio', command: '' },
        },
      }),
    ).toThrow();
  });

  test('normalizes external Claude/Cursor mcpServers configs', () => {
    const servers = parseExternalMcpServers({
      mcpServers: {
        postgres: {
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-postgres'],
          env: { DATABASE_URL: '${env.PG_URL}' },
        },
        remoteApi: {
          url: 'https://mcp.example.com/mcp',
          headers: { Authorization: 'Bearer ${vault.API_KEY}' },
        },
        disabledOne: {
          command: 'echo',
          disabled: true,
        },
      },
    });

    expect(servers.postgres?.transport).toBe('stdio');
    expect(servers.remoteApi?.transport).toBe('http');
    expect(servers.disabledOne?.enabled).toBe(false);
  });

  test('resolves env and vault placeholders cleanly', () => {
    const env = { API_HOST: 'api.internal', PG_PASS: 'pw' };
    const vault = { TOKEN: 'vault-secret' };

    expect(resolvePlaceholders('https://${env.API_HOST}?t=${vault.TOKEN}', env, vault)).toBe(
      'https://api.internal?t=vault-secret',
    );

    expect(
      resolveRecordPlaceholders(
        {
          PASS: '${env.PG_PASS}',
          MISSING: '${env.NOT_SET}',
        },
        env,
        vault,
      ),
    ).toEqual({
      PASS: 'pw',
      MISSING: '${env.NOT_SET}',
    });
  });
});
