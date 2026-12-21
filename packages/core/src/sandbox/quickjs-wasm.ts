import variant from '@jitl/quickjs-ng-wasmfile-release-sync';
import {
  newQuickJSWASMModuleFromVariant,
  type QuickJSContext,
  type QuickJSDeferredPromise,
  type QuickJSRuntime,
  type QuickJSWASMModule,
} from 'quickjs-emscripten-core';
import { estimateJsonTokens } from '../index/tokenizer';
import type { SandboxExecutionResult } from '../types';
import type { SandboxExecuteRequest, SandboxExecutor } from './executor';
import { SANDBOX_BOOTSTRAP_JS } from './ipc-bridge';
import { prepareSandboxScript } from './ts-strip';

const MAX_LOG_BYTES = 4096;
const MAX_STACK_BYTES = 512 * 1024;

export interface WasmCodeSandboxOptions {
  memoryLimitMb?: number;
  cpuLimitMs?: number;
  wallTimeoutMs?: number;
  maxSubcalls?: number;
}

let cachedModulePromise: Promise<QuickJSWASMModule> | undefined;

function getQuickJSModule(): Promise<QuickJSWASMModule> {
  if (!cachedModulePromise) {
    cachedModulePromise = newQuickJSWASMModuleFromVariant(variant);
  }
  return cachedModulePromise;
}

type ErrorCode = NonNullable<SandboxExecutionResult['error']>['code'];

function classifyErrorMessage(
  message: string,
  cpuLimitHit: boolean,
): { code: ErrorCode; message: string } {
  if (cpuLimitHit || message.includes('interrupted')) {
    return { code: 'CPU_LIMIT', message: 'Sandbox CPU time limit exceeded' };
  }
  if (/out of memory|memory limit/i.test(message)) {
    return { code: 'HEAP_LIMIT', message: 'Sandbox memory limit exceeded' };
  }
  if (message.startsWith('SUBCALL_LIMIT:')) {
    return { code: 'SUBCALL_LIMIT', message: message.slice('SUBCALL_LIMIT:'.length).trim() };
  }
  if (message.startsWith('POLICY_BLOCK:')) {
    return { code: 'POLICY_BLOCK', message: message.slice('POLICY_BLOCK:'.length).trim() };
  }
  return { code: 'RUNTIME', message };
}

function dumpAndDisposeError(
  ctx: QuickJSContext,
  errHandle: Parameters<QuickJSContext['dump']>[0],
): string {
  try {
    const dumped: unknown = ctx.dump(errHandle);
    if (dumped && typeof dumped === 'object' && 'message' in dumped) {
      return String((dumped as { message: unknown }).message);
    }
    return String(dumped);
  } finally {
    errHandle.dispose();
  }
}

/**
 * QuickJS-NG WebAssembly Code Mode sandbox with strict heap, CPU gas, wall-clock,
 * and sub-call budgets, plus capability-gated `mcp.*` and `handles.read` proxies.
 */
export class WasmCodeSandbox implements SandboxExecutor {
  private readonly memoryLimitMb: number;
  private readonly cpuLimitMs: number;
  private readonly wallTimeoutMs: number;
  private readonly maxSubcalls: number;

  constructor(options: WasmCodeSandboxOptions = {}) {
    this.memoryLimitMb = options.memoryLimitMb ?? 32;
    this.cpuLimitMs = options.cpuLimitMs ?? 1000;
    this.wallTimeoutMs = options.wallTimeoutMs ?? 15000;
    this.maxSubcalls = options.maxSubcalls ?? 25;
  }

  async execute(request: SandboxExecuteRequest): Promise<SandboxExecutionResult> {
    const wallStart = performance.now();
    const effectiveWallTimeoutMs = Math.min(
      request.timeoutMs ?? this.wallTimeoutMs,
      this.wallTimeoutMs,
    );

    const logs: string[] = [];
    let logBytes = 0;
    const subcalls: SandboxExecutionResult['subcalls'] = [];

    let compiledScript: string;
    try {
      compiledScript = prepareSandboxScript(request.code);
    } catch (error) {
      return {
        ok: false,
        logs,
        subcalls,
        cpuMs: 0,
        wallMs: Math.round(performance.now() - wallStart),
        intermediateTokensSaved: 0,
        error: {
          code: 'RUNTIME',
          message: `TypeScript transpile failed: ${error instanceof Error ? error.message : String(error)}`,
        },
      };
    }

    const mod = await getQuickJSModule();
    const runtime: QuickJSRuntime = mod.newRuntime();
    runtime.setMemoryLimit(this.memoryLimitMb * 1024 * 1024);
    runtime.setMaxStackSize(MAX_STACK_BYTES);

    let cpuMsAccumulated = 0;
    let sliceStartMs = 0;
    let inCpuSlice = false;
    let cpuLimitExceeded = false;
    let aborted = false;

    runtime.setInterruptHandler(() => {
      if (aborted) {
        return true;
      }
      if (!inCpuSlice) {
        return false;
      }
      const totalCpu = cpuMsAccumulated + (performance.now() - sliceStartMs);
      if (totalCpu > this.cpuLimitMs) {
        cpuLimitExceeded = true;
        return true;
      }
      return false;
    });

    const context = runtime.newContext();
    const activeDeferreds = new Set<QuickJSDeferredPromise>();

    const runCpuSlice = <T>(fn: () => T): T => {
      sliceStartMs = performance.now();
      inCpuSlice = true;
      try {
        return fn();
      } finally {
        cpuMsAccumulated += performance.now() - sliceStartMs;
        inCpuSlice = false;
      }
    };

    let finishExecution!: (result: {
      ok: boolean;
      value?: unknown;
      error?: { code: ErrorCode; message: string };
    }) => void;

    let finished = false;
    const completionPromise = new Promise<{
      ok: boolean;
      value?: unknown;
      error?: { code: ErrorCode; message: string };
    }>((resolve) => {
      finishExecution = (res) => {
        if (!finished) {
          finished = true;
          resolve(res);
        }
      };
    });

    const pumpJobs = (): void => {
      if (aborted || finished) {
        return;
      }
      const pending = runCpuSlice(() => runtime.executePendingJobs());
      if (pending.error) {
        const msg = dumpAndDisposeError(context, pending.error);
        finishExecution({
          ok: false,
          error: classifyErrorMessage(msg, cpuLimitExceeded),
        });
      }
    };

    const settleDeferred = (
      deferred: QuickJSDeferredPromise,
      outcome: { ok: true; serialized: string } | { ok: false; message: string },
    ): void => {
      if (aborted || finished || !activeDeferreds.has(deferred)) {
        return;
      }
      activeDeferreds.delete(deferred);

      if (outcome.ok) {
        const strHandle = context.newString(outcome.serialized);
        try {
          deferred.resolve(strHandle);
        } finally {
          strHandle.dispose();
        }
      } else {
        const errHandle = context.newError(outcome.message);
        try {
          deferred.reject(errHandle);
        } finally {
          errHandle.dispose();
        }
      }

      pumpJobs();
    };

    let subcallCount = 0;
    const callToolFn = context.newFunction('__mcpgate_call_tool__', (serverH, toolH, argsJsonH) => {
      const server = context.getString(serverH);
      const tool = context.getString(toolH);
      const argsJson = context.getString(argsJsonH);

      const deferred = context.newPromise();
      activeDeferreds.add(deferred);

      subcallCount += 1;
      if (subcallCount > this.maxSubcalls) {
        const msg = `SUBCALL_LIMIT: Exceeded maxSubcalls limit (${this.maxSubcalls})`;
        queueMicrotask(() => {
          settleDeferred(deferred, { ok: false, message: msg });
        });
        return deferred.handle;
      }

      let parsedArgs: Record<string, unknown> = {};
      try {
        const parsed: unknown = JSON.parse(argsJson);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          parsedArgs = parsed as Record<string, unknown>;
        }
      } catch {
        queueMicrotask(() => {
          settleDeferred(deferred, {
            ok: false,
            message: `Invalid JSON arguments for ${server}.${tool}`,
          });
        });
        return deferred.handle;
      }

      const callStart = performance.now();
      void request
        .invokeTool(server, tool, parsedArgs)
        .then((result) => {
          const durationMs = Math.round(performance.now() - callStart);
          const rawTokens = estimateJsonTokens(result);
          subcalls.push({ server, tool, durationMs, rawTokens });
          const serialized = result === undefined ? 'undefined' : JSON.stringify(result);
          settleDeferred(deferred, { ok: true, serialized });
        })
        .catch((error: unknown) => {
          const msg = error instanceof Error ? error.message : String(error);
          settleDeferred(deferred, { ok: false, message: msg });
        });

      return deferred.handle;
    });

    const readHandleFn = context.newFunction('__mcpgate_read_handle__', (handleH, optsJsonH) => {
      const handleId = context.getString(handleH);
      const optsJson = context.getString(optsJsonH);
      const deferred = context.newPromise();
      activeDeferreds.add(deferred);

      if (!request.readHandle) {
        queueMicrotask(() => {
          settleDeferred(deferred, {
            ok: false,
            message: 'handles.read is not configured on this gateway',
          });
        });
        return deferred.handle;
      }

      let parsedOpts: Record<string, unknown> | undefined;
      try {
        const parsed: unknown = JSON.parse(optsJson);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          parsedOpts = parsed as Record<string, unknown>;
        }
      } catch {
        parsedOpts = undefined;
      }

      void request
        .readHandle(handleId, parsedOpts)
        .then((result) => {
          const serialized = result === undefined ? 'undefined' : JSON.stringify(result);
          settleDeferred(deferred, { ok: true, serialized });
        })
        .catch((error: unknown) => {
          const msg = error instanceof Error ? error.message : String(error);
          settleDeferred(deferred, { ok: false, message: msg });
        });

      return deferred.handle;
    });

    const logFn = context.newFunction('__mcpgate_log__', (levelH, msgH) => {
      const level = context.getString(levelH);
      const msg = context.getString(msgH);
      const entry = level === 'log' ? msg : `[${level}] ${msg}`;
      if (logBytes + entry.length <= MAX_LOG_BYTES) {
        logs.push(entry);
        logBytes += entry.length;
      }
    });

    const doneFn = context.newFunction('__mcpgate_done_raw__', (okH, payloadH) => {
      const ok = Boolean(context.dump(okH));
      const payload = context.getString(payloadH);
      if (ok) {
        let value: unknown;
        if (payload !== 'undefined') {
          try {
            value = JSON.parse(payload);
          } catch {
            value = payload;
          }
        }
        finishExecution({ ok: true, value });
      } else {
        finishExecution({
          ok: false,
          error: classifyErrorMessage(payload, cpuLimitExceeded),
        });
      }
    });

    context.setProp(context.global, '__mcpgate_call_tool__', callToolFn);
    context.setProp(context.global, '__mcpgate_read_handle__', readHandleFn);
    context.setProp(context.global, '__mcpgate_log__', logFn);
    context.setProp(context.global, '__mcpgate_done_raw__', doneFn);

    callToolFn.dispose();
    readHandleFn.dispose();
    logFn.dispose();
    doneFn.dispose();

    const timer = setTimeout(() => {
      aborted = true;
      finishExecution({
        ok: false,
        error: {
          code: 'TIMEOUT',
          message: `Sandbox wall-clock timeout exceeded (${effectiveWallTimeoutMs}ms)`,
        },
      });
    }, effectiveWallTimeoutMs);

    try {
      const bootRes = runCpuSlice(() =>
        context.evalCode(SANDBOX_BOOTSTRAP_JS, 'mcpgate-bootstrap.js'),
      );
      if (bootRes.error) {
        const msg = dumpAndDisposeError(context, bootRes.error);
        finishExecution({
          ok: false,
          error: classifyErrorMessage(msg, cpuLimitExceeded),
        });
      } else {
        bootRes.value.dispose();
      }

      if (!finished) {
        const evalRes = runCpuSlice(() => context.evalCode(compiledScript, 'mcpgate-user-code.js'));
        if (evalRes.error) {
          const msg = dumpAndDisposeError(context, evalRes.error);
          finishExecution({
            ok: false,
            error: classifyErrorMessage(msg, cpuLimitExceeded),
          });
        } else {
          evalRes.value.dispose();
          pumpJobs();
        }
      }

      const outcome = await completionPromise;
      const wallMs = Math.round(performance.now() - wallStart);
      const cpuMs = Math.round(cpuMsAccumulated);
      const rawSubcallTokens = subcalls.reduce((sum, s) => sum + s.rawTokens, 0);
      const finalTokens = outcome.ok ? estimateJsonTokens(outcome.value) : 0;
      const intermediateTokensSaved = Math.max(0, rawSubcallTokens - finalTokens);

      return {
        ok: outcome.ok,
        value: outcome.value,
        logs,
        subcalls,
        cpuMs,
        wallMs,
        intermediateTokensSaved,
        error: outcome.error,
      };
    } finally {
      clearTimeout(timer);
      aborted = true;
      for (const deferred of activeDeferreds) {
        deferred.dispose();
      }
      activeDeferreds.clear();
      context.dispose();
      runtime.dispose();
    }
  }
}
