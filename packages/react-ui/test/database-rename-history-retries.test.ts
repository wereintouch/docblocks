// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BridgeError } from "../src/database/bridge";
import type { DatabaseBridge, MutationContext } from "../src/database/bridge";
import { useDatabaseTable } from "../src/database/use-database-table";
import { ctx } from "./database-integrity.helpers";

afterEach(cleanup);

describe("table rename history retries", () => {
  it.each(["undo", "redo"] as const)(
    "replays a lost %s receipt without overwriting a later rename",
    async (direction) => {
      const base = createMemoryDatabaseBridge();
      const first = (await base.createTable({ name: "Original" }, ctx())).result.id;
      const second = (await base.createTable({ name: "Other" }, ctx())).result.id;
      const otherBefore = await base.describeTable(second);
      const calls: { context: MutationContext; receipt: Awaited<ReturnType<DatabaseBridge["renameTable"]>> }[] = [];
      let loseResponse = false;
      const bridge: DatabaseBridge = {
        ...base,
        async renameTable(tableId, input, context) {
          const receipt = await base.renameTable(tableId, input, context);
          calls.push({ context, receipt });
          if (loseResponse) {
            loseResponse = false;
            throw new BridgeError("timeout", "The response was lost.");
          }
          return receipt;
        },
      };
      const { result } = renderHook(() => useDatabaseTable(bridge, first));
      await waitFor(() => expect(result.current.phase).toBe("ready"));
      await act(async () => {
        await result.current.renameTable("First");
        if (direction === "redo") await result.current.undo();
      });
      loseResponse = true;
      await act(async () => {
        await result.current[direction]();
      });
      expect(result.current.errorCode).toBe("timeout");
      const lost = calls.at(-1)!;
      expect((await base.describeTable(first)).table.name).toBe(direction === "undo" ? "Original" : "First");
      await act(async () => {
        await base.renameTable(first, { name: "Peer" }, ctx());
      });
      await act(async () => {
        await result.current[direction]();
      });
      const replay = calls.at(-1)!;
      expect(replay.context).toEqual(lost.context);
      expect(replay.receipt).toEqual(lost.receipt);
      expect((await base.describeTable(first)).table.name).toBe("Peer");
      await waitFor(() => expect(result.current.table?.name).toBe("Peer"));
      expect(await base.describeTable(second)).toEqual(otherBefore);
      expect(result.current.error).toBeNull();

      await act(async () => {
        await result.current[direction === "undo" ? "redo" : "undo"]();
        await result.current[direction]();
      });
      expect(calls.at(-1)!.context.operationId).not.toBe(lost.context.operationId);
      expect((await base.describeTable(first)).table.name).toBe(direction === "undo" ? "Original" : "First");
      expect(await base.describeTable(second)).toEqual(otherBefore);
    }
  );
});
