import { describe, expect, test } from 'bun:test';
import { ToolArgumentValidator } from '../src/index';

describe('ToolArgumentValidator', () => {
  const tool = {
    fullName: 'sendkit.send_email',
    schemaHash: 'hash-v1',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', format: 'email' },
        subject: { type: 'string', minLength: 1 },
        priority: { type: 'string', enum: ['low', 'normal', 'high'] },
        retries: { type: 'integer', minimum: 0 },
      },
      required: ['to', 'subject'],
      additionalProperties: false,
    },
  };

  test('accepts valid arguments and rejects invalid payloads with field hints', () => {
    const validator = new ToolArgumentValidator();

    expect(
      validator.validate(tool, {
        to: 'ada@example.com',
        subject: 'Alert',
        priority: 'high',
        retries: 2,
      }).valid,
    ).toBe(true);

    const invalid = validator.validate(tool, {
      to: 'not-an-email',
      priority: 'urgent',
      retries: 'two',
      extra: true,
    });

    expect(invalid.valid).toBe(false);
    expect(invalid.summary).toContain('Missing required property "subject"');
    expect(invalid.summary).toContain('Value must match format "email"');
    expect(invalid.summary).toContain('Value must be one of: "low", "normal", "high"');
    expect(invalid.summary).toContain('Expected type integer');
    expect(invalid.summary).toContain('Unknown property "extra"');
  });

  test('recompiles when schemaHash changes', () => {
    const validator = new ToolArgumentValidator();
    const v1 = validator.validate(tool, { to: 'a@b.com', subject: 'Hi' });
    expect(v1.valid).toBe(true);

    const updated = {
      ...tool,
      schemaHash: 'hash-v2',
      inputSchema: {
        ...tool.inputSchema,
        required: ['to', 'subject', 'priority'],
      },
    };
    const v2 = validator.validate(updated, { to: 'a@b.com', subject: 'Hi' });
    expect(v2.valid).toBe(false);
    expect(v2.summary).toContain('Missing required property "priority"');
  });
});
