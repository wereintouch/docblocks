import { useCallback, useEffect, useRef, useState } from "react";

import { toBridgeError, validateProtocolDescriptor } from "../bridge";
import type { BridgeError, DatabaseBridge, TableRef } from "../bridge";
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
  // The bridge stand over a ref (the consumer's instance may re-render).
  const bridgeRef = useRef(bridge);
  bridgeRef.current = bridge;
  // The stale read's guard (the in-flight's supersede stands dropped).
  const readSeq = useRef(0);

  const refresh = useCallback(async () => {
    const currentBridge = bridgeRef.current;
    const seq = ++readSeq.current;
    const isCurrent = () => seq === readSeq.current && bridgeRef.current === currentBridge;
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
    // The bridge's identity stand: a relink (the consumer's fresh bridge
    // instance) re-reads the catalog over the fresh bridge (the
    // `useDatabaseTable`'s re-bootstrap parity); the own's mutations and
    // the manual's `refresh` re-read over the stable instance (the
    // refresh reads the bridge over its ref).
  }, [bridge, refresh]);

  const create = useCallback(
    async (name: string) => {
      const currentBridge = bridgeRef.current;
      try {
        validateProtocolDescriptor(await currentBridge.describeProtocol());
        const receipt = await currentBridge.createTable({ name }, newMutationContext());
        if (bridgeRef.current === currentBridge) await refresh();
        return receipt.result;
      } catch (error) {
        throw toBridgeError(error);
      }
    },
    [refresh]
  );

  const rename = useCallback(
    async (tableId: string, name: string) => {
      const currentBridge = bridgeRef.current;
      try {
        validateProtocolDescriptor(await currentBridge.describeProtocol());
        await currentBridge.renameTable(tableId, { name }, newMutationContext());
        if (bridgeRef.current === currentBridge) await refresh();
      } catch (error) {
        throw toBridgeError(error);
      }
    },
    [refresh]
  );

  return { tables, loading, error, refresh, create, rename };
}

export { useTableList };
