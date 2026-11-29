// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { cleanup, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act, useState } from "react";

import type { DatabaseSortKey } from "docblocks-core";

import type { BridgeColumn, DatabaseBridge, MutationContext, PageQuery, RowWire } from "../src/database/bridge";
import { GridSortMenu } from "../src/database/grid/GridSortMenu";
import { useDatabaseTable } from "../src/database/use-database-table";

// The sort view state: the menu's draft (the keys' order is the priority,
// the grip's drag / the arrow keys reorder, Apply commits one view patch,
// Clear resets) and the hook's pass-through (the block's `columnId` keys map
// to the contract's `fieldId` sort input; the rows stand the server's
// order).

// The popper / the pickers drive the pointer API, which jsdom does not
// implement.
beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => cleanup());

function ctx(): MutationContext {
  return { operationId: crypto.randomUUID(), issuedAt: new Date().toISOString() };
}

/** Polls a predicate over the act-flushed frames (the portal's mount). */
async function poll<T>(pred: () => T | null): Promise<T | null> {
  const deadline = Date.now() + 1000;
  for (;;) {
    let value: T | null = null;
    await act(async () => {
      value = pred();
    });
    if (value !== null) return value;
    if (Date.now() >= deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const COLUMNS: BridgeColumn[] = [
  { id: "name", name: "Name", type: "text" },
  { id: "count", name: "Count", type: "integer" },
  { id: "done", name: "Done", type: "boolean" },
];

describe("the sort menu (the draft's keys, the reorder, the apply / the clear)", () => {
  function Harness({ initial, onPatch }: { initial?: DatabaseSortKey[]; onPatch?: (patch: unknown) => void }) {
    const [sort, setSort] = useState<DatabaseSortKey[] | undefined>(initial);
    return (
      <GridSortMenu
        columns={COLUMNS}
        sort={sort}
        onViewChange={(patch) => {
          const next = (patch as { sort?: DatabaseSortKey[] }).sort;
          setSort(next);
          onPatch?.(patch);
        }}
      />
    );
  }
  const trigger = () => document.querySelector<HTMLElement>("[data-slot='docblocks/database-sort']")!;
  const rows = () => [...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/sort-row']")];
  const open = async () => {
    fireEvent.click(trigger());
    await poll(() => (document.querySelector("[data-slot='docblocks/sort-builder']") !== null ? true : null));
  };

  it("adds the first column's key, picks a column, toggles the direction, and commits one view patch on Apply", async () => {
    const patches: unknown[] = [];
    render(<Harness onPatch={(patch) => patches.push(patch)} />);
    // The trigger stands the icon button (no active sort yet).
    expect(trigger().tagName).toBe("BUTTON");
    expect(trigger().getAttribute("data-active")).toBeNull();
    await open();
    expect(document.querySelector("[data-slot='docblocks/sort-empty']")).not.toBeNull();

    // The add stands the first unused column's ascending key.
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/sort-add']")!);
    await poll(() => (rows().length === 1 ? true : null));
    expect(rows()[0]!.getAttribute("data-column-id")).toBe("name");
    expect(rows()[0]!.getAttribute("data-direction")).toBe("asc");
    expect(rows()[0]!.querySelector("[data-slot='docblocks/sort-column']")!.textContent).toBe("Name");

    // The column picker's list stands the not-yet-used columns (the active
    // one keeps its own seat, so the pick never duplicates a key).
    fireEvent.click(rows()[0]!.querySelector<HTMLElement>("[data-slot='docblocks/sort-column']")!);
    await poll(() => (document.querySelector("[data-slot='docblocks/sort-column-option']") !== null ? true : null));
    expect(
      [...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/sort-column-option']")].map((entry) =>
        entry.getAttribute("data-column-id")
      )
    ).toEqual(["name", "count", "done"]);
    fireEvent.click(
      document.querySelector<HTMLElement>("[data-slot='docblocks/sort-column-option'][data-column-id='count']")!
    );
    await poll(() => (rows()[0]?.getAttribute("data-column-id") === "count" ? true : null));

    // The direction toggle flips the key (the draft only — no patch yet).
    fireEvent.click(rows()[0]!.querySelector<HTMLElement>("[data-slot='docblocks/sort-direction']")!);
    await poll(() => (rows()[0]?.getAttribute("data-direction") === "desc" ? true : null));
    expect(patches).toHaveLength(0);

    // Apply commits the draft as the view's sort (one patch).
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/sort-apply']")!);
    expect(patches).toEqual([{ sort: [{ columnId: "count", direction: "desc" }] }]);
    await poll(() => (trigger().getAttribute("data-active") === "true" ? true : null));
  });

  it("stands the second key below the first (the keys' order is the priority), reorders over the grip's arrow keys, and removes a key", async () => {
    render(<Harness initial={[{ columnId: "name", direction: "asc" }]} />);
    await open();
    await poll(() => (rows().length === 1 ? true : null));
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/sort-add']")!);
    await poll(() => (rows().length === 2 ? true : null));

    // The second key takes the next unused column; the offered list excludes
    // the first key's column.
    expect(rows()[1]!.getAttribute("data-column-id")).toBe("count");
    fireEvent.click(rows()[1]!.querySelector<HTMLElement>("[data-slot='docblocks/sort-column']")!);
    await poll(() => (document.querySelector("[data-slot='docblocks/sort-column-option']") !== null ? true : null));
    expect(
      [...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/sort-column-option']")].map((entry) =>
        entry.getAttribute("data-column-id")
      )
    ).toEqual(["count", "done"]);
    fireEvent.keyDown(document.body, { key: "Escape" });
    await poll(() => (document.querySelector("[data-slot='docblocks/sort-column-option']") === null ? true : null));

    // The grip's ArrowUp stands the second key first (the priority changes).
    fireEvent.keyDown(rows()[1]!.querySelector<HTMLElement>("[data-slot='docblocks/sort-move']")!, { key: "ArrowUp" });
    await poll(() => (rows()[0]?.getAttribute("data-column-id") === "count" ? true : null));
    expect(rows().map((row) => row.getAttribute("data-column-id"))).toEqual(["count", "name"]);

    // The remove drops the key.
    fireEvent.click(rows()[1]!.querySelector<HTMLElement>("[data-slot='docblocks/sort-remove']")!);
    await poll(() => (rows().length === 1 ? true : null));
    expect(rows()[0]!.getAttribute("data-column-id")).toBe("count");

    // Clear resets the draft; Apply commits the empty sort (the physical
    // order's stand).
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/sort-clear']")!);
    await poll(() => (document.querySelector("[data-slot='docblocks/sort-empty']") !== null ? true : null));
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/sort-apply']")!);
    await poll(() => (trigger().getAttribute("data-active") === null ? true : null));
  });

  it("stands the control off without the bridge's serverSort capability", () => {
    render(<GridSortMenu columns={COLUMNS} onViewChange={() => undefined} disabled />);
    expect((trigger() as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("the sort hook's pass-through (the view keys → the wire's sort input)", () => {
  async function seed(bridge: ReturnType<typeof createMemoryDatabaseBridge>) {
    const table = await bridge.createTable({ name: "Sortable" }, ctx());
    const tableId = table.result.id;
    const name = await bridge.createColumn(
      tableId,
      { column: { name: "Name", type: "text", position: 0, nullable: true } },
      ctx()
    );
    const count = await bridge.createColumn(
      tableId,
      { column: { name: "Count", type: "integer", position: 1, nullable: true } },
      ctx()
    );
    for (const [label, value] of [
      ["alpha", 3],
      ["beta", 1],
      ["gamma", 2],
    ] as const) {
      await bridge.batchRows(
        tableId,
        { ops: [{ op: "create", row: { [name.result.id]: label, [count.result.id]: value }, beforeRowId: null }] },
        ctx()
      );
    }
    return { tableId, nameId: name.result.id, countId: count.result.id };
  }

  it("maps the block's columnId keys to the contract's fieldId and stands the server's row order", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seed(bridge);
    const sort: DatabaseSortKey[] = [{ columnId: seeded.countId, direction: "desc" }];
    const seen: PageQuery[] = [];
    const recording: DatabaseBridge = {
      ...bridge,
      snapshotTable: async (tableId: string, query: PageQuery) => {
        seen.push(query);
        return bridge.snapshotTable(tableId, query);
      },
    };
    const { result } = renderHook(() => useDatabaseTable(recording, seeded.tableId, undefined, sort));
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    // The wire input stands the fieldId's shape (never the block's columnId).
    expect(seen.at(-1)?.sort).toEqual([{ fieldId: seeded.countId, direction: "desc" }]);
    const labels = result.current.rows.map((row) => row.cells[seeded.nameId]);
    expect(labels).toEqual(["alpha", "gamma", "beta"]);
  });

  it("keeps the ready rows over a sort change until the new snapshot lands and re-reads the next page's cursor", async () => {
    const bridge = createMemoryDatabaseBridge();
    const seeded = await seed(bridge);
    let calls = 0;
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const gated: DatabaseBridge = {
      ...bridge,
      snapshotTable: async (tableId: string, query: PageQuery) => {
        calls += 1;
        if (calls === 2) await gate;
        return bridge.snapshotTable(tableId, query);
      },
    };
    const { result, rerender } = renderHook(
      ({ sort }: { sort?: DatabaseSortKey[] }) => useDatabaseTable(gated, seeded.tableId, undefined, sort),
      { initialProps: {} as { sort?: DatabaseSortKey[] } }
    );
    await waitFor(() => expect(result.current.phase).toBe("ready"));
    const before = result.current.rows.map((row) => row.rowId);

    rerender({ sort: [{ columnId: seeded.countId, direction: "asc" }] });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    // The ready rows stand over the awaiting snapshot (the filter's
    // flicker-free stand).
    expect(result.current.phase).toBe("ready");
    expect(result.current.rows.map((row) => row.rowId)).toEqual(before);

    await act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    await waitFor(() =>
      expect(result.current.rows.map((row) => row.cells[seeded.nameId])).toEqual(["beta", "gamma", "alpha"])
    );
  });
});

describe("the applied sort's read stand (the deleted column's residue / a normalized write)", () => {
  it("drops an unknown column's key and the duplicate keys at the open", async () => {
    render(
      <GridSortMenu
        columns={COLUMNS}
        sort={[
          { columnId: "gone", direction: "asc" },
          { columnId: "name", direction: "desc" },
          { columnId: "name", direction: "asc" },
        ]}
        onViewChange={() => undefined}
      />
    );
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-sort']")!);
    await poll(() => (document.querySelector("[data-slot='docblocks/sort-builder']") !== null ? true : null));
    const rows = () => [...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/sort-row']")];
    await poll(() => (rows().length === 1 ? true : null));
    // The unknown column's key drops; the duplicate stands once (its first
    // write's direction).
    expect(rows().map((row) => row.getAttribute("data-column-id"))).toEqual(["name"]);
    expect(rows()[0]!.getAttribute("data-direction")).toBe("desc");
  });
});

// The row wire's system instants stand the bridge's contract (the type's
// compile-time pin over the create's payload).
const wireRowShape: Pick<RowWire, "id" | "createdAt" | "updatedAt"> = {
  id: "r-1",
  createdAt: "2026-10-05T12:30:00.000Z",
  updatedAt: "2026-10-05T12:30:00.000Z",
};
void wireRowShape;
