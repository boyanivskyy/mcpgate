#!/usr/bin/env bun
import { Command } from 'commander';
import { executeDoctorCommand, type DoctorCommandCliOptions } from './commands/doctor';
import { executeHookEvaluateCommand, type HookEvaluateCliOptions } from './commands/hook';
import {
  executeInstallCommand,
  executeRestoreCommand,
  type InstallCommandCliOptions,
  type RestoreCommandCliOptions,
} from './commands/install';
import { executeLockApprove, executeLockVerify, type LockCommandCliOptions } from './commands/lock';
import { executePluginExportCommand, type PluginExportCliOptions } from './commands/plugin';
import { executeReplayCommand, type ReplayCommandCliOptions } from './commands/replay';
import {
  executeSetupCommand,
  executeStatusCommand,
  executeUndoCommand,
  type SetupCommandCliOptions,
} from './commands/setup';
import { executeStartCommand, type StartCommandCliOptions } from './commands/start';
import { executeUiCommand, type UiCommandCliOptions } from './commands/ui';

const program = new Command();

program
  .name('toolward')
  .description(
    'Cut AI agent MCP token costs by 91.9% and block prompt-injection data exfiltration with a zero-Docker Wasm sandbox & runtime firewall.',
  )
  .version('1.0.0');

program
  .command('setup')
  .description(
    '1-command zero-flag setup: auto-detects Antigravity, Claude Code, Cursor & Codex and installs toolward safely',
  )
  .option(
    '--only <harnesses...>',
    'Limit setup to specific harness(es): antigravity claude cursor codex',
  )
  .option('--on-violation <action>', 'Action on Lethal Trifecta (ask | deny)', 'ask')
  .option('--home <dir>', 'Override home directory')
  .option('--dry-run', 'Preview setup actions without modifying any files')
  .action(async (options: SetupCommandCliOptions) => {
    await executeSetupCommand(options);
  });

program
  .command('status')
  .description('Show active harnesses, protected MCP servers/plugins, and SQLite telemetry')
  .option('--home <dir>', 'Override home directory')
  .option('--json', 'Output machine-readable JSON status')
  .action(async (options: { home?: string; json?: boolean }) => {
    await executeStatusCommand(options);
  });

program
  .command('ui')
  .description(
    'Start the HTTP MCP gateway + live FinOps/HITL Dashboard and open it in your browser',
  )
  .option('-p, --port <port>', 'HTTP port (default: 4310)')
  .option('-c, --config <path>', 'Path to toolward.config.json')
  .option('--db <path>', 'SQLite database path')
  .option('--no-open', 'Do not auto-open browser')
  .action(async (options: UiCommandCliOptions) => {
    await executeUiCommand(options);
  });

program
  .command('undo')
  .description('Cleanly remove toolward plugins/hooks and restore all backed-up configs')
  .option('--home <dir>', 'Override home directory')
  .action(async (options: { home?: string }) => {
    await executeUndoCommand(options);
  });

program
  .command('doctor')
  .description(
    'Read-only audit of Antigravity, Claude Code, Cursor, Codex & Desktop MCPs/plugins for token waste, poisoning, and Lethal Trifecta paths',
  )
  .option(
    '-c, --config <paths...>',
    'Explicit MCP config file(s) to audit instead of auto-discovering',
  )
  .option('--cwd <dir>', 'Working directory for project-local MCP config lookup')
  .option('--home <dir>', 'Home directory for user-level MCP config lookup')
  .option('-t, --timeout <ms>', 'Per-server connection timeout in milliseconds', '5000')
  .option('-r, --rate <usd>', 'Input token price in USD per 1M tokens for $/turn calculation', '3')
  .option('--offline', 'Audit config files without spawning or connecting to MCP servers')
  .option('--json', 'Output machine-readable JSON audit report')
  .action(async (options: DoctorCommandCliOptions) => {
    await executeDoctorCommand(options);
  });

program
  .command('start')
  .description('Start the toolward MCP gateway server over stdio')
  .option('-c, --config <path>', 'Path to toolward.config.json, mcpgate.config.json, or .mcp.json')
  .option('--db <path>', 'SQLite database path (use :memory: for ephemeral session)')
  .option('--lockfile <path>', 'Optional toolward.lock.json path')
  .action(async (options: StartCommandCliOptions) => {
    await executeStartCommand(options);
  });

const lockCmd = program
  .command('lock')
  .description('Manage SHA-256 tool schema lockfile for rug-pull protection');

lockCmd
  .command('approve')
  .description('Snapshot or approve current downstream tool schemas into toolward.lock.json')
  .option('-c, --config <path>', 'Path to toolward.config.json or .mcp.json')
  .option('-l, --lockfile <path>', 'Lockfile path', 'toolward.lock.json')
  .option('--tool <fullNames...>', 'Approve only specific server.tool entries')
  .option('-t, --timeout <ms>', 'Server connect timeout in ms', '5000')
  .action(async (options: LockCommandCliOptions) => {
    await executeLockApprove(options);
  });

lockCmd
  .command('verify')
  .description(
    'Verify live downstream tool schemas against toolward.lock.json (exits 1 on mutation)',
  )
  .option('-c, --config <path>', 'Path to toolward.config.json or .mcp.json')
  .option('-l, --lockfile <path>', 'Lockfile path', 'toolward.lock.json')
  .option('-t, --timeout <ms>', 'Server connect timeout in ms', '5000')
  .option('--json', 'Output JSON verification report')
  .action(async (options: LockCommandCliOptions) => {
    const ok = await executeLockVerify(options);
    if (!ok) {
      process.exitCode = 1;
    }
  });

lockCmd
  .command('diff')
  .description('Show schema/description diffs against toolward.lock.json')
  .option('-c, --config <path>', 'Path to toolward.config.json or .mcp.json')
  .option('-l, --lockfile <path>', 'Lockfile path', 'toolward.lock.json')
  .option('-t, --timeout <ms>', 'Server connect timeout in ms', '5000')
  .action(async (options: LockCommandCliOptions) => {
    await executeLockVerify(options);
  });

program
  .command('install')
  .description(
    'Back up an MCP client config, migrate servers into toolward.config.json, and rewire the client to toolward',
  )
  .option('-t, --target <path>', 'Target MCP client config file', '.mcp.json')
  .option('-c, --config <path>', 'Destination toolward.config.json path', 'toolward.config.json')
  .option('--backup-dir <dir>', 'Directory for reversible config backups', '.toolward/backup')
  .option('--command <bin>', 'Gateway launcher command (default: bunx)')
  .option('--dry-run', 'Preview migration without modifying any files')
  .action(async (options: InstallCommandCliOptions) => {
    await executeInstallCommand(options);
  });

program
  .command('restore')
  .description('Restore original MCP client config(s) from backup')
  .option('-t, --target <path>', 'Restore a specific target config path')
  .option('--backup-dir <dir>', 'Directory containing config backups', '.toolward/backup')
  .action(async (options: RestoreCommandCliOptions) => {
    await executeRestoreCommand(options);
  });

program
  .command('replay [traceId]')
  .description(
    'Deterministically replay a recorded session trace offline against captured fixtures',
  )
  .option('--db <path>', 'SQLite database path', '.toolward/toolward.db')
  .option('-c, --config <path>', 'Optional toolward.config.json for policy rules')
  .option('--list', 'List recorded traces')
  .option('--json', 'Output JSON replay report')
  .action(async (traceId: string | undefined, options: ReplayCommandCliOptions) => {
    const ok = await executeReplayCommand(traceId, options);
    if (!ok) {
      process.exitCode = 1;
    }
  });

const hookCmd = program
  .command('hook')
  .description('Runtime PreToolUse/PostToolUse firewall for Antigravity and Claude Code plugins');

hookCmd
  .command('evaluate')
  .description('Read harness hook JSON on stdin and emit allow/deny/ask decision JSON on stdout')
  .option('--harness <name>', 'Harness format (antigravity | claude); auto-detected by default')
  .option(
    '--db <path>',
    'SQLite database path for cross-call session taint',
    '.toolward/toolward.db',
  )
  .option('--on-violation <action>', 'Action on Lethal Trifecta (ask | deny)', 'ask')
  .option('--taint-ttl <seconds>', 'Sliding taint TTL in seconds', '900')
  .action(async (options: HookEvaluateCliOptions) => {
    await executeHookEvaluateCommand(options);
  });

const pluginCmd = program
  .command('plugin')
  .description('Export native toolward plugin bundles for Antigravity, Claude Code, and Codex CLI');

pluginCmd
  .command('export')
  .description('Generate a ready-to-enable plugin bundle (MCP config + PreToolUse firewall hook)')
  .requiredOption('--harness <name>', 'Target harness (antigravity | claude | codex)')
  .requiredOption('-o, --out <dir>', 'Destination directory for exported plugin bundle')
  .option('-c, --config <path>', 'Path to toolward.config.json', 'toolward.config.json')
  .option('--db <path>', 'SQLite database path for hook taint persistence')
  .option('--command <bin>', 'Gateway launcher command (default: bunx or bun with --local-cli)')
  .option('--local-cli', 'Point exported plugin directly at this local repo CLI')
  .option('--on-violation <action>', 'Hook action on Lethal Trifecta (ask | deny)', 'ask')
  .option('--no-hooks', 'Skip generating PreToolUse runtime firewall hooks')
  .action(async (options: PluginExportCliOptions) => {
    await executePluginExportCommand(options);
  });

if (import.meta.main) {
  await program.parseAsync(process.argv);
}

export { program };
