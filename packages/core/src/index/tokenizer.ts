const TOKEN_CHUNK_REGEX = /[A-Za-z0-9_]+|[^\sA-Za-z0-9_]/g;

/**
 * Deterministic, fast token estimator calibrated for JSON schemas, TypeScript signatures, and LLM payloads.
 * Counts subword-like identifier/numeric chunks (approx. 4 chars per token) plus punctuation tokens.
 */
export function estimateTokens(text: string): number {
  if (text.length === 0) {
    return 0;
  }

  let tokens = 0;
  const matches = text.match(TOKEN_CHUNK_REGEX);
  if (!matches) {
    return Math.ceil(text.length / 4);
  }

  for (const chunk of matches) {
    if (chunk.length <= 4) {
      tokens += 1;
    } else {
      tokens += Math.ceil(chunk.length / 4);
    }
  }

  return tokens;
}

/**
 * Estimates the token footprint of a JSON-serializable object.
 */
export function estimateJsonTokens(value: unknown): number {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    return 0;
  }
  return estimateTokens(serialized);
}
