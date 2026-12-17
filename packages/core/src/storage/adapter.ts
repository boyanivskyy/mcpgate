import type { ServerDirectoryEntry, ToolRecord, ToolSearchHit } from '../types';

export interface SearchToolsOptions {
  query: string;
  server?: string;
  limit?: number;
}

/**
 * Storage backend contract for mcpgate.
 * Week 1 implements SQLiteStorageAdapter (bun:sqlite WAL + FTS5).
 * Week 4 adds PostgresStorageAdapter (tsvector + pgvector RRF).
 */
export interface StorageAdapter {
  /**
   * Replaces or inserts all indexed tools for a downstream server.
   */
  upsertServerTools(server: string, tools: ToolRecord[]): Promise<void>;

  /**
   * Removes all indexed tools belonging to a downstream server.
   */
  removeServerTools(server: string): Promise<void>;

  /**
   * Searches indexed tools using full-text BM25 (or hybrid ranking in later phases).
   */
  searchTools(options: SearchToolsOptions): Promise<ToolSearchHit[]>;

  /**
   * Looks up a single indexed tool by server and tool name.
   */
  getTool(server: string, name: string): Promise<ToolRecord | undefined>;

  /**
   * Lists all indexed tools, optionally filtered by server name.
   */
  listTools(server?: string): Promise<ToolRecord[]>;

  /**
   * Returns aggregate server capability entries for cold-start instructions.
   */
  getServerDirectory(): Promise<ServerDirectoryEntry[]>;

  /**
   * Releases database connections and resources.
   */
  close(): Promise<void>;
}
