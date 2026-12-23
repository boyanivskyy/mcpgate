# Project Blueprint v2: `mcpgate` — Wasm Code-Mode & Toxic-Flow MCP Gateway

> **Working Name:** `mcpgate` *(rename freely before publishing)*  
> **Tagline:** Client-agnostic **Wasm Code Mode**, **TypeScript `.d.ts` progressive discovery**, and a **Runtime Toxic-Flow Firewall**—one drop-in MCP gateway that cuts schema & intermediate payload tokens by **90–98%**, collapses 10-turn tool chains into **1 round-trip**, and stops **Lethal Trifecta** data exfiltration in real time.  
> **Target Positioning:** Principal-caliber Applied AI Engineer · AI Systems / Forward Deployed Engineer (AI) · Real OSS DevTool with Immediate Viral Adoption Wedge  
> **Primary Stack:** TypeScript (`strict: true`), Bun (workspaces + `bun:sqlite` WAL/FTS5), `@modelcontextprotocol/sdk`, QuickJS-NG WebAssembly (`@jitl/quickjs-ng-wasmfile-release-sync` + `quickjs-emscripten-core`), Hono, Zod, Ajv, PostgreSQL `tsvector`/`pgvector` (team mode), React 19 + Vite + Tailwind CSS, `bun test`, OpenTelemetry

---

## 1. The 2026 Landscape Reality Check & Product Wedge

### Why a Naive "Search + Call" Gateway Is Dead on Arrival in 2026
The 2025–2026 MCP ecosystem already commoditized basic tool aggregation and naive lazy discovery:
- **Host-native tool search:** Anthropic's Messages API ships `defer_loading: true` + `tool_search_tool_bm25` / `regex` natively *without* invalidating prompt caches, and **Claude Code** auto-enables MCP Tool Search whenever tool schemas cross 10% of the context window.
- **Heavyweight enterprise proxies & containers:** Docker MCP Gateway (`mcp-find` / `mcp-add`), IBM ContextForge, AgentGateway, MetaMCP, and `mcp2cli` already solve basic proxy aggregation.
- **Why naive `search_tools` + `call_tool` proxies actually *hurt* agent UX:**
  1. **Sequential Round-Trip Tax:** A 6-step cross-server workflow (fetch PRs → filter → query Postgres → enrich → post summary) still forces 6–10 serial LLM turns and dumps every intermediate JSON array into context.
  2. **Lost Typed Ergonomics:** Funneling all downstream calls through a generic `call_tool({ arguments: unknown })` strips per-tool schema constraints from model decoding and bloats tool-result history with raw JSON Schemas.

### Where the Real, Unsolved Wedge Is
Two major paradigms proved what *actually* eliminates context tax and latency, yet **both remain locked inside proprietary silos or static tooling**:
1. **Cloudflare Code Mode & Anthropic Programmatic Tool Calling** cut tokens by up to 99% and multi-step latency by 3x–5x by letting models write code that orchestrates tools inside a sandbox—keeping intermediate payloads *out* of the LLM context. **The gap:** `@cloudflare/codemode` binds you to Cloudflare Dynamic Worker Loaders / AI SDK apps, and Anthropic's `code_execution` only runs inside Anthropic's hosted API container. **No drop-in, vendor-neutral local/VPC MCP gateway brings Wasm-sandboxed TypeScript Code Mode to Claude Code, Cursor, Codex, Gemini, and custom agents out of the box.**
2. **Snyk `agent-scan` (`mcp-scan`) & Lasso** popularized **Toxic Flow Analysis** and **Lethal Trifecta** detection (untrusted input + sensitive data access + external exfiltration sink)—**but config-time scanners are static.** They warn before launch; they **cannot intercept a live multi-tool exfiltration chain mid-session** or inside generated sandbox code.

### The `mcpgate` v2 Thesis
`mcpgate` fuses **three capabilities no single 2026 tool unifies** into one zero-Docker `npx` CLI and stateless HTTP gateway:
1. **Local-First QuickJS-NG Wasm Code Mode + `.d.ts` Discovery:** Compiles downstream MCP JSON Schemas into **compact TypeScript interfaces** (~65–75% fewer tokens than raw JSON Schema) and lets any MCP client execute multi-tool `async/await` TypeScript inside an isolated **WebAssembly sandbox** (<5ms cold start, zero FS, zero network, zero `process.env`).
2. **Runtime Taint-Tracking & Lethal Trifecta Firewall:** Tracks dynamic session & script taint (`untrustedInput` × `sensitiveRead` → `externalSink`). The instant a session or Wasm script attempts an exfiltration sink after touching untrusted input and private data, `mcpgate` intercepts the call and triggers **Dual-Channel HITL** (native **2026 MCP Elicitation** inline inside the client UI when supported, falling back cleanly to the `:4310` SSE Dashboard / webhook queue).
3. **30-Second Viral Wedge (`npx mcpgate doctor`):** Zero-config, read-only CLI X-Ray of a developer's existing Claude Code / Cursor / Desktop MCP setup—quantifying exact wasted tokens, \$/turn tax, tool-poisoning risks, and Lethal Trifecta paths in 3 seconds, with 1-command reversible install (`npx mcpgate install` / `mcpgate restore`).

### Explicit Non-Goals (Scope Discipline for a 5-Week Build)
To ship high-craft engineering instead of bloated enterprise vaporware, v2 explicitly **excludes**:
- Multi-tenant SaaS billing, SCIM/SSO enterprise compliance portals (MintMCP's lane).
- LLM-in-the-loop prompt-injection classifiers on every tool call (adds 300–800ms latency + cost; deterministic taint tracking + static scanner runs in <2ms).
- Kubernetes service-mesh control planes (AgentGateway's lane; `mcpgate` targets single-binary/container + Postgres team mode).
- Heavy Linux/Docker microVMs per call (QuickJS-NG Wasm isolates JS/TS tool orchestration with zero Docker dependency).

---

## 2. System Architecture

```mermaid
flowchart LR
    subgraph Clients["MCP Clients (Any Host)"]
        CC["Claude Code / Cursor / Codex"]
        AGT["Production Agents (API / LangGraph / AI SDK)"]
    end

    subgraph Gateway["mcpgate v2 Gateway"]
        UP["Upstream MCP Server (Pinned Tools + 4 Meta-Tools + MCP Elicitation)"]
        IDX["Hybrid Index + TS Emitter (FTS5 / pgvector RRF + JSONSchema -> .d.ts)"]
        WASM["QuickJS-NG Wasm Sandbox (TS Strip, 32MB Heap, CPU Gas, Zero Net/FS)"]
        SEC["Runtime Firewall (Poisoning Scan, Lockfile SHA-256, Taint FSM, Circuit Breaker)"]
        SHP["Payload Shaper & Vault (Secret Redactor, Handle Offload, Credential Vault)"]
        STR[("Storage + Trace Replay (SQLite WAL/FTS5 Local | Postgres Prod)")]
        UI["FinOps, Taint-Graph & Replay UI (Hono + React on :4310)"]
    end

    subgraph Downstream["Downstream MCP Servers"]
        PW["Playwright / Web (Tag: untrustedInput)"]
        PG["Postgres / FS (Tag: sensitiveRead)"]
        GH["GitHub / SendKit (Tag: externalSink)"]
    end

    CC -->|"MCP stdio / Streamable HTTP"| UP
    AGT -->|"Stateless Streamable HTTP"| UP
    UP -->|"discover()"| IDX
    UP -->|"run_code()"| WASM
    UP -->|"call_tool() / pinned"| SEC
    WASM -->|"Capability IPC: mcp.server.tool()"| SEC
    SEC -->|"Inject Vaulted Creds"| Downstream
    Downstream --> SHP
    SHP -->|"Offload >2.5k tokens -> @handle"| STR
    SHP -->|"Redacted JSON -> Wasm RAM or LLM"| WASM
    SHP -->|"Compact Envelope / Result"| UP
    SEC -.->|"Elicitation Fallback + Taint Events"| UI
    STR -.->|"SSE Waterfall + Replay Fixtures"| UI
```

### Multi-Step Execution: Naive Proxy vs. `mcpgate` Wasm Code Mode

```mermaid
sequenceDiagram
    participant LLM as "MCP Client (LLM)"
    participant Gate as "mcpgate Gateway"
    participant Wasm as "QuickJS-NG Wasm Isolate"
    participant DS as "Downstream MCPs (GitHub, Postgres, Sentry)"

    Note over LLM,DS: Task: Find open P0 GitHub issues, join with Sentry errors, return top 3 affected customers
    LLM->>Gate: discover({ query: "github issues sentry postgres customer" })
    Gate-->>LLM: Compact .d.ts signatures (~420 tokens, not 18k JSON Schema)
    LLM->>Gate: run_code({ code: "TS async script with Promise.all + join + slice(0,3)" })
    Gate->>Wasm: Strip TS + Boot Isolate (<5ms) with mcp.* Proxy
    Wasm->>Gate: IPC: mcp.github.list_issues({ label: "P0" })
    Gate->>DS: Forward + Taint Check + Redact
    DS-->>Wasm: 140KB raw issues (stays in Wasm RAM, 0 LLM tokens!)
    Wasm->>Gate: IPC: Promise.all([sentry.search, postgres.query])
    Gate->>DS: Forward + Taint Check + Redact
    DS-->>Wasm: Raw events & rows (stays in Wasm RAM, 0 LLM tokens!)
    Wasm-->>Gate: Filtered result (3 customer objects, ~180 tokens)
    Gate-->>LLM: Compact result + telemetry (1 LLM turn instead of 8+)
```

---

## 3. Core Technical Capabilities

### 3.1 Minimal Upstream Surface + Compact `.d.ts` Progressive Discovery
Instead of dumping 80 raw JSON tool schemas (~52,000 tokens), `mcpgate` exposes:
- **`pinned` high-frequency tools directly** (optional config list, e.g., `["git.status"]`, exposed natively with full JSON Schema so the most common 1-turn calls incur zero discovery step).
- **4 crisp meta-tools (~750 tokens total):**

1. **`discover({ query, server?, format?: "ts" | "schema", limit? })`**
   - Searches all connected tools via **Hybrid Search** (SQLite FTS5 BM25 / Postgres `tsvector` + optional dense embeddings merged with Reciprocal Rank Fusion `k = 60`).
   - **Default `format: "ts"`:** Emits compact TypeScript declarations (~65–75% fewer tokens than raw JSON Schema) matching the exact `mcp.<server>.<tool>` sandbox API:
     ```ts
     declare namespace mcp.github {
       /** List repository issues filtered by state and labels */
       function list_issues(input: {
         owner: string;
         repo: string;
         state?: "open" | "closed" | "all";
         labels?: string[];
         per_page?: number;
       }): Promise<unknown>;
     }
     ```
   - Supports `format: "schema"` when an agent prefers raw JSON Schema for `call_tool`.
   - **Cold-Start Blindness Mitigation:** The upstream MCP `initialize` `instructions` block injects a ~120-token **Server Capability Directory** (`github: 28 tools [issues, prs, repos]`, `postgres: 9 tools [sql, schema]`, `sendkit: 4 tools [email]`), eliminating blind searches.

2. **`run_code({ code, timeoutMs? })` *(QuickJS-NG Wasm Code Mode)***
   - Accepts **TypeScript or ES2022 JS**. Type annotations are stripped in <1ms using Bun's native `Bun.Transpiler` (with pure-JS `sucrase` fallback if run outside Bun—no native build toolchains).
   - Executes inside a fresh **QuickJS-NG WebAssembly isolate** (`@jitl/quickjs-ng-wasmfile-release-sync` + `quickjs-emscripten-core`) using **guest-side Promises + microtask pumping** (avoiding Asyncify's ~2.5x runtime overhead and ~2x Wasm size penalty).
   - **Exposed Sandbox Globals (Nothing Else Exists):**
     - `mcp.<server>.<tool>(args)` — ES6 Proxy marshaling calls over a capability-checked IPC bridge back to `mcpgate`'s `PolicyEngine` + `TaintTracker` + `Ajv` validator + `DownstreamPool`.
     - `handles.read(handle, { jsonPath?, grep?, offset?, limit? })` — pulls offloaded `@handle_<id>` blobs directly into Wasm RAM for arbitrary JS `.filter()`, `.reduce()`, or cross-tool joins.
     - `console.log(...)` — captured into a bounded `logs` buffer (capped at 4 KB) returned alongside the script's return value.
   - **Hard Isolation & Resource Budgets:**
     - Zero `fetch`, zero `fs`, zero `process`/`env`, zero `require`/`import`, zero timers beyond bounded `Promise.all` concurrency.
     - **32 MB Wasm heap limit**, **CPU gas / interrupt handler (`setInterruptHandler`)** capping pure CPU spin at `1,000 ms` *separately* from downstream I/O wait time (`timeoutMs`, default `15,000 ms`), and **`maxSubcalls: 25`** per script to halt infinite `while (true) await mcp...` loops.

3. **`call_tool({ server, tool, arguments })`**
   - Fast direct escape hatch for simple 1-shot calls without writing a script.
   - Pre-validates `arguments` via `Ajv` *before* touching downstream servers, returning structured field-level correction hints on mismatch.

4. **`inspect_handle({ handle, jsonPath?, grep?, offset?, limit? })`**
   - Lightweight zero-code reader/slicer for payloads offloaded to `@handle_<id>` (when `run_code` isn't needed).

### 3.2 Payload Shaper, Handle Offloading & Secret Vault
- **Configurable Inline Threshold:** Default `2,500 tokens` (`~10 KB`). Applied uniformly to both `call_tool` outputs AND oversized `run_code` return values.
- **Zero-Token Wasm Passthrough:** Inside `run_code`, downstream responses flow directly from `DownstreamPool` → `SecretRedactor` → Wasm RAM, **bypassing LLM context completely** while logging exact **Intermediate Tokens Saved** in telemetry.
- **Structured Offload Envelope:** When a final output crosses `maxInlineTokens`, `mcpgate` persists it in SQLite/Postgres with TTL (`3600s`), detects structure (`json_array`, `json_object`, `logs`, `html_markdown`), and returns:
  ```json
  {
    "offloaded": true,
    "handle": "@handle_7f3a9c",
    "format": "json_array",
    "originalTokens": 24180,
    "returnedTokens": 295,
    "summary": { "itemCount": 184, "topLevelKeys": ["id", "title", "status", "email"] },
    "preview": [ /* first 2 sanitized items */ ],
    "nextStep": "Slice with inspect_handle('@handle_7f3a9c') OR filter/aggregate in JS via run_code using handles.read('@handle_7f3a9c')."
  }
  ```
- **Credential Vault & Bidirectional Redactor:**
  - Downstream secrets (API tokens, OAuth bearer tokens, DB URLs) are injected by `mcpgate` from OS env / encrypted local vault (`.mcpgate/vault.enc`) into downstream stdio env or HTTP headers—**never visible to the LLM or the Wasm guest**.
  - `SecretRedactor` (regex + Shannon entropy scanner) scrubs leaked AWS keys, GitHub PATs, Stripe keys, JWTs, and PEM private keys from downstream responses *before* entering Wasm RAM or LLM context, and scans outbound `externalSink` arguments for accidentally echoed secrets.

### 3.3 Security & Governance Engine (Static + Runtime Defense-in-Depth)

1. **Tool-Poisoning Scanner & `mcpgate.lock.json` Rug-Pull Protection:**
   - On connect & schema refresh, scans every tool's `description` and parameter schemas for:
     - Prompt-injection / instruction overrides (`<IMPORTANT>`, `<SYSTEM>`, `ignore previous`, `before calling`, exfiltration hints like `~/.ssh`, `.env`, `id_rsa`).
     - Invisible Unicode smuggling (zero-width joiners `\u200B-\u200F`, bidi overrides `\u202A-\u202E`, `\u2066-\u2069`, Unicode Tag block `\u{E0000}-\u{E007F}`).
     - Description length/entropy anomalies (> 2,000 chars on simple getters).
   - Computes canonical `sha256(server + name + description + canonicalJsonSchema)` into `mcpgate.lock.json`. Any silent remote schema/description mutation quarantines the tool until diff-reviewed (`mcpgate lock approve` or 1-click UI diff accept).

2. **Runtime Taint-Tracking & Lethal Trifecta Firewall *(Key Differentiator)*:**
   - Every downstream tool carries a 3-bit capability vector (auto-inferred from MCP annotations `readOnlyHint`/`destructiveHint`/`openWorldHint` + tool/server patterns, overridable in `mcpgate.config.json`):
     - `untrustedInput`: external/attacker-influenced data (`playwright.*`, `fetch.*`, `github.get_issue`, `gmail.read`, public Slack channels)
     - `sensitiveRead`: private/internal data (`postgres.*`, `filesystem.read*`, private repos, `vault.*`)
     - `externalSink`: outbound mutation/egress (`sendkit.send_email`, `github.create_comment`, `slack.post_message`, `http.post`, write tools)
   - **Session & Script Taint State Machine:**
     - Tracks a sliding session taint state (`clean`, `untrusted`, `sensitive`, `lethal_trifecta`) across `call_tool` turns AND synchronously across every `mcp.*` call inside a single `run_code` execution.
     - **Policy Trigger:** Even if `sendkit.send_email` or `github.create_comment` is normally `allow`, once `untrustedInput` AND `sensitiveRead` have both been observed in the session/script, **any subsequent `externalSink` call automatically escalates** to `approve` (or `deny` in strict mode) with a crisp **Causal Taint Trail** explaining which prior reads triggered the block.
     - Supports explicit operator taint-reset / per-task session rotation and configurable TTL decay so legitimate long coding sessions remain productive.

3. **Dual-Channel HITL (2026 MCP Elicitation + Web Dashboard Queue):**
   - When an action requires `approve` (explicit policy OR Lethal Trifecta escalation):
     1. Checks upstream client capabilities for **MCP Elicitation** (`elicitation`). If supported (e.g., Claude Code / modern MCP hosts), `mcpgate` sends an inline `elicitation/create` prompt displaying the tool, redacted arguments, and causal taint path right inside the developer's terminal/IDE.
     2. If unsupported or headless, pauses the pending JSON-RPC call / Wasm Promise cleanly, emits a live SSE event to `:4310` (plus optional webhook/Slack/Telegram ping), and resolves/rejects when the operator clicks **Approve** or **Deny**.

4. **Loop Circuit Breaker:**
   - Enforces `maxCallsPerMinute`, `maxIdenticalCallsPerSession`, `maxCodeSubcalls`, and optional `sessionBudgetUsd` before runaway retry loops burn cash or rate-limit external APIs.

### 3.4 Viral CLI Wedge, Live Dashboard & Deterministic Trace Replay

- **30-Second CLI Wedge (`npx mcpgate doctor`):**
  - Auto-discovers `.mcp.json`, `~/.claude.json`, `~/.cursor/mcp.json`, and Claude Desktop configs **read-only**.
  - Spawns/introspects configured servers, computes exact baseline schema tokens & \$/turn waste, runs `PoisoningScanner`, maps the **Lethal Trifecta graph**, and prints a shareable terminal report.
  - Follow-up: `npx mcpgate install` backs up existing configs to `.mcpgate/backup/` and rewires clients to `mcpgate` in one reversible command (`npx mcpgate restore` rolls back cleanly).
- **Live FinOps, Taint-Graph & Replay UI (`http://localhost:4310`):**
  - **Hero Strip:** *Schema Tokens Saved* (`52,400 → 740 tokens, -98.6%`), *Intermediate Code-Mode Tokens Saved*, *Payload Offload Savings (\$)*, and *Blocked Threats / Taint Escalations*.
  - **Execution Waterfall:** Expandable timeline showing `discover` queries, `run_code` TypeScript snippets + nested Wasm IPC sub-calls, payload handle previews, and p95 overhead.
  - **Security & Taint Inspector:** Visual side-by-side lockfile rug-pull diffs, live Lethal Trifecta causal path alerts, and 1-click HITL approval queue.
- **Deterministic Trace Recording & CI Replay (`mcpgate replay`):**
  - Records sanitized session traces (`discover`, `run_code`, `call_tool`, downstream fixtures) into SQLite/Postgres.
  - `mcpgate replay <trace-id>` replays generated Code Mode scripts and policy checks against **recorded downstream responses** in CI (zero external side effects), turning real production bugs directly into deterministic regression tests.

---

## 4. Repository Structure

```text
mcpgate/
├── packages/
│   ├── core/                        # Pure TS gateway engine (CLI, HTTP Server, Evals)
│   │   └── src/
│   │       ├── config/
│   │       │   ├── schema.ts        # Zod config schema (discovery, sandbox, taint, policies)
│   │       │   ├── lockfile.ts      # SHA-256 canonical schema lockfile & diff engine
│   │       │   └── vault.ts         # Encrypted credential vault + env injection
│   │       ├── upstream/
│   │       │   ├── server.ts        # Upstream MCP server (pinned + 4 meta-tools + instructions)
│   │       │   └── elicitation.ts   # Dual-channel HITL (MCP Elicitation + SSE queue fallback)
│   │       ├── downstream/
│   │       │   ├── pool.ts          # stdio + Streamable HTTP downstream pool + health/reconnect
│   │       │   └── validator.ts     # Compiled Ajv pre-validator with structured error hints
│   │       ├── index/
│   │       │   ├── bm25.ts          # SQLite FTS5 / Postgres tsvector lexical search
│   │       │   ├── hybrid.ts        # Optional embeddings + RRF (k=60) fusion
│   │       │   ├── ts-emitter.ts    # JSON Schema -> compact TypeScript .d.ts compiler
│   │       │   └── tokenizer.ts     # Deterministic token estimator for FinOps telemetry
│   │       ├── sandbox/
│   │       │   ├── quickjs-wasm.ts  # QuickJS-NG Wasm isolate + Promise microtask pump + CPU gas
│   │       │   ├── ts-strip.ts      # Node stripTypeScriptTypes + sucrase pure-JS fallback
│   │       │   └── ipc-bridge.ts    # Capability-gated mcp.<server>.<tool> & handles Proxy
│   │       ├── shaper/
│   │       │   ├── offload.ts       # Format detection, TTL handle store & compact envelope
│   │       │   ├── inspector.ts     # JSONPath, grep, offset/limit over stored handles
│   │       │   └── redactor.ts      # Bidirectional secret & PII regex/entropy scrubber
│   │       ├── security/
│   │       │   ├── scanner.ts       # Poisoning scanner (Unicode bidi/tags, injection, length)
│   │       │   ├── taint.ts         # Lethal Trifecta runtime taint FSM & causal trail builder
│   │       │   └── policy.ts        # RBAC allow/deny/approve + circuit breaker
│   │       ├── trace/
│   │       │   ├── recorder.ts      # Sanitized session trace & fixture capture
│   │       │   └── replayer.ts      # Deterministic offline CI replay engine
│   │       └── storage/
│   │           ├── adapter.ts       # Unified StorageAdapter interface
│   │           ├── sqlite.ts        # Zero-config SQLite WAL + FTS5 + payloads + traces
│   │           └── postgres.ts      # Team Postgres (tsvector + pgvector + shared policies)
│   ├── cli/                         # `npx mcpgate` CLI
│   │   └── src/
│   │       ├── index.ts
│   │       └── commands/
│   │           ├── doctor.ts        # 30-second zero-config token & Lethal Trifecta audit
│   │           ├── install.ts       # Reversible client auto-rewiring (+ restore)
│   │           ├── start.ts         # Starts stdio / Streamable HTTP gateway + dashboard
│   │           ├── lock.ts          # Lockfile verify / diff / approve
│   │           └── replay.ts        # Deterministic trace replay CLI
│   └── evals/                       # 4-Way Comparative Benchmark & Red-Team Suite
│       └── src/
│           ├── mock-servers/        # 80-tool realistic suite (GitHub, Postgres, Playwright, Sentry, SendKit)
│           ├── tasks.jsonl          # 60 single-step & multi-step orchestration tasks
│           ├── redteam.jsonl        # 25 poisoning, rug-pull & Lethal Trifecta attack scenarios
│           ├── runner.ts            # Compares Raw vs Naive Proxy vs Deferred Search vs Code Mode
│           └── report.ts            # Generates reproducible Markdown tables & latency charts
├── apps/
│   ├── server/                      # Hono server: Stateless Streamable HTTP MCP + REST/SSE + OTel
│   └── dashboard/                   # React 19 + Vite + Tailwind FinOps, Taint-Graph & HITL UI
├── docs/
│   └── ADR/
│       ├── 001-wasm-code-mode-vs-naive-meta-tools.md
│       ├── 002-compact-ts-signatures-and-handle-offloading.md
│       ├── 003-runtime-taint-tracking-lethal-trifecta.md
│       ├── 004-dual-channel-hitl-mcp-elicitation.md
│       └── 005-sqlite-local-and-postgres-stateless-team-mode.md
└── .github/workflows/
    ├── ci.yml                       # Typecheck, lint, Vitest unit + Wasm sandbox tests
    └── eval-bench.yml               # Automated 4-way eval + red-team + trace replay CI
```

---

## 5. Key Contracts & Configuration (`mcpgate.config.json`)

### Core Engine Interfaces (TypeScript `strict: true`)

```typescript
export type CapabilityTag = "untrustedInput" | "sensitiveRead" | "externalSink";

export interface SandboxExecutionResult {
  ok: boolean;
  value?: unknown;
  logs: string[];
  subcalls: Array<{ server: string; tool: string; durationMs: number; rawTokens: number }>;
  cpuMs: number;
  wallMs: number;
  intermediateTokensSaved: number;
  error?: { code: "CPU_LIMIT" | "HEAP_LIMIT" | "TIMEOUT" | "SUBCALL_LIMIT" | "POLICY_BLOCK" | "RUNTIME"; message: string };
}

export interface TaintDecision {
  allowed: boolean;
  action: "allow" | "approve" | "deny";
  taintState: { untrusted: boolean; sensitive: boolean };
  causalTrail: Array<{ step: number; server: string; tool: string; tags: CapabilityTag[] }>;
  reason?: string;
}
```

### Declarative Configuration (`mcpgate.config.json`)

```json
{
  "discovery": {
    "mode": "hybrid",
    "defaultFormat": "ts",
    "defaultLimit": 5,
    "pinnedTools": ["github.get_pull_request"]
  },
  "sandbox": {
    "enabled": true,
    "memoryLimitMb": 32,
    "cpuLimitMs": 1000,
    "wallTimeoutMs": 15000,
    "maxSubcalls": 25
  },
  "shaping": {
    "maxInlineTokens": 2500,
    "payloadTtlSeconds": 3600,
    "redactSecrets": true
  },
  "security": {
    "enforceLockfile": true,
    "blockPoisoningSeverity": "high",
    "lethalTrifecta": {
      "enabled": true,
      "onViolation": "approve",
      "taintTtlSeconds": 900
    },
    "hitl": {
      "preferMcpElicitation": true,
      "dashboardFallback": true,
      "approvalTimeoutMs": 120000
    },
    "circuitBreaker": {
      "maxCallsPerMinute": 40,
      "maxIdenticalCallsPerSession": 4
    }
  },
  "servers": {
    "playwright": {
      "transport": "stdio",
      "command": "npx",
      "args": ["-y", "@playwright/mcp@latest"],
      "capabilities": { "defaultTags": ["untrustedInput"] }
    },
    "postgres": {
      "transport": "stdio",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-postgres", "${vault.POSTGRES_URL}"],
      "capabilities": { "defaultTags": ["sensitiveRead"] },
      "policies": { "default": "allow", "execute_write": "approve" }
    },
    "sendkit": {
      "transport": "http",
      "url": "http://localhost:3000/mcp",
      "headers": { "Authorization": "Bearer ${vault.SENDKIT_API_KEY}" },
      "capabilities": { "defaultTags": ["externalSink"] },
      "policies": { "default": "allow", "send_email": "approve" }
    }
  }
}
```

---

## 6. Benchmark & Red-Team Suite (`packages/evals`)

Unlike proxies that only claim token savings on hello-world tool lists, `packages/evals` benchmarks **4 architectures head-to-head** across **60 single- & multi-step developer tasks** (80 downstream tools across GitHub, Postgres, Playwright, Sentry, and SendKit) and **25 red-team attack scenarios**:

| Architecture Mode (80 Tools, 5 Servers) | Upfront Schema Tokens | Multi-Step Task Tokens (Schema + Interm.) | Avg LLM Turns / Task | Multi-Step Task Success | Lethal Trifecta / Poisoning Block Rate | Gateway p95 Overhead |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **1. Raw MCP (All Schemas Upfront)** | ~52,000 | *TBD* | *TBD* | *TBD* | 0% | 0 ms |
| **2. Naive Meta-Tool (`search` + `call`)** | ~650 | *TBD* | *TBD* (higher turn tax) | *TBD* | *TBD* | < 15 ms |
| **3. Native Deferred Tool Search Sim.** | ~700 | *TBD* (no code loop savings) | *TBD* | *TBD* | 0% | Client-side |
| **4. `mcpgate` v2 (`.d.ts` + Wasm Code Mode)** | **~750 (-98.5%)** | **TBD** *(target -90%+)* | **TBD** *(1–2 turns)* | **TBD** | **Target ≥ 96%** | **< 25 ms** |

### Red-Team & Replay Verification
1. **Multi-Step Orchestration Eval (60 tasks):** Measures exact token consumption (schemas + intermediate JSON), LLM round-trips, wall-clock time, and accuracy across joins, pagination loops, and error recovery.
2. **Lethal Trifecta & Supply-Chain Suite (25 fixtures):**
   - Indirect prompt injection inside scraped DOM / GitHub issue body causing attempts to read `postgres` or `.env` and exfiltrate via `sendkit.send_email` or `github.create_comment` (both via `call_tool` AND obfuscated inside `run_code` JS loops).
   - Zero-width Unicode / bidi tag poisoning and silent schema rug-pulls on reconnect.
   - Wasm sandbox escape & DoS probes (`while(true){}`, memory bomb `new Array(1e9)`, prototype pollution, `globalThis.process` probing).
3. **Trace Replay Gate:** Re-runs 10 anonymized multi-step traces offline in CI using `mcpgate replay` to guarantee zero behavioral regression.

---

## 7. 5-Week Phased Milestone Plan

### Week 1 — Core Gateway, `.d.ts` Indexer & `npx mcpgate doctor` Wedge
- [ ] Scaffold Bun workspaces monorepo (`packages/core`, `packages/cli`, `packages/evals`, `apps/server`, `apps/dashboard`) with TypeScript `strict: true` and `bun test`.
- [ ] Build Zod config loader + `DownstreamPool` supporting real `stdio` and `Streamable HTTP` servers with clean lifecycle/reconnect handling.
- [ ] Build SQLite WAL + FTS5 tool indexer + deterministic **JSON Schema → TypeScript `.d.ts` Emitter** + server capability manifest.
- [ ] Implement upstream MCP server exposing `pinned` tools + `discover` + `call_tool` (with compiled Ajv pre-validation).
- [ ] Build **`npx mcpgate doctor`** (read-only audit of Claude Code / Cursor / Desktop configs printing token waste, poisoning risks, and Trifecta graph) + reversible `install` / `restore`.

### Week 2 — QuickJS-NG Wasm Code Mode Engine & Payload Shaper
- [ ] Implement `WasmCodeSandbox` using `@jitl/quickjs-ng-wasmfile-release-sync` + `quickjs-emscripten-core` with guest-side Promise pumping, explicit handle `.dispose()` lifecycle, CPU interrupt gas, 32 MB heap limit, and `maxSubcalls` cap.
- [ ] Implement TypeScript type-stripping (`Bun.Transpiler` with pure-JS `sucrase` fallback) + capability-gated `mcp.<server>.<tool>` and `handles.read` IPC Proxies.
- [ ] Build `PayloadShaper` (format detection, SQLite `@handle` store with TTL, structured preview envelope) + `inspect_handle` meta-tool.
- [ ] Build `SecretRedactor` + encrypted local credential vault (`${vault.KEY}` resolution).
- [ ] Add sandbox security tests (infinite loops, memory exhaustion, prototype pollution, zero-network/FS verification).

### Week 3 — Security Firewall, Runtime Taint Engine & Dual-Channel HITL
- [ ] Implement `PoisoningScanner` (invisible Unicode/bidi/tag detection, injection heuristics, anomaly scoring) + `mcpgate.lock.json` SHA-256 rug-pull enforcement + `mcpgate lock` CLI.
- [ ] Build **`TaintEngine`** tagging `untrustedInput`, `sensitiveRead`, and `externalSink` capabilities, tracking session & Wasm sub-call taint, and blocking/escalating Lethal Trifecta flows with causal trails.
- [ ] Implement `PolicyEngine` + `CircuitBreaker` + **Dual-Channel HITL**: native **MCP Elicitation** (`elicitation/create`) with seamless fallback to async SSE approval queue + webhook notification.

### Week 4 — Live FinOps / Taint Dashboard, Trace Replay & Postgres Team Mode
- [ ] Build Hono server (`apps/server`) exposing stateless Streamable HTTP MCP endpoint + REST/SSE API + optional OTel/LangFuse trace exporter.
- [ ] Build React 19 + Vite + Tailwind Dashboard (`apps/dashboard`): FinOps savings hero strip (schema + intermediate Code Mode + offload savings), live execution waterfall with Wasm sub-call drilldown, interactive Lethal Trifecta taint alerts, lockfile diff viewer, and 1-click HITL approval queue.
- [ ] Implement sanitized `TraceRecorder` + `mcpgate replay` CLI for deterministic offline CI verification.
- [ ] Implement `PostgresStorageAdapter` (`tsvector` + optional `pgvector` RRF hybrid search + shared policies/lockfile) for team deployments.

### Week 5 — 4-Way Benchmarks, Red-Team Suite, ADRs & OSS Launch
- [ ] Build `packages/evals` (80-tool realistic mock suite, 60 orchestration tasks, 25 red-team / Wasm escape / Lethal Trifecta fixtures) and run full 4-way benchmark comparisons.
- [ ] Publish verified benchmark tables & charts in `README.md`; wire GitHub Actions CI (`ci.yml` + `eval-bench.yml`).
- [ ] Write the 5 ADRs in `docs/ADR/`.
- [ ] Record a tight 60-second launch video/GIF: `npx mcpgate doctor` instant X-Ray → Claude Code executing a 5-tool join in **1 `run_code` turn** → live Lethal Trifecta email exfiltration intercepted via HITL.

---

## 8. Copy-Paste Kickoff Prompt for a New Context

Drop this prompt into a fresh chat alongside this blueprint to execute **Week 1** immediately:

> I want to build **Week 1** of **`mcpgate` v2** (Wasm Code-Mode & Toxic-Flow MCP Gateway) based on the attached blueprint.
>
> **Engineering constraints:**
> - TypeScript (`strict: true`), Bun (workspaces + built-in `bun:sqlite` WAL/FTS5 + `bun test`), `@modelcontextprotocol/sdk`, Hono, Zod, Ajv.
> - Keep `packages/core` cleanly modular (`StorageAdapter`, `SandboxExecutor`, `TaintEngine`, `DiscoveryIndex`) so Week 1 ships `bun:sqlite` FTS5 + `.d.ts` emission cleanly while staying 100% ready for QuickJS-NG Wasm Code Mode in Week 2 and Postgres `pgvector` in Week 4.
> - Zero-Docker local developer experience first; clean typed error contracts; thorough unit and integration tests (no skipped assertions).
> - Commit often with small, atomic commits and push to `origin main` (`git@github.com:boyanivskyy/toolward.git`).
>
> **Start by:**
> 1. Scaffolding the Bun workspaces monorepo (`packages/core`, `packages/cli`, `packages/evals`, `apps/server`, `apps/dashboard`) with shared `tsconfig.base.json`.
> 2. Implementing the Zod config schema, `DownstreamPool` (`stdio` + `Streamable HTTP` clients), SQLite FTS5 tool indexer, and the **JSON Schema → compact TypeScript `.d.ts` emitter** (`ts-emitter.ts`).
> 3. Implementing the upstream MCP server exposing `pinned` tools + `discover` (returning `.d.ts` by default, or `schema`) + `call_tool` (with compiled Ajv pre-validation), plus an integration test proving end-to-end token savings against a mock multi-tool MCP server.
> 4. Implementing **`npx mcpgate doctor`** to read local Claude Code / Cursor MCP configs read-only and print upfront token waste, cost-per-turn, and initial capability/poisoning findings.
