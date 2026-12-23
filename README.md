# `toolward`

**Wasm Code-Mode MCP Gateway & Runtime Lethal Trifecta Firewall for MCP Servers and CLI Plugins**

`toolward` cuts AI agent tool-context bloat by **91.9%** and blocks prompt-injected data exfiltration across **Antigravity, Claude Code, Cursor, Codex CLI, and ChatGPT** — with **zero Docker** and a **1-command setup**.

---

## 1-Command Setup (30 Seconds)

Requires [Bun](https://bun.sh) `>= 1.3` (uses built-in `bun:sqlite` WAL/FTS5 and `Bun.Transpiler`).

### Option A — Install from npm (Recommended)

```bash
# Install globally with your favorite package manager (Bun >= 1.3 runtime required):
bun add -g toolward
# or: npm i -g toolward | pnpm add -g toolward | yarn global add toolward

toolward setup         # Auto-detects Antigravity, Claude Code, Cursor & Codex (preview: --dry-run)
toolward status        # Active harnesses, protected plugins/MCPs, blocks & token savings
toolward ui            # Opens the live FinOps & HITL Telemetry Dashboard
toolward undo          # Cleanly removes plugins/hooks & restores all backups
```

### Option B — Run from Source

```bash
git clone https://github.com/boyanivskyy/toolward.git
cd toolward && bun install

bun run setup          # preview first: bun run setup -- --dry-run
bun run status
bun run ui
bun run undo
```

> **Publishing to npm (maintainers):** `cd packages/cli && bun publish` (runs `prepublishOnly` automatically, bundling `@toolward/core`, `@toolward/server`, and the built React Dashboard into a single standalone `toolward` package).

---

## What `toolward` Does Automatically

1. **Collapses 80+ MCP Tool Schemas into 4 Meta-Tools (`-94.3%` upfront tokens):**
   Indexes downstream MCP tools in local SQLite WAL + FTS5 and exposes only `discover` (compact TypeScript `.d.ts` signatures), `run_code`, `call_tool` (Ajv-validated), and `inspect_handle` + optional `pinnedTools`.
2. **Runs Multi-Step Joins in QuickJS-NG WebAssembly (`-80.1%` runtime tokens):**
   Executes LLM-written TypeScript loops/joins/log filters inside a zero-authority Wasm isolate (32 MB heap cap, CPU gas limit, no `fs`/`fetch`/`process`) in **1 `run_code` turn**. Oversized outputs are redacted and offloaded to SQLite `@handle` snapshots.
3. **Stops Indirect Prompt-Injection Exfiltration (MCP _and_ Non-MCP CLI Plugins):**
   Tracks runtime **Lethal Trifecta** taint (`untrustedInput` × `sensitiveRead` → `externalSink`) across MCP calls, obfuscated Wasm loops, **and** `PreToolUse` hooks for CLI plugins (`gmail`, `gdrive`, `gdocs`, `gh`, `psql`, `curl`, `.env` reads). Pauses suspicious external calls for human approval via native MCP Elicitation or the live Dashboard, quarantines invisible Unicode poisoning & SHA-256 schema rug-pulls (`toolward.lock.json`), and scrubs leaked secrets before they reach the LLM.

---

## Verified Benchmark Results (`packages/evals`)

All numbers below are measured live by `bun run eval` across **5 realistic MCP servers** (`github`, `postgres`, `playwright`, `sentry`, `sendkit`), **80 tools**, **60 single- & multi-step tasks**, **25 red-team attack fixtures**, and **10 offline trace replay checks**.

### 4-Way Architecture Comparison

| Architecture Mode (80 Tools, 5 Servers)      | Upfront Schema Tokens | Avg Multi-Step Task Tokens (Disc. + Interm.) | Fresh Session Total (Schema + Multi-Step) | Avg LLM Turns (Multi-Step) |   Task Success   | Red-Team Block Rate | Gateway p95 Overhead |
| :------------------------------------------- | :-------------------: | :------------------------------------------: | :---------------------------------------: | :------------------------: | :--------------: | :-----------------: | :------------------: |
| 1. Raw MCP (All Schemas Upfront)             |        25,553         |                    5,219                     |                  30,772                   |            2.66            |   60/60 (100%)   | 0.0% (no firewall)  |         0 ms         |
| 2. Naive Meta-Tool (`schema` + `call_tool`)  |     509 (-98.0%)      |                7,689 (+47.3%)                |              8,198 (-73.4%)               |            4.06            |   60/60 (100%)   | 0.0% (passthrough)  |       1.59 ms        |
| 3. Native Deferred Tool Search Sim.          |     951 (-96.3%)      |                7,210 (+38.1%)                |              8,161 (-73.5%)               |            3.66            |   60/60 (100%)   | 0.0% (client-side)  |     Client-side      |
| **4. `toolward` (`.d.ts` + Wasm Code Mode)** |  **1,462 (-94.3%)**   |              **1,041 (-80.1%)**              |            **2,503 (-91.9%)**             |          **2.00**          | **60/60 (100%)** | **100.0% (25/25)**  |     **2.95 ms**      |

### Token Breakdown by Task Category (Avg Context Tokens / Task)

| Task Category                                         | Tasks | Raw MCP | Naive Meta-Tool | Deferred Tool Search | `toolward` |    `toolward` vs. Raw     |
| :---------------------------------------------------- | :---: | :-----: | :-------------: | :------------------: | :--------: | :-----------------------: |
| `single_step` _(use `pinnedTools` to skip discovery)_ |  10   |   122   |      1,708      |        1,503         |  **607**   | +397.5% _(0 when pinned)_ |
| `cross_server_join` _(3–4 tools across servers)_      |  20   |   699   |      4,162      |        3,325         | **1,375**  | +96.7% _(-67% vs Naive)_  |
| `pagination_loop` _(3-page scans & aggregation)_      |  15   |  3,773  |      5,719      |        5,454         |  **791**   |        **-79.0%**         |
| `large_payload_filter` _(260-line logs, 100+ rows)_   |  15   | 12,693  |     14,362      |        14,147        |  **847**   |        **-93.3%**         |

---

## Architecture

```mermaid
flowchart LR
  Client["AI Harness\n(Antigravity · Claude Code · Cursor · Codex · ChatGPT)"]

  subgraph Gateway["toolward Control Plane (stdio · Streamable HTTP · PreToolUse Hooks)"]
    Upstream["Upstream MCP Server\ndiscover · run_code · call_tool · inspect_handle"]
    FTS["SQLite WAL + FTS5\nBM25 Index + .d.ts Emitter"]
    Wasm["QuickJS-NG Wasm Sandbox\n32MB Heap · CPU Gas · Zero Ambient Authority"]
    Firewall["Runtime Firewall\nPoisoning Scanner · SHA-256 Lockfile\nLethal Trifecta Taint · Policy · CircuitBreaker"]
    HITL["Dual-Channel HITL\nMCP Elicitation -> Live Dashboard Queue"]
    Shaper["Payload Shaper & Redactor\nSecret Scrubbing + SQLite @handle Store"]
  end

  subgraph Downstream["Protected MCP Servers & CLI Plugins"]
    MCP["MCP Servers\nGitHub · Postgres · Playwright · Sentry · SendKit"]
    CLI["Non-MCP CLI Plugins\ngmail · gdrive · gdocs · gh · psql · curl"]
  end

  Client <--> Upstream
  Client -. "PreToolUse Hook" .-> Firewall
  Upstream --> FTS
  Upstream --> Wasm
  Wasm --> Firewall
  Upstream --> Firewall
  Firewall <--> HITL
  Firewall --> MCP
  Firewall -. "allow / deny / force_ask" .-> CLI
  MCP --> Shaper --> Upstream
```

---

## CLI Reference

### Everyday Commands

| Command                                              | Description                                                                                          |
| :--------------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| `toolward setup [--only <harnesses...>] [--dry-run]` | 1-command auto-setup across Antigravity, Claude Code, Cursor, and Codex CLI with reversible backups. |
| `toolward status [--json]`                           | Shows active harnesses, protected MCP servers/plugins, blocked events, and tokens saved.             |
| `toolward ui [--port 4310] [--no-open]`              | Starts the HTTP `/mcp` gateway + opens the live FinOps & HITL Telemetry Dashboard.                   |
| `toolward undo`                                      | Cleanly removes installed plugins/hooks and restores every backed-up config.                         |
| `toolward doctor [--offline] [--json]`               | Read-only security & token X-Ray across all harnesses, plugins, always-on rules, and MCP configs.    |

### Advanced / CI Commands

| Command                                                                     | Description                                                                                    |
| :-------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------- |
| `toolward start [--config <path>] [--lockfile <path>]`                      | Runs the upstream MCP gateway over clean `stdio` JSON-RPC (`stderr` diagnostics only).         |
| `toolward lock approve \| verify \| diff`                                   | Manages the SHA-256 `toolward.lock.json` schema lockfile (exits `1` on rug-pull mutation).     |
| `toolward replay [traceId] [--list]`                                        | Replays recorded session traces deterministically offline in CI with zero live external calls. |
| `toolward hook evaluate [--harness antigravity\|claude]`                    | `PreToolUse` / `PostToolUse` firewall handler for non-MCP CLI plugins and shell commands.      |
| `toolward plugin export --harness <antigravity\|claude\|codex> --out <dir>` | Exports a standalone native plugin bundle.                                                     |

### Remote ChatGPT Connector Mode

Set `TOOLWARD_AUTH_TOKEN` to enforce timing-safe `Authorization: Bearer <token>` auth on `/mcp` and `/api/*`, then expose `https://<your-tunnel>/mcp` as a single Custom Connector in ChatGPT:

```bash
TOOLWARD_AUTH_TOKEN="your-secret-token" bun run ui -- --no-open
```

---

## Development & Verification

```bash
bun run typecheck        # Strict TypeScript check across all 6 workspaces
bun run lint             # oxlint --deny-warnings
bun run format:check     # oxfmt verification
bun run build:dashboard  # Build React 19 + Tailwind v4 telemetry UI
bun test                 # Full unit, integration, and E2E test suite
bun run eval             # 80-tool 4-way benchmark + 25 red-team fixtures + 10-trace replay gate
bun run video:render     # Render 1080p Remotion walkthrough video (apps/demo-video/out/)
```

---

## Monorepo Layout

```text
├── packages/
│   ├── core/          # @toolward/core — pool, FTS5, .d.ts emitter, QuickJS-NG Wasm, shaper, firewall, HITL, setup/undo
│   ├── cli/           # toolward CLI (setup, status, ui, undo, doctor, start, lock, replay, hook, plugin)
│   └── evals/         # @toolward/evals — 80-tool 5-server suite, 60 tasks, 4-way benchmark, 25 red-team fixtures
├── apps/
│   ├── server/        # @toolward/server — Hono Streamable HTTP `/mcp` + REST/SSE API + Bearer auth
│   ├── dashboard/     # @toolward/dashboard — React 19 + Vite + Tailwind v4 FinOps, Waterfall, HITL & Replay UI
│   └── demo-video/    # @toolward/demo-video — 1080p Remotion product walkthrough video
├── docs/
│   ├── BLUEPRINT.md   # Architectural design & roadmap
│   └── ADR/           # Architecture Decision Records (001–005)
└── .github/workflows/ # CI (typecheck, lint, format, build, tests) + Eval Benchmark CI
```

## Architecture Decision Records

- [ADR-001: QuickJS-NG WebAssembly Code Mode vs. Naive Meta-Tool Proxying](https://github.com/boyanivskyy/toolward/blob/main/docs/ADR/001-wasm-code-mode-vs-naive-meta-tools.md)
- [ADR-002: Compact TypeScript `.d.ts` Signatures & SQLite `@handle` Payload Offloading](https://github.com/boyanivskyy/toolward/blob/main/docs/ADR/002-compact-ts-signatures-and-handle-offloading.md)
- [ADR-003: Runtime Toxic-Flow Taint Tracking (Lethal Trifecta) & SHA-256 Lockfile Quarantine](https://github.com/boyanivskyy/toolward/blob/main/docs/ADR/003-runtime-taint-tracking-lethal-trifecta.md)
- [ADR-004: Dual-Channel Human-in-the-Loop (Native MCP Elicitation + Dashboard Approval Queue)](https://github.com/boyanivskyy/toolward/blob/main/docs/ADR/004-dual-channel-hitl-mcp-elicitation.md)
- [ADR-005: Zero-Docker SQLite Local-First Storage & Stateless Streamable HTTP Team Architecture](https://github.com/boyanivskyy/toolward/blob/main/docs/ADR/005-sqlite-local-and-postgres-stateless-team-mode.md)

## License

MIT
