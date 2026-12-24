import type { MutationContext, MutationReceipt } from "../event-types";
import type { Id, IsoInstant } from "../wire-types";

/** Public receipt result. Serialize exactly this marker in replies, status and
 *  feed delivery, including replay. Never serialize tokens, preimages, or private queries there. */
interface Reversible {
  readonly reversible: true;
}

interface InverseCredential {
  token: string;
  expiresAt: IsoInstant;
}

interface HistoryExtension {
  /**
   * Recovers the active inverse token only for the authenticated initiating actor
   * in the server-verified original client session. A second tab sharing the same
   * authentication cookie is not the original session. Public origin IDs and
   * caller-supplied identifiers are not proof of ownership.
   * Unknown and non-owned operations return indistinguishable `not_found` errors
   * without a reason. Table readers may reconcile the public receipt independently.
   */
  getInverse(tableId: Id, input: { operationId: Id }): Promise<InverseCredential>;
  /** A new mutation. Retrieve its inverse privately using the new operation ID.
   *  An expired owned token rejects with `conflict` / `inverse_expired`; a visible
   *  operation denied by permission rejects with `forbidden` / `permission_denied`. */
  reverse(
    tableId: Id,
    input: { token: InverseCredential["token"] },
    ctx: MutationContext
  ): Promise<MutationReceipt<Reversible>>;
}

export type { HistoryExtension, InverseCredential, Reversible };
