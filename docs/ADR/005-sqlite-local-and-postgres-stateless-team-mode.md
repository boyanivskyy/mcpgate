# ADR-005: Zero-Docker SQLite Local-First Storage & Stateless Streamable HTTP Team Architecture

- **Status:** Accepted
- **Date:** 2026-12-21
- **Implementation:** `packages/core/src/storage/adapter.ts`, `packages/core/src/storage/sqlite.ts`, `packages/core/src/index/bm25.ts`, `apps/server/src/index.ts`

## Context

Developer tools that require Docker, Redis, or an external vector database on Day 1 suffer steep adoption drop-off. At the same time, engineering teams deploying a shared MCP gateway behind a load balancer need clean architectural seams for shared Postgres storage (`tsvector` / `pgvector`), centralized lockfiles, and Streamable HTTP transport without rewriting core gateway logic.

## Decision

### 1. Strict `StorageAdapter` & `DiscoveryIndex` Abstractions in `packages/core`

All persistence and retrieval operations sit behind explicit TypeScript interfaces (`StorageAdapter`, `DiscoveryIndex`, `PayloadHandleStore`, `TraceStore`) with zero CLI, HTTP, or UI dependencies inside `packages/core`:

- **Local Default (`SQLiteStorageAdapter`):** Uses Bun's built-in `bun:sqlite` in **WAL mode** with **FTS5** (`bm25` full-text ranking), persisting indexed tools, TTL-expiring `@handle` payloads, and sanitized execution traces (`trace_events`) in a single zero-config `.mcpgate/mcpgate.db` file (or `:memory:` in tests).
- **Deterministic Offline Trace Replay:** Every `discover`, `call_tool`, `run_code` (with recorded downstream sub-call fixtures), and `policy_block` event is recorded into `trace_events` after secret redaction, enabling `mcpgate replay` and `POST /api/traces/:id/replay` to re-run entire multi-step sessions completely offline in CI.
- **Team / Multi-Replica Extension Path:** Because `SQLiteStorageAdapter` implements `StorageAdapter`, `PayloadHandleStore`, and `TraceStore`, a future `PostgresStorageAdapter` (`tsvector` + optional `pgvector` RRF hybrid search + shared `mcpgate_approvals` table) drops in via `storage.driver: "postgres"` without touching `UpstreamGatewayServer`, `WasmCodeSandbox`, `PolicyEngine`, or `BM25DiscoveryIndex` consumers.

### 2. Dual Transport Deployment (`stdio` CLI + Hono Streamable HTTP Server)

- **Local IDE Mode (`mcpgate start`):** Connects over pure `stdio` JSON-RPC (`stdout` reserved exclusively for MCP protocol frames; all structured diagnostics written to `stderr`). Reversible `mcpgate install` / `mcpgate restore` commands rewire Claude Code / Cursor configs safely with timestamped backups.
- **Server & Dashboard Mode (`apps/server` + `apps/dashboard`):** Hono serves the MCP **Streamable HTTP** endpoint at `/mcp` (`WebStandardStreamableHTTPServerTransport`), REST control/telemetry APIs (`/api/metrics`, `/api/events`, `/api/traces`, `/api/approvals`, `/api/lockfile`), live SSE event stream (`/api/stream`), and the built React 19 + Tailwind v4 FinOps/Security Dashboard from a single Bun process.

## Consequences

### Positive

- Zero external services or containers required to run `mcpgate doctor`, `mcpgate start`, `bun run dev:server`, `bun test`, or `bun run eval`.
- Sub-millisecond SQLite FTS5 indexing and lookup; full 49-test suite across 5 workspaces finishes in ~4.5 seconds.
- Clean separation of concerns keeps `packages/core` embeddable across CLI, HTTP server, and eval harness.

### Trade-offs & Current Scope

- **Postgres Adapter Status:** The `storage.driver: "postgres"` schema option and `StorageAdapter` contract are defined and ready, while the concrete `PostgresStorageAdapter` implementation (`pgvector` RRF) and encrypted `.mcpgate/vault.enc` credential store remain scheduled follow-up extensions after the local-first v2 release.
