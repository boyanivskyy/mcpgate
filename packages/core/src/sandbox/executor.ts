import type { SandboxExecutionResult } from '../types';

export interface SandboxExecuteRequest {
  code: string;
  timeoutMs?: number;
  sessionId?: string;
  invokeTool: (server: string, tool: string, args: Record<string, unknown>) => Promise<unknown>;
}

/**
 * Isolated code-execution contract for Code Mode (`run_code`).
 * Week 2 implements WasmCodeSandbox using QuickJS-NG WebAssembly.
 */
export interface SandboxExecutor {
  execute(request: SandboxExecuteRequest): Promise<SandboxExecutionResult>;
}
