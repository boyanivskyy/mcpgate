import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

describe('mcpgate install and restore CLI', () => {
  test('backs up target config, migrates servers, rewires client, and restores cleanly', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'mcpgate-install-'));
    const targetPath = join(tempRoot, '.mcp.json');
    const gateConfigPath = join(tempRoot, 'mcpgate.config.json');
    const backupDir = join(tempRoot, '.mcpgate', 'backup');
    const cliEntry = resolve(import.meta.dir, '../src/index.ts');

    const originalContent = JSON.stringify(
      {
        mcpServers: {
          github: {
            command: 'npx',
            args: ['-y', '@modelcontextprotocol/server-github'],
          },
          sendkit: {
            url: 'https://mcp.sendkit.local/mcp',
          },
        },
      },
      null,
      2,
    );
    writeFileSync(targetPath, originalContent, 'utf8');

    try {
      // Dry run does not mutate files
      const dryProc = Bun.spawnSync(
        [
          process.execPath,
          'run',
          cliEntry,
          'install',
          '--target',
          targetPath,
          '--config',
          gateConfigPath,
          '--backup-dir',
          backupDir,
          '--dry-run',
        ],
        { stdout: 'pipe', stderr: 'pipe' },
      );
      expect(dryProc.exitCode).toBe(0);
      expect(readFileSync(targetPath, 'utf8')).toBe(originalContent);
      expect(existsSync(gateConfigPath)).toBe(false);

      // Real install rewires target and writes mcpgate.config.json + backup
      const installProc = Bun.spawnSync(
        [
          process.execPath,
          'run',
          cliEntry,
          'install',
          '--target',
          targetPath,
          '--config',
          gateConfigPath,
          '--backup-dir',
          backupDir,
        ],
        { stdout: 'pipe', stderr: 'pipe' },
      );
      expect(installProc.exitCode).toBe(0);

      const rewired = JSON.parse(readFileSync(targetPath, 'utf8')) as {
        mcpServers: Record<string, { command: string; args: string[] }>;
      };
      expect(Object.keys(rewired.mcpServers)).toEqual(['mcpgate']);
      expect(rewired.mcpServers.mcpgate?.command).toBe('bunx');
      expect(rewired.mcpServers.mcpgate?.args).toContain('start');

      const gateConfig = JSON.parse(readFileSync(gateConfigPath, 'utf8')) as {
        servers: Record<string, unknown>;
      };
      expect(Object.keys(gateConfig.servers).toSorted()).toEqual(['github', 'sendkit']);

      // Restore rolls back byte-for-byte
      const restoreProc = Bun.spawnSync(
        [process.execPath, 'run', cliEntry, 'restore', '--backup-dir', backupDir],
        { stdout: 'pipe', stderr: 'pipe' },
      );
      expect(restoreProc.exitCode).toBe(0);
      expect(readFileSync(targetPath, 'utf8')).toBe(originalContent);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
