import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection, withReaderProjection } from "../src/memory-bridge";
import { ctx, recordingObserver } from "./database-bridge-helpers";
import { EXACT } from "./database-exact-helpers";

it("recovers a held formula request across import-capable member sessions without sharing inverse access", async () => {
  const fixture = JSON.parse(readFileSync("../../packages/react-ui/conformance/dbx-v1/X08.json", "utf8")) as {
    cases: {
      given: { asOfSeq: number; extensionCapabilities: string[]; extensionSections: string[] };
      then: {
        absentReceiptStatus: { state: string };
        otherUser: { error: object };
        visibleDenied: { error: object };
        expiredKey: { error: object };
      };
    }[];
  };
  const { given, then } = fixture.cases[1]!;
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let drop = false;
  const memory = createMemoryDatabaseBridge({
    beforeFormulaDispatch: () => held,
    onCommit: () => {
      if (drop) throw new Error("Lost reply");
    },
  });
  const owner = withFormulaProjection(memory, true, { ownerId: "a", canImport: true });
  const author = await owner.openProjection!(EXACT);
  const tab = await withFormulaProjection(memory, true, { ownerId: "a", canImport: true }).openProjection!(EXACT);
  const reader = await withReaderProjection(memory, { ownerId: "b", canImport: false }).openProjection!(EXACT);
  const { id } = (await author.createTable({ name: "Shared" }, ctx())).result;
  const { result: column } = await author.createColumn(
    id,
    { column: { name: "Amount", position: 0, type: "numeric", nullable: true } },
    ctx()
  );
  for (let i = 2; i < given.asOfSeq; i++) await author.renameTable(id, { name: `Name ${i}` }, ctx());
  expect((await author.snapshotTable(id, {})).page.asOfSeq).toBe(given.asOfSeq);
  const protocol = await author.describeProtocol();
  expect(protocol).toMatchObject({
    protocolVersion: 2,
    projection: EXACT,
    capabilities: expect.arrayContaining(given.extensionCapabilities),
  });
  const listeners = [recordingObserver(), recordingObserver()];
  const watches = [];
  for (const [index, bridge] of [author, reader].entries()) {
    expect(await bridge.describeProtocol()).toEqual(protocol);
    expect(Object.keys(bridge.extensions!).sort()).toEqual([...given.extensionSections].sort());
    const ready = vi.fn();
    watches.push(bridge.subscribeTable(id, { afterSeq: given.asOfSeq }, { ...listeners[index]!, ready }));
    expect(ready).toHaveBeenCalledWith({ afterSeq: given.asOfSeq, headSeq: given.asOfSeq, protocol });
  }
  const op = ctx();
  const request = {
    name: "Computed",
    expr: { kind: "field" as const, columnId: column.id },
    registryVersion: "registry-1",
    expectedSchemaRevision: (await author.describeTable(id)).schemaRevision,
  };
  const save = author.extensions!.formulas!.saveFormula;
  const response = save(id, request, op);
  const pending = await author.getOperationStatus(op.operationId);
  expect(pending).toEqual(then.absentReceiptStatus);
  expect(listeners[0]!.envelopes).toEqual([]);
  drop = true;
  release();
  await expect(response).rejects.toThrow("Lost reply");
  drop = false;
  const status = await author.getOperationStatus(op.operationId);
  if (status.state !== "committed") throw new Error("Missing receipt");
  const otherStatus = await reader.getOperationStatus(op.operationId);
  expect(otherStatus).toEqual(status);
  expect(status.receipt.result).toEqual({ reversible: true });
  const history = author.extensions!.history!;
  const key = await history.getInverse(id, op);
  expect(await history.getInverse(id, op)).toEqual(key);
  for (const other of [tab, reader])
    await expect(other.extensions!.history!.getInverse(id, op)).rejects.toMatchObject(then.otherUser.error);
  await expect(reader.extensions!.history!.getInverse(id, ctx())).rejects.toMatchObject(then.otherUser.error);
  const retried = await save(id, request, op);
  expect(retried).toEqual(status.receipt);
  await expect(save(id, { ...request, name: "Changed" }, op)).rejects.toMatchObject({ code: "idempotency_conflict" });
  const replay = recordingObserver();
  reader.subscribeTable(id, { afterSeq: given.asOfSeq }, replay).unsubscribe();
  expect(replay.envelopes).toHaveLength(1);
  const schema = await reader.describeTable(id);
  const computed = schema.columns[1]!;
  expect(computed).toEqual({
    id: expect.any(String),
    revision: expect.any(String),
    name: request.name,
    type: "numeric",
    position: 1,
    nullable: true,
    formula: { expr: request.expr, registryVersion: request.registryVersion },
  });
  const { txId, committedSeq } = status.receipt;
  expect(committedSeq).toBeGreaterThan(given.asOfSeq);
  expect(replay.envelopes[0]).toEqual({
    tableId: id,
    txId,
    seq: committedSeq,
    originSessionId: expect.any(String),
    operationId: op.operationId,
    kind: "commit",
    prevSeq: given.asOfSeq,
    receipt: {
      txId,
      committedSeq,
      operationId: op.operationId,
      result: { reversible: true },
      revisions: { [computed.id]: computed.revision },
    },
    events: [{ type: "field.created", payload: { schemaRevision: schema.schemaRevision, column: computed } }],
  });
  const outputs = JSON.stringify({
    pending,
    status,
    otherStatus,
    retried,
    live: listeners.map((listener) => listener.envelopes),
    replay: replay.envelopes,
  });
  expect(outputs).not.toMatch(/"(?:token|preimage|privateQuery)":/);
  expect(outputs).not.toContain(key.token);
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(key.expiresAt) + 1000);
  try {
    await expect(history.reverse(id, key, ctx())).rejects.toMatchObject(then.expiredKey.error);
  } finally {
    clock.mockRestore();
  }
  await expect(
    reader.extensions!.formulas!.saveFormula(id, { ...request, expectedSchemaRevision: schema.schemaRevision }, ctx())
  ).rejects.toMatchObject(then.visibleDenied.error);
  expect(schema.columns.filter((c) => c.formula)).toHaveLength(1);
  for (const listener of listeners) expect(listener.envelopes).toEqual(replay.envelopes);
  for (const watch of watches) watch.unsubscribe();
});
