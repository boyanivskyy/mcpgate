import type { DiscoverQuery, DiscoverResult, ServerDirectoryEntry, ToolRecord } from '../types';

/**
 * Progressive tool discovery index contract.
 * Week 1 implements SQLite BM25/FTS5 search with compact `.d.ts` emission;
 * Week 4 layers optional dense vector RRF fusion on top of the same contract.
 */
export interface DiscoveryIndex {
  indexServerTools(server: string, tools: ToolRecord[]): Promise<void>;
  removeServer(server: string): Promise<void>;
  discover(query: DiscoverQuery): Promise<DiscoverResult>;
  getServerDirectory(): Promise<ServerDirectoryEntry[]>;
  getTotalToolCount(): Promise<number>;
  getTotalSchemaTokens(): Promise<number>;
}
