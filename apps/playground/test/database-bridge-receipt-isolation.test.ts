import type { BatchOp, MutationReceipt } from "docblocks-react-ui";
import { describe, expect, it } from "vitest";

import { createMemoryDatabaseBridge } from "../src/memory-bridge";
import { ctx, recordingObserver, seedTable } from "./database-bridge-helpers";

describe("bridge receipt isolation", () => {
  it.each(["write", "replay", "status", "live event", "replayed event"] as const)(
    "does not expose the canonical receipt through the %s result",
    async (source) => {
      const bridge = createMemoryDatabaseBridge();
      const { tableId, nameColumnId } = await seedTable(bridge);
      const { page } = await bridge.snapshotTable(tableId, {});
      const input = { afterSeq: page.asOfSeq };
      const mutation = ctx();
      const body: { ops: BatchOp[] } = { ops: [{ op: "create", row: { [nameColumnId]: "Original" } }] };
      const live = recordingObserver();
      const liveHandle = bridge.subscribeTable(tableId, input, live);
      const write = () => bridge.batchRows(tableId, body, mutation);
      const status = () => bridge.getOperationStatus(mutation.operationId);
      const replayEvent = () => {
        const replay = recordingObserver();
        bridge.subscribeTable(tableId, input, replay).unsubscribe();
        expect(replay.envelopes).toHaveLength(1);
        return replay.envelopes[0]!;
      };
      const first = await write();
      liveHandle.unsubscribe();
      expect(live.envelopes).toHaveLength(1);
      const original = structuredClone(first);
      const rowId = original.result.rows[0]!.id;
      let exposed: MutationReceipt<unknown>;
      switch (source) {
        case "write":
          exposed = first;
          break;
        case "replay":
          exposed = await write();
          break;
        case "status": {
          const response = await status();
          if (response.state !== "committed") throw new Error("Expected a committed operation.");
          exposed = response.receipt;
          break;
        }
        case "live event":
          exposed = live.envelopes[0]!.receipt!;
          break;
        case "replayed event":
          exposed = replayEvent().receipt!;
          break;
      }
      const created = (exposed as typeof first).result.rows[0]!;
      exposed.txId = "modified";
      exposed.revisions[rowId] = "modified";
      created.id = "modified";
      created.cells[nameColumnId] = "modified";

      const [replay, reconciliation] = await Promise.all([write(), status()]);
      expect({ replay, reconciliation, eventReceipt: replayEvent().receipt }).toEqual({
        replay: original,
        reconciliation: { state: "committed", receipt: original },
        eventReceipt: original,
      });
    }
  );
});
