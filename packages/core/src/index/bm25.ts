import type { StorageAdapter } from '../storage/adapter';
import type { DiscoverQuery, DiscoverResult, ServerDirectoryEntry, ToolRecord } from '../types';
import { estimateTokens } from './tokenizer';
import { emitToolsDeclaration } from './ts-emitter';

export interface BM25DiscoveryIndexOptions {
  storage: StorageAdapter;
  defaultFormat?: 'ts' | 'schema';
  defaultLimit?: number;
}

/**
 * DiscoveryIndex powered by SQLite FTS5 BM25 search and compact TypeScript `.d.ts` emission.
 */
export class BM25DiscoveryIndex {
  private readonly storage: StorageAdapter;
  private readonly defaultFormat: 'ts' | 'schema';
  private readonly defaultLimit: number;

  constructor(options: BM25DiscoveryIndexOptions) {
    this.storage = options.storage;
    this.defaultFormat = options.defaultFormat ?? 'ts';
    this.defaultLimit = options.defaultLimit ?? 5;
  }

  async indexServerTools(server: string, tools: ToolRecord[]): Promise<void> {
    await this.storage.upsertServerTools(server, tools);
  }

  async removeServer(server: string): Promise<void> {
    await this.storage.removeServerTools(server);
  }

  async getServerDirectory(): Promise<ServerDirectoryEntry[]> {
    return this.storage.getServerDirectory();
  }

  async getTotalToolCount(): Promise<number> {
    const tools = await this.storage.listTools();
    return tools.length;
  }

  async getTotalSchemaTokens(): Promise<number> {
    const tools = await this.storage.listTools();
    return tools.reduce((sum, tool) => sum + tool.schemaTokens, 0);
  }

  async discover(query: DiscoverQuery): Promise<DiscoverResult> {
    const format = query.format ?? this.defaultFormat;
    const limit = query.limit ?? this.defaultLimit;

    const [hits, totalIndexed] = await Promise.all([
      this.storage.searchTools({
        query: query.query,
        server: query.server,
        limit,
      }),
      this.getTotalToolCount(),
    ]);

    const matchedTools = hits.map((hit) => hit.tool);
    const baselineSchemaTokens = matchedTools.reduce((sum, tool) => sum + tool.schemaTokens, 0);

    const content =
      format === 'ts'
        ? emitToolsDeclaration(matchedTools)
        : JSON.stringify(
            matchedTools.map((tool) => ({
              server: tool.server,
              name: tool.name,
              description: tool.description,
              inputSchema: tool.inputSchema,
              capabilities: tool.capabilities,
            })),
            null,
            2,
          );

    const matches = hits.map(({ tool, score }) => ({
      server: tool.server,
      name: tool.name,
      fullName: tool.fullName,
      score,
      description: tool.description,
      capabilities: tool.capabilities,
      ...(format === 'ts'
        ? { declaration: emitToolsDeclaration([tool]) }
        : { inputSchema: tool.inputSchema }),
    }));

    return {
      format,
      query: query.query,
      totalIndexed,
      matches,
      content,
      returnedTokens: estimateTokens(content),
      baselineSchemaTokens,
    };
  }
}
