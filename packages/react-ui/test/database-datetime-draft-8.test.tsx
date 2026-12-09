// @vitest-environment jsdom
// The grid-opened datetime's open-time stand: the open-time pin / the
// drafts' init over every entry (the double-press and the grid-opened
// session's seat share the single stand), the no-op / cancel / carryover
// guards over the grid-opened teardown.
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act } from "react";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { DatabaseBridge, MutationContext } from "../src/database/bridge";
import { newMutationContext } from "../src/database/use-database-table";
import { EditorProvider } from "../src/editor-provider";
import { wireInstant } from "./instant-label";

process.env.TZ = "UTC+03:00";

// The radix Select drives the cell's pick through the pointer-capture API
// (setPointerCapture / hasPointerCapture), which jsdom does not implement.
// The stub keeps the open/pick gesture testable in the unit suite.
beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});

const CREATED_AT = "2026-10-10T00:00:00.000Z";

/** The write context (a fresh operation id per call). */
function ctx(): MutationContext {
  return newMutationContext();
}

/** Waits for the grid's async load to settle (the ready / broken phase). */
async function settleGrid() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Polls the condition over the settled frames (the radix portals settle async). */
async function until(condition: () => unknown | Promise<unknown>, label: string): Promise<void> {
  const deadline = Date.now() + 2000;
  for (;;) {
    if (await condition()) return;
    if (Date.now() > deadline) throw new Error(`timed out waiting for: ${label}`);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
}

/** The row's cells over the bridge's page (the page's row order stands). */
async function cellsOf(bridge: DatabaseBridge, tableId: string, rowId: string): Promise<Record<string, unknown>> {
  const page = await bridge.snapshotTable(tableId, {});
  const row = page.page.rows.find((entry) => entry.id === rowId);
  if (row === undefined) throw new Error(`the row "${rowId}" is not in the table "${tableId}"`);
  return row.cells;
}

/** The grid over a fresh bridge: the At (timestamptz) + Title (text)
 *  columns (the At stands the first column — the grid-opened edit's seat),
 *  one seeded row ("a"), the Title-is-"a" filter (the insert's row stands
 *  filtered out — the pending row's seat opens the At cell's edit). */
async function renderGridOpen() {
  const bridge = createMemoryDatabaseBridge();
  const table = await bridge.createTable({ name: "Demo" }, ctx());
  const tableId = table.result.id;
  const at = (
    await bridge.createColumn(
      tableId,
      { column: { name: "At", type: "timestamptz", position: 0, nullable: true } },
      ctx()
    )
  ).result.id;
  const title = (
    await bridge.createColumn(tableId, { column: { name: "Title", type: "text", position: 1, nullable: true } }, ctx())
  ).result.id;
  await bridge.batchRows(tableId, { ops: [{ op: "create", row: { [title]: "a" }, beforeRowId: null }] }, ctx());
  const doc = createDoc({ id: "doc-1", createdAt: CREATED_AT });
  const db = doc.insertBlock("database", {
    tableId,
    filter: { logic: "and", conditions: [{ columnId: title, op: "is", value: "a" }] },
  });
  render(
    <EditorProvider doc={doc} databaseBridge={bridge}>
      <Editor />
    </EditorProvider>
  );
  await settleGrid();
  const pendingCell = () =>
    document.querySelector<HTMLElement>(
      `[data-slot='docblocks/database-cell'][data-column-id='${at}'][data-filter-pending='true']`
    )!;
  const segments = () => [...document.querySelectorAll<HTMLInputElement>("[data-slot='time-segments'] input")];
  /** The add-row chip's click + the pending row's stand (the grid opens
   *  the first column's cell's edit — no double press). */
  const gridOpen = async () => {
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-add-row']")!);
    await until(() => pendingCell() !== undefined && pendingCell() !== null, "the pending row");
    await until(() => document.querySelector("[data-slot='calendar']") !== null, "the calendar");
  };
  /** The pending row's id over the bridge's page (the row without a title). */
  const pendingRowId = async () => {
    const page = await bridge.snapshotTable(tableId, {});
    const row = page.page.rows.find((entry) => entry.cells[title] === undefined || entry.cells[title] === null);
    if (row === undefined) throw new Error("the pending row stands no entry");
    return row.id;
  };
  /** The visible calendar's first day's pick (the M/D/YYYY label's parse —
   *  the calendar's month stands over the current date). */
  const pickDay = async () => {
    const day = document.querySelector<HTMLButtonElement>("button[data-day]")!;
    const [month, dayOfMonth, year] = day.dataset.day!.split("/").map(Number) as [number, number, number];
    fireEvent.click(day);
    return { year, month, dayOfMonth };
  };
  const closeByEnter = async () => {
    fireEvent.keyDown(document.querySelector("[data-slot='popover-content']")!, { key: "Enter", bubbles: true });
    await settleGrid();
  };
  const cancelByEscape = async () => {
    fireEvent.keyDown(document.querySelector("[data-slot='popover-content']")!, { key: "Escape", bubbles: true });
    await settleGrid();
  };
  const closeByOutsidePress = async () => {
    fireEvent.pointerDown(document.body, { button: 0 });
    await settleGrid();
  };
  return {
    bridge,
    tableId,
    at,
    title,
    db,
    pendingCell,
    segments,
    gridOpen,
    pendingRowId,
    pickDay,
    closeByEnter,
    cancelByEscape,
    closeByOutsidePress,
  };
}

afterEach(() => cleanup());

describe("the grid-opened datetime's open-time stand (the pin / the drafts' init)", () => {
  it("the grid-opened session stands the picker at the open and commits on the teardown", async () => {
    const { at, pendingCell, segments, gridOpen, pendingRowId, pickDay, closeByOutsidePress, bridge, tableId } =
      await renderGridOpen();
    await gridOpen();
    // The grid opened the edit (no double press): the cell stands the
    // editing stand and the popover stands open over the empty value's
    // drafts (the empty's time segments stand empty).
    expect(pendingCell().dataset.editing).toBe("true");
    const [hours, minutes] = segments();
    expect(hours!.value).toBe("");
    expect(minutes!.value).toBe("");
    const { year, month, dayOfMonth } = await pickDay();
    fireEvent.change(hours!, { target: { value: "09" } });
    fireEvent.change(minutes!, { target: { value: "30" } });
    const rowId = await pendingRowId();
    await closeByOutsidePress();
    // The teardown's commit stands over the grid-opened session (the
    // outside press clears the session; the cell commits the draft).
    await until(
      async () => (await cellsOf(bridge, tableId, rowId))[at] === wireInstant(year, month, dayOfMonth, 9, 30),
      "the teardown's commit"
    );
    expect(document.querySelector("[data-slot='calendar']")).toBeNull();
  });
  it("the grid-opened commit stands the open-time pin (the peer's revision change)", async () => {
    const { bridge, tableId, at, pendingRowId, pickDay, segments, gridOpen, closeByEnter } = await renderGridOpen();
    await gridOpen();
    await pickDay();
    const [hours, minutes] = segments();
    fireEvent.change(hours!, { target: { value: "09" } });
    fireEvent.change(minutes!, { target: { value: "30" } });
    const rowId = await pendingRowId();
    // The peer's write over the same cell mid-session advances the row's
    // revision; the close's commit stands the open-time pin, so the
    // bridge's conflict rejection stands the peer's value (no silent
    // overwrite over the fresh revision).
    await bridge.batchRows(tableId, { ops: [{ op: "update", rowId, cells: { [at]: "2026-11-11T08:00" } }] }, ctx());
    await closeByEnter();
    await until(async () => (await cellsOf(bridge, tableId, rowId))[at] === "2026-11-11T08:00", "the peer's value");
    expect(await cellsOf(bridge, tableId, rowId)).toMatchObject({ [at]: "2026-11-11T08:00" });
  });
  it("the grid-opened no-op close stands no commit", async () => {
    const { bridge, tableId, at, pendingRowId, gridOpen, closeByOutsidePress } = await renderGridOpen();
    await gridOpen();
    const rowId = await pendingRowId();
    // The untouched session's close (the outside press's teardown stand)
    // stands no write: the open-time value's guard keeps the bridge call
    // out (no no-op undo entry).
    await closeByOutsidePress();
    expect((await cellsOf(bridge, tableId, rowId))[at] ?? null).toBeNull();
  });
  it("the Escape's cancel + the reopen stand the fresh drafts (the carryover)", async () => {
    const {
      bridge,
      tableId,
      at,
      pendingCell,
      segments,
      pickDay,
      gridOpen,
      pendingRowId,
      cancelByEscape,
      closeByEnter,
    } = await renderGridOpen();
    await gridOpen();
    await pickDay();
    const [hours] = segments();
    fireEvent.change(hours!, { target: { value: "09" } });
    const rowId = await pendingRowId();
    await cancelByEscape();
    // The cancel's stand: the draft's drop — no write over the wire.
    expect((await cellsOf(bridge, tableId, rowId))[at] ?? null).toBeNull();
    // The reopen stands the fresh session: the cancelled draft's time
    // stands no carryover — the day-only commit stands the date's midnight
    // (the date-only's wire stand).
    fireEvent.pointerDown(pendingCell(), { button: 0 });
    fireEvent.doubleClick(pendingCell());
    await until(() => document.querySelector("[data-slot='calendar']") !== null, "the reopened calendar");
    const { year, month, dayOfMonth } = await pickDay();
    await closeByEnter();
    const expected = `${year}-${String(month).padStart(2, "0")}-${String(dayOfMonth).padStart(2, "0")}`;
    await until(async () => (await cellsOf(bridge, tableId, rowId))[at] === expected, "the reopened session's commit");
  });
});
