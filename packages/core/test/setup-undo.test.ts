import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getToolwardStatus, runOneCommandSetup, runOneCommandUndo } from '../src/index';

describe('1-command toolward setup, status, and undo', () => {
  test('dry-run previews without writing; setup installs across all 4 harnesses; undo reverses cleanly', async () => {
    const root = await mkdtemp(join(tmpdir(), 'toolward-setup-test-'));
    const homeDir = join(root, 'home');
    const cwd = join(root, 'work');

    try {
      // Seed mock Antigravity, Claude Code, Cursor, and Codex CLI directories
      await mkdir(join(homeDir, '.gemini', 'config', 'plugins'), { recursive: true });
      await mkdir(join(homeDir, '.claude'), { recursive: true });
      await writeFile(
        join(homeDir, '.claude', 'settings.json'),
        JSON.stringify({ theme: 'dark' }, null, 2),
      );
      await mkdir(join(homeDir, '.cursor'), { recursive: true });
      const originalCursor = JSON.stringify(
        {
          mcpServers: {
            github: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'] },
          },
        },
        null,
        2,
      );
      await writeFile(join(homeDir, '.cursor', 'mcp.json'), originalCursor);
      await mkdir(join(homeDir, '.codex'), { recursive: true });
      await writeFile(
        join(homeDir, '.codex', 'config.toml'),
        '[mcp_servers.pg]\ncommand = "npx"\nargs = ["-y", "@modelcontextprotocol/server-postgres"]\n',
      );
      await mkdir(cwd, { recursive: true });

      // 1. Dry-run touches nothing
      const dry = await runOneCommandSetup({
        homeDir,
        cwd,
        dryRun: true,
        bunBin: '/usr/local/bin/bun',
        cliEntryPath: '/repo/packages/cli/src/index.ts',
      });
      expect(dry.dryRun).toBe(true);
      expect(existsSync(join(homeDir, '.toolward'))).toBe(false);
      expect(dry.actions.filter((a) => a.status === 'would_install').length).toBe(4);

      // 2. Real 1-command setup installs across all 4 harnesses
      const res = await runOneCommandSetup({
        homeDir,
        cwd,
        bunBin: '/usr/local/bin/bun',
        cliEntryPath: '/repo/packages/cli/src/index.ts',
      });
      expect(res.dryRun).toBe(false);
      expect(existsSync(join(homeDir, '.toolward', 'toolward.config.json'))).toBe(true);
      expect(
        existsSync(join(homeDir, '.gemini', 'config', 'plugins', 'toolward', 'hooks.json')),
      ).toBe(true);
      expect(res.actions.filter((a) => a.status === 'installed').length).toBe(4);

      // Claude settings kept existing key + added PreToolUse hook
      const claudeSettings = JSON.parse(
        await readFile(join(homeDir, '.claude', 'settings.json'), 'utf8'),
      ) as Record<string, unknown>;
      expect(claudeSettings.theme).toBe('dark');
      expect(JSON.stringify(claudeSettings)).toContain('hook evaluate --harness claude');

      // 3. Status reports all 4 harnesses active
      const statusBeforeUndo = await getToolwardStatus({ homeDir, cwd });
      expect(statusBeforeUndo.configured).toBe(true);
      expect(statusBeforeUndo.harnesses.every((h) => h.active)).toBe(true);

      // 4. 1-command undo removes plugins/hooks and restores Cursor mcp.json byte-for-byte
      const undone = await runOneCommandUndo({ homeDir });
      expect(undone.cleanedClaudeHook).toBe(true);
      expect(undone.restoredConfigs.length).toBe(1);
      expect(existsSync(join(homeDir, '.gemini', 'config', 'plugins', 'toolward'))).toBe(false);

      const restoredCursor = await readFile(join(homeDir, '.cursor', 'mcp.json'), 'utf8');
      expect(restoredCursor).toBe(originalCursor);

      const claudeAfterUndo = JSON.parse(
        await readFile(join(homeDir, '.claude', 'settings.json'), 'utf8'),
      ) as Record<string, unknown>;
      expect(claudeAfterUndo.theme).toBe('dark');
      expect(JSON.stringify(claudeAfterUndo)).not.toContain('hook evaluate');

      const statusAfterUndo = await getToolwardStatus({ homeDir, cwd });
      expect(statusAfterUndo.harnesses.every((h) => !h.active)).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
