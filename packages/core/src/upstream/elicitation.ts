import { randomUUID } from 'node:crypto';
import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { redactSecrets } from '../shaper/redactor';
import type { CapabilityTag, TaintDecision } from '../types';

export interface ApprovalRequestInput {
  sessionId: string;
  server: string;
  tool: string;
  args: Record<string, unknown>;
  reason: string;
  capabilities: CapabilityTag[];
  causalTrail?: TaintDecision['causalTrail'];
}

export interface PendingApproval {
  id: string;
  sessionId: string;
  server: string;
  tool: string;
  redactedArgs: Record<string, unknown>;
  reason: string;
  capabilities: CapabilityTag[];
  causalTrail: TaintDecision['causalTrail'];
  createdAt: number;
  expiresAt: number;
}

export interface ApprovalOutcome {
  approved: boolean;
  channel: 'mcp-elicitation' | 'approval-queue' | 'none';
  timedOut?: boolean;
  reviewer?: string;
  reason?: string;
}

export type ApprovalQueueEvent =
  | { type: 'created'; approval: PendingApproval }
  | {
      type: 'resolved';
      id: string;
      approved: boolean;
      reviewer?: string;
      note?: string;
    }
  | { type: 'expired'; id: string };

export type ApprovalQueueListener = (event: ApprovalQueueEvent) => void;

interface InternalPendingEntry {
  approval: PendingApproval;
  timer: ReturnType<typeof setTimeout>;
  resolvePromise: (outcome: ApprovalOutcome) => void;
}

function formatCausalTrailLines(trail: TaintDecision['causalTrail'] | undefined): string {
  if (!trail || trail.length === 0) {
    return '  (no prior steps)';
  }
  return trail
    .map(
      (step) => `  ${step.step}. ${step.server}.${step.tool} [${step.tags.join(', ') || 'none'}]`,
    )
    .join('\n');
}

function buildElicitationMessage(
  input: ApprovalRequestInput,
  redactedArgs: Record<string, unknown>,
): string {
  const argsPreview = JSON.stringify(redactedArgs, null, 2).slice(0, 600);
  return [
    `mcpgate HITL Approval Required: ${input.server}.${input.tool}`,
    `Reason: ${input.reason}`,
    `Causal Taint Trail:\n${formatCausalTrailLines(input.causalTrail)}`,
    `Redacted Arguments:\n${argsPreview}`,
  ].join('\n\n');
}

/**
 * Async operator approval queue backing SSE dashboard / webhook HITL fallback.
 */
export class ApprovalQueue {
  private readonly pending = new Map<string, InternalPendingEntry>();
  private readonly listeners = new Set<ApprovalQueueListener>();

  get subscriberCount(): number {
    return this.listeners.size;
  }

  subscribe(listener: ApprovalQueueListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: ApprovalQueueEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Isolate listener failures from approval resolution.
      }
    }
  }

  listPending(): PendingApproval[] {
    return [...this.pending.values()].map((entry) => entry.approval);
  }

  enqueue(input: ApprovalRequestInput, timeoutMs: number): Promise<ApprovalOutcome> {
    const id = `appr_${randomUUID().slice(0, 8)}`;
    const now = Date.now();
    const redactedArgs = redactSecrets(input.args).value;

    const approval: PendingApproval = {
      id,
      sessionId: input.sessionId,
      server: input.server,
      tool: input.tool,
      redactedArgs,
      reason: input.reason,
      capabilities: [...input.capabilities],
      causalTrail: [...(input.causalTrail ?? [])],
      createdAt: now,
      expiresAt: now + timeoutMs,
    };

    return new Promise<ApprovalOutcome>((resolvePromise) => {
      const timer = setTimeout(() => {
        const entry = this.pending.get(id);
        if (!entry) {
          return;
        }
        this.pending.delete(id);
        this.emit({ type: 'expired', id });
        resolvePromise({
          approved: false,
          channel: 'approval-queue',
          timedOut: true,
          reason: `Operator approval timed out after ${timeoutMs}ms for "${input.server}.${input.tool}".`,
        });
      }, timeoutMs);

      this.pending.set(id, { approval, timer, resolvePromise });
      this.emit({ type: 'created', approval });
    });
  }

  resolve(id: string, decision: 'approve' | 'deny', reviewer = 'operator', note?: string): boolean {
    const entry = this.pending.get(id);
    if (!entry) {
      return false;
    }
    clearTimeout(entry.timer);
    this.pending.delete(id);

    const approved = decision === 'approve';
    this.emit({ type: 'resolved', id, approved, reviewer, note });
    entry.resolvePromise({
      approved,
      channel: 'approval-queue',
      reviewer,
      reason: approved
        ? undefined
        : (note ?? `Denied by ${reviewer} for "${entry.approval.server}.${entry.approval.tool}".`),
    });
    return true;
  }

  dispose(): void {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.resolvePromise({
        approved: false,
        channel: 'approval-queue',
        reason: 'Gateway shut down while approval was pending.',
      });
      this.pending.delete(id);
    }
  }
}

export interface DualChannelHitlOptions {
  preferMcpElicitation?: boolean;
  dashboardFallback?: boolean;
  approvalTimeoutMs?: number;
  queue?: ApprovalQueue;
  /**
   * When true, queues approvals even if no SSE/webhook subscriber is attached yet.
   * Defaults to false so headless stdio sessions fail closed instead of hanging.
   */
  allowUnattachedQueue?: boolean;
}

/**
 * Dual-Channel HITL coordinator:
 * 1. Uses native 2026 MCP Elicitation (`elicitInput`) inline when the connected client advertises support.
 * 2. Falls back cleanly to the async `ApprovalQueue` (SSE dashboard / webhook queue) when listeners are attached.
 */
export class DualChannelHitlCoordinator {
  readonly queue: ApprovalQueue;
  private readonly preferMcpElicitation: boolean;
  private readonly dashboardFallback: boolean;
  private readonly approvalTimeoutMs: number;
  private readonly allowUnattachedQueue: boolean;

  constructor(options: DualChannelHitlOptions = {}) {
    this.preferMcpElicitation = options.preferMcpElicitation ?? true;
    this.dashboardFallback = options.dashboardFallback ?? true;
    this.approvalTimeoutMs = options.approvalTimeoutMs ?? 120_000;
    this.queue = options.queue ?? new ApprovalQueue();
    this.allowUnattachedQueue = options.allowUnattachedQueue ?? false;
  }

  async requestApproval(
    server: Server | undefined,
    input: ApprovalRequestInput,
  ): Promise<ApprovalOutcome> {
    const redactedArgs = redactSecrets(input.args).value;

    const clientSupportsElicitation = server?.getClientCapabilities()?.elicitation !== undefined;

    if (this.preferMcpElicitation && server && clientSupportsElicitation) {
      try {
        const result = await server.elicitInput(
          {
            mode: 'form',
            message: buildElicitationMessage(input, redactedArgs),
            requestedSchema: {
              type: 'object',
              properties: {
                approve: {
                  type: 'boolean',
                  title: `Approve ${input.server}.${input.tool}?`,
                  description: 'Set to true to permit this gated MCP tool call.',
                  default: false,
                },
              },
              required: ['approve'],
            },
          },
          { timeout: this.approvalTimeoutMs },
        );

        const approved = result.action === 'accept' && result.content?.approve === true;
        return {
          approved,
          channel: 'mcp-elicitation',
          reason: approved
            ? undefined
            : `Operator declined MCP elicitation (${result.action}) for "${input.server}.${input.tool}".`,
        };
      } catch (error) {
        if (!this.dashboardFallback) {
          return {
            approved: false,
            channel: 'mcp-elicitation',
            reason: `MCP elicitation failed: ${error instanceof Error ? error.message : String(error)}`,
          };
        }
      }
    }

    if (this.dashboardFallback && (this.queue.subscriberCount > 0 || this.allowUnattachedQueue)) {
      return this.queue.enqueue(input, this.approvalTimeoutMs);
    }

    return {
      approved: false,
      channel: 'none',
      reason: `${input.reason} (Approval required, but client lacks MCP elicitation and no HITL dashboard subscriber is connected.)`,
    };
  }

  dispose(): void {
    this.queue.dispose();
  }
}
