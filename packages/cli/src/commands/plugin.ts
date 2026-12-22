import { resolve } from 'node:path';
import { exportHarnessPlugin, type ExportHarnessTarget } from '@toolward/core';

export interface PluginExportCliOptions {
  harness: ExportHarnessTarget;
  out: string;
  config: string;
  db?: string;
  command?: string;
  localCli?: boolean;
  onViolation?: 'ask' | 'deny';
  hooks?: boolean;
}

/**
 * Exports a native plugin bundle for Antigravity, Claude Code, or Codex CLI.
 */
export async function executePluginExportCommand(options: PluginExportCliOptions): Promise<void> {
  const cliEntryPath = options.localCli ? resolve(import.meta.dir, '../index.ts') : undefined;
  const result = await exportHarnessPlugin({
    harness: options.harness,
    outputDir: options.out,
    mcpgateConfigPath: options.config,
    dbPath: options.db,
    gatewayCommand: options.command,
    cliEntryPath,
    onViolation: options.onViolation ?? 'ask',
    includeHooks: options.hooks ?? true,
  });

  console.log(`Exported ${result.harness} plugin bundle to ${result.outputDir}`);
  for (const file of result.filesWritten) {
    console.log(`  • ${file}`);
  }
  console.log(`Next: ${result.installHint}`);
}
