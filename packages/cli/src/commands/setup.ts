import { resolve } from 'node:path';
import {
  getToolwardStatus,
  runOneCommandSetup,
  runOneCommandUndo,
  type SetupHarnessTarget,
} from '@toolward/core';

export interface SetupCommandCliOptions {
  only?: SetupHarnessTarget[];
  dryRun?: boolean;
  onViolation?: 'ask' | 'deny';
  home?: string;
}

function detectCliEntryPath(): string | undefined {
  const argv1 = process.argv[1];
  // If launched from an ephemeral bunx/npx cache, prefer `bunx toolward` over a temp path.
  if (argv1 && /bunx-|_npx|\/tmp\//i.test(argv1)) {
    return undefined;
  }
  if (argv1 && (argv1.endsWith('.ts') || argv1.endsWith('.js'))) {
    return resolve(argv1);
  }
  return resolve(import.meta.dir, '../index.ts');
}

export async function executeSetupCommand(options: SetupCommandCliOptions): Promise<void> {
  const cliEntryPath = detectCliEntryPath();
  const result = await runOneCommandSetup({
    homeDir: options.home,
    only: options.only,
    dryRun: options.dryRun,
    onViolation: options.onViolation,
    bunBin: process.execPath,
    cliEntryPath,
  });

  console.log(
    result.dryRun
      ? 'toolward setup (dry-run preview — no files modified)'
      : 'toolward setup complete!',
  );
  console.log('==========================================================');
  console.log(`Config: ${result.configPath} (${result.importedServers.length} MCP server(s))`);
  console.log(`DB:     ${result.dbPath}`);
  console.log('');
  for (const action of result.actions) {
    const icon =
      action.status === 'installed' ? '✓' : action.status === 'would_install' ? '→' : '·';
    console.log(`  ${icon} [${action.harness}] ${action.detail}`);
  }
  console.log('');
  console.log('Next steps:');
  console.log('  • Start a new Antigravity / Claude Code chat to activate protection.');
  console.log('  • Check status anytime:   toolward status');
  console.log('  • Open live Dashboard:    toolward ui');
  console.log('  • Undo everything:        toolward undo');
}

export async function executeStatusCommand(options: {
  home?: string;
  json?: boolean;
}): Promise<void> {
  const report = await getToolwardStatus({ homeDir: options.home });
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log('toolward status');
  console.log('==========================================================');
  console.log(
    `Config: ${report.configured ? report.configPath : 'not set up yet (run `toolward setup`)'}`,
  );
  console.log(
    `Protected: ${report.configuredServerCount} MCP server(s) · ${report.pluginCount} harness plugin(s) discovered`,
  );
  console.log('');
  console.log('Harnesses:');
  for (const h of report.harnesses) {
    const badge = h.active ? 'ACTIVE' : h.detected ? 'detected (inactive)' : 'not found';
    console.log(`  • ${h.harness.padEnd(12)} ${badge} — ${h.detail}`);
  }
  console.log('');
  console.log(
    `Telemetry: ${report.telemetry.tracesCount} trace(s) · ${report.telemetry.recentEventsCount} event(s) · ${report.telemetry.blockedCount} blocked · ${report.telemetry.tokensSaved.toLocaleString('en-US')} tokens saved`,
  );
}

export async function executeUndoCommand(options: { home?: string }): Promise<void> {
  const result = await runOneCommandUndo({ homeDir: options.home });
  console.log('toolward undo complete');
  console.log('==========================================================');
  if (
    result.removedPaths.length === 0 &&
    result.restoredConfigs.length === 0 &&
    !result.cleanedClaudeHook
  ) {
    console.log('Nothing to undo — toolward is not currently installed.');
    return;
  }
  for (const removed of result.removedPaths) {
    console.log(`  • Removed: ${removed}`);
  }
  if (result.cleanedClaudeHook) {
    console.log('  • Removed toolward PreToolUse hook from ~/.claude/settings.json');
  }
  for (const item of result.restoredConfigs) {
    console.log(`  • Restored: ${item.originalPath}`);
  }
}
