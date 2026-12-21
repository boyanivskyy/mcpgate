import type { PayloadHandleStore } from './offload';

export interface InspectHandleOptions {
  handle: string;
  jsonPath?: string;
  grep?: string;
  offset?: number;
  limit?: number;
}

export interface InspectHandleResult {
  handle: string;
  totalCount: number;
  returnedCount: number;
  offset: number;
  data: unknown;
}

function resolveSimpleJsonPath(root: unknown, rawPath: string): unknown {
  const trimmed = rawPath.trim().replace(/^\$\.?/, '');
  if (trimmed.length === 0) {
    return root;
  }

  const segments: string[] = [];
  for (const part of trimmed.split('.')) {
    const bracketMatches = part.matchAll(/([^[\]]+)|\[(\*|\d+)\]/g);
    for (const m of bracketMatches) {
      if (m[1]) segments.push(m[1]);
      if (m[2]) segments.push(`[${m[2]}]`);
    }
  }

  const step = (current: unknown, idx: number): unknown => {
    if (idx >= segments.length || current === null || current === undefined) {
      return current;
    }
    const seg = segments[idx]!;
    if (seg === '[*]') {
      if (!Array.isArray(current)) {
        return [];
      }
      return current.map((item) => step(item, idx + 1));
    }
    if (seg.startsWith('[') && seg.endsWith(']')) {
      const num = Number(seg.slice(1, -1));
      if (!Array.isArray(current) || !Number.isInteger(num)) {
        return undefined;
      }
      return step(current[num], idx + 1);
    }
    if (typeof current === 'object' && !Array.isArray(current)) {
      return step((current as Record<string, unknown>)[seg], idx + 1);
    }
    return undefined;
  };

  return step(root, 0);
}

/**
 * Queries, filters, and slices an offloaded `@handle_<id>` payload from storage.
 */
export async function inspectStoredHandle(
  store: PayloadHandleStore,
  options: InspectHandleOptions,
): Promise<InspectHandleResult> {
  const record = await store.getPayloadHandle(options.handle);
  if (!record) {
    throw new Error(`Payload handle "${options.handle}" was not found or has expired.`);
  }

  let data: unknown = JSON.parse(record.payloadJson);

  if (options.jsonPath && options.jsonPath.trim().length > 0) {
    data = resolveSimpleJsonPath(data, options.jsonPath);
  }

  const offset = Math.max(0, options.offset ?? 0);
  const limit = options.limit !== undefined ? Math.max(1, Math.min(options.limit, 500)) : undefined;

  if (Array.isArray(data)) {
    let filtered = data;
    if (options.grep && options.grep.length > 0) {
      const needle = options.grep.toLowerCase();
      filtered = data.filter((item) => JSON.stringify(item).toLowerCase().includes(needle));
    }
    const totalCount = filtered.length;
    const sliced =
      limit !== undefined ? filtered.slice(offset, offset + limit) : filtered.slice(offset);

    return {
      handle: options.handle,
      totalCount,
      returnedCount: sliced.length,
      offset,
      data: sliced,
    };
  }

  if (typeof data === 'string') {
    let lines = data.split('\n');
    if (options.grep && options.grep.length > 0) {
      const needle = options.grep.toLowerCase();
      lines = lines.filter((line) => line.toLowerCase().includes(needle));
    }
    const totalCount = lines.length;
    const sliced = limit !== undefined ? lines.slice(offset, offset + limit) : lines.slice(offset);

    return {
      handle: options.handle,
      totalCount,
      returnedCount: sliced.length,
      offset,
      data: sliced.join('\n'),
    };
  }

  return {
    handle: options.handle,
    totalCount: data === undefined ? 0 : 1,
    returnedCount: data === undefined ? 0 : 1,
    offset: 0,
    data,
  };
}
