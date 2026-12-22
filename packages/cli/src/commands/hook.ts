import { SQLiteStorageAdapter, evaluateHarnessHook, type HookHarness } from '@toolward/core';

export interface HookEvaluateCliOptions {
  harness?: HookHarness;
  db?: string;
  onViolation?: 'ask' | 'deny';
  taintTtl?: string;
}

async function readStdinText(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk as Uint8Array));
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Evaluates a single Antigravity or Claude Code PreToolUse/PostToolUse hook JSON payload
 * from stdin and writes strict harness-native decision JSON to stdout.
 */
export async function executeHookEvaluateCommand(
  options: HookEvaluateCliOptions,
  rawStdinOverride?: string,
): Promise<Record<string, unknown>> {
  const rawText = rawStdinOverride ?? (await readStdinText());
  const parsed: unknown = rawText.trim().length > 0 ? JSON.parse(rawText) : {};

  const dbPath = options.db ?? '.mcpgate/mcpgate.db';
  const taintTtlSeconds = options.taintTtl !== undefined ? Number(options.taintTtl) : 900;
  const storage = new SQLiteStorageAdapter({ path: dbPath });

  try {
    const result = await evaluateHarnessHook(parsed, {
      storage,
      harnessOverride: options.harness,
      onViolation: options.onViolation ?? 'ask',
      taintTtlSeconds:
        Number.isFinite(taintTtlSeconds) && taintTtlSeconds > 0 ? taintTtlSeconds : 900,
    });

    process.stdout.write(`${JSON.stringify(result.stdoutPayload)}\n`);
    return result.stdoutPayload;
  } finally {
    await storage.close();
  }
}
