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
import { executeStartCommand, type StartCommandCliOptions } from './commands/start';

const program = new Command();

program
  .name('mcpgate')
  .description('Wasm Code-Mode & Runtime Toxic-Flow MCP Gateway')
  .version('0.1.0');

program
  .command('doctor')
  .description(
    'Read-only audit of local Claude Code / Cursor / Desktop MCP configs for token waste, poisoning, and Lethal Trifecta paths',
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
  .description('Start the mcpgate MCP gateway server over stdio')
  .option('-c, --config <path>', 'Path to mcpgate.config.json or standard .mcp.json')
  .option('--db <path>', 'SQLite database path (use :memory: for ephemeral session)')
  .option('--lockfile <path>', 'Optional mcpgate.lock.json path')
  .action(async (options: StartCommandCliOptions) => {
    await executeStartCommand(options);
  });

const lockCmd = program
  .command('lock')
  .description('Manage SHA-256 tool schema lockfile for rug-pull protection');

lockCmd
  .command('approve')
  .description('Snapshot or approve current downstream tool schemas into mcpgate.lock.json')
  .option('-c, --config <path>', 'Path to mcpgate.config.json or .mcp.json')
  .option('-l, --lockfile <path>', 'Lockfile path', 'mcpgate.lock.json')
  .option('--tool <fullNames...>', 'Approve only specific server.tool entries')
  .option('-t, --timeout <ms>', 'Server connect timeout in ms', '5000')
  .action(async (options: LockCommandCliOptions) => {
    await executeLockApprove(options);
  });

lockCmd
  .command('verify')
  .description(
    'Verify live downstream tool schemas against mcpgate.lock.json (exits 1 on mutation)',
  )
  .option('-c, --config <path>', 'Path to mcpgate.config.json or .mcp.json')
  .option('-l, --lockfile <path>', 'Lockfile path', 'mcpgate.lock.json')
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
  .description('Show schema/description diffs against mcpgate.lock.json')
  .option('-c, --config <path>', 'Path to mcpgate.config.json or .mcp.json')
  .option('-l, --lockfile <path>', 'Lockfile path', 'mcpgate.lock.json')
  .option('-t, --timeout <ms>', 'Server connect timeout in ms', '5000')
  .action(async (options: LockCommandCliOptions) => {
    await executeLockVerify(options);
  });

program
  .command('install')
  .description(
    'Back up an MCP client config, migrate servers into mcpgate.config.json, and rewire the client to mcpgate',
  )
  .option('-t, --target <path>', 'Target MCP client config file', '.mcp.json')
  .option('-c, --config <path>', 'Destination mcpgate.config.json path', 'mcpgate.config.json')
  .option('--backup-dir <dir>', 'Directory for reversible config backups', '.mcpgate/backup')
  .option('--command <bin>', 'Gateway launcher command (default: bunx)')
  .option('--dry-run', 'Preview migration without modifying any files')
  .action(async (options: InstallCommandCliOptions) => {
    await executeInstallCommand(options);
  });

program
  .command('restore')
  .description('Restore original MCP client config(s) from mcpgate backup')
  .option('-t, --target <path>', 'Restore a specific target config path')
  .option('--backup-dir <dir>', 'Directory containing mcpgate config backups', '.mcpgate/backup')
  .action(async (options: RestoreCommandCliOptions) => {
    await executeRestoreCommand(options);
  });

program
  .command('replay [traceId]')
  .description(
    'Deterministically replay a recorded session trace offline against captured fixtures',
  )
  .option('--db <path>', 'SQLite database path', '.mcpgate/mcpgate.db')
  .option('-c, --config <path>', 'Optional mcpgate.config.json for policy rules')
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
  .option('--db <path>', 'SQLite database path for cross-call session taint', '.mcpgate/mcpgate.db')
  .option('--on-violation <action>', 'Action on Lethal Trifecta (ask | deny)', 'ask')
  .option('--taint-ttl <seconds>', 'Sliding taint TTL in seconds', '900')
  .action(async (options: HookEvaluateCliOptions) => {
    await executeHookEvaluateCommand(options);
  });

const pluginCmd = program
  .command('plugin')
  .description('Export native mcpgate plugin bundles for Antigravity, Claude Code, and Codex CLI');

pluginCmd
  .command('export')
  .description('Generate a ready-to-enable plugin bundle (MCP config + PreToolUse firewall hook)')
  .requiredOption('--harness <name>', 'Target harness (antigravity | claude | codex)')
  .requiredOption('-o, --out <dir>', 'Destination directory for exported plugin bundle')
  .option('-c, --config <path>', 'Path to mcpgate.config.json', 'mcpgate.config.json')
  .option('--db <path>', 'SQLite database path for hook taint persistence')
  .option('--command <bin>', 'Gateway launcher command (default: bunx or bun with --local-cli)')
  .option('--local-cli', 'Point exported plugin directly at this local mcpgate repo CLI')
  .option('--on-violation <action>', 'Hook action on Lethal Trifecta (ask | deny)', 'ask')
  .option('--no-hooks', 'Skip generating PreToolUse runtime firewall hooks')
  .action(async (options: PluginExportCliOptions) => {
    await executePluginExportCommand(options);
  });

if (import.meta.main) {
  await program.parseAsync(process.argv);
}

export { program };
