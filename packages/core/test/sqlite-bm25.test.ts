import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BM25DiscoveryIndex,
  SQLiteStorageAdapter,
  buildFtsMatchQuery,
  computeToolSchemaHash,
  estimateJsonTokens,
  type ToolRecord,
} from '../src/index';

function makeTool(
  server: string,
  name: string,
  description: string,
  properties: Record<string, Record<string, unknown>>,
  required: string[] = [],
): ToolRecord {
  const inputSchema = {
    type: 'object',
    properties,
    required,
  };
  return {
    server,
    name,
    fullName: `${server}.${name}`,
    description,
    inputSchema,
    capabilities: [],
    schemaTokens: estimateJsonTokens({ name, description, inputSchema }),
    schemaHash: computeToolSchemaHash(server, name, description, inputSchema),
  };
}

describe('SQLiteStorageAdapter and BM25DiscoveryIndex', () => {
  test('sanitizes arbitrary FTS queries safely', () => {
    expect(buildFtsMatchQuery('github.list_issues (P0)!')).toBe(
      '"github"* OR "list"* OR "issues"* OR "p0"*',
    );
    expect(buildFtsMatchQuery('getPullRequest')).toBe('"get"* OR "pull"* OR "request"*');
    expect(buildFtsMatchQuery('   ***   ')).toBe('');
  });

  test('indexes tools into WAL SQLite FTS5 and returns compact .d.ts by default', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mcpgate-sqlite-'));
    const dbPath = join(dir, 'index.db');
    const storage = new SQLiteStorageAdapter({ path: dbPath });
    const index = new BM25DiscoveryIndex({ storage, defaultLimit: 3 });

    try {
      await index.indexServerTools('github', [
        makeTool(
          'github',
          'list_issues',
          'List repository issues filtered by labels and state',
          {
            owner: { type: 'string', description: 'Org or user' },
            repo: { type: 'string', description: 'Repository slug' },
            labels: { type: 'array', items: { type: 'string' } },
            state: { type: 'string', enum: ['open', 'closed'] },
          },
          ['owner', 'repo'],
        ),
        makeTool(
          'github',
          'create_pull_request',
          'Open a new pull request between branches',
          {
            owner: { type: 'string' },
            repo: { type: 'string' },
            title: { type: 'string' },
            head: { type: 'string' },
            base: { type: 'string' },
          },
          ['owner', 'repo', 'title', 'head', 'base'],
        ),
      ]);

      await index.indexServerTools('sendkit', [
        makeTool(
          'sendkit',
          'send_email',
          'Send a transactional email to a recipient',
          {
            to: { type: 'string', description: 'Recipient email address' },
            subject: { type: 'string' },
            html: { type: 'string' },
          },
          ['to', 'subject', 'html'],
        ),
      ]);

      const emailSearch = await index.discover({ query: 'recipient email' });
      expect(emailSearch.format).toBe('ts');
      expect(emailSearch.matches[0]?.fullName).toBe('sendkit.send_email');
      expect(emailSearch.content).toContain('declare namespace mcp.sendkit');
      expect(emailSearch.returnedTokens).toBeLessThan(emailSearch.baselineSchemaTokens);

      const schemaSearch = await index.discover({
        query: 'issues labels',
        server: 'github',
        format: 'schema',
      });
      expect(schemaSearch.format).toBe('schema');
      expect(schemaSearch.matches[0]?.fullName).toBe('github.list_issues');
      expect(schemaSearch.matches[0]?.inputSchema).toBeDefined();

      const emptyQuery = await index.discover({ query: '***', limit: 2 });
      expect(emptyQuery.matches.length).toBe(2);

      const directory = await index.getServerDirectory();
      expect(directory.map((d) => d.server)).toEqual(['github', 'sendkit']);
      expect(directory[0]?.toolCount).toBe(2);

      await index.removeServer('sendkit');
      expect(await index.getTotalToolCount()).toBe(2);
    } finally {
      await storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
