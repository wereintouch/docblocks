import { BridgeError, toBridgeError } from "../bridge";
import type { DatabaseBridge, HistoryExtension, MutationContext, MutationReceipt, Reversible } from "../bridge";
import { retainedReceipt, terminalCode } from "./mutation-recovery";
import { newMutationContext } from "./utils";

type ReversibleWrite = (ctx: MutationContext) => Promise<MutationReceipt<Reversible>>;
interface ViewTransition {
  (committed: boolean): void;
  beginReverse(): ((committed: boolean) => void) | undefined;
}
type RunReversible = (
  label: string,
  write: ReversibleWrite,
  transition?: ViewTransition,
  confirmed?: (seq: number) => void
) => Promise<void>;

interface OperationScope {
  bridge: DatabaseBridge;
  extension: HistoryExtension;
  tableId: string;
  check(): void;
  waitForRetry(): Promise<void>;
  expired: string;
  unknown: string;
}

function ambiguous(error: unknown) {
  return ["transient", "timeout", "unavailable"].includes(toBridgeError(error).code);
}

function validate(receipt: MutationReceipt<unknown>, operationId: string, message: string) {
  const marker = receipt?.result;
  if (
    receipt?.operationId !== operationId ||
    !marker ||
    typeof marker !== "object" ||
    !("reversible" in marker) ||
    marker.reversible !== true ||
    Object.keys(marker).length !== 1
  ) {
    throw new BridgeError("operation_unknown", message);
  }
}

/** A lost reply never authorizes replay under another ID. A pending status has no receipt. */
async function confirm(scope: OperationScope, write: ReversibleWrite) {
  scope.check();
  const context = newMutationContext();
  const { operationId } = context;
  let receipt: MutationReceipt<unknown>;
  try {
    receipt = await write(context);
  } catch (error) {
    scope.check();
    if (terminalCode(error)) {
      receipt = await retainedReceipt(scope.bridge, operationId, toBridgeError(error));
    } else if (ambiguous(error)) {
      return checkPending(scope, operationId);
    } else throw error;
  }
  scope.check();
  validate(receipt, operationId, scope.unknown);
  return receipt;
}

async function checkPending(scope: OperationScope, operationId: string) {
  for (let attempt = 0; ; attempt++) {
    scope.check();
    if (attempt >= 2) await scope.waitForRetry();
    scope.check();
    try {
      const status = await scope.bridge.getOperationStatus(operationId);
      scope.check();
      if (status.state === "committed") {
        validate(status.receipt, operationId, scope.unknown);
        return status.receipt;
      }
    } catch (error) {
      if (!ambiguous(error)) throw error;
    }
  }
}

/** Key retrieval never delays recording a committed step. Failed reads are retried
 * on demand, independently of the already committed write or reverse. */
function privateKey(scope: OperationScope, operationId: string) {
  const read = () => scope.extension.getInverse(scope.tableId, { operationId });
  const pending = read().catch(() => undefined);
  return async () => {
    const cached = await pending;
    scope.check();
    const credential = cached ?? (await read());
    scope.check();
    if (!credential.token || !(Date.parse(credential.expiresAt) > Date.now())) {
      throw new BridgeError("conflict", scope.expired, { details: { reason: "inverse_expired" } });
    }
    return credential.token;
  };
}

async function reversibleOperation(
  scope: OperationScope,
  write: ReversibleWrite,
  beginReverse: () => (committed: boolean) => void,
  confirmed?: (seq: number) => void
) {
  const receipt = await confirm(scope, write);
  confirmed?.(receipt.committedSeq);
  let key = privateKey(scope, receipt.operationId);
  return async () => {
    const token = await key();
    scope.check();
    const finish = beginReverse();
    let committed = false;
    try {
      const { operationId: id } = await confirm(scope, (ctx) => scope.extension.reverse(scope.tableId, { token }, ctx));
      committed = true;
      key = privateKey(scope, id);
    } finally {
      finish(committed);
    }
  };
}

export { reversibleOperation };
export type { RunReversible };
