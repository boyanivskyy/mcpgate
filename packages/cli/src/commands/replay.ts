import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SQLiteStorageAdapter,
  loadMcpgateConfig,
  parseMcpgateConfig,
  replayTraceOffline,
} from '@toolward/core';

export interface ReplayCommandCliOptions {
  db: string;
  config?: string;
  list?: boolean;
  json?: boolean;
}

export async function executeReplayCommand(
  traceId: string | undefined,
  options: ReplayCommandCliOptions,
): Promise<boolean> {
  const storage = new SQLiteStorageAdapter({ path: options.db });

  try {
    if (options.list || !traceId) {
      const traces = await storage.listTraces(25);
      if (options.json) {
        console.log(JSON.stringify(traces, null, 2));
        return true;
      }
      if (traces.length === 0) {
        console.log(`No recorded traces found in ${resolve(options.db)}.`);
        return true;
      }
      console.log(`Recorded traces (${traces.length}):`);
      for (const t of traces) {
        console.log(
          `  • ${t.traceId} — ${t.eventCount} event(s), ${t.blockedCount} blocked, ${t.intermediateTokensSaved + t.offloadTokensSaved} tokens saved`,
        );
      }
      return true;
    }

    const trace = await storage.getTrace(traceId);
    if (!trace) {
      throw new Error(`Trace "${traceId}" not found in ${resolve(options.db)}.`);
    }

    const config =
      options.config && existsSync(resolve(options.config))
        ? await loadMcpgateConfig(resolve(options.config))
        : existsSync(resolve('mcpgate.config.json'))
          ? await loadMcpgateConfig(resolve('mcpgate.config.json'))
          : parseMcpgateConfig({ servers: {} });

    const report = await replayTraceOffline(trace, config);

    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(
        `Replay ${report.traceId}: ${report.ok ? 'PASS' : 'REGRESSION'} (${report.matchedSteps}/${report.totalSteps} steps matched)`,
      );
      for (const step of report.steps) {
        console.log(`  [${step.matched ? 'OK' : 'DRIFT'}] ${step.kind}: ${step.detail}`);
      }
    }

    return report.ok;
  } finally {
    await storage.close();
  }
}
