import { useCallback } from "react";
import type { Dispatch, SetStateAction } from "react";

import type { DatabaseTableRow } from "./models";

function useDismissPendingRow(setPendingRow: Dispatch<SetStateAction<DatabaseTableRow | null>>) {
  return useCallback(
    (rowId?: string) => {
      setPendingRow((current) => {
        if (current === null || (rowId !== undefined && current.rowId !== rowId)) return current;
        return null;
      });
    },
    [setPendingRow]
  );
}

export { useDismissPendingRow };
