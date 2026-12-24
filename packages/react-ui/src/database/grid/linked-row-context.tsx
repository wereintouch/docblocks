import { type ReactNode, createContext, useState } from "react";

import { BoardRowDialog } from "../board/BoardRowDialog";
import type { BridgeColumn, DatabaseBridge, DatabaseProjection, RowWire } from "../bridge";
import { useGridRefTables } from "./use-grid-ref-tables";
import type { RefTableDataMap } from "./use-ref-tables";

interface Target {
  catalog: string;
  rowId: string;
}
interface Scope {
  bridge: DatabaseBridge;
  expected?: DatabaseProjection;
}
const LinkedRowContext = createContext<((target: Target) => void) | undefined>(undefined);

/** Each card owns its next dialog. Only the identity is retained across catalog refreshes. */
function LinkedRowProvider({ refs, children, ...scope }: Scope & { refs: RefTableDataMap; children: ReactNode }) {
  const [selected, open] = useState<Target>();
  const catalog = selected && refs[selected.catalog];
  const target = catalog?.approval?.aborted ? undefined : catalog?.target;
  const row = selected && target?.rows.get(selected.rowId);
  if (selected && !row) open(undefined);
  const close = () => open(undefined);
  return (
    <LinkedRowContext.Provider value={open}>
      {children}
      {row && target && <LinkedRowDialog {...scope} row={row} columns={target.columns} close={close} />}
    </LinkedRowContext.Provider>
  );
}

function LinkedRowDialog({
  row,
  columns,
  close,
  ...scope
}: Scope & { row: RowWire; columns: BridgeColumn[]; close: () => void }) {
  const { refTableData } = useGridRefTables(scope.bridge, columns, scope.expected);
  const preferences = { titleColumnId: null, fieldIds: columns.map((column) => column.id) };
  // The source table's edit grant does not authorize writes to this table.
  return (
    <LinkedRowProvider {...scope} refs={refTableData}>
      <BoardRowDialog row={row} columns={columns} preferences={preferences} refs={refTableData} onClose={close} />
    </LinkedRowProvider>
  );
}

export { LinkedRowContext, LinkedRowProvider };
