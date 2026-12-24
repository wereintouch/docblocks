/** The grid's ref tables' data (the enum's dict options / the row-link's
 * displays — the live stand over the ref tables' own events; the entry's
 * key stands the table + the column's declared display column) + the
 * options editor's variant (the motion's slot over the plain editor). */
import { useMemo } from "react";

import type { BridgeColumn, DatabaseBridge, DatabaseProjection } from "../bridge";
import { EnumOptionsEditor } from "./EnumOptionsEditor";
import { useEnumOptionsMotion } from "./use-enum-options-motion";
import { refEntryKey, refEntryOf, useRefTables } from "./use-ref-tables";
import type { RefTableEntry } from "./use-ref-tables";

function useGridRefTables(
  bridge: DatabaseBridge,
  schemaColumns: BridgeColumn[] | undefined,
  expectedProjection?: DatabaseProjection
) {
  const refTableEntries = useMemo(() => {
    const map = new Map<string, RefTableEntry>();
    for (const column of schemaColumns ?? []) {
      const entry = refEntryOf(column);
      if (entry === undefined) continue;
      map.set(refEntryKey(entry), entry);
    }
    return [...map.values()];
  }, [schemaColumns]);
  const refTableData = useRefTables(bridge, refTableEntries, expectedProjection);

  // The motion's options' editor's variant (the framer's Reorder's stand;
  // the absent slot stands the plain editor).
  const motionEnumOptionsEditor = useEnumOptionsMotion();
  const OptionsEditor = motionEnumOptionsEditor ?? EnumOptionsEditor;

  return { refTableData, OptionsEditor };
}

export { useGridRefTables };
