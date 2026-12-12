import type { DomainEvent, HistoryExtension, Reversible } from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";

import { noOpReceipt } from "./core";
import type { MemoryBridgeCore } from "./core";
import { randomKeyBytes } from "./cursor";
import type { MemoryTable } from "./models";

const INVERSE_RETENTION_MS = 10 * 60 * 1000;
const REVERSIBLE: Reversible = { reversible: true };

/** Checks every precondition before applying changes in the same turn.
 * Return the next callback directly for a no-op, or with public commit metadata. */
type MemoryReversal = (table: MemoryTable) => ReversalCommit | MemoryReversal;

interface ReversalCommit {
  revisions: Record<string, string>;
  events: DomainEvent[];
  invalidate?: boolean;
  next: MemoryReversal;
}

interface MemoryHistory {
  extension: HistoryExtension;
  /** Register once in the idempotent execution, before post-commit delivery. */
  register(tableId: string, operationId: string, reverse: MemoryReversal): void;
}

interface HistoryEntry {
  tableId: string;
  token: string;
  expiresAt: number;
  state: MemoryReversal | "expired" | "used";
}

function missingOperation(): BridgeError {
  return new BridgeError("not_found", "Operation not found.");
}

function activeReversal(entry: HistoryEntry): MemoryReversal {
  if (entry.state === "used") throw missingOperation();
  if (entry.state === "expired" || Date.now() >= entry.expiresAt) {
    entry.state = "expired";
    throw new BridgeError("conflict", "The inverse has expired.", { details: { reason: "inverse_expired" } });
  }
  return entry.state;
}

function createMemoryHistory(core: Pick<MemoryBridgeCore, "idempotent" | "fingerprintOf" | "tableOf">): MemoryHistory {
  // The bridge instance is the session. Neither the public origin ID nor any
  // caller-provided identity participates in authorization.
  const byOperation = new Map<string, HistoryEntry>();
  const byToken = new Map<string, HistoryEntry>();

  function register(tableId: string, operationId: string, reverse: MemoryReversal): void {
    const now = Date.now();
    // Release expired preimages while retaining enough metadata to distinguish
    // an expired owned token from an unknown one.
    for (const entry of byToken.values()) {
      if (typeof entry.state === "function" && now >= entry.expiresAt) entry.state = "expired";
    }
    const token = Array.from(randomKeyBytes(), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const entry: HistoryEntry = { tableId, token, expiresAt: now + INVERSE_RETENTION_MS, state: reverse };
    byOperation.set(operationId, entry);
    byToken.set(token, entry);
  }

  return {
    register,
    extension: {
      async getInverse(tableId, { operationId }) {
        const entry = byOperation.get(operationId);
        if (entry === undefined || entry.tableId !== tableId) throw missingOperation();
        activeReversal(entry);
        return { token: entry.token, expiresAt: new Date(entry.expiresAt).toISOString() };
      },

      async reverse(tableId, { token }, ctx) {
        const entry = byToken.get(token);
        if (entry === undefined || entry.tableId !== tableId) throw missingOperation();
        const fingerprint = core.fingerprintOf("reverse", { tableId, token });
        // Retry resolves a committed reverse before checking whether its token
        // is still active, but only after verifying session and table scope.
        return core.idempotent(ctx, fingerprint, (stageCommit) => {
          const reverse = activeReversal(entry);
          const table = core.tableOf(tableId);
          const change = reverse(table);
          const receipt =
            typeof change === "function"
              ? noOpReceipt(ctx, table, REVERSIBLE)
              : stageCommit(table, REVERSIBLE, change.revisions, change.events, change.invalidate);
          register(tableId, ctx.operationId, typeof change === "function" ? change : change.next);
          entry.state = "used";
          return receipt;
        });
      },
    },
  };
}

export { createMemoryHistory, REVERSIBLE };
export type { MemoryHistory, MemoryReversal };
