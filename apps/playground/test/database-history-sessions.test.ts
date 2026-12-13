import { describe, expect, it } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection } from "../src/memory-bridge";
import { ctx, recordingObserver } from "./database-bridge-helpers";
import { EXACT } from "./database-exact-helpers";

describe("formula history sessions", () => {
  it("shares committed status but restricts inverse access to the initiating wrapper", async () => {
    const memory = createMemoryDatabaseBridge();
    const ownerWrapper = withFormulaProjection(memory);
    const otherWrapper = withFormulaProjection(memory);
    const owner = await ownerWrapper.openProjection!(EXACT);
    const other = await otherWrapper.openProjection!(EXACT);
    const table = (await owner.createTable({ name: "Notes" }, ctx())).result;
    const observer = recordingObserver();
    const watch = other.subscribeTable(table.id, { afterSeq: 0 }, observer);
    await other.renameTable(table.id, { name: "Shared" }, ctx());
    const receipt = await owner.extensions!.formulas!.saveFormula(
      table.id,
      {
        name: "Computed",
        expr: { kind: "literal", type: "text", value: "value" },
        registryVersion: "registry-1",
        expectedSchemaRevision: (await owner.describeTable(table.id)).schemaRevision,
      },
      ctx()
    );
    expect(await other.getOperationStatus(receipt.operationId)).toEqual({ state: "committed", receipt });
    const credential = await owner.extensions!.history!.getInverse(table.id, { operationId: receipt.operationId });
    const notFound = { code: "not_found", message: "Operation not found." };
    await expect(
      other.extensions!.history!.getInverse(table.id, { operationId: receipt.operationId })
    ).rejects.toMatchObject(notFound);
    await expect(
      other.extensions!.history!.reverse(table.id, { token: credential.token }, ctx())
    ).rejects.toMatchObject(notFound);
    const reopened = await ownerWrapper.openProjection!(EXACT);
    expect(await reopened.extensions!.history!.getInverse(table.id, { operationId: receipt.operationId })).toEqual(
      credential
    );
    await expect(
      reopened.extensions!.history!.reverse(table.id, { token: credential.token }, ctx())
    ).resolves.toMatchObject({
      result: { reversible: true },
    });
    watch.unsubscribe();
    const origins = observer.envelopes.map((event) => event.originSessionId);
    expect(origins).toHaveLength(4);
    expect(origins[1]).not.toBe(origins[0]);
    expect(origins.slice(2)).toEqual([origins[0], origins[0]]);
  });
});
