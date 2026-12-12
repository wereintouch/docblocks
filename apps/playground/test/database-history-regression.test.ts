import type { Expr, FormulasExtension } from "docblocks-react-ui";
import { describe, expect, it } from "vitest";

import { createMemoryDatabaseBridge, withFormulaProjection } from "../src/memory-bridge";
import { ctx, recordingObserver, seedTable } from "./database-bridge-helpers";

type SaveInput = Parameters<FormulasExtension["saveFormula"]>[1];

async function setup() {
  const bridge = createMemoryDatabaseBridge();
  const { tableId, ageColumnId, nameColumnId } = await seedTable(bridge);
  const { formulas, history } = bridge.extensions!;
  const describeTable = () => bridge.describeTable(tableId);
  const snapshot = () => bridge.snapshotTable(tableId, {});
  const input = async (): Promise<SaveInput> => ({
    name: "Private creation preimage",
    expr: { kind: "field", columnId: ageColumnId },
    registryVersion: "registry-1",
    expectedSchemaRevision: (await describeTable()).schemaRevision,
  });
  const save = (request: SaveInput, mutation = ctx()) => formulas!.saveFormula(tableId, request, mutation);
  const key = (operationId: string) => history!.getInverse(tableId, { operationId });
  const reverse = (token: string, mutation = ctx()) => history!.reverse(tableId, { token }, mutation);
  return { bridge, tableId, ageColumnId, nameColumnId, input, save, key, reverse, describeTable, snapshot };
}

describe("formula history regressions", () => {
  it("rejects a save with no expected schema revision, without committing", async () => {
    const { bridge, input, save, snapshot } = await setup();
    const before = await snapshot();
    const missingRevision: Partial<SaveInput> = await input();
    delete missingRevision.expectedSchemaRevision;
    const mutation = ctx();

    await expect(save(missingRevision as SaveInput, mutation)).rejects.toMatchObject({ code: "validation" });
    await expect(bridge.getOperationStatus(mutation.operationId)).rejects.toMatchObject({ code: "operation_unknown" });
    expect(await snapshot()).toEqual(before);
  });

  it("rejects deep or wide expressions with limit_exceeded without fingerprinting them recursively", async () => {
    const { input, save, snapshot } = await setup();
    const before = await snapshot();
    const request = await input();
    const leaf: Expr = { kind: "literal", type: "text", value: "x" };
    let deep: Expr = leaf;
    for (let i = 0; i < 10_000; i++) deep = { kind: "call", fn: "concat", args: [deep, leaf] };
    const wide: Expr = { kind: "call", fn: "concat", args: Array<Expr>(256).fill(leaf) };

    await expect(save({ ...request, expr: deep })).rejects.toMatchObject({ code: "limit_exceeded" });
    await expect(save({ ...request, expr: wide })).rejects.toMatchObject({ code: "limit_exceeded" });
    expect(await snapshot()).toEqual(before);
  });

  it("measures the decoded literal limit in bytes and accepts the boundary", async () => {
    const { input, save, snapshot } = await setup();
    const before = await snapshot();
    const request = await input();
    const maxLength = 2_048;
    const value = "é".repeat(maxLength);

    await expect(
      save({ ...request, expr: { kind: "literal", type: "text", value: `${value}é` } })
    ).rejects.toMatchObject({
      code: "payload_too_large",
    });
    expect(await snapshot()).toEqual(before);
    expect((await save({ ...request, expr: { kind: "literal", type: "text", value } })).result).toEqual({
      reversible: true,
    });
  });

  it("replays a legitimate save after its schema revision and dependency have changed", async () => {
    const { bridge, tableId, ageColumnId, input, save, key, reverse, snapshot } = await setup();
    const request = await input();
    const mutation = ctx();
    const created = await save(request, mutation);
    await reverse((await key(created.operationId)).token);
    await bridge.deleteColumn(tableId, ageColumnId, ctx());
    const before = await snapshot();

    expect(await save(request, mutation)).toEqual(created);
    await expect(save(request)).rejects.toMatchObject({ code: "conflict" });
    await expect(save({ ...request, name: "Different request" }, mutation)).rejects.toMatchObject({
      code: "idempotency_conflict",
    });
    expect(await snapshot()).toEqual(before);
  });

  it("publishes only an invalidation and public receipt when undoing creation, live and on replay", async () => {
    const { bridge, tableId, input, save, key, reverse, describeTable, snapshot } = await setup();
    const request = await input();
    const created = await save(request);
    const [columnId] = Object.keys(created.revisions);
    const start = { afterSeq: (await snapshot()).page.asOfSeq };
    const projected = await withFormulaProjection(bridge).openProjection!({
      revision: "DBX/1",
      scalarProfile: "exact-v1",
    });
    const live = recordingObserver();
    const handle = projected.subscribeTable(tableId, start, live);
    const { token } = await key(created.operationId);
    const mutation = ctx();
    const undone = await reverse(token, mutation);
    const redo = await key(undone.operationId);
    const status = await bridge.getOperationStatus(undone.operationId);
    expect(await reverse(token, mutation)).toEqual(undone);
    expect(status).toEqual({ state: "committed", receipt: undone });
    expect((await describeTable()).columns.some(({ id }) => id === columnId)).toBe(false);
    expect(undone.result).toEqual({ reversible: true });

    const replay = recordingObserver();
    projected.subscribeTable(tableId, start, replay).unsubscribe();
    handle.unsubscribe();
    expect(live.envelopes).toEqual(replay.envelopes);
    expect(live.envelopes).toMatchObject([
      { kind: "invalidate", seq: start.afterSeq + 1, prevSeq: start.afterSeq, receipt: undone, events: [] },
    ]);
    const publicData = JSON.stringify({ status, replay: replay.envelopes });
    expect(publicData).not.toContain(request.name);
    expect(publicData).not.toContain(token);
    expect(publicData).not.toContain(redo.token);
  });

  it("checks formula dependencies before restore and carries the original lineage through deletion and restoration", async () => {
    const { bridge, tableId, ageColumnId, nameColumnId, input, save, key, reverse, snapshot, describeTable } =
      await setup();
    const request = await input();
    const created = await save(request);
    const columnId = Object.keys(created.revisions)[0]!;
    const replaced = await save({ ...(await input()), columnId, expr: { kind: "field", columnId: nameColumnId } });
    const reverted = await reverse((await key(replaced.operationId)).token);
    const deleted = await bridge.deleteColumn(tableId, columnId, ctx());
    await bridge.deleteColumn(tableId, ageColumnId, ctx());
    const before = await snapshot();
    const restoreMutation = ctx();

    await expect(bridge.restoreDeletedColumn(tableId, columnId, restoreMutation)).rejects.toMatchObject({
      code: "conflict",
      details: { reason: "formula_dependency" },
    });
    expect(await snapshot()).toEqual(before);
    await bridge.restoreDeletedColumn(tableId, ageColumnId, ctx());
    const restored = await bridge.restoreDeletedColumn(tableId, columnId, restoreMutation);
    expect(restored.result.formula?.expr).toEqual(request.expr);
    expect(
      new Set([created, replaced, reverted, deleted, restored].map(({ revisions }) => revisions[columnId])).size
    ).toBe(5);

    const undone = await reverse((await key(created.operationId)).token);
    expect((await describeTable()).columns.some(({ id }) => id === columnId)).toBe(false);
    const afterUndo = await snapshot();
    expect(await bridge.restoreDeletedColumn(tableId, columnId, restoreMutation)).toEqual(restored);
    expect(await snapshot()).toEqual(afterUndo);
    await reverse((await key(undone.operationId)).token);
    expect((await describeTable()).columns.find(({ id }) => id === columnId)?.formula?.expr).toEqual(request.expr);
  });

  it("does not revive an older inverse after a direct edit followed by deletion and restoration", async () => {
    const { bridge, tableId, input, save, key, reverse, snapshot } = await setup();
    const created = await save(await input());
    const columnId = Object.keys(created.revisions)[0]!;
    await bridge.updateColumn(tableId, columnId, { name: "Direct edit" }, ctx());
    await bridge.deleteColumn(tableId, columnId, ctx());
    await bridge.restoreDeletedColumn(tableId, columnId, ctx());
    const before = await snapshot();

    await expect(reverse((await key(created.operationId)).token)).rejects.toMatchObject({ code: "conflict" });
    expect(await snapshot()).toEqual(before);
  });
});
