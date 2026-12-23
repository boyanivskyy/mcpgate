# AGENTS.md — `mcpgate` Engineering Conventions

## Project Overview
`mcpgate` is a local-first **Wasm Code-Mode & Runtime Toxic-Flow MCP Gateway** (see `docs/BLUEPRINT.md` for full architecture, security model, benchmarks, and 5-week roadmap).

## Runtime & Stack
- **Runtime & Package Manager:** Bun (`bun workspaces`), TypeScript (`strict: true`, no `any`, no implicit returns).
- **Storage:** Built-in `bun:sqlite` (WAL + FTS5) for zero-config local CLI mode; clean `StorageAdapter` interface so PostgreSQL (`tsvector` + `pgvector`) plugs in cleanly in Week 4.
- **MCP & Server:** `@modelcontextprotocol/sdk`, `hono`, `zod`, `ajv`.
- **Wasm Sandbox (Week 2):** `@jitl/quickjs-ng-wasmfile-release-sync` + `quickjs-emscripten-core` with Bun's native `Bun.Transpiler` (or `sucrase` fallback) for TypeScript stripping.
- **Testing & Quality:** `bun test` (or Vitest if needed for Wasm/DOM), `tsc --noEmit`, `oxlint` / `oxfmt` (matching `sendkit` conventions).

## Engineering Discipline
- **Commit early and often:** Make small, atomic, well-scoped git commits after every meaningful milestone or passing test slice, and push to `origin main` (`git@github.com:boyanivskyy/toolward.git`).
- **Verify before committing:** Always run typecheck and tests before committing; never leave skipped or broken assertions.
- **Zero-Docker local DX first:** Everything in Weeks 1–3 must run locally with `bun` and zero external services.
- **Strict boundaries:** Keep `packages/core` free of CLI/HTTP/UI concerns so it is cleanly shared by `packages/cli`, `apps/server`, and `packages/evals`.
- **Security by default:** Never leak secrets into Wasm RAM, LLM context, or trace logs; validate all external inputs with Zod/Ajv.
