import { runDoctorAudit, type DoctorAuditOptions, type DoctorReport } from '@toolward/core';

function formatUsd(amount: number): string {
  if (amount < 0.01 && amount > 0) {
    return `$${amount.toFixed(4)}`;
  }
  return `$${amount.toFixed(2)}`;
}

function formatNumber(n: number): string {
  return n.toLocaleString('en-US');
}

/**
 * Formats a DoctorReport into a concise, readable terminal audit report.
 */
export function formatDoctorReport(report: DoctorReport): string {
  const lines: string[] = [];

  lines.push('mcpgate doctor — Read-Only MCP Context & Security X-Ray');
  lines.push('==========================================================');

  if (
    report.configFilesScanned.length === 0 &&
    report.plugins.length === 0 &&
    report.ruleFiles.length === 0
  ) {
    if (report.emptyOrMissingConfigs.length > 0) {
      lines.push(
        `Specified config file(s) are empty, missing, or define 0 MCP servers: ${report.emptyOrMissingConfigs.join(', ')}`,
      );
      return lines.join('\n');
    }
    lines.push(
      'No local MCP client configs or harness plugins found (.mcp.json, ~/.claude.json, ~/.cursor/mcp.json, ~/.gemini/config/mcp_config.json, ~/.codex/config.toml, Claude Desktop).',
    );
    return lines.join('\n');
  }

  if (report.emptyOrMissingConfigs.length > 0) {
    lines.push('');
    lines.push(
      `Note: empty or 0-server config(s) skipped: ${report.emptyOrMissingConfigs.join(', ')}`,
    );
  }

  lines.push('');
  lines.push('1. Discovered MCP Configs (read-only)');
  if (report.configFilesScanned.length === 0) {
    lines.push('   • No MCP servers configured yet');
  } else {
    for (const cfg of report.configFilesScanned) {
      lines.push(`   • ${cfg.client}: ${cfg.path} (${cfg.serverCount} server(s))`);
    }
  }

  if (report.plugins.length > 0 || report.ruleFiles.length > 0) {
    lines.push('');
    lines.push('1b. Installed Harness Plugins & Always-On Context');
    for (const plugin of report.plugins) {
      const state = plugin.enabled ? 'enabled' : 'disabled';
      const caps = plugin.capabilities.length > 0 ? ` [${plugin.capabilities.join(', ')}]` : '';
      lines.push(
        `   • [${plugin.harness}] ${plugin.name} (${state}) -> ${plugin.mcpServerCount} MCP(s), ${plugin.skillCount} skill(s), ${plugin.hookCount} hook(s), ${formatNumber(plugin.ruleTokens + plugin.skillHeaderTokens)} ctx tokens${caps}`,
      );
    }
    if (report.ruleFiles.length > 0) {
      lines.push(
        `   • Always-on rule files: ${report.ruleFiles.length} file(s), ${formatNumber(report.alwaysOnRuleTokens)} total always-on tokens (rules + plugin skill headers)`,
      );
    }
  }

  lines.push('');
  lines.push('2. Configured MCP Servers');
  for (const srv of report.servers) {
    const statusLabel =
      srv.status === 'connected'
        ? `OK (${srv.toolCount} tools, ${formatNumber(srv.schemaTokens)} tokens)`
        : srv.status === 'skipped'
          ? 'SKIPPED (offline/disabled)'
          : `ERROR (${srv.error ?? 'failed to introspect'})`;
    lines.push(`   • ${srv.server} [${srv.transport}] (${srv.sourceClient}) -> ${statusLabel}`);
  }

  lines.push('');
  lines.push('3. Context Window & $/Turn Tax');
  if (report.totalTools > 0) {
    lines.push(
      `   • Baseline upfront schemas: ${formatNumber(report.baselineSchemaTokens)} tokens across ${report.totalTools} tools`,
    );
    lines.push(
      `   • With mcpgate (.d.ts):     ${formatNumber(report.mcpgateUpfrontTokens)} tokens (-${report.savingsPercent}%, saves ${formatNumber(report.tokensSavedPerTurn)} tokens/turn)`,
    );
    lines.push(
      `   • Cost per turn ($${report.inputRatePerMillionUsd}/1M): ${formatUsd(report.baselineCostPerTurnUsd)}/turn -> ${formatUsd(report.mcpgateCostPerTurnUsd)}/turn (saves ${formatUsd(report.savedPerTurnUsd)}/turn, ${formatUsd(report.savedPer100TurnsUsd)} / 100 turns)`,
    );
  } else {
    lines.push(
      '   • No live tool schemas retrieved (servers were offline, disabled, or failed to start).',
    );
  }

  lines.push('');
  lines.push('4. Security, Poisoning & Lethal Trifecta Analysis');

  if (report.poisoningFindings.length === 0) {
    lines.push('   • Tool Poisoning Scan: 0 findings');
  } else {
    lines.push(`   • Tool Poisoning Scan: ${report.poisoningFindings.length} finding(s)`);
    for (const finding of report.poisoningFindings) {
      lines.push(
        `     [${finding.severity.toUpperCase()}] ${finding.server}.${finding.tool} (${finding.rule}): ${finding.message}`,
      );
    }
  }

  if (report.secretFindings.length === 0) {
    lines.push('   • Config Secret Hygiene: 0 plaintext secrets detected');
  } else {
    lines.push(
      `   • Config Secret Hygiene: ${report.secretFindings.length} plaintext credential(s) found`,
    );
    for (const sec of report.secretFindings) {
      lines.push(
        `     [HIGH] ${sec.server} (${sec.location}): ${sec.kind} (${sec.preview}) — replace with \${env.*} or vault`,
      );
    }
  }

  if (report.lethalTrifecta.detected) {
    lines.push(
      '   • Lethal Trifecta Risk: DETECTED (untrustedInput × sensitiveRead -> externalSink)',
    );
    lines.push(
      `     Untrusted inputs: ${report.lethalTrifecta.untrustedInputSources.slice(0, 4).join(', ')}`,
    );
    lines.push(
      `     Sensitive reads:  ${report.lethalTrifecta.sensitiveReadSources.slice(0, 4).join(', ')}`,
    );
    lines.push(
      `     External sinks:   ${report.lethalTrifecta.externalSinkTargets.slice(0, 4).join(', ')}`,
    );
    for (const path of report.lethalTrifecta.samplePaths) {
      lines.push(`     Path: ${path}`);
    }
  } else {
    lines.push('   • Lethal Trifecta Risk: Not detected across current tools');
  }

  return lines.join('\n');
}

export interface DoctorCommandCliOptions {
  config?: string[];
  cwd?: string;
  home?: string;
  timeout?: string;
  rate?: string;
  offline?: boolean;
  json?: boolean;
}

/**
 * Executes the `mcpgate doctor` CLI command without modifying any user config files.
 */
export async function executeDoctorCommand(
  cliOptions: DoctorCommandCliOptions,
  extraOptions: Pick<DoctorAuditOptions, 'platform' | 'transportFactory'> = {},
): Promise<DoctorReport> {
  const timeoutMs = cliOptions.timeout !== undefined ? Number(cliOptions.timeout) : undefined;
  const rate = cliOptions.rate !== undefined ? Number(cliOptions.rate) : undefined;

  if (timeoutMs !== undefined && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) {
    throw new Error('--timeout must be a positive number of milliseconds');
  }
  if (rate !== undefined && (!Number.isFinite(rate) || rate < 0)) {
    throw new Error('--rate must be a non-negative USD per 1M input tokens value');
  }

  const report = await runDoctorAudit({
    configPaths: cliOptions.config,
    cwd: cliOptions.cwd,
    homeDir: cliOptions.home,
    timeoutMs,
    inputRatePerMillionUsd: rate,
    offline: cliOptions.offline,
    ...extraOptions,
  });

  if (cliOptions.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatDoctorReport(report));
  }

  return report;
}
