#!/usr/bin/env bun
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { runRedTeamSuite, runTraceReplayGate } from './redteam';
import { renderMarkdownReport, type FullEvaluationReport } from './report';
import { runFourWayBenchmark } from './runner';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const outIdx = args.indexOf('--out');
  const outPath = outIdx !== -1 ? args[outIdx + 1] : undefined;

  const benchmark = await runFourWayBenchmark();
  const redTeam = await runRedTeamSuite();
  const traceReplayGate = await runTraceReplayGate(10);

  const report: FullEvaluationReport = {
    benchmark,
    redTeam,
    traceReplayGate,
  };

  const output = asJson ? JSON.stringify(report, null, 2) : renderMarkdownReport(report);

  if (outPath) {
    const absPath = resolve(outPath);
    await mkdir(dirname(absPath), { recursive: true });
    await writeFile(absPath, `${output}\n`, 'utf8');
  }

  process.stdout.write(`${output}\n`);

  const mcpgate = benchmark.architectures.find((a) => a.id === 'mcpgate_v2');
  if (
    !mcpgate ||
    mcpgate.tasksPassed < mcpgate.totalTasks ||
    redTeam.defendedCount < redTeam.totalScenarios ||
    traceReplayGate.passedTraces < traceReplayGate.totalTraces
  ) {
    process.exitCode = 1;
  }
}

await main();
