// the commit's wire instant stands the tz-independent stand
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { act, useState } from "react";

import type { DatabaseFilterPayload } from "docblocks-core";

import type { BridgeColumn } from "../src/database/bridge";
import { FilterBuilder } from "../src/database/filter-builder";
import { refEntryKey } from "../src/database/grid/use-ref-tables";
import type { RefTableDataMap } from "../src/database/grid/use-ref-tables";
import { wireInstant } from "./instant-label";

// @vitest-environment jsdom
process.env.TZ = "UTC+03:00";

// The filter builder's value inputs (the ref's dict options / the row-link's
// displays, the date / datetime pickers over the wire's ISO stand).

// The radix Select drives the cell's pick through the pointer-capture API
// (setPointerCapture / hasPointerCapture), which jsdom does not implement.
// The stub keeps the open/pick gesture testable in the unit suite.
beforeAll(() => {
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => cleanup());

/** Polls a predicate over the act-flushed frames (the portal's mount /
 *  unmount). */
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

/** The picker's trigger by its slot (the first in the DOM). */
function pickerTrigger(slot: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-slot='${slot}']`)!;
}

/** Opens a popover picker: the trigger's press + the content's mount. */
async function openPicker(triggerSlot: string, optionSlot: string): Promise<void> {
  fireEvent.click(pickerTrigger(triggerSlot));
  await poll(() => (document.querySelector(`[data-slot='${optionSlot}']`) !== null ? true : null));
}

/** Settles a closed picker: the content unmounts and the close's
 *  auto-focus returns to the trigger — a late restore would dismiss the
 *  popover opened in the meantime. */
async function settlePicker(triggerSlot: string, optionSlot: string): Promise<void> {
  await poll(() => (document.querySelector(`[data-slot='${optionSlot}']`) === null ? true : null));
  await poll(() => (document.activeElement?.getAttribute("data-slot") === triggerSlot ? true : null));
}

describe("the filter builder — the ref value inputs (the enum's dict options / the row-link's displays)", () => {
  const statusCol: BridgeColumn = {
    id: "status",
    name: "Status",
    type: "text",
    refKind: "enum",
    refTableId: "table-statuses",
  };
  const ownerCol: BridgeColumn = {
    id: "owner",
    name: "Owner",
    type: "text",
    refKind: "row",
    refTableId: "table-people",
  };
  const refTableData: RefTableDataMap = {
    [refEntryKey({ tableId: "table-statuses" })]: {
      rowIds: ["todo", "done"],
      displays: { todo: "todo", done: "done" },
      colors: {},
    },
    [refEntryKey({ tableId: "table-people" })]: {
      rowIds: ["r-people-1"],
      displays: { "r-people-1": "Ann" },
      colors: {},
    },
  };

  it("stands the ref table's displays over the enum and the row-link conditions (the pick commits the value)", async () => {
    // The controlled stand: the payload lives in the test component's
    // state (the builder's `value` prop re-renders over the draft
    // changes).
    function Harness({ onPayload }: { onPayload: (next: DatabaseFilterPayload | null) => void }) {
      const [payload, setPayload] = useState<DatabaseFilterPayload | null>(null);
      return (
        <FilterBuilder
          value={payload}
          columns={[statusCol, ownerCol]}
          onChange={(next) => {
            setPayload(next);
            onPayload(next);
          }}
          refTableData={refTableData}
        />
      );
    }
    const payloads: (DatabaseFilterPayload | null)[] = [];
    render(<Harness onPayload={(next) => payloads.push(next)} />);
    // The empty filter stands no condition yet — the add-condition press
    // stands the first row (over the first column — the enum):
    // the value picker stands the dict's options.
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/filter-add-condition']")!);
    const condition = () => document.querySelector<HTMLElement>("[data-slot='docblocks/filter-condition']")!;
    expect(condition().getAttribute("data-column-id")).toBe("status");
    expect(pickerTrigger("docblocks/filter-value").tagName).toBe("BUTTON");
    await openPicker("docblocks/filter-value", "docblocks/database-enum-picker-row");
    const enumRows = () => [
      ...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/database-enum-picker-row']"),
    ];
    expect(enumRows().map((entry) => entry.getAttribute("data-option-value"))).toEqual(["todo", "done"]);
    fireEvent.click(enumRows()[1]!);
    expect(payloads.at(-1)?.conditions[0]?.value).toBe("done");
    await settlePicker("docblocks/filter-value", "docblocks/database-enum-picker-row");

    // The row-link's condition stands the linked table's rows over the
    // displays (the join over the bridge), the pick commits the row id.
    // The field's popover stands the column's pick (the native select is
    // gone).
    await openPicker("docblocks/filter-column", "docblocks/filter-column-option");
    fireEvent.click(
      document.querySelector<HTMLElement>("[data-slot='docblocks/filter-column-option'][data-column-id='owner']")!
    );
    await poll(() => (condition().getAttribute("data-column-id") === "owner" ? true : null));
    await settlePicker("docblocks/filter-column", "docblocks/filter-column-option");
    await openPicker("docblocks/filter-value", "docblocks/database-row-picker-row");
    const ownerRows = () => [
      ...document.querySelectorAll<HTMLElement>("[data-slot='docblocks/database-row-picker-row']"),
    ];
    expect(ownerRows().map((entry) => `${entry.getAttribute("data-row-id")}|${entry.textContent}`)).toEqual([
      "r-people-1|Ann",
    ]);
    fireEvent.click(ownerRows()[0]!);
    expect(payloads.at(-1)?.conditions[0]?.value).toBe("r-people-1");
  });
});

describe("the filter builder — the date's and datetime's value's pickers (the shared DatePicker / DateTimePicker over the wire's ISO stand)", () => {
  const dueCol: BridgeColumn = { id: "due", name: "Due", type: "date" };
  const startedCol: BridgeColumn = { id: "started", name: "Started", type: "timestamptz" };

  // The calendar's default month stands "today" (react-day-picker's
  // `dateLib.today()`) — the system time stands pinned to a fixed
  // October 2026 date (the same stand as the calendar's suite), so the
  // day cells the test targets stand in the displayed month regardless
  // of the run date. The timers the portal's poll leans on stay real.
  beforeAll(() => {
    vi.useFakeTimers({
      toNotFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate"],
    });
    vi.setSystemTime(new Date(2026, 9, 1));
  });
  afterAll(() => {
    vi.useRealTimers();
  });
  afterEach(() => cleanup());

  // Polls a predicate over the act-flushed frames (the portal's mount —
  // the same stand as the calendar's suite's).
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

  it("stands the pickers over the native inputs (the day pick commits the ISO date; the datetime's time stands the THH:MM part)", async () => {
    // The controlled stand: the payload lives in the harness's state (the
    // builder's `value` prop re-renders over the draft changes).
    function Harness({ onPayload }: { onPayload: (next: DatabaseFilterPayload | null) => void }) {
      const [payload, setPayload] = useState<DatabaseFilterPayload | null>(null);
      return (
        <FilterBuilder
          value={payload}
          columns={[dueCol, startedCol]}
          onChange={(next) => {
            setPayload(next);
            onPayload(next);
          }}
        />
      );
    }
    const payloads: (DatabaseFilterPayload | null)[] = [];
    render(<Harness onPayload={(next) => payloads.push(next)} />);
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/filter-add-condition']")!);
    const condition = () => document.querySelector<HTMLElement>("[data-slot='docblocks/filter-condition']")!;
    expect(condition().getAttribute("data-column-id")).toBe("due");

    // The value slot stands the picker's trigger (the button) — the
    // native's `<input type="date">` / `<input type="datetime-local">`
    // stands are gone.
    const valueTrigger = () => condition().querySelector<HTMLElement>("[data-slot='docblocks/filter-value']")!;
    expect(valueTrigger().tagName).toBe("BUTTON");
    expect(condition().querySelector("input[type='date'], input[type='datetime-local']")).toBeNull();
    expect(valueTrigger().getAttribute("data-empty")).toBe("true");

    // The day pick commits the ISO date (the date-only wire's stand —
    // the picker closes on the pick, the immediate commit's contract).
    fireEvent.click(valueTrigger());
    const calendar = await poll(() => document.querySelector("[data-slot='calendar']"));
    expect(calendar).not.toBeNull();
    fireEvent.click(document.querySelector("button[data-day='10/20/2026']")!);
    expect(payloads.at(-1)?.conditions[0]?.value).toBe("2026-10-20");

    // The datetime's column stands the DateTimePicker (the calendar + the
    // time box): the day pick + the typed minutes commit on the Enter
    // (the picker's keys' stand), the "THH:MM" part stands over the wire.
    // The date picker's close auto-focuses its trigger; settle it before the
    // next popover opens (the late restore would dismiss the new layer).
    await poll(() => (document.activeElement?.getAttribute("data-slot") === "docblocks/filter-value" ? true : null));
    await openPicker("docblocks/filter-column", "docblocks/filter-column-option");
    fireEvent.click(
      document.querySelector<HTMLElement>("[data-slot='docblocks/filter-column-option'][data-column-id='started']")!
    );
    await poll(() => (condition().getAttribute("data-column-id") === "started" ? true : null));
    await settlePicker("docblocks/filter-column", "docblocks/filter-column-option");
    expect(pickerTrigger("docblocks/filter-value").tagName).toBe("BUTTON");
    fireEvent.click(pickerTrigger("docblocks/filter-value"));
    const dtCalendar = await poll(() => document.querySelector("[data-slot='calendar']"));
    expect(dtCalendar).not.toBeNull();
    expect(document.querySelector("[data-slot='time-segments']")).not.toBeNull();
    fireEvent.click(document.querySelector("button[data-day='10/5/2026']")!);
    const [, minutes] = [...document.querySelectorAll<HTMLInputElement>("[data-slot='time-segments'] input")];
    fireEvent.change(minutes!, { target: { value: "30" } });
    fireEvent.keyDown(document.querySelector("[data-slot='popover-content']")!, { key: "Enter", bubbles: true });
    expect(payloads.at(-1)?.conditions[0]?.value).toBe(wireInstant(2026, 10, 5, 0, 30));
  });
});
