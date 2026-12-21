# ADR-004: Dual-Channel Human-in-the-Loop (Native MCP Elicitation + Dashboard Approval Queue)

- **Status:** Accepted
- **Date:** 2026-12-21
- **Implementation:** `packages/core/src/upstream/elicitation.ts`, `apps/server/src/index.ts`, `apps/dashboard/src/components/ApprovalQueuePanel.tsx`

## Context

When `PolicyEngine` or `RuntimeTaintEngine` returns `action: "approve"` (for example, on a destructive mutation or a Lethal Trifecta escalation), hard-denying immediately breaks legitimate workflows, while silently allowing defeats the firewall. However, MCP clients vary widely in capabilities:

- Modern 2026 MCP clients support **native MCP Elicitation** (`elicitation/create` via `server.elicitInput`), rendering an interactive approval modal directly inside the IDE or chat thread.
- Older stdio clients, headless CI agents, and automated runners do **not** advertise the `elicitation` client capability.
- Furthermore, when the blocked call originates _inside_ a QuickJS-NG Wasm `run_code` script, the Wasm execution must pause cleanly without consuming CPU gas until a human approves or denies.

## Decision

Implement a **`DualChannelHitlCoordinator`** that transparently adapts to the connected MCP client:

1. **Channel 1 — Native MCP Elicitation (Primary):** When `security.hitl.preferMcpElicitation` is enabled and the connected client advertises `capabilities.elicitation`, the gateway sends a structured `elicitInput` form request containing the tool name, policy reason, sanitized argument summary, and Lethal Trifecta causal trail. Approval resolves immediately inline inside the client UI.
2. **Channel 2 — Event-Driven Async `ApprovalQueue` + Dashboard SSE (Fallback):** When the client does not support elicitation (or declines/fails transport elicitation), the gateway enqueues a pending approval item, broadcasts an `approval_requested` event over `/api/stream` (SSE), and awaits an operator decision via `POST /api/approvals/:id` (or the 1-click Dashboard Approval Queue) up to `approvalTimeoutMs` (default `120000ms`), defaulting to **fail-closed deny** on timeout.
3. **Clean Wasm Promise Suspension:** Because `WasmCodeSandbox` separates active CPU gas slices from async host Promise wait, pausing a Wasm `await mcp.sendkit.send_email(...)` sub-call on either HITL channel consumes **0 ms of CPU gas** while waiting for the human operator, and resumes or rejects with `POLICY_BLOCK` the instant the decision arrives.

## Consequences

### Positive

- Zero-friction UX in elicitation-capable MCP clients (no context switch required).
- Complete operational fallback for headless agents, Cursor/Claude configs without elicitation, and team operations via the live Dashboard + REST API.
- Verified end-to-end in both `packages/core/test/hitl-elicitation.test.ts` and `apps/server/test/server.test.ts` (including pausing a live Wasm `run_code` Trifecta call, receiving SSE notification, approving via `POST /api/approvals/:id`, and resuming the exact Wasm Promise).

### Trade-offs

- Long HITL waits require `sandbox.wallTimeoutMs` (or request timeout) to accommodate human review latency when approving inside `run_code`; operators can tune `wallTimeoutMs` and `approvalTimeoutMs` independently in `mcpgate.config.json`.
