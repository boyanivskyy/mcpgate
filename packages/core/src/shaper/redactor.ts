export interface RedactionSummary {
  kind: string;
  count: number;
}

export interface RedactResult<T> {
  value: T;
  redactions: RedactionSummary[];
  redactedCount: number;
}

const SECRET_RULES: Array<{ kind: string; regex: RegExp }> = [
  {
    kind: 'PEM_PRIVATE_KEY',
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
  },
  {
    kind: 'AWS_ACCESS_KEY',
    regex: /\bAKIA[0-9A-Z]{16}\b/g,
  },
  {
    kind: 'GITHUB_TOKEN',
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  },
  {
    kind: 'API_SECRET_KEY',
    regex:
      /\b(?:sk-ant-[A-Za-z0-9_-]{16,}|sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{16,}|sk_(?:live|test)_[A-Za-z0-9]{16,})\b/g,
  },
  {
    kind: 'SLACK_TOKEN',
    regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  },
  {
    kind: 'JWT',
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  },
  {
    kind: 'DATABASE_CREDENTIAL_URI',
    regex: /\b((?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s/]+):([^@\s/]+)@/gi,
  },
];

function redactStringInternal(input: string, counts: Map<string, number>): string {
  let output = input;

  for (const rule of SECRET_RULES) {
    rule.regex.lastIndex = 0;
    if (rule.kind === 'DATABASE_CREDENTIAL_URI') {
      output = output.replace(rule.regex, (_match, prefix: string) => {
        counts.set(rule.kind, (counts.get(rule.kind) ?? 0) + 1);
        return `${prefix}:[REDACTED:${rule.kind}]@`;
      });
    } else {
      output = output.replace(rule.regex, () => {
        counts.set(rule.kind, (counts.get(rule.kind) ?? 0) + 1);
        return `[REDACTED:${rule.kind}]`;
      });
    }
  }

  return output;
}

function redactUnknownInternal(value: unknown, counts: Map<string, number>, depth = 0): unknown {
  if (depth > 20 || value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return redactStringInternal(value, counts);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactUnknownInternal(item, counts, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactUnknownInternal(v, counts, depth + 1);
    }
    return out;
  }
  return value;
}

/**
 * Bidirectional secret scrubber removing leaked tokens, keys, JWTs, PEM blocks, and DB passwords
 * before payloads enter Wasm RAM, LLM context, or external sinks.
 */
export function redactSecrets<T>(value: T): RedactResult<T> {
  const counts = new Map<string, number>();
  const scrubbed = redactUnknownInternal(value, counts) as T;

  const redactions: RedactionSummary[] = [];
  let redactedCount = 0;
  for (const [kind, count] of counts) {
    redactions.push({ kind, count });
    redactedCount += count;
  }

  return {
    value: scrubbed,
    redactions,
    redactedCount,
  };
}
