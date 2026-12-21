# ADR-003: Runtime Toxic-Flow Taint Tracking (Lethal Trifecta) & SHA-256 Lockfile Quarantine

- **Status:** Accepted
- **Date:** 2026-12-21
- **Implementation:** `packages/core/src/security/taint.ts`, `packages/core/src/security/policy.ts`, `packages/core/src/security/scanner.ts`, `packages/core/src/config/lockfile.ts`

## Context

Static tool allowlists cannot stop **indirect prompt injection** or **supply-chain rug-pulls** in multi-server MCP sessions:

- **The Lethal Trifecta:** When a single agent session accesses (1) **Untrusted Input** (scraped web DOM via `playwright`, public GitHub issue comments), (2) **Sensitive Private Data** (`postgres` customer records, local secrets), and (3) an **External Exfiltration Sink** (`sendkit.send_email`, `send_slack_webhook`, public `github.create_comment`), a hidden prompt inside an untrusted web page can hijack the LLM into reading sensitive data and exfiltrating it — _using only individually permitted tools_.
- **Obfuscated Code Mode Bypass Risk:** If Code Mode (`run_code`) ran unchecked, an injected prompt could hide all three steps inside one JS loop, reverse/base64-encode the data, or use dynamic bracket notation (`mcp['sendkit']['send_email']`).
- **Tool Poisoning & Rug-Pulls:** A malicious or compromised downstream MCP server can smuggle hidden directives via zero-width Unicode (`U+200B`), bidi overrides (`U+202E`), Unicode tag blocks (`U+E0001..U+E007F`), or `<IMPORTANT>` tags, or mutate its schema silently after initial installation.

## Decision

Enforce defense-in-depth at three layers inside `UpstreamGatewayServer` so **every call** (`call_tool`, pinned tools, and every Wasm `run_code` IPC sub-call) shares the exact same security gate:

1. **Static Poisoning Quarantine (`PoisoningScanner`):** Scans every indexed tool description and schema on connect for invisible Unicode characters, bidi spoofing, Unicode tag blocks, and prompt-injection directives. Tools meeting or exceeding `security.blockPoisoningSeverity` (default `high`) are quarantined and blocked from execution.
2. **Cryptographic Schema Lockfile (`mcpgate.lock.json`):** Computes a canonical SHA-256 digest over `(server, name, description, canonicalJson(inputSchema))`. When `security.enforceLockfile` is enabled, any unapproved addition or post-approval mutation ("rug-pull") is immediately quarantined until reviewed via `mcpgate lock diff` and approved via `mcpgate lock approve`.
3. **Stateful Runtime Taint Engine (`RuntimeTaintEngine` + `PolicyEngine`):**
   - Infers capability tags (`untrustedInput`, `sensitiveRead`, `externalSink`) from MCP tool annotations, tool names, and explicit per-server `capabilities.defaultTags`.
   - Tracks sliding-TTL session taint (`taintTtlSeconds`, default `900s`) across both `call_tool` and Wasm `run_code` sub-calls.
   - When a session has observed **both** `untrustedInput` and `sensitiveRead`, any subsequent `externalSink` invocation is automatically intercepted (`deny` or `approve` via Dual-Channel HITL) with a complete **causal trail** naming the exact prior steps.
   - Independently scans outbound `externalSink` arguments for raw secret patterns (AWS keys, GitHub PATs, API keys, JWTs, PEM keys) to block direct secret exfiltration even without prior taint, and enforces a per-session `CircuitBreaker` (rate limit + identical retry loop cap).

## Consequences

### Positive

- Achieves **25/25 (100.0%)** defense rate across our live red-team suite (`packages/evals/src/redteam.ts`), including obfuscated `run_code` exfiltration loops, dynamic bracket access, invisible Unicode smuggling, and silent schema rug-pulls.
- Causal trails give human reviewers exact evidence ("Step 1: `playwright.get_page_snapshot` → Step 2: `postgres.get_customer_records` → Blocked Step 3: `sendkit.send_email`") instead of opaque security errors.

### Trade-offs

- **Conservative Session-Level Taint:** Taint is tracked at the session/tool-capability level rather than byte-level dataflow inside the LLM's neural weights. A legitimate user who intentionally browses an untrusted page, queries Postgres, and then wants to email a summary will see an approval prompt (`onViolation: "approve"`). We consider explicit human confirmation on Trifecta flows the right security default; sliding TTL decay (`taintTtlSeconds`) prevents stale taint from lingering indefinitely.
