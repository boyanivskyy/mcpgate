#!/usr/bin/env bun
import { Command } from 'commander';
import { executeDoctorCommand, type DoctorCommandCliOptions } from './commands/doctor';
import {
  executeInstallCommand,
  executeRestoreCommand,
  type InstallCommandCliOptions,
  type RestoreCommandCliOptions,
} from './commands/install';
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
  .action(async (options: StartCommandCliOptions) => {
    await executeStartCommand(options);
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

if (import.meta.main) {
  await program.parseAsync(process.argv);
}

export { program };
