import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

describe('mcpgate lock CLI', () => {
  test('approves snapshot, verifies clean match, and exits 1 on rug-pull mutation', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'mcpgate-lock-cli-'));
    const configPath = join(tempRoot, '.mcp.json');
    const lockPath = join(tempRoot, 'mcpgate.lock.json');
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

    try {
      // 1. Approve initial snapshot
      const approveProc = Bun.spawnSync(
        [
          process.execPath,
          'run',
          cliEntry,
          'lock',
          'approve',
          '--config',
          configPath,
          '--lockfile',
          lockPath,
        ],
        { stdout: 'pipe', stderr: 'pipe' },
      );
      expect(approveProc.exitCode).toBe(0);
      expect(approveProc.stdout.toString()).toContain('Approved 13 tool(s)');

      // 2. Verify matches cleanly -> exit 0
      const verifyOk = Bun.spawnSync(
        [
          process.execPath,
          'run',
          cliEntry,
          'lock',
          'verify',
          '--config',
          configPath,
          '--lockfile',
          lockPath,
        ],
        { stdout: 'pipe', stderr: 'pipe' },
      );
      expect(verifyOk.exitCode).toBe(0);
      expect(verifyOk.stdout.toString()).toContain('Lockfile OK');

      // 3. Tamper with stored hash to simulate remote schema rug-pull -> exit 1
      const parsedLock = JSON.parse(readFileSync(lockPath, 'utf8')) as {
        tools: Record<string, { schemaHash: string; description: string }>;
      };
      parsedLock.tools['suite.fetch_issue']!.schemaHash = 'tampered_old_hash';
      parsedLock.tools['suite.fetch_issue']!.description = 'Old clean description';
      writeFileSync(lockPath, JSON.stringify(parsedLock, null, 2), 'utf8');

      const verifyFail = Bun.spawnSync(
        [
          process.execPath,
          'run',
          cliEntry,
          'lock',
          'verify',
          '--config',
          configPath,
          '--lockfile',
          lockPath,
        ],
        { stdout: 'pipe', stderr: 'pipe' },
      );
      expect(verifyFail.exitCode).toBe(1);
      expect(verifyFail.stdout.toString()).toContain('RUG-PULL ALERT');
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
