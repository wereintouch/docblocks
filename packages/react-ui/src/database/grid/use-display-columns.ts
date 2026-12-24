import { useEffect, useMemo, useState } from "react";

import type { Column, DatabaseBridge } from "../bridge";
import { NEW_TABLE_PICK } from "./constants";

function useDisplayColumns(bridge: DatabaseBridge, tableId: string, open: boolean) {
  const request = useMemo(() => ({ bridge, tableId, open }), [bridge, tableId, open]);
  const [loaded, setLoaded] = useState<{ request: typeof request; columns: Column[] | null }>();
  useEffect(() => {
    if (!open || tableId === "" || tableId === NEW_TABLE_PICK) return;
    let active = true;
    async function read() {
      try {
        const { columns } = await bridge.describeTable(tableId);
        if (active) setLoaded({ request, columns });
      } catch {
        if (active) setLoaded({ request, columns: null });
      }
    }
    void read();
    return () => {
      active = false;
    };
  }, [bridge, tableId, open, request]);
  return loaded?.request === request ? loaded.columns : undefined;
}

export { useDisplayColumns };
