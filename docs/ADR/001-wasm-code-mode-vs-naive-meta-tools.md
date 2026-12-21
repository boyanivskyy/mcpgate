# ADR-001: QuickJS-NG WebAssembly Code Mode vs. Naive Meta-Tool Proxying

- **Status:** Accepted
- **Date:** 2026-12-21
- **Implementation:** `packages/core/src/sandbox/quickjs-wasm.ts`, `packages/core/src/sandbox/ipc-bridge.ts`, `packages/core/src/sandbox/ts-strip.ts`

## Context

Connecting 5+ production MCP servers (GitHub, Postgres, Playwright, Sentry, SendKit — 80+ tools) to an LLM agent creates two distinct token and latency taxes:

1. **Upfront Schema Tax:** Passing 80 full JSON Schemas on Turn 1 consumes ~25,553 tokens before the user prompt is processed.
2. **Intermediate Payload & Turn Tax:** Naive MCP proxies (`search_tools` + `call_tool`) and client-side deferred tool search reduce the upfront schema list, _but_ every multi-step workflow (pagination loops, cross-server joins, log filtering) still forces the LLM to serialize every intermediate response back into its context window across N+1 sequential turns.

In our 80-tool, 60-task benchmark (`packages/evals`):

- **Naive Meta-Tool** cuts upfront schema tokens by 98.0% (`25,553 → 509`), yet _increases_ per-task multi-step context tokens by **+47.3%** (`5,219 → 7,689`) and raises average multi-step LLM turns from `2.66` to `4.06`.
- **Native Deferred Tool Search** exhibits the same structural ceiling: `+38.1%` per-task context tokens (`7,210`) and `3.66` turns per multi-step task.

## Decision

Expose a **`run_code` meta-tool** alongside `discover`, `call_tool`, and `inspect_handle` that executes LLM-authored TypeScript/ES2022 async orchestration inside a **disposable QuickJS-NG WebAssembly sandbox** (`@jitl/quickjs-ng-wasmfile-release-sync` + `quickjs-emscripten-core`):

1. **Zero Ambient Authority:** Each execution spins up a fresh `QuickJSRuntime` + `QuickJSContext` with no `process`, `Bun`, `fetch`, `require`, `fs`, or network primitives.
2. **Capability-Gated IPC Proxy (`mcp.<server>.<tool>` and `handles.read`):** The sandbox can only invoke downstream MCP tools through an explicit host bridge that passes every sub-call through `ToolArgumentValidator`, `PolicyEngine`, `RuntimeTaintEngine`, `CircuitBreaker`, and Dual-Channel HITL.
3. **Separate CPU Gas vs. Wall Timeout:** `runtime.setInterruptHandler` accumulates _active JS CPU time_ (default `1000ms`) separately from wall-clock I/O wait (default `15000ms`), so slow downstream MCP calls or paused HITL approvals never trigger false CPU kills while `while (true) {}` loops abort deterministically with `CPU_LIMIT`.
4. **Hard Resource Bounds & Cleanup:** Strict heap limit (`32 MB`), max stack (`512 KB`), `maxSubcalls` budget (default `25`), and guaranteed disposal of every QuickJS handle, deferred promise, context, and runtime in `finally`.
5. **Fast Type Stripping:** TypeScript annotations are stripped in <1 ms via `Bun.Transpiler` (`target: 'browser'`) before QuickJS evaluation.

## Consequences

### Positive

- Collapses multi-step joins, 3-page pagination loops, and 20 KB log extractions into **2.00 LLM turns** (1 `discover` + 1 `run_code`) and cuts multi-step context tokens by **-80.1%** vs. Raw MCP (`5,219 → 1,041`) and **-86.5%** vs. Naive Meta-Tool (`7,689 → 1,041`).
- Keeps gateway p95 execution overhead at **~2.95 ms** (including TypeScript stripping, Wasm instantiation, IPC pumping, and disposal).
- Defends 100% of Wasm escape and DoS red-team probes (infinite loops, 40 MB memory bombs, subcall storms, prototype pollution, ambient host probes).

### Trade-offs & Mitigations

- **Single-step lookups** pay a discovery tax if the tool is not pinned (`607` vs. `122` tokens when schemas are already loaded). **Mitigation:** `discovery.pinnedTools` exposes high-frequency tools directly on Turn 1 alongside the 4 meta-tools, bypassing `discover` completely.
- **No Node/npm packages inside `run_code`:** Guest code is intentionally limited to pure ES2022 + `mcp.*` + `handles.read` + `console.log`.

## Alternatives Considered

- **Node `vm` / `node:vm`:** Explicitly insecure for untrusted LLM-generated code (known host prototype escape vectors).
- **`isolated-vm` (V8 native addon):** Native C++ build fragility across Node/Bun/OS targets; harder to install via zero-config `npx`/`bunx`.
- **Docker/Firecracker microVMs per call:** Violates the zero-Docker local developer experience and adds 100–500 ms cold-start latency per turn.
