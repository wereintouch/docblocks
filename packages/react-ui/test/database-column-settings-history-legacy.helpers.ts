import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { renderHook, waitFor } from "@testing-library/react";
import { expect } from "vitest";

import type { Column, ColumnUpdatePatch, DatabaseBridge } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";
import { ctx } from "./database-integrity.helpers";

async function seedSettings(numberDisplay?: Column["numberDisplay"]) {
  const base = createMemoryDatabaseBridge();
  const tableId = (await base.createTable({ name: "Prices" }, ctx())).result.id;
  const otherId = (await base.createTable({ name: "Other prices" }, ctx())).result.id;
  const column = { name: "Price", type: "numeric", position: 0, nullable: true, numberDisplay };
  const columnId = (await base.createColumn(tableId, { column }, ctx())).result.id;
  const otherColumnId = (await base.createColumn(otherId, { column }, ctx())).result.id;
  const readColumn = async () => (await base.describeTable(tableId)).columns[0]!;
  const peerPatch = (patch: ColumnUpdatePatch) => base.updateColumn(tableId, columnId, patch, ctx());
  return { base, tableId, columnId, otherId, otherColumnId, readColumn, peerPatch };
}

async function mountGrid(bridge: DatabaseBridge, tableId: string) {
  const { result } = renderHook(() => useDatabaseTable(bridge, tableId));
  await waitFor(() => expect(result.current.phase).toBe("ready"));
  return result;
}

function legacyBridge(base: DatabaseBridge): DatabaseBridge {
  return {
    ...base,
    async describeProtocol() {
      const descriptor = await base.describeProtocol();
      return {
        ...descriptor,
        capabilities: descriptor.capabilities.filter((capability) => capability !== "columnSettingsReset"),
      };
    },
    updateColumn(tableId, columnId, patch, context) {
      expect(patch).not.toHaveProperty("clear");
      return base.updateColumn(tableId, columnId, patch, context);
    },
  };
}

function deferred() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function holdColumnReceipt(source: DatabaseBridge, matches: (patch: ColumnUpdatePatch) => boolean) {
  const committed = deferred();
  const response = deferred();
  const bridge: DatabaseBridge = {
    ...source,
    async updateColumn(tableId, columnId, patch, context) {
      const receipt = await source.updateColumn(tableId, columnId, patch, context);
      if (matches(patch)) {
        committed.release();
        await response.promise;
      }
      return receipt;
    },
  };
  return { bridge, committed: committed.promise, release: response.release };
}

export { deferred, holdColumnReceipt, legacyBridge, mountGrid, seedSettings };
