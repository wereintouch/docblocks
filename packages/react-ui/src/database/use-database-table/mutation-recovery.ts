import { BridgeError, toBridgeError } from "../bridge";
import type { DatabaseBridge, MutationContext, MutationReceipt } from "../bridge";

type TerminalCode = "idempotency_expired" | "operation_unknown";
type TableWrites = Pick<
  DatabaseBridge,
  | "batchRows"
  | "undeleteRows"
  | "renameTable"
  | "createColumn"
  | "updateColumn"
  | "deleteColumn"
  | "restoreDeletedColumn"
>;

function terminalCode(error: unknown): TerminalCode | undefined {
  const { code } = toBridgeError(error);
  return code === "idempotency_expired" || code === "operation_unknown" ? code : undefined;
}

/** A terminal rejection permits a status read, never another write. Keep the
 * original expiry diagnostic if the server has already forgotten the ID. */
async function retainedReceipt(bridge: DatabaseBridge, operationId: string, failure: BridgeError) {
  try {
    const status = await bridge.getOperationStatus(operationId);
    if (status.state === "committed" && status.receipt?.operationId === operationId) return status.receipt;
  } catch (error) {
    if (terminalCode(error) === "idempotency_expired") throw toBridgeError(error);
  }
  throw failure;
}

function tableWrites(
  bridge: DatabaseBridge,
  limits: { retryHorizonSeconds: number },
  message: (code: TerminalCode) => string
): TableWrites {
  async function send<T>(context: MutationContext, write: () => Promise<MutationReceipt<T>>, field: string) {
    try {
      if (Date.now() - Date.parse(context.issuedAt) > limits.retryHorizonSeconds * 1000) {
        throw new BridgeError("idempotency_expired", message("idempotency_expired"));
      }
      return await write();
    } catch (error) {
      const code = terminalCode(error);
      if (!code) throw error;
      try {
        const receipt = await retainedReceipt(bridge, context.operationId, toBridgeError(error));
        const result = receipt.result;
        if (!result || typeof result !== "object" || !(field in result)) throw error;
        const value: unknown = Reflect.get(result, field);
        if (field === "rows" ? !Array.isArray(value) : typeof value !== "string") throw error;
        // A retained receipt for this ID has the original method's result type.
        return receipt as MutationReceipt<T>;
      } catch (failure) {
        const reason = terminalCode(failure) ?? code;
        throw new BridgeError(reason, message(reason));
      }
    }
  }
  return {
    batchRows: (...args) => send(args[2], () => bridge.batchRows(...args), "rows"),
    undeleteRows: (...args) => send(args[2], () => bridge.undeleteRows(...args), "rows"),
    renameTable: (...args) => send(args[2], () => bridge.renameTable(...args), "id"),
    createColumn: (...args) => send(args[2], () => bridge.createColumn(...args), "id"),
    updateColumn: (...args) => send(args[3], () => bridge.updateColumn(...args), "id"),
    deleteColumn: (...args) => send(args[2], () => bridge.deleteColumn(...args), "columnId"),
    restoreDeletedColumn: (...args) => send(args[2], () => bridge.restoreDeletedColumn(...args), "id"),
  };
}

export { retainedReceipt, tableWrites, terminalCode };
export type { TableWrites };
