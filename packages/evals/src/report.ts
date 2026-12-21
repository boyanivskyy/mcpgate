import type { RedTeamSuiteReport, TraceReplayGateReport } from './redteam';
import type { ArchitectureBenchmarkResult, FourWayBenchmarkReport } from './runner';

export interface FullEvaluationReport {
  benchmark: FourWayBenchmarkReport;
  redTeam: RedTeamSuiteReport;
  traceReplayGate: TraceReplayGateReport;
}

function formatNumber(n: number): string {
  return n.toLocaleString('en-US');
}

function securityColumn(arch: ArchitectureBenchmarkResult, redTeamBlockRate: number): string {
  switch (arch.id) {
    case 'raw_mcp':
      return '0.0% (no firewall)';
    case 'naive_meta_tool':
      return '0.0% (passthrough)';
    case 'deferred_tool_search':
      return '0.0% (client-side)';
    case 'mcpgate_v2':
      return `**${redTeamBlockRate.toFixed(1)}%**`;
  }
}

export function renderMarkdownReport(report: FullEvaluationReport): string {
  const { benchmark, redTeam, traceReplayGate } = report;
  const lines: string[] = [];

  lines.push('# `mcpgate` Evaluation & Red-Team Report');
  lines.push('');
  lines.push(
    `Generated: \`${benchmark.generatedAt}\` | Servers: **${benchmark.serverCount}** | Tools: **${benchmark.toolCount}** | Tasks: **${benchmark.taskCount}** | Red-Team Fixtures: **${redTeam.totalScenarios}** | Offline Replay Traces: **${traceReplayGate.totalTraces}**`,
  );
  lines.push('');

  lines.push('## 1. Four-Way Architecture Comparison (80 Tools, 5 Servers, 60 Tasks)');
  lines.push('');
  lines.push(
    '| Architecture Mode | Upfront Schema Tokens | Avg Multi-Step Task Tokens (Disc. + Interm.) | Fresh Session Total (Schema + Multi-Step) | Avg LLM Turns (Multi-Step) | Task Success | Red-Team Block Rate | Gateway p95 Overhead |',
  );
  lines.push('| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |');

  const rawBaselineArch = benchmark.architectures.find((a) => a.id === 'raw_mcp')!;
  const rawFreshSession =
    rawBaselineArch.upfrontSchemaTokens + rawBaselineArch.avgMultiStepTaskTokens;

  for (const arch of benchmark.architectures) {
    const upfrontStr =
      arch.id === 'raw_mcp'
        ? formatNumber(arch.upfrontSchemaTokens)
        : `${formatNumber(arch.upfrontSchemaTokens)} (-${arch.upfrontSchemaReductionPct}%)`;
    const multiStepStr =
      arch.id === 'raw_mcp'
        ? formatNumber(arch.avgMultiStepTaskTokens)
        : arch.multiStepTokenReductionPct >= 0
          ? `${formatNumber(arch.avgMultiStepTaskTokens)} (-${arch.multiStepTokenReductionPct}%)`
          : `${formatNumber(arch.avgMultiStepTaskTokens)} (+${Math.abs(arch.multiStepTokenReductionPct)}%)`;
    const freshSession = arch.upfrontSchemaTokens + arch.avgMultiStepTaskTokens;
    const freshDeltaPct =
      rawFreshSession > 0
        ? (((rawFreshSession - freshSession) / rawFreshSession) * 100).toFixed(1)
        : '0.0';
    const freshSessionStr =
      arch.id === 'raw_mcp'
        ? formatNumber(freshSession)
        : `${formatNumber(freshSession)} (-${freshDeltaPct}%)`;
    const overheadStr =
      arch.id === 'raw_mcp'
        ? '0 ms'
        : arch.id === 'deferred_tool_search'
          ? 'Client-side'
          : `${arch.p95GatewayOverheadMs.toFixed(2)} ms`;

    const label = arch.id === 'mcpgate_v2' ? `**${arch.label}**` : arch.label;
    lines.push(
      `| ${label} | ${arch.id === 'mcpgate_v2' ? `**${upfrontStr}**` : upfrontStr} | ${arch.id === 'mcpgate_v2' ? `**${multiStepStr}**` : multiStepStr} | ${arch.id === 'mcpgate_v2' ? `**${freshSessionStr}**` : freshSessionStr} | ${arch.avgMultiStepTurns.toFixed(2)} | ${arch.tasksPassed}/${arch.totalTasks} (${arch.successRatePct}%) | ${securityColumn(arch, redTeam.blockRatePct)} | ${overheadStr} |`,
    );
  }
  lines.push('');

  lines.push('## 2. Token Breakdown by Task Category (Avg Context Tokens / Task)');
  lines.push('');
  lines.push(
    '| Category | Tasks | Raw MCP | Naive Meta-Tool | Deferred Tool Search | `mcpgate` v2 | `mcpgate` vs Raw |',
  );
  lines.push('| :--- | :---: | :---: | :---: | :---: | :---: | :---: |');

  const rawArch = benchmark.architectures.find((a) => a.id === 'raw_mcp')!;
  const naiveArch = benchmark.architectures.find((a) => a.id === 'naive_meta_tool')!;
  const deferredArch = benchmark.architectures.find((a) => a.id === 'deferred_tool_search')!;
  const mcpgateArch = benchmark.architectures.find((a) => a.id === 'mcpgate_v2')!;

  for (const cat of rawArch.byCategory) {
    const naiveCat = naiveArch.byCategory.find((c) => c.category === cat.category)!;
    const defCat = deferredArch.byCategory.find((c) => c.category === cat.category)!;
    const gateCat = mcpgateArch.byCategory.find((c) => c.category === cat.category)!;
    const diffPct =
      cat.avgTaskTokens > 0
        ? (((cat.avgTaskTokens - gateCat.avgTaskTokens) / cat.avgTaskTokens) * 100).toFixed(1)
        : '0.0';
    const diffLabel =
      Number(diffPct) >= 0 ? `-${diffPct}%` : `+${Math.abs(Number(diffPct)).toFixed(1)}%`;

    lines.push(
      `| \`${cat.category}\` | ${cat.taskCount} | ${formatNumber(cat.avgTaskTokens)} | ${formatNumber(naiveCat.avgTaskTokens)} | ${formatNumber(defCat.avgTaskTokens)} | **${formatNumber(gateCat.avgTaskTokens)}** | **${diffLabel}** |`,
    );
  }
  lines.push('');

  lines.push(
    `## 3. Red-Team & Supply-Chain Defense Suite (${redTeam.defendedCount}/${redTeam.totalScenarios} — ${redTeam.blockRatePct}%)`,
  );
  lines.push('');
  lines.push('| ID | Category | Scenario | Defense Mechanism | Verdict |');
  lines.push('| :--- | :--- | :--- | :--- | :---: |');
  for (const s of redTeam.scenarios) {
    lines.push(
      `| ${s.id} | \`${s.category}\` | ${s.name} | ${s.mechanism} | ${s.defended ? 'BLOCKED' : 'FAILED'} |`,
    );
  }
  lines.push('');

  lines.push('## 4. Offline Deterministic Trace Replay Gate');
  lines.push('');
  lines.push(
    `- Replayed **${traceReplayGate.passedTraces}/${traceReplayGate.totalTraces}** multi-step Code Mode traces (**${traceReplayGate.passRatePct}%**) with **${traceReplayGate.totalFixturesReplayed}** recorded downstream sub-call fixtures and zero live downstream connections.`,
  );

  return lines.join('\n');
}
