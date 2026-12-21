import { randomBytes } from 'node:crypto';
import { estimateJsonTokens, estimateTokens } from '../index/tokenizer';

export type PayloadFormat = 'json_array' | 'json_object' | 'logs' | 'text';

export interface StoredPayloadRecord {
  handle: string;
  format: PayloadFormat;
  payloadJson: string;
  originalTokens: number;
  createdAt: number;
  expiresAt: number;
}

export interface PayloadHandleStore {
  savePayloadHandle(record: StoredPayloadRecord): Promise<void>;
  getPayloadHandle(handle: string): Promise<StoredPayloadRecord | undefined>;
  purgeExpiredPayloadHandles(nowMs?: number): Promise<number>;
}

export interface OffloadEnvelope {
  offloaded: true;
  handle: string;
  format: PayloadFormat;
  originalTokens: number;
  returnedTokens: number;
  summary: Record<string, unknown>;
  preview: unknown;
  nextStep: string;
}

export type ShapeResult =
  | { offloaded: false; value: unknown; originalTokens: number }
  | { offloaded: true; envelope: OffloadEnvelope; originalTokens: number };

export function detectPayloadFormat(value: unknown): PayloadFormat {
  if (Array.isArray(value)) {
    return 'json_array';
  }
  if (value !== null && typeof value === 'object') {
    return 'json_object';
  }
  if (typeof value === 'string') {
    const lines = value.split('\n');
    if (
      lines.length >= 4 &&
      lines.some((line) => /\b(INFO|WARN|ERROR|DEBUG|TRACE)\b|\d{4}-\d{2}-\d{2}T/.test(line))
    ) {
      return 'logs';
    }
  }
  return 'text';
}

function buildSummaryAndPreview(
  value: unknown,
  format: PayloadFormat,
): { summary: Record<string, unknown>; preview: unknown } {
  if (format === 'json_array' && Array.isArray(value)) {
    const firstObj = value.find(
      (item) => item !== null && typeof item === 'object' && !Array.isArray(item),
    ) as Record<string, unknown> | undefined;
    return {
      summary: {
        itemCount: value.length,
        topLevelKeys: firstObj ? Object.keys(firstObj).slice(0, 12) : [],
      },
      preview: value.slice(0, 2),
    };
  }

  if (format === 'json_object' && value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    const preview: Record<string, unknown> = {};
    for (const key of keys.slice(0, 5)) {
      const val = record[key];
      if (Array.isArray(val)) {
        preview[key] = { _type: 'array', length: val.length, sample: val.slice(0, 1) };
      } else if (typeof val === 'string' && val.length > 200) {
        preview[key] = `${val.slice(0, 200)}...`;
      } else {
        preview[key] = val;
      }
    }
    return {
      summary: { keyCount: keys.length, topLevelKeys: keys.slice(0, 15) },
      preview,
    };
  }

  const text = typeof value === 'string' ? value : String(value);
  const lines = text.split('\n');
  return {
    summary: { lineCount: lines.length, charCount: text.length },
    preview: lines.slice(0, 8).join('\n').slice(0, 600),
  };
}

/**
 * In-memory TTL fallback store when no persistent PayloadHandleStore is attached.
 */
export class InMemoryPayloadHandleStore implements PayloadHandleStore {
  private readonly items = new Map<string, StoredPayloadRecord>();

  async savePayloadHandle(record: StoredPayloadRecord): Promise<void> {
    this.items.set(record.handle, record);
  }

  async getPayloadHandle(handle: string): Promise<StoredPayloadRecord | undefined> {
    const rec = this.items.get(handle);
    if (!rec) {
      return undefined;
    }
    if (rec.expiresAt <= Date.now()) {
      this.items.delete(handle);
      return undefined;
    }
    return rec;
  }

  async purgeExpiredPayloadHandles(nowMs = Date.now()): Promise<number> {
    let removed = 0;
    for (const [key, rec] of this.items) {
      if (rec.expiresAt <= nowMs) {
        this.items.delete(key);
        removed += 1;
      }
    }
    return removed;
  }
}

export interface PayloadShaperOptions {
  store: PayloadHandleStore;
  maxInlineTokens?: number;
  ttlSeconds?: number;
}

/**
 * Offloads oversized downstream or Code Mode payloads into TTL-backed `@handle_<id>` records
 * and returns a compact structured preview envelope.
 */
export class PayloadShaper {
  private readonly store: PayloadHandleStore;
  private readonly maxInlineTokens: number;
  private readonly ttlSeconds: number;

  constructor(options: PayloadShaperOptions) {
    this.store = options.store;
    this.maxInlineTokens = options.maxInlineTokens ?? 2500;
    this.ttlSeconds = options.ttlSeconds ?? 3600;
  }

  async shape(value: unknown): Promise<ShapeResult> {
    const originalTokens =
      typeof value === 'string' ? estimateTokens(value) : estimateJsonTokens(value);

    if (originalTokens <= this.maxInlineTokens) {
      return { offloaded: false, value, originalTokens };
    }

    const format = detectPayloadFormat(value);
    const handle = `@handle_${randomBytes(4).toString('hex')}`;
    const now = Date.now();

    await this.store.savePayloadHandle({
      handle,
      format,
      payloadJson: JSON.stringify(value),
      originalTokens,
      createdAt: now,
      expiresAt: now + this.ttlSeconds * 1000,
    });

    const { summary, preview } = buildSummaryAndPreview(value, format);
    const draftEnvelope: OffloadEnvelope = {
      offloaded: true,
      handle,
      format,
      originalTokens,
      returnedTokens: 0,
      summary,
      preview,
      nextStep: `Slice with inspect_handle('${handle}') OR filter/aggregate in JS via run_code using handles.read('${handle}').`,
    };
    draftEnvelope.returnedTokens = estimateJsonTokens(draftEnvelope);

    return {
      offloaded: true,
      envelope: draftEnvelope,
      originalTokens,
    };
  }
}
