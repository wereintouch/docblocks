import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { BridgeError, toBridgeError, validateProtocolDescriptor } from "../bridge";
import type { DatabaseBridge, TableRef } from "../bridge";
import { newMutationContext } from "../use-database-table";
import type { UseTableList } from "./models";

/**
 * The table catalog's hook (the standalone's stand): the consumer's
 * `DatabaseBridge`'s catalog read (`listTables` — the system tables stand
 * absent) + the `createTable` / `renameTable` mutations (the fresh's
 * `operationId` per op over `newMutationContext`). The catalog's truth
 * stands in the bridge — the hook's state is the read projection,
 * re-read over the own's successful mutations (the auto's stand) + the
 * manual's `refresh` (the contract's catalog stands no push — the
 * per-table's events stand over the `useDatabaseTable`'s subscription).
 * The create / rename's failures stand their promises' rejects (the
 * `BridgeError` stand) — the `error` state is the catalog read's own.
 */
function useTableList(bridge: DatabaseBridge): UseTableList {
  const [tables, setTables] = useState<TableRef[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<BridgeError | null>(null);
  // Returning to the same bridge starts a new session; pending writes belong to the old one.
  const active = useRef<{ bridge: DatabaseBridge } | null>({ bridge });
  useLayoutEffect(() => {
    active.current ??= { bridge };
    return () => {
      active.current = null;
    };
  }, [bridge]);
  // The stale read's guard (the in-flight's supersede stands dropped).
  const readSeq = useRef(0);

  const refresh = useCallback(async () => {
    const session = active.current;
    if (session === null) return;
    const currentBridge = session.bridge;
    const seq = ++readSeq.current;
    const isCurrent = () => seq === readSeq.current && active.current === session;
    setLoading(true);
    try {
      validateProtocolDescriptor(await currentBridge.describeProtocol());
      if (!isCurrent()) return;
      const list = await currentBridge.listTables();
      if (!isCurrent()) return;
      setTables(list);
      setError(null);
    } catch (error) {
      if (!isCurrent()) return;
      setTables(null);
      setError(toBridgeError(error));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [bridge, refresh]);

  const mutate = useCallback(
    async <T>(dispatch: (target: DatabaseBridge) => Promise<T>): Promise<T> => {
      const session = active.current;
      try {
        if (session === null) throw new BridgeError("unavailable", "The table catalog is no longer active.");
        const descriptor = await session.bridge.describeProtocol();
        if (active.current !== session)
          throw new BridgeError("unavailable", "The table catalog changed before the write.");
        validateProtocolDescriptor(descriptor);
        const result = await dispatch(session.bridge);
        if (active.current === session) await refresh();
        return result;
      } catch (error) {
        throw toBridgeError(error);
      }
    },
    [refresh]
  );

  const create = useCallback(
    async (name: string) => (await mutate((target) => target.createTable({ name }, newMutationContext()))).result,
    [mutate]
  );
  const rename = useCallback(
    async (tableId: string, name: string) => {
      await mutate((target) => target.renameTable(tableId, { name }, newMutationContext()));
    },
    [mutate]
  );

  return { tables, loading, error, refresh, create, rename };
}

export { useTableList };
