#!/usr/bin/env bun
import { Command } from 'commander';

const program = new Command();

program
  .name('mcpgate')
  .description('Wasm Code-Mode & Runtime Toxic-Flow MCP Gateway')
  .version('0.1.0');

program
  .command('doctor')
  .description('Read-only audit of local MCP client configurations')
  .action(() => {
    console.log('mcpgate doctor: pending implementation');
  });

if (import.meta.main) {
  await program.parseAsync(process.argv);
}

export { program };
