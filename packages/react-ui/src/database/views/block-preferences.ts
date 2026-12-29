import type { DatabaseAttrs } from "docblocks-core";

import { deepEqual } from "../../state";
import type { NamedViewConfig } from "../bridge";

function blockPreferences(attrs: DatabaseAttrs): NamedViewConfig {
  const { columnOrder, columnWidths, hiddenColumns, frozenColumns, summaries } = attrs;
  return {
    kind: attrs.viewType === "kanban" ? "kanban" : "grid",
    filter: attrs.filter ?? { logic: "and", conditions: [] },
    sort: (attrs.sort ?? []).map(({ columnId, direction }) => ({ fieldId: columnId, direction })),
    grid: { columnOrder, columnWidths, hiddenColumns, frozenColumns, summaries },
    board: {
      groupColumnId: attrs.boardGroupColumnId ?? null,
      titleColumnId: attrs.boardTitleColumnId || null,
      fieldIds: attrs.boardFieldIds ?? [],
      detailFieldIds: attrs.boardDetailFieldIds,
      laneOrder: attrs.boardLaneOrder ?? [],
      hiddenLanes: attrs.boardHiddenLanes ?? [],
    },
  };
}

/** Write only the fields changed by this gesture. Unrelated peer edits keep their own CRDT keys. */
function blockLayoutPatch(current: NamedViewConfig, { kind, board }: Partial<NamedViewConfig>) {
  const patch: Partial<DatabaseAttrs> = {};
  if (kind && kind !== current.kind) patch.viewType = kind === "grid" ? "table" : "kanban";
  if (!board) return patch;
  const previous = current.board;
  const regroup = board.groupColumnId !== previous.groupColumnId;
  if (regroup && board.groupColumnId !== null) patch.boardGroupColumnId = board.groupColumnId;
  if (board.titleColumnId !== previous.titleColumnId) patch.boardTitleColumnId = board.titleColumnId ?? "";
  if (!deepEqual(board.fieldIds, previous.fieldIds)) patch.boardFieldIds = board.fieldIds;
  if (!deepEqual(board.detailFieldIds, previous.detailFieldIds)) patch.boardDetailFieldIds = board.detailFieldIds;
  if (regroup || !deepEqual(board.laneOrder, previous.laneOrder)) patch.boardLaneOrder = board.laneOrder;
  if (regroup || !deepEqual(board.hiddenLanes, previous.hiddenLanes)) patch.boardHiddenLanes = board.hiddenLanes;
  return patch;
}

export { blockLayoutPatch, blockPreferences };
