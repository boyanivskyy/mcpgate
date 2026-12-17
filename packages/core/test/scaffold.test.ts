import { describe, expect, test } from 'bun:test';
import { inferToolCapabilities } from '../src/index';

describe('core scaffold', () => {
  test('infers capability tags from MCP annotations and tool names', () => {
    const tags = inferToolCapabilities({
      server: 'sendkit',
      name: 'send_email',
      description: 'Send an outbound email',
      annotations: { readOnlyHint: false, openWorldHint: false },
    });
    expect(tags).toContain('externalSink');
  });
});
