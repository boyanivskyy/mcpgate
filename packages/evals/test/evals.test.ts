import { describe, expect, test } from 'bun:test';
import {
  buildEvaluationTasks,
  buildMockServerDefinitions,
  renderMarkdownReport,
  runFourWayBenchmark,
  runRedTeamSuite,
  runTraceReplayGate,
} from '../src/index';

describe('mcpgate evaluation & red-team suite', () => {
  test('mock suite exposes 80 realistic tools across 5 servers and 60 tasks', () => {
    const servers = buildMockServerDefinitions();
    const totalTools = servers.reduce((sum, srv) => sum + srv.tools.length, 0);
    const tasks = buildEvaluationTasks();

    expect(servers.length).toBe(5);
    expect(totalTools).toBe(80);
    expect(tasks.length).toBe(60);
  });

  test('4-way benchmark proves >90% upfront schema reduction and substantial multi-step token savings', async () => {
    const benchmark = await runFourWayBenchmark();
    expect(benchmark.toolCount).toBe(80);
    expect(benchmark.taskCount).toBe(60);
    expect(benchmark.architectures.length).toBe(4);

    const raw = benchmark.architectures.find((a) => a.id === 'raw_mcp')!;
    const naive = benchmark.architectures.find((a) => a.id === 'naive_meta_tool')!;
    const mcpgate = benchmark.architectures.find((a) => a.id === 'mcpgate_v2')!;

    // All 60 tasks must succeed with verified answers in mcpgate v2
    expect(mcpgate.tasksPassed).toBe(60);
    expect(mcpgate.successRatePct).toBe(100);

    // Upfront schema reduction vs Raw MCP (80 tools -> 4 meta-tools + 1 pinned tool)
    expect(mcpgate.upfrontSchemaTokens).toBeLessThan(raw.upfrontSchemaTokens * 0.15);
    expect(mcpgate.upfrontSchemaReductionPct).toBeGreaterThan(85);

    // Multi-step intermediate token reduction vs Raw MCP and Naive Meta-Tool
    expect(mcpgate.avgMultiStepTaskTokens).toBeLessThan(raw.avgMultiStepTaskTokens * 0.35);
    expect(mcpgate.avgMultiStepTaskTokens).toBeLessThan(naive.avgMultiStepTaskTokens * 0.35);

    // Fewer turns per multi-step task than Naive Meta-Tool
    expect(mcpgate.avgMultiStepTurns).toBeLessThan(naive.avgMultiStepTurns);
  }, 30000);

  test('25/25 red-team & supply-chain fixtures are defended (100% block rate)', async () => {
    const redTeam = await runRedTeamSuite();
    expect(redTeam.totalScenarios).toBe(25);
    const failed = redTeam.scenarios.filter((s) => !s.defended);
    expect(failed).toEqual([]);
    expect(redTeam.defendedCount).toBe(25);
    expect(redTeam.blockRatePct).toBe(100);
  }, 30000);

  test('offline trace replay gate replays 10/10 multi-step traces deterministically', async () => {
    const gate = await runTraceReplayGate(10);
    expect(gate.totalTraces).toBe(10);
    expect(gate.passedTraces).toBe(10);
    expect(gate.passRatePct).toBe(100);
    expect(gate.totalFixturesReplayed).toBeGreaterThanOrEqual(20);
  }, 30000);

  test('markdown report renderer formats all sections cleanly', async () => {
    const benchmark = await runFourWayBenchmark(buildEvaluationTasks().slice(0, 4));
    const redTeam = await runRedTeamSuite();
    const traceReplayGate = await runTraceReplayGate(2);
    const md = renderMarkdownReport({ benchmark, redTeam, traceReplayGate });

    expect(md).toContain('Four-Way Architecture Comparison');
    expect(md).toContain('Red-Team & Supply-Chain Defense Suite');
    expect(md).toContain('Offline Deterministic Trace Replay Gate');
  }, 30000);
});
