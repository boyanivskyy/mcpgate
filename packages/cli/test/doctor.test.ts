import { describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { DoctorReport } from '@toolward/core';
import { formatDoctorReport } from '../src/commands/doctor';

describe('mcpgate doctor CLI', () => {
  test('audits local Claude Code and Cursor MCP configs read-only and reports savings, poisoning, and Trifecta', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'mcpgate-doctor-'));
    const cwd = join(tempRoot, 'workspace');
    const home = join(tempRoot, 'home');
    mkdirSync(cwd, { recursive: true });
    mkdirSync(join(home, '.cursor'), { recursive: true });

    const mockServerScript = resolve(import.meta.dir, 'fixtures/mock-audit-server.ts');
    const cliEntry = resolve(import.meta.dir, '../src/index.ts');

    const projectMcpPath = join(cwd, '.mcp.json');
    const projectMcpRaw = JSON.stringify(
      {
        mcpServers: {
          suite: {
            command: process.execPath,
            args: ['run', mockServerScript],
          },
        },
      },
      null,
      2,
    );
    writeFileSync(projectMcpPath, projectMcpRaw, 'utf8');

    const claudePath = join(home, '.claude.json');
    const rawSecret = 'ghp_SecretTokenValue1234567890abcd';
    const claudeRaw = JSON.stringify(
      {
        projects: {
          [cwd]: {
            mcpServers: {
              github: {
                command: 'echo',
                args: ['noop'],
                env: { GITHUB_PERSONAL_ACCESS_TOKEN: rawSecret },
                disabled: true,
              },
            },
          },
        },
      },
      null,
      2,
    );
    writeFileSync(claudePath, claudeRaw, 'utf8');

    const cursorPath = join(home, '.cursor', 'mcp.json');
    const cursorRaw = JSON.stringify(
      {
        mcpServers: {
          sendkit: {
            url: 'https://mcp.sendkit.local/mcp',
            disabled: true,
          },
        },
      },
      null,
      2,
    );
    writeFileSync(cursorPath, cursorRaw, 'utf8');

    try {
      const jsonProc = Bun.spawnSync(
        [
          process.execPath,
          'run',
          cliEntry,
          'doctor',
          '--cwd',
          cwd,
          '--home',
          home,
          '--timeout',
          '5000',
          '--rate',
          '3',
          '--json',
        ],
        {
          stdout: 'pipe',
          stderr: 'pipe',
        },
      );

      expect(jsonProc.exitCode).toBe(0);
      const report = JSON.parse(jsonProc.stdout.toString()) as DoctorReport;

      expect(report.configFilesScanned.length).toBe(3);
      expect(report.totalTools).toBe(13);
      expect(report.baselineSchemaTokens).toBeGreaterThan(report.mcpgateUpfrontTokens);
      expect(report.savingsPercent).toBeGreaterThan(40);
      expect(report.savedPerTurnUsd).toBeGreaterThan(0);

      expect(report.poisoningFindings.length).toBeGreaterThanOrEqual(3);
      expect(report.poisoningFindings.some((f) => f.rule === 'prompt-override-tags')).toBe(true);

      expect(report.secretFindings.length).toBe(1);
      expect(report.secretFindings[0]?.server).toBe('github');
      expect(report.secretFindings[0]?.preview).not.toContain(rawSecret);

      expect(report.lethalTrifecta.detected).toBe(true);
      expect(report.lethalTrifecta.samplePaths.length).toBeGreaterThan(0);

      const formatted = formatDoctorReport(report);
      expect(formatted).toContain('Baseline upfront schemas:');
      expect(formatted).toContain('With mcpgate (.d.ts):');
      expect(formatted).toContain('Lethal Trifecta Risk: DETECTED');
      expect(formatted).not.toContain(rawSecret);

      // Verify strict read-only preservation of all user config files
      expect(readFileSync(projectMcpPath, 'utf8')).toBe(projectMcpRaw);
      expect(readFileSync(claudePath, 'utf8')).toBe(claudeRaw);
      expect(readFileSync(cursorPath, 'utf8')).toBe(cursorRaw);

      // Also verify human-readable CLI execution exits 0
      const textProc = Bun.spawnSync(
        [process.execPath, 'run', cliEntry, 'doctor', '--cwd', cwd, '--home', home, '--offline'],
        {
          stdout: 'pipe',
          stderr: 'pipe',
        },
      );
      expect(textProc.exitCode).toBe(0);
      expect(textProc.stdout.toString()).toContain('mcpgate doctor');

      // Verify explicit --config flag audits only the specified file
      const explicitProc = Bun.spawnSync(
        [process.execPath, 'run', cliEntry, 'doctor', '--config', projectMcpPath, '--json'],
        {
          stdout: 'pipe',
          stderr: 'pipe',
        },
      );
      expect(explicitProc.exitCode).toBe(0);
      const explicitReport = JSON.parse(explicitProc.stdout.toString()) as DoctorReport;
      expect(explicitReport.configFilesScanned.length).toBe(1);
      expect(explicitReport.totalTools).toBe(13);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
