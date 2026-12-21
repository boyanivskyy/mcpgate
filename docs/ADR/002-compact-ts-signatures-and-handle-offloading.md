# ADR-002: Compact TypeScript `.d.ts` Signatures & SQLite `@handle` Payload Offloading

- **Status:** Accepted
- **Date:** 2026-12-21
- **Implementation:** `packages/core/src/index/ts-emitter.ts`, `packages/core/src/shaper/offload.ts`, `packages/core/src/shaper/inspector.ts`, `packages/core/src/shaper/redactor.ts`

## Context

Even when tools are discovered lazily, returning raw **JSON Schema** blobs wastes tokens on structural boilerplate (`"type": "object"`, `"properties": {...}`, `"additionalProperties": false`, repetitive keys). Worse, downstream tools frequently return oversized raw responses (260-line CI logs, 100-event Sentry dumps, 120-row SQL samples, DOM snapshots) that blow out the model's context window in a single call.

## Decision

### 1. Deterministic JSON Schema → Compact TypeScript `.d.ts` Compiler

`discover({ query, format: "ts" })` defaults to compiling matched tool schemas into concise `declare namespace mcp { namespace <server> { ... } }` TypeScript signatures:

- Converts `properties`, `required`, enums, unions (`anyOf`/`oneOf`), arrays, tuples, and local `$ref` definitions with cycle guards into idiomatic TS interfaces/signatures.
- Strips JSDoc breakout sequences (`*/`) and sanitizes reserved/hyphenated identifiers so downstream descriptions cannot corrupt generated TypeScript.
- Preserves an explicit escape hatch (`format: "schema"`) for clients or debugging flows that require raw JSON Schema.
- Compiled Ajv validators (`packages/core/src/downstream/validator.ts`) still enforce full JSON Schema constraints (including `ajv-formats` such as `email` and `uri`) before dispatching any downstream call, returning actionable field-level error hints on mismatch.

### 2. Secret Redaction + SQLite `@handle_<id>` Payload Offloading

Every downstream payload (and `run_code` return value) passes through a two-stage shaping pipeline before returning to the LLM:

1. **Pre-LLM `SecretRedactor`:** Recursively scrubs AWS access keys (`AKIA...`), GitHub PATs (`ghp_...`/`github_pat_...`), API bearer keys (`sk-...`/`sk-proj-...`), JWTs, PEM private keys, and credentialed database URLs _before_ storing handles or returning inline text.
2. **Threshold Offloading (`shaping.maxInlineTokens`, default `2500`):** If the redacted payload exceeds the token budget, `PayloadShaper` stores the full sanitized payload in SQLite with a configurable TTL (`payloadTtlSeconds`, default `3600`) and returns a compact structured preview envelope containing a `@handle_<id>` reference, top-level schema/count metadata, and a short sample.
3. **Targeted Inspection (`inspect_handle` and `handles.read`):** The LLM can slice offloaded payloads via `inspect_handle({ handle, jsonPath, grep, offset, limit })` or process the entire handle inside Wasm via `await handles.read(handle)` without ever copying the raw payload into LLM context.

## Consequences

### Positive

- `.d.ts` emission cuts discovery payload size substantially compared to JSON Schema while giving LLMs exact TypeScript types directly usable inside `run_code`.
- On `large_payload_filter` tasks in `packages/evals`, combining Wasm filtering and `@handle` offloading reduces average task context tokens by **-93.3%** (`12,693 → 847` tokens).
- Secrets returned by misconfigured downstream servers never leak into the LLM prompt or persistent trace logs.

### Trade-offs

- Extremely exotic JSON Schema features (e.g., remote external `$ref` URLs or `patternProperties` regex nuances) degrade gracefully to `Record<string, unknown>` in `.d.ts`, while Ajv continues to validate the full schema at runtime.
