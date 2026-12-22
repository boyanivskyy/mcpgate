import { installMcpgateIntoConfig, restoreMcpgateConfigs } from '@toolward/core';

export interface InstallCommandCliOptions {
  target: string;
  config: string;
  backupDir: string;
  command?: string;
  dryRun?: boolean;
}

export interface RestoreCommandCliOptions {
  target?: string;
  backupDir: string;
}

export async function executeInstallCommand(options: InstallCommandCliOptions): Promise<void> {
  const result = await installMcpgateIntoConfig({
    targetConfigPath: options.target,
    mcpgateConfigPath: options.config,
    backupDir: options.backupDir,
    gatewayCommand: options.command,
    dryRun: options.dryRun,
  });

  if (result.dryRun) {
    console.log(
      `[dry-run] Would migrate ${result.migratedServers.length} server(s) (${result.migratedServers.join(', ')}) from ${result.targetConfigPath} into ${result.mcpgateConfigPath}.`,
    );
    return;
  }

  console.log(
    `Installed mcpgate into ${result.targetConfigPath} (${result.migratedServers.length} server(s) migrated to ${result.mcpgateConfigPath}).`,
  );
  if (result.backupPath) {
    console.log(`Backup saved at: ${result.backupPath}`);
  }
  console.log('To undo, run: mcpgate restore');
}

export async function executeRestoreCommand(options: RestoreCommandCliOptions): Promise<void> {
  const result = await restoreMcpgateConfigs({
    backupDir: options.backupDir,
    targetConfigPath: options.target,
  });

  if (result.restored.length === 0) {
    console.log('No mcpgate config backups found to restore.');
    return;
  }

  for (const item of result.restored) {
    console.log(`Restored ${item.originalPath} from ${item.backupPath}`);
  }
}
