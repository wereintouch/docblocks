// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act, useState } from "react";

import type { DatabaseFilterPayload } from "docblocks-core";

import type { BridgeColumn } from "../src/database/bridge";
import { FilterBuilder } from "../src/database/filter-builder";
import { refEntryKey } from "../src/database/grid/use-ref-tables";
import type { RefTableDataMap } from "../src/database/grid/use-ref-tables";

// The filter's ref value pickers (the enum's options / the row-link's rows,
// the `in` / `not in` multi picker over the option list): the popovers over
// the referenced table's data.
//
// The radix popover drives the open gesture through the pointer API
// (setPointerCapture / hasPointerCapture), which jsdom does not implement.
// The stub keeps the open gesture testable in the unit suite.
beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => cleanup());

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

describe("the filter's ref value pickers (the enum's options / the row-link's rows)", () => {
  const statusCol: BridgeColumn = {
    id: "status",
    name: "Status",
    type: "text",
    refKind: "enum",
    refTableId: "t-status",
    operators: ["is", "is not", "in", "not in", "empty", "not empty"],
  };
  const ownerCol: BridgeColumn = {
    id: "owner",
    name: "Owner",
    type: "text",
    refKind: "row",
    refTableId: "t-people",
    operators: ["is", "is not", "in", "not in", "empty", "not empty"],
  };
  const refTableData: RefTableDataMap = {
    [refEntryKey({ tableId: "t-status" })]: {
      rowIds: ["todo", "done"],
      displays: { todo: "todo", done: "done" },
      colors: {},
    },
    [refEntryKey({ tableId: "t-people" })]: {
      rowIds: ["r-1"],
      displays: { "r-1": "Ann" },
      colors: {},
    },
  };

  function renderRefHarness(
    column: BridgeColumn,
    payload: DatabaseFilterPayload,
    refData: RefTableDataMap = refTableData
  ) {
    const payloads: (DatabaseFilterPayload | null)[] = [];
    function Harness() {
      const [draft, setDraft] = useState<DatabaseFilterPayload | null>(payload);
      return (
        <FilterBuilder
          value={draft}
          columns={[column]}
          onChange={(next) => {
            setDraft(next);
            payloads.push(next);
          }}
          refTableData={refData}
        />
      );
    }
    render(<Harness />);
    return payloads;
  }

  it("stands the enum's options over the dict (the pick commits the option's id; the clear stands the undefined)", async () => {
    const payloads = renderRefHarness(statusCol, { logic: "and", conditions: [{ columnId: "status", op: "is" }] });
    const trigger = () => document.querySelector<HTMLElement>("[data-slot='docblocks/filter-value']")!;
    expect(trigger().getAttribute("data-value-kind")).toBe("enum");
    fireEvent.click(trigger());
    await poll(() =>
      document.querySelector("[data-slot='docblocks/database-enum-picker-row']") !== null ? true : null
    );
    const rows = () => [...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/database-enum-picker-row']")];
    expect(rows().map((entry) => entry.getAttribute("data-option-value"))).toEqual(["todo", "done"]);
    fireEvent.click(rows()[1]!);
    expect(payloads.at(-1)?.conditions[0]?.value).toBe("done");
    await poll(() =>
      document.querySelector("[data-slot='docblocks/filter-value']")!.textContent === "done" ? true : null
    );

    // The clear's option stands back the empty's stand (the ref's value may
    // be absent — the operator's emptiness's checks stand separate).
    fireEvent.click(trigger());
    await poll(() =>
      document.querySelector("[data-slot='docblocks/database-enum-picker-clear']") !== null ? true : null
    );
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/database-enum-picker-clear']")!);
    expect(payloads.at(-1)?.conditions[0]?.value).toBeUndefined();
  });

  it("stands the in / not in's multi picker (the selected labels' chips + the checkbox list's id array)", async () => {
    const payloads = renderRefHarness(statusCol, {
      logic: "and",
      conditions: [{ columnId: "status", op: "in", value: ["todo", "done"] }],
    });
    const trigger = () => document.querySelector<HTMLElement>("[data-slot='docblocks/filter-value']")!;
    expect(trigger().getAttribute("data-value-kind")).toBe("enum");
    // The trigger stands the chips of the labels (never the raw id list);
    // the wire value stands the id array.
    expect(trigger().getAttribute("data-value")).toBe("todo,done");
    const chips = () => [...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/database-ref-chip']")];
    expect(chips().map((chip) => chip.textContent)).toEqual(["todo", "done"]);

    fireEvent.click(trigger());
    await poll(() =>
      document.querySelector("[data-slot='docblocks/database-ref-multi-option']") !== null ? true : null
    );
    const options = () => [
      ...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/database-ref-multi-option']"),
    ];
    expect(options().map((entry) => entry.getAttribute("data-option-value"))).toEqual(["todo", "done"]);
    expect(options().every((entry) => entry.getAttribute("data-state") === "checked")).toBe(true);

    // The toggle commits the array without the option; the last removal
    // stands the no-value stand.
    fireEvent.click(options()[0]!);
    expect(payloads.at(-1)?.conditions[0]?.value).toEqual(["done"]);
    fireEvent.click(options()[1]!);
    expect(payloads.at(-1)?.conditions[0]?.value).toBeUndefined();
  });

  it("stands the row-link's in / not in's multi picker over the rows", async () => {
    const payloads = renderRefHarness(ownerCol, {
      logic: "and",
      conditions: [{ columnId: "owner", op: "not in", value: ["r-1"] }],
    });
    const trigger = () => document.querySelector<HTMLElement>("[data-slot='docblocks/filter-value']")!;
    expect(trigger().getAttribute("data-value-kind")).toBe("row-link");
    expect(trigger().textContent).toContain("Ann");
    fireEvent.click(trigger());
    await poll(() =>
      document.querySelector("[data-slot='docblocks/database-ref-multi-option']") !== null ? true : null
    );
    const option = document.querySelector<HTMLElement>("[data-slot='docblocks/database-ref-multi-option']")!;
    expect(option.getAttribute("data-option-value")).toBe("r-1");
    fireEvent.click(option);
    expect(payloads.at(-1)?.conditions[0]?.value).toBeUndefined();
  });

  it("stands the multi picker's skeleton over the loading ref data (the raw ids never render)", () => {
    const loadingMap: RefTableDataMap = {
      [refEntryKey({ tableId: "t-status" })]: { rowIds: [], displays: {}, colors: {}, loading: true },
    };
    renderRefHarness(
      statusCol,
      { logic: "and", conditions: [{ columnId: "status", op: "in", value: ["todo"] }] },
      loadingMap
    );
    const trigger = () => document.querySelector<HTMLElement>("[data-slot='docblocks/filter-value']")!;
    expect(trigger().querySelector("[data-slot='docblocks/database-ref-chip-loading']")).not.toBeNull();
    expect(trigger().textContent).not.toContain("todo");
    expect(trigger().getAttribute("data-value")).toBeNull();
  });

  it("stands the row-link's rows over the displays (the pick commits the row's id)", async () => {
    const payloads = renderRefHarness(ownerCol, { logic: "and", conditions: [{ columnId: "owner", op: "is" }] });
    const trigger = () => document.querySelector<HTMLElement>("[data-slot='docblocks/filter-value']")!;
    expect(trigger().getAttribute("data-value-kind")).toBe("row-link");
    fireEvent.click(trigger());
    await poll(() =>
      document.querySelector("[data-slot='docblocks/database-row-picker-row']") !== null ? true : null
    );
    const row = document.querySelector<HTMLElement>("[data-slot='docblocks/database-row-picker-row']")!;
    expect(row.getAttribute("data-row-id")).toBe("r-1");
    expect(row.textContent).toBe("Ann");
    fireEvent.click(row);
    expect(payloads.at(-1)?.conditions[0]?.value).toBe("r-1");
  });
});
