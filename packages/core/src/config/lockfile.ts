import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { JsonSchema, ToolRecord } from '../types';

export interface LockedToolEntry {
  server: string;
  name: string;
  fullName: string;
  schemaHash: string;
  description: string;
  inputSchema: JsonSchema;
  approvedAt: string;
}

export interface McpgateLockfile {
  version: 1;
  updatedAt: string;
  tools: Record<string, LockedToolEntry>;
}

export interface LockfileMutation {
  fullName: string;
  server: string;
  name: string;
  previousHash: string;
  currentHash: string;
  previousDescription: string;
  currentDescription: string;
  descriptionChanged: boolean;
  schemaChanged: boolean;
}

export interface LockfileVerificationReport {
  ok: boolean;
  unchanged: string[];
  added: ToolRecord[];
  removed: LockedToolEntry[];
  mutated: LockfileMutation[];
}

export function createLockfileFromTools(
  tools: ToolRecord[],
  nowIso = new Date().toISOString(),
): McpgateLockfile {
  const entries: Record<string, LockedToolEntry> = {};
  for (const tool of tools.toSorted((a, b) => a.fullName.localeCompare(b.fullName))) {
    entries[tool.fullName] = {
      server: tool.server,
      name: tool.name,
      fullName: tool.fullName,
      schemaHash: tool.schemaHash,
      description: tool.description,
      inputSchema: tool.inputSchema,
      approvedAt: nowIso,
    };
  }
  return {
    version: 1,
    updatedAt: nowIso,
    tools: entries,
  };
}

export async function loadLockfile(filePath: string): Promise<McpgateLockfile | undefined> {
  const resolved = resolve(filePath);
  if (!existsSync(resolved)) {
    return undefined;
  }
  const content = await readFile(resolved, 'utf8');
  return JSON.parse(content) as McpgateLockfile;
}

export async function saveLockfile(filePath: string, lockfile: McpgateLockfile): Promise<void> {
  const resolved = resolve(filePath);
  await mkdir(dirname(resolved), { recursive: true });
  await writeFile(resolved, `${JSON.stringify(lockfile, null, 2)}\n`, 'utf8');
}

/**
 * Verifies live downstream tools against an approved `mcpgate.lock.json` snapshot.
 */
export function verifyLockfile(
  tools: ToolRecord[],
  lockfile: McpgateLockfile,
): LockfileVerificationReport {
  const unchanged: string[] = [];
  const added: ToolRecord[] = [];
  const mutated: LockfileMutation[] = [];
  const seen = new Set<string>();

  for (const tool of tools) {
    seen.add(tool.fullName);
    const locked = lockfile.tools[tool.fullName];
    if (!locked) {
      added.push(tool);
      continue;
    }

    if (locked.schemaHash === tool.schemaHash) {
      unchanged.push(tool.fullName);
      continue;
    }

    mutated.push({
      fullName: tool.fullName,
      server: tool.server,
      name: tool.name,
      previousHash: locked.schemaHash,
      currentHash: tool.schemaHash,
      previousDescription: locked.description,
      currentDescription: tool.description,
      descriptionChanged: locked.description !== tool.description,
      schemaChanged: JSON.stringify(locked.inputSchema) !== JSON.stringify(tool.inputSchema),
    });
  }

  const removed: LockedToolEntry[] = [];
  for (const [fullName, locked] of Object.entries(lockfile.tools)) {
    if (!seen.has(fullName)) {
      removed.push(locked);
    }
  }

  return {
    ok: mutated.length === 0,
    unchanged,
    added,
    removed,
    mutated,
  };
}

/**
 * Approves current tool snapshots into a lockfile (all tools, or a selected subset).
 */
export function approveLockfileChanges(
  tools: ToolRecord[],
  existing?: McpgateLockfile,
  onlyFullNames?: string[],
  nowIso = new Date().toISOString(),
): McpgateLockfile {
  const filterSet = onlyFullNames?.length ? new Set(onlyFullNames) : undefined;
  const nextTools: Record<string, LockedToolEntry> = existing ? { ...existing.tools } : {};

  for (const tool of tools) {
    if (filterSet && !filterSet.has(tool.fullName)) {
      continue;
    }
    nextTools[tool.fullName] = {
      server: tool.server,
      name: tool.name,
      fullName: tool.fullName,
      schemaHash: tool.schemaHash,
      description: tool.description,
      inputSchema: tool.inputSchema,
      approvedAt: nowIso,
    };
  }

  return {
    version: 1,
    updatedAt: nowIso,
    tools: nextTools,
  };
}

/**
 * Formats a concise human-readable lockfile verification diff.
 */
export function formatLockfileDiff(report: LockfileVerificationReport): string {
  const lines: string[] = [];

  lines.push(
    report.ok
      ? `Lockfile OK (${report.unchanged.length} unchanged, ${report.added.length} added, ${report.removed.length} removed).`
      : `Lockfile RUG-PULL ALERT: ${report.mutated.length} mutated tool(s) detected!`,
  );

  for (const mut of report.mutated) {
    lines.push(`\n[MUTATED] ${mut.fullName}`);
    lines.push(`  hash: ${mut.previousHash.slice(0, 12)} -> ${mut.currentHash.slice(0, 12)}`);
    if (mut.descriptionChanged) {
      lines.push(`  - desc: ${mut.previousDescription}`);
      lines.push(`  + desc: ${mut.currentDescription}`);
    }
    if (mut.schemaChanged) {
      lines.push('  ~ inputSchema changed');
    }
  }

  for (const add of report.added) {
    lines.push(`[ADDED] ${add.fullName} (${add.schemaHash.slice(0, 12)})`);
  }

  for (const rem of report.removed) {
    lines.push(`[REMOVED] ${rem.fullName} (${rem.schemaHash.slice(0, 12)})`);
  }

  return lines.join('\n');
}
