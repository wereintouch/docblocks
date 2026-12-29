import { useState } from "react";

import type { BridgeColumn } from "../bridge";

/** A successful write can precede its schema event. Only the new schema can
 * normalize all saved preferences, including fields in the inactive layout. */
function usePendingColumnDeletes(columns: BridgeColumn[] | undefined, remove: (id: string) => Promise<void>) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  if (pendingId !== null && columns && !columns.some((column) => column.id === pendingId)) setPendingId(null);

  async function deleteColumn(id: string) {
    setPendingId(id);
    try {
      await remove(id);
    } catch (error) {
      setPendingId((current) => (current === id ? null : current));
      throw error;
    }
  }

  return { deleteColumn, pending: pendingId !== null };
}

export { usePendingColumnDeletes };
