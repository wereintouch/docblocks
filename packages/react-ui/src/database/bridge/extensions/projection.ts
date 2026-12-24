import type { MutationContext, MutationReceipt, ProtocolDescriptor } from "../event-types";
import type { ColumnUpdatePatch, DatabaseBridge } from "../mutation-types";
import type { Column, ColumnCreateInput, Id } from "../wire-types";
import type { DBX_REVISION } from "./descriptor";

/** An explicit client offer. The selected codec is immutable for this bridge, including replay. */
interface DatabaseProjection {
  readonly revision: typeof DBX_REVISION;
  readonly scalarProfile: "exact-v1";
}

type ProjectedColumnCreateInput = Omit<ColumnCreateInput, "column"> & {
  column: ColumnCreateInput["column"] & { formula?: never };
};
type ProjectedColumnUpdatePatch = ColumnUpdatePatch & { formula?: never };

/** A distinct, projection-bound handle. Opening it does not change the original bridge or its subscriptions. */
interface ProjectedDatabaseBridge extends Omit<
  DatabaseBridge,
  "openProjection" | "describeProtocol" | "createColumn" | "updateColumn"
> {
  describeProtocol(): Promise<ProtocolDescriptor & { projection: DatabaseProjection }>;
  createColumn(tableId: Id, input: ProjectedColumnCreateInput, ctx: MutationContext): Promise<MutationReceipt<Column>>;
  updateColumn(
    tableId: Id,
    columnId: Id,
    patch: ProjectedColumnUpdatePatch,
    ctx: MutationContext
  ): Promise<MutationReceipt<Column>>;
}

export type { DatabaseProjection, ProjectedColumnCreateInput, ProjectedColumnUpdatePatch, ProjectedDatabaseBridge };
