// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import type { FormulaDefinition } from "../src/database/bridge";
import { useDatabaseTableSession } from "../src/database/use-database-table";
import { ctx, seed } from "./database-stream-recovery.helpers";

afterEach(cleanup);

const OFFER = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;

async function setup() {
  const base = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId } = await seed(base);
  const bridge = await base.openProjection!(OFFER);
  const { result } = renderHook(() => useDatabaseTableSession(bridge, tableId, undefined, undefined, OFFER, true));
  await waitFor(() => expect(result.current.data.phase).toBe("ready"));
  const column = (id: string) => result.current.data.table?.columns.find((entry) => entry.id === id);
  const save = async (expr: FormulaDefinition["expr"]) => {
    const { run } = result.current.reversible;
    const { formulas, schemaRevision } = result.current.data;
    if (!run || !formulas || !schemaRevision) throw new Error("Expected a reversible formula session.");
    await act(async () => {
      await run("saveFormula", (ctx) =>
        formulas.saveFormula(
          tableId,
          { name: "Computed", expr, registryVersion: "registry-1", expectedSchemaRevision: schemaRevision },
          ctx
        )
      );
    });
    return waitFor(() => {
      const formula = result.current.data.table?.columns.find((entry) => entry.name === "Computed");
      expect(formula?.formula?.expr).toEqual(expr);
      return formula!.id;
    });
  };
  const undo = () => act(async () => result.current.data.undo());
  const redo = () => act(async () => result.current.data.redo());
  return { result, column, save, undo, redo };
}

it("uses the card revision rather than a stale grid page for no-op detection and undo", async () => {
  const base = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId, nameColumnId, rowIds } = await seed(base);
  const bridge = await base.openProjection!(OFFER);
  const stale = await bridge.snapshotTable(tableId, {});
  const rowId = rowIds[0]!;
  await bridge.batchRows(tableId, { ops: [{ op: "update", rowId, cells: { [nameColumnId]: "Updated" } }] }, ctx());
  const card = (await bridge.snapshotTable(tableId, {})).page.rows[0]!;
  const source: typeof bridge = {
    ...bridge,
    snapshotTable: async () => stale,
    subscribeTable: (id, input, observer) => bridge.subscribeTable(id, input, { ...observer, event: () => {} }),
  };
  const { result } = renderHook(() => useDatabaseTableSession(source, tableId, undefined, undefined, OFFER, true));
  await waitFor(() => expect(result.current.data.phase).toBe("ready"));
  const name = async () => (await bridge.snapshotTable(tableId, {})).page.rows[0]?.cells[nameColumnId];
  expect(result.current.data.rows[0]?.cells[nameColumnId]).toBe("Alice");
  let revision: string | undefined;
  await act(async () =>
    result.current.cards.editCard(card, { [nameColumnId]: "Alice" }, card.revision, (row) => {
      revision = row.revision;
    })
  );
  expect(revision).toBe((await bridge.snapshotTable(tableId, {})).page.rows[0]?.revision);
  expect(await name()).toBe("Alice");
  await act(async () => result.current.data.undo());
  expect(await name()).toBe("Updated");
});

it("redoes a source column and its dependent formula with their original IDs", async () => {
  const { result, column, save, undo, redo } = await setup();
  const sourceId = await act(() => result.current.data.addColumn({ id: "draft", name: "Source", type: "text" }));
  await waitFor(() => expect(column(sourceId)?.name).toBe("Source"));
  const expr = { kind: "field", columnId: sourceId } as const;
  const formulaId = await save(expr);

  await undo();
  await waitFor(() => expect(column(formulaId)).toBeUndefined());
  await undo();
  await waitFor(() => expect(column(sourceId)).toBeUndefined());
  expect(result.current.data.canUndo).toBe(false);

  await redo();
  await redo();
  expect(result.current.data.errorCode).toBeNull();
  await waitFor(() => {
    expect(column(sourceId)?.name).toBe("Source");
    expect(column(formulaId)?.formula?.expr).toEqual(expr);
  });
  expect(result.current.data.canRedo).toBe(false);
});

it("undoes a formula's header rename and then the original formula creation", async () => {
  const { result, column, save, undo } = await setup();
  const expr = { kind: "literal", type: "text", value: "A" } as const;
  const formulaId = await save(expr);
  await act(async () => result.current.data.renameColumn(formulaId, "Renamed"));
  await waitFor(() => expect(column(formulaId)).toMatchObject({ name: "Renamed", formula: { expr } }));

  await undo();
  await waitFor(() => expect(column(formulaId)).toMatchObject({ name: "Computed", formula: { expr } }));
  await undo();
  expect(result.current.data.errorCode).toBeNull();
  await waitFor(() => expect(column(formulaId)).toBeUndefined());
  expect(result.current.data.canUndo).toBe(false);
});
