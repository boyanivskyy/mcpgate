import { describe, expect, test } from 'bun:test';
import {
  PayloadShaper,
  SQLiteStorageAdapter,
  inspectStoredHandle,
  redactSecrets,
} from '../src/index';

describe('SecretRedactor, PayloadShaper, and inspectStoredHandle', () => {
  test('scrubs AWS keys, GitHub PATs, API keys, JWTs, PEM keys, and DB URLs recursively', () => {
    const input = {
      aws: 'AKIAIOSFODNN7EXAMPLE',
      gh: 'token ghp_1234567890abcdef1234567890abcd',
      openai: 'sk-proj-abcdefghijklmnopqrstuvwx',
      db: 'postgres://admin:supersecret@db.internal:5432/prod',
      nested: [
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
        '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA...\n-----END RSA PRIVATE KEY-----',
      ],
    };

    const result = redactSecrets(input);
    const serialized = JSON.stringify(result.value);

    expect(result.redactedCount).toBe(6);
    expect(serialized).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(serialized).not.toContain('ghp_1234567890abcdef');
    expect(serialized).not.toContain('sk-proj-abcdefgh');
    expect(serialized).not.toContain('supersecret');
    expect(serialized).not.toContain('dozjgNryP4J3');
    expect(serialized).not.toContain('MIIEpAIBAAKCAQEA');
    expect(serialized).toContain('[REDACTED:AWS_ACCESS_KEY]');
    expect(serialized).toContain('[REDACTED:GITHUB_TOKEN]');
    expect(serialized).toContain('[REDACTED:DATABASE_CREDENTIAL_URI]');
    expect(serialized).toContain('[REDACTED:PEM_PRIVATE_KEY]');
  });

  test('offloads oversized JSON array into SQLite handle store and slices with jsonPath, grep, offset, limit', async () => {
    const storage = new SQLiteStorageAdapter({ path: ':memory:' });
    const shaper = new PayloadShaper({
      store: storage,
      maxInlineTokens: 150,
      ttlSeconds: 300,
    });

    try {
      const largePayload = {
        meta: { page: 1 },
        items: Array.from({ length: 50 }, (_, idx) => ({
          id: idx + 1,
          email: idx % 10 === 0 ? `vip${idx}@acme.com` : `user${idx}@example.com`,
          notes: 'Detailed customer support ticket history '.repeat(6),
        })),
      };

      const shaped = await shaper.shape(largePayload);
      expect(shaped.offloaded).toBe(true);
      if (!shaped.offloaded) return;

      expect(shaped.envelope.handle).toMatch(/^@handle_[0-9a-f]{8}$/);
      expect(shaped.envelope.format).toBe('json_object');
      expect(shaped.envelope.returnedTokens).toBeLessThan(shaped.originalTokens);

      const emails = await inspectStoredHandle(storage, {
        handle: shaped.envelope.handle,
        jsonPath: '$.items[*].email',
        grep: 'acme.com',
        offset: 1,
        limit: 2,
      });

      expect(emails.totalCount).toBe(5);
      expect(emails.returnedCount).toBe(2);
      expect(emails.data).toEqual(['vip10@acme.com', 'vip20@acme.com']);
    } finally {
      await storage.close();
    }
  });

  test('expires handles cleanly after TTL', async () => {
    const storage = new SQLiteStorageAdapter({ path: ':memory:' });
    const shaper = new PayloadShaper({
      store: storage,
      maxInlineTokens: 10,
      ttlSeconds: 0,
    });

    try {
      const shaped = await shaper.shape({
        blob: 'a very long string '.repeat(30),
      });
      expect(shaped.offloaded).toBe(true);
      if (!shaped.offloaded) return;

      await expect(
        inspectStoredHandle(storage, { handle: shaped.envelope.handle }),
      ).rejects.toThrow(/not found or has expired/i);
    } finally {
      await storage.close();
    }
  });
});
