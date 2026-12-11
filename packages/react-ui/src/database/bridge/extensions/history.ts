import type { MutationContext, MutationReceipt } from "../event-types";
import type { Id, IsoInstant } from "../wire-types";

/** Public receipt marker. Serialize only the marker, never the token or inverse data. */
interface Reversible {
  readonly reversible: true;
}

interface InverseCredential {
  token: string;
  expiresAt: IsoInstant;
}

interface HistoryExtension {
  /**
   * Recovers the active inverse token only for the initiating user in the original client session.
   * Unauthorized lookups are indistinguishable from missing operations.
   */
  getInverse(tableId: Id, input: { operationId: Id }): Promise<InverseCredential>;
  /** A new mutation. Its inverse is retrieved privately using the new operation ID. */
  reverse(
    tableId: Id,
    input: { token: InverseCredential["token"] },
    ctx: MutationContext
  ): Promise<MutationReceipt<Reversible>>;
}

export type { HistoryExtension, InverseCredential, Reversible };
