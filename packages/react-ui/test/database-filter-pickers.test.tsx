// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act, useState } from "react";

import type { DatabaseFilterPayload } from "docblocks-core";

import type { BridgeColumn } from "../src/database/bridge";
import { FilterBuilder } from "../src/database/filter-builder";
import { refEntryKey } from "../src/database/grid/use-ref-tables";
import type { RefTableDataMap } from "../src/database/grid/use-ref-tables";
import { DocblocksI18nProvider } from "../src/i18n";

// The filter's field and value pickers: the popovers over the column's
// catalog (the column list, the enum's options, the row-link's rows, the
// boolean's two options) — no native select in the filter.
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

/** The controlled harness: the payload lives in the harness's state (the
 *  builder's `value` prop re-renders over the draft's changes). */
function renderHarness(
  columns: BridgeColumn[],
  payload: DatabaseFilterPayload,
  onPayload: (next: DatabaseFilterPayload | null) => void,
  locale?: "ru"
) {
  function Harness() {
    const [draft, setDraft] = useState<DatabaseFilterPayload | null>(payload);
    return (
      <FilterBuilder
        value={draft}
        columns={columns}
        onChange={(next) => {
          setDraft(next);
          onPayload(next);
        }}
      />
    );
  }
  return locale === "ru"
    ? render(
        <DocblocksI18nProvider locale="ru">
          <Harness />
        </DocblocksI18nProvider>
      )
    : render(<Harness />);
}

describe("the filter's field picker (the popover's column list over the condition's column)", () => {
  const nameCol: BridgeColumn = { id: "name", name: "Name", type: "text" };
  const statusCol: BridgeColumn = { id: "status", name: "Status", type: "text", refKind: "enum", refTableId: "t" };

  it("stands the column's name on the trigger; the list stands the columns' order with the active mark; the pick resets the operator and the value", async () => {
    const payloads: (DatabaseFilterPayload | null)[] = [];
    renderHarness(
      [nameCol, statusCol],
      { logic: "and", conditions: [{ columnId: "name", op: "contains", value: "x" }] },
      (next) => payloads.push(next)
    );
    const trigger = () => document.querySelector<HTMLElement>("[data-slot='docblocks/filter-column']")!;
    // The trigger stands the button (the picker's stand) over the column's name.
    expect(trigger().tagName).toBe("BUTTON");
    expect(trigger().textContent).toBe("Name");
    expect(trigger().getAttribute("data-column-id")).toBe("name");

    fireEvent.click(trigger());
    await poll(() => (document.querySelector("[data-slot='docblocks/filter-column-option']") !== null ? true : null));
    const options = () => [...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/filter-column-option']")];
    expect(options().map((entry) => entry.getAttribute("data-column-id"))).toEqual(["name", "status"]);
    expect(options().map((entry) => entry.textContent)).toEqual(["Name", "Status"]);
    // The keyboard's access stands the option's button (the native Tab / Enter's reach).
    for (const entry of options()) expect(entry.tagName).toBe("BUTTON");
    const option = (columnId: string) =>
      document.querySelector<HTMLElement>(
        `[data-slot='docblocks/filter-column-option'][data-column-id='${columnId}']`
      )!;
    expect(option("name").getAttribute("data-active")).toBe("true");
    expect(option("status").getAttribute("data-active")).toBeNull();

    // The pick commits the column's id + the new column's first operator +
    // the value's clear (the previous column's value stands meaningless).
    fireEvent.click(option("status"));
    expect(payloads.at(-1)?.conditions[0]).toEqual({ columnId: "status", op: "is", value: undefined });
    await poll(() => (document.querySelector("[data-slot='docblocks/filter-column-option']") === null ? true : null));
    expect(trigger().textContent).toBe("Status");
    expect(trigger().getAttribute("data-column-id")).toBe("status");
  });
});

describe("the filter's boolean value picker (the two options over the non-nullable cell)", () => {
  const doneCol: BridgeColumn = { id: "done", name: "Done", type: "boolean" };

  it("stands the two options (no empty's stand); the pick commits the boolean; the label follows", async () => {
    const payloads: (DatabaseFilterPayload | null)[] = [];
    renderHarness([doneCol], { logic: "and", conditions: [{ columnId: "done", op: "is" }] }, (next) =>
      payloads.push(next)
    );
    const trigger = () => document.querySelector<HTMLElement>("[data-slot='docblocks/filter-value']")!;
    expect(trigger().tagName).toBe("BUTTON");
    expect(trigger().getAttribute("data-value-kind")).toBe("boolean");
    // The unpicked condition stands the empty's mark (the apply's gate).
    expect(trigger().getAttribute("data-empty")).toBe("true");

    fireEvent.click(trigger());
    await poll(() => (document.querySelector("[data-slot='docblocks/filter-value-option']") !== null ? true : null));
    const options = () => [...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/filter-value-option']")];
    expect(options().map((entry) => entry.getAttribute("data-value"))).toEqual(["true", "false"]);
    expect(options().map((entry) => entry.textContent)).toEqual(["true", "false"]);
    // The boolean cell is never null: no clear's option in the list.
    expect(document.querySelector("[data-slot='docblocks/database-enum-picker-clear']")).toBeNull();
    expect(document.querySelector("[data-slot='docblocks/database-row-picker-clear']")).toBeNull();

    fireEvent.click(
      document.querySelector<HTMLElement>("[data-slot='docblocks/filter-value-option'][data-value='true']")!
    );
    // The wire's stand: the boolean itself (the bridge's strict comparison),
    // never the option's string form.
    expect(payloads.at(-1)?.conditions[0]?.value).toBe(true);
    await poll(() => (document.querySelector("[data-slot='docblocks/filter-value-option']") === null ? true : null));
    expect(trigger().textContent).toBe("true");
    expect(trigger().getAttribute("data-empty")).toBeNull();
    expect(trigger().getAttribute("data-value")).toBe("true");
  });

  it("stands the ru's labels over the ru's locale (the option list + the trigger)", async () => {
    const payloads: (DatabaseFilterPayload | null)[] = [];
    renderHarness(
      [doneCol],
      { logic: "and", conditions: [{ columnId: "done", op: "is", value: false }] },
      (next) => payloads.push(next),
      "ru"
    );
    const trigger = () => document.querySelector<HTMLElement>("[data-slot='docblocks/filter-value']")!;
    expect(trigger().textContent).toBe("нет");
    fireEvent.click(trigger());
    await poll(() => (document.querySelector("[data-slot='docblocks/filter-value-option']") !== null ? true : null));
    expect(
      [...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/filter-value-option']")].map(
        (entry) => entry.textContent
      )
    ).toEqual(["да", "нет"]);
  });
});

describe("the filter's ref value pickers (the enum's options / the row-link's rows)", () => {
  const statusCol: BridgeColumn = {
    id: "status",
    name: "Status",
    type: "text",
    refKind: "enum",
    refTableId: "t-status",
  };
  const ownerCol: BridgeColumn = { id: "owner", name: "Owner", type: "text", refKind: "row", refTableId: "t-people" };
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

  function renderRefHarness(column: BridgeColumn, payload: DatabaseFilterPayload) {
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
          refTableData={refTableData}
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

describe("the filter's audit (the native selects' stand over every column's kind)", () => {
  it("stands no native select in the builder (the field, the operator, and the value stand the package's popovers / inputs)", () => {
    const columns: BridgeColumn[] = [
      { id: "name", name: "Name", type: "text" },
      { id: "amount", name: "Amount", type: "integer" },
      { id: "done", name: "Done", type: "boolean" },
      { id: "due", name: "Due", type: "date" },
      { id: "started", name: "Started", type: "timestamptz" },
      { id: "status", name: "Status", type: "text", refKind: "enum", refTableId: "t" },
      { id: "owner", name: "Owner", type: "text", refKind: "row", refTableId: "t" },
    ];
    const { container } = render(
      <FilterBuilder
        value={{
          logic: "and",
          conditions: [
            { columnId: "name", op: "contains" },
            { columnId: "amount", op: "is" },
            { columnId: "done", op: "is" },
            { columnId: "due", op: "is" },
            { columnId: "started", op: "is" },
            { columnId: "status", op: "is" },
            { columnId: "owner", op: "is" },
          ],
        }}
        columns={columns}
        onChange={() => undefined}
      />
    );
    expect(container.querySelectorAll("select")).toHaveLength(0);
  });
});
