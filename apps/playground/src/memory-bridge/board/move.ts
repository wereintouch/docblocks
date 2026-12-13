import type { BoardExtension, BridgeErrorCode, DatabaseTableGrants } from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";

import { noOpReceipt } from "../core";
import type { MemoryBridgeCore } from "../core";
import { REVERSIBLE } from "../history";
import {
  allocateOrderKey,
  assertCas,
  liveRowOf,
  liveRows,
  moveIsNoOp,
  nextRevision,
  nowInstant,
  rowWireOf,
} from "../rows";
import { cloneTableCheckpoint, restoreTableCheckpoint } from "../schema";
import { clone } from "../utils";
import { cellState, moveReversal, orderState } from "./move-reversal";
import { boardState } from "./read";

function buildMoveCard(core: MemoryBridgeCore, grants: DatabaseTableGrants): BoardExtension["moveCard"] {
  return async (tableId, input, ctx) => {
    if (!grants.read) throw new BridgeError("not_found", "Table not found.");
    if (!grants.editData)
      throw new BridgeError("forbidden", "Permission denied.", { details: { reason: "permission_denied" } });
    const fingerprint = core.fingerprintOf("moveCard", { tableId, input });
    return core.idempotent(ctx, fingerprint, (stageCommit) => {
      const table = core.tableOf(tableId);
      const stale = () =>
        new BridgeError("conflict", "The board snapshot is stale.", { details: { reason: "stale_board_snapshot" } });
      if (table.headSeq !== input.asOfSeq) throw stale();
      const state = boardState(core, tableId, input.query);
      if (state.snapshot.queryFingerprint !== input.queryFingerprint) throw stale();
      const fail = (code: BridgeErrorCode, message: string): never => {
        throw new BridgeError(code, message);
      };
      const row = liveRowOf(table, input.rowId);
      if (!row) throw new BridgeError("not_found", "Row not found.");
      if (!input.expectedRowRevision) throw new BridgeError("validation", "A row revision is required.");
      assertCas(row.revision, input.expectedRowRevision, fail, "the row");
      if (
        !state.rows.some((entry) => entry.id === row.id) ||
        !state.snapshot.lanes.some((lane) => lane.key === input.toLane)
      )
        throw new BridgeError("validation", "Invalid board move.");
      const sorted = (input.query.sort?.length ?? 0) > 0;
      const placement = input.placement;
      const origin = row.cells[state.column.id] ?? null;
      if (sorted && placement?.mode !== "keepOrder")
        throw new BridgeError("validation", "Sorted moves must keep physical order.", {
          details: { reason: "sorted_board_requires_keep_order" },
        });
      if (!placement || (sorted ? origin === input.toLane : placement.mode === "keepOrder"))
        throw new BridgeError("validation", "Invalid board placement.");
      let before: string | null | undefined;
      if (placement.mode === "before" || placement.mode === "after") {
        const anchor = state.rows.find((entry) => entry.id === placement.anchorRowId);
        if (!anchor || anchor.id === row.id || (anchor.cells[state.column.id] ?? null) !== input.toLane)
          throw new BridgeError("validation", "Invalid board anchor.");
        const live = liveRows(table).filter((entry) => entry.id !== row.id);
        const index = live.findIndex((entry) => entry.id === anchor.id);
        before = placement.mode === "before" ? anchor.id : (live[index + 1]?.id ?? null);
      } else if (placement.mode === "emptyLane") {
        if (state.rows.some((entry) => entry.id !== row.id && (entry.cells[state.column.id] ?? null) === input.toLane))
          throw new BridgeError("validation", "The target lane is not empty.");
      } else if (placement.mode !== "keepOrder") {
        throw new BridgeError("validation", "Invalid board placement.");
      }
      const checkpoint = cloneTableCheckpoint(table);
      try {
        const column = clone(state.column);
        const oldCell = cellState(row, state.column.id);
        const oldOrder = before === undefined ? null : orderState(table);
        let rebalanced = false;
        if (before !== undefined && !moveIsNoOp(table, row.id, before)) {
          const allocated = allocateOrderKey(table, before, row.id, (code, message) => {
            throw new BridgeError(code, message);
          });
          rebalanced = allocated.rebalanced;
          row.orderKey = allocated.key;
          row.orderWrites = (row.orderWrites ?? 0) + 1;
        }
        if (origin !== input.toLane) {
          row.cells[state.column.id] = input.toLane;
          const writes = (row.cellWrites ??= {});
          writes[state.column.id] = (writes[state.column.id] ?? 0) + 1;
        }
        const newCell = cellState(row, state.column.id);
        const newOrder = oldOrder === null ? null : orderState(table);
        const changed =
          origin !== input.toLane || (before !== undefined && JSON.stringify(oldOrder) !== JSON.stringify(newOrder));
        const reverse = moveReversal(
          core.tables,
          row.id,
          state.column.id,
          column,
          newCell,
          oldCell,
          newOrder,
          oldOrder,
          rebalanced
        );
        if (changed) {
          row.revision = nextRevision(table);
          row.updatedAt = nowInstant();
        }
        const receipt = changed
          ? stageCommit(
              table,
              REVERSIBLE,
              { [row.id]: row.revision },
              [
                {
                  type: origin !== input.toLane ? "row.updated" : "row.moved",
                  payload: { row: rowWireOf(table, row) },
                },
              ],
              rebalanced
            )
          : noOpReceipt(ctx, table, REVERSIBLE);
        core.history.register(tableId, ctx.operationId, reverse);
        return receipt;
      } catch (error) {
        restoreTableCheckpoint(table, checkpoint);
        throw error;
      }
    });
  };
}

export { buildMoveCard };
