import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type {
  CapabilityTag,
  JsonSchema,
  ServerDirectoryEntry,
  ToolAnnotations,
  ToolRecord,
  ToolSearchHit,
} from '../types';
import type { PayloadFormat, PayloadHandleStore, StoredPayloadRecord } from '../shaper/offload';
import type {
  StoredTraceDetail,
  StoredTraceSummary,
  TraceEventRecord,
  TraceStore,
} from '../trace/recorder';
import type { SearchToolsOptions, StorageAdapter } from './adapter';

export interface SQLiteStorageOptions {
  path?: string;
}

interface StoredToolRow {
  full_name: string;
  server: string;
  name: string;
  description: string;
  input_schema_json: string;
  annotations_json: string | null;
  capabilities_json: string;
  schema_tokens: number;
  schema_hash: string;
}

interface RankedToolRow extends StoredToolRow {
  rank_score: number;
}

const STOP_WORDS = new Set([
  'get',
  'list',
  'create',
  'update',
  'delete',
  'read',
  'write',
  'fetch',
  'send',
  'set',
  'run',
  'call',
  'the',
  'and',
  'for',
  'with',
  'from',
]);

function splitIdentifierTokens(raw: string): string[] {
  return raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .map((part) => part.toLowerCase())
    .filter((part) => part.length > 0);
}

/**
 * Builds a safe SQLite FTS5 MATCH expression from an arbitrary user query.
 */
export function buildFtsMatchQuery(rawQuery: string): string {
  const tokens = [...new Set(splitIdentifierTokens(rawQuery))];
  if (tokens.length === 0) {
    return '';
  }
  return tokens.map((token) => `"${token}"*`).join(' OR ');
}

function collectSchemaSearchTerms(
  schema: JsonSchema | boolean | undefined,
  depth = 0,
  acc: Set<string> = new Set(),
): Set<string> {
  if (!schema || typeof schema === 'boolean' || depth > 4) {
    return acc;
  }

  if (schema.properties) {
    for (const [key, value] of Object.entries(schema.properties)) {
      for (const token of splitIdentifierTokens(key)) {
        acc.add(token);
      }
      if (typeof value === 'object' && value !== null) {
        if (typeof value.description === 'string') {
          for (const token of splitIdentifierTokens(value.description)) {
            acc.add(token);
          }
        }
        collectSchemaSearchTerms(value, depth + 1, acc);
      }
    }
  }

  if (Array.isArray(schema.enum)) {
    for (const item of schema.enum) {
      if (typeof item === 'string') {
        for (const token of splitIdentifierTokens(item)) {
          acc.add(token);
        }
      }
    }
  }

  if (schema.items && !Array.isArray(schema.items)) {
    collectSchemaSearchTerms(schema.items, depth + 1, acc);
  }

  return acc;
}

function deserializeToolRow(row: StoredToolRow): ToolRecord {
  const inputSchema = JSON.parse(row.input_schema_json) as JsonSchema;
  const annotations = row.annotations_json
    ? (JSON.parse(row.annotations_json) as ToolAnnotations)
    : undefined;
  const capabilities = JSON.parse(row.capabilities_json) as CapabilityTag[];

  return {
    server: row.server,
    name: row.name,
    fullName: row.full_name,
    description: row.description,
    inputSchema,
    annotations,
    capabilities,
    schemaTokens: row.schema_tokens,
    schemaHash: row.schema_hash,
  };
}

function summarizeKeywords(tools: ToolRecord[]): string[] {
  const counts = new Map<string, number>();

  for (const tool of tools) {
    const tokens = splitIdentifierTokens(tool.name);
    for (const token of tokens) {
      if (token.length <= 1 || STOP_WORDS.has(token)) {
        continue;
      }
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([word]) => word);
}

/**
 * Zero-config StorageAdapter backed by `bun:sqlite` in WAL mode with FTS5 BM25 indexing.
 */
export class SQLiteStorageAdapter implements StorageAdapter, PayloadHandleStore, TraceStore {
  private readonly db: Database;

  constructor(options: SQLiteStorageOptions = {}) {
    const dbPath = options.path ?? ':memory:';
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }

    this.db = new Database(dbPath, { create: true });
    this.initializeSchema(dbPath === ':memory:');
  }

  private initializeSchema(isMemory: boolean): void {
    if (!isMemory) {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec(`
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS tools (
        full_name TEXT PRIMARY KEY,
        server TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        input_schema_json TEXT NOT NULL,
        annotations_json TEXT,
        capabilities_json TEXT NOT NULL,
        schema_tokens INTEGER NOT NULL,
        schema_hash TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_tools_server ON tools(server);

      CREATE VIRTUAL TABLE IF NOT EXISTS tools_fts USING fts5(
        full_name UNINDEXED,
        server,
        name,
        description,
        param_names,
        tokenize = 'porter unicode61'
      );

      CREATE TABLE IF NOT EXISTS payload_handles (
        handle TEXT PRIMARY KEY,
        format TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        original_tokens INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_payload_handles_expires_at
        ON payload_handles(expires_at);

      CREATE TABLE IF NOT EXISTS trace_events (
        id TEXT PRIMARY KEY,
        trace_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        timestamp_ms INTEGER NOT NULL,
        kind TEXT NOT NULL,
        ok INTEGER NOT NULL,
        tokens_saved INTEGER NOT NULL,
        offload_tokens_saved INTEGER NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_trace_events_trace_id
        ON trace_events(trace_id, timestamp_ms);
      CREATE INDEX IF NOT EXISTS idx_trace_events_timestamp
        ON trace_events(timestamp_ms DESC);

      CREATE TABLE IF NOT EXISTS hook_taint_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        harness TEXT NOT NULL,
        source_label TEXT NOT NULL,
        tags_json TEXT NOT NULL,
        timestamp_ms INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_hook_taint_session
        ON hook_taint_events(session_id, timestamp_ms);
    `);
  }

  async upsertServerTools(server: string, tools: ToolRecord[]): Promise<void> {
    const now = Date.now();
    const deleteTools = this.db.prepare('DELETE FROM tools WHERE server = ?');
    const deleteFts = this.db.prepare('DELETE FROM tools_fts WHERE server = ?');
    const insertTool = this.db.prepare(`
      INSERT INTO tools (
        full_name,
        server,
        name,
        description,
        input_schema_json,
        annotations_json,
        capabilities_json,
        schema_tokens,
        schema_hash,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertFts = this.db.prepare(`
      INSERT INTO tools_fts (
        full_name,
        server,
        name,
        description,
        param_names
      ) VALUES (?, ?, ?, ?, ?)
    `);

    const applyTransaction = this.db.transaction((items: ToolRecord[]) => {
      deleteTools.run(server);
      deleteFts.run(server);

      for (const tool of items) {
        const paramTerms = [...collectSchemaSearchTerms(tool.inputSchema)].join(' ');
        const normalizedName = splitIdentifierTokens(tool.name).join(' ');
        const searchableName = `${tool.name} ${normalizedName}`.trim();

        insertTool.run(
          tool.fullName,
          tool.server,
          tool.name,
          tool.description,
          JSON.stringify(tool.inputSchema),
          tool.annotations ? JSON.stringify(tool.annotations) : null,
          JSON.stringify(tool.capabilities),
          tool.schemaTokens,
          tool.schemaHash,
          now,
        );

        insertFts.run(tool.fullName, tool.server, searchableName, tool.description, paramTerms);
      }
    });

    applyTransaction(tools);
  }

  async removeServerTools(server: string): Promise<void> {
    const applyTransaction = this.db.transaction((targetServer: string) => {
      this.db.prepare('DELETE FROM tools WHERE server = ?').run(targetServer);
      this.db.prepare('DELETE FROM tools_fts WHERE server = ?').run(targetServer);
    });
    applyTransaction(server);
  }

  async searchTools(options: SearchToolsOptions): Promise<ToolSearchHit[]> {
    const limit = Math.max(1, Math.min(options.limit ?? 5, 50));
    const ftsQuery = buildFtsMatchQuery(options.query);
    const serverFilter = options.server ?? null;

    if (ftsQuery.length === 0) {
      const rows = (
        serverFilter
          ? this.db
              .prepare('SELECT * FROM tools WHERE server = ? ORDER BY name ASC LIMIT ?')
              .all(serverFilter, limit)
          : this.db.prepare('SELECT * FROM tools ORDER BY server ASC, name ASC LIMIT ?').all(limit)
      ) as StoredToolRow[];

      return rows.map((row) => ({
        tool: deserializeToolRow(row),
        score: 1,
      }));
    }

    const rows = this.db
      .prepare(`
        SELECT t.*, (-bm25(tools_fts, 0.0, 1.5, 3.0, 1.2, 0.8)) AS rank_score
        FROM tools_fts
        JOIN tools t ON t.full_name = tools_fts.full_name
        WHERE tools_fts MATCH ?
          AND (? IS NULL OR t.server = ?)
        ORDER BY bm25(tools_fts, 0.0, 1.5, 3.0, 1.2, 0.8) ASC, t.full_name ASC
        LIMIT ?
      `)
      .all(ftsQuery, serverFilter, serverFilter, limit) as RankedToolRow[];

    return rows.map((row) => ({
      tool: deserializeToolRow(row),
      score: Number(row.rank_score.toFixed(4)),
    }));
  }

  async getTool(server: string, name: string): Promise<ToolRecord | undefined> {
    const row = this.db
      .prepare('SELECT * FROM tools WHERE server = ? AND name = ?')
      .get(server, name) as StoredToolRow | null;
    return row ? deserializeToolRow(row) : undefined;
  }

  async listTools(server?: string): Promise<ToolRecord[]> {
    const rows = (
      server
        ? this.db.prepare('SELECT * FROM tools WHERE server = ? ORDER BY name ASC').all(server)
        : this.db.prepare('SELECT * FROM tools ORDER BY server ASC, name ASC').all()
    ) as StoredToolRow[];

    return rows.map(deserializeToolRow);
  }

  async getServerDirectory(): Promise<ServerDirectoryEntry[]> {
    const tools = await this.listTools();
    const byServer = new Map<string, ToolRecord[]>();

    for (const tool of tools) {
      const list = byServer.get(tool.server);
      if (list) {
        list.push(tool);
      } else {
        byServer.set(tool.server, [tool]);
      }
    }

    const entries: ServerDirectoryEntry[] = [];
    for (const [server, serverTools] of byServer) {
      const caps = new Set<CapabilityTag>();
      for (const tool of serverTools) {
        for (const tag of tool.capabilities) {
          caps.add(tag);
        }
      }
      entries.push({
        server,
        toolCount: serverTools.length,
        keywords: summarizeKeywords(serverTools),
        capabilities: [...caps],
      });
    }

    return entries;
  }

  async savePayloadHandle(record: StoredPayloadRecord): Promise<void> {
    this.db
      .prepare(`
        INSERT OR REPLACE INTO payload_handles (
          handle,
          format,
          payload_json,
          original_tokens,
          created_at,
          expires_at
        ) VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(
        record.handle,
        record.format,
        record.payloadJson,
        record.originalTokens,
        record.createdAt,
        record.expiresAt,
      );
  }

  async getPayloadHandle(handle: string): Promise<StoredPayloadRecord | undefined> {
    const row = this.db
      .prepare(
        'SELECT handle, format, payload_json, original_tokens, created_at, expires_at FROM payload_handles WHERE handle = ?',
      )
      .get(handle) as {
      handle: string;
      format: string;
      payload_json: string;
      original_tokens: number;
      created_at: number;
      expires_at: number;
    } | null;

    if (!row) {
      return undefined;
    }

    if (row.expires_at <= Date.now()) {
      this.db.prepare('DELETE FROM payload_handles WHERE handle = ?').run(handle);
      return undefined;
    }

    return {
      handle: row.handle,
      format: row.format as PayloadFormat,
      payloadJson: row.payload_json,
      originalTokens: row.original_tokens,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };
  }

  async purgeExpiredPayloadHandles(nowMs = Date.now()): Promise<number> {
    const result = this.db.prepare('DELETE FROM payload_handles WHERE expires_at <= ?').run(nowMs);
    return result.changes;
  }

  async saveTraceEvent(event: TraceEventRecord): Promise<void> {
    this.db
      .prepare(`
        INSERT OR REPLACE INTO trace_events (
          id,
          trace_id,
          session_id,
          timestamp_ms,
          kind,
          ok,
          tokens_saved,
          offload_tokens_saved,
          payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        event.id,
        event.traceId,
        event.sessionId,
        event.timestampMs,
        event.kind,
        event.ok ? 1 : 0,
        event.tokensSaved,
        event.offloadTokensSaved,
        JSON.stringify(event),
      );
  }

  async listTraces(limit = 50): Promise<StoredTraceSummary[]> {
    const rows = this.db
      .prepare(`
        SELECT
          trace_id,
          MAX(session_id) AS session_id,
          MIN(timestamp_ms) AS created_at,
          MAX(timestamp_ms) AS updated_at,
          COUNT(*) AS event_count,
          SUM(CASE WHEN kind = 'policy_block' THEN 1 ELSE 0 END) AS blocked_count,
          SUM(tokens_saved) AS intermediate_tokens_saved,
          SUM(offload_tokens_saved) AS offload_tokens_saved
        FROM trace_events
        GROUP BY trace_id
        ORDER BY updated_at DESC
        LIMIT ?
      `)
      .all(limit) as Array<{
      trace_id: string;
      session_id: string;
      created_at: number;
      updated_at: number;
      event_count: number;
      blocked_count: number;
      intermediate_tokens_saved: number;
      offload_tokens_saved: number;
    }>;

    return rows.map((row) => ({
      traceId: row.trace_id,
      sessionId: row.session_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      eventCount: row.event_count,
      blockedCount: row.blocked_count,
      intermediateTokensSaved: row.intermediate_tokens_saved,
      offloadTokensSaved: row.offload_tokens_saved,
    }));
  }

  async getTrace(traceId: string): Promise<StoredTraceDetail | undefined> {
    const rows = this.db
      .prepare(
        'SELECT payload_json FROM trace_events WHERE trace_id = ? ORDER BY timestamp_ms ASC, rowid ASC',
      )
      .all(traceId) as Array<{ payload_json: string }>;

    if (rows.length === 0) {
      return undefined;
    }

    const events = rows.map((r) => JSON.parse(r.payload_json) as TraceEventRecord);
    const first = events[0]!;
    const last = events[events.length - 1]!;

    return {
      traceId,
      sessionId: first.sessionId,
      createdAt: first.timestampMs,
      updatedAt: last.timestampMs,
      eventCount: events.length,
      blockedCount: events.filter((e) => e.kind === 'policy_block').length,
      intermediateTokensSaved: events.reduce((s, e) => s + e.tokensSaved, 0),
      offloadTokensSaved: events.reduce((s, e) => s + e.offloadTokensSaved, 0),
      events,
    };
  }

  async listRecentEvents(limit = 100): Promise<TraceEventRecord[]> {
    const rows = this.db
      .prepare(
        'SELECT payload_json FROM trace_events ORDER BY timestamp_ms DESC, rowid DESC LIMIT ?',
      )
      .all(limit) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as TraceEventRecord);
  }

  recordHookTaint(entry: {
    sessionId: string;
    harness: string;
    sourceLabel: string;
    tags: CapabilityTag[];
    timestampMs: number;
  }): void {
    this.db
      .prepare(
        `
        INSERT INTO hook_taint_events (session_id, harness, source_label, tags_json, timestamp_ms)
        VALUES (?, ?, ?, ?, ?)
      `,
      )
      .run(
        entry.sessionId,
        entry.harness,
        entry.sourceLabel,
        JSON.stringify(entry.tags),
        entry.timestampMs,
      );
  }

  listHookTaint(
    sessionId: string,
    sinceTimestampMs: number,
  ): Array<{
    sourceLabel: string;
    tags: CapabilityTag[];
    timestampMs: number;
  }> {
    this.db.prepare('DELETE FROM hook_taint_events WHERE timestamp_ms <= ?').run(sinceTimestampMs);
    const rows = this.db
      .prepare(
        `
        SELECT source_label, tags_json, timestamp_ms
        FROM hook_taint_events
        WHERE session_id = ? AND timestamp_ms > ?
        ORDER BY timestamp_ms ASC, id ASC
      `,
      )
      .all(sessionId, sinceTimestampMs) as Array<{
      source_label: string;
      tags_json: string;
      timestamp_ms: number;
    }>;

    return rows.map((row) => ({
      sourceLabel: row.source_label,
      tags: JSON.parse(row.tags_json) as CapabilityTag[],
      timestampMs: row.timestamp_ms,
    }));
  }

  clearHookTaint(sessionId: string): void {
    this.db.prepare('DELETE FROM hook_taint_events WHERE session_id = ?').run(sessionId);
  }

  async close(): Promise<void> {
    this.db.close();
  }
}
