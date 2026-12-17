#!/usr/bin/env bun
import { Command } from 'commander';
import { executeDoctorCommand, type DoctorCommandCliOptions } from './commands/doctor';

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

if (import.meta.main) {
  await program.parseAsync(process.argv);
}

export { program };
