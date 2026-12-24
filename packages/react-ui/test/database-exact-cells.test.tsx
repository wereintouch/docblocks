// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useState } from "react";

import type { BridgeColumn } from "../src/database/bridge";
import { DatabaseCell } from "../src/database/grid/cells/DatabaseCell";

const INTEGER: BridgeColumn = { id: "value", name: "Value", type: "bigint", exactNumber: "integer" };
const NUMERIC: BridgeColumn = { ...INTEGER, type: "numeric", exactNumber: "numeric" };
const MAX_INTEGER = "9223372036854775807";
const MIN_INTEGER = "-9223372036854775808";
const PRECISE_DECIMAL = "9007199254740993.12345678901234567890123456789";

function renderCell(column: BridgeColumn, value: string | null) {
  const onChange = vi.fn<(next: unknown, revision?: string) => void>();
  function CellHarness() {
    const [editing, setEditing] = useState(false);
    return (
      <DatabaseCell
        rowId="row"
        column={column}
        value={value}
        revision="initial-revision"
        rowIndex={0}
        colIndex={0}
        first
        lastRow
        filterPending={false}
        dragDx={0}
        dragShifted={false}
        selected
        pasteHighlighted={false}
        singleSelected
        editing={editing}
        onChange={onChange}
        onPointerDown={() => {}}
        onEditStart={() => setEditing(true)}
        onEditEnd={() => setEditing(false)}
        booleanPress={{ current: { armed: false, toggledTs: 0 } }}
      />
    );
  }
  const { container } = render(<CellHarness />);
  const cell = container.querySelector('[data-slot="docblocks/database-cell"]');
  if (cell === null) throw new Error("Missing database cell");
  const open = () => {
    fireEvent.doubleClick(cell);
    const input = screen.getByRole("textbox");
    if (!(input instanceof HTMLInputElement)) throw new Error("Missing number input");
    return input;
  };
  return { onChange, open };
}

const change = (input: HTMLInputElement, value: string) => fireEvent.change(input, { target: { value } });
const paste = (input: HTMLInputElement, text: string) =>
  fireEvent.paste(input, { clipboardData: { getData: () => text } });

afterEach(cleanup);

describe("projected number cells", () => {
  it("displays every INT64 digit with grouping and affixes", () => {
    renderCell({ ...INTEGER, thousands: true, prefix: "USD", suffix: "net" }, MAX_INTEGER);
    expect(screen.getByText("USD 9 223 372 036 854 775 807 net")).toBeTruthy();
  });

  it("preserves every fractional digit when no display precision is set", () => {
    renderCell(NUMERIC, PRECISE_DECIMAL);
    expect(screen.getByText(PRECISE_DECIMAL)).toBeTruthy();
  });

  it.each([
    ["1.005", "1.01", 2],
    ["-1.005", "-1.01", 2],
    ["999.995", "1 000.00", 2],
    ["9007199254740993.004999", "9 007 199 254 740 993.00", 2],
    ["-999.5", "-1 000", 0],
  ])("rounds %s to %s for display only", (value, label, decimals) => {
    const { open, onChange } = renderCell({ ...NUMERIC, decimals, thousands: true }, value);
    expect(screen.getByText(label)).toBeTruthy();
    const input = open();
    expect(input.value).toBe(value);
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("commits the changed INT64 as a string and pins the edit revision", () => {
    const { open, onChange } = renderCell(INTEGER, MAX_INTEGER);
    const input = open();
    expect(input.value).toBe(MAX_INTEGER);
    change(input, MIN_INTEGER);
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(MIN_INTEGER, "initial-revision");
  });

  it("keeps precision when pasting into an edit input with fixed display decimals", () => {
    const { open, onChange } = renderCell({ ...NUMERIC, decimals: 2 }, "1");
    const input = open();
    input.select();
    expect(paste(input, PRECISE_DECIMAL)).toBe(true);
    change(input, PRECISE_DECIMAL); // Native insertion after the paste event.
    expect(input.value).toBe(PRECISE_DECIMAL);
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(PRECISE_DECIMAL, "initial-revision");
  });

  it.each(["1a2", "1.25", "9223372036854775808", "01"])("does not sanitize an invalid integer paste: %s", (raw) => {
    const { open, onChange } = renderCell(INTEGER, "7");
    const input = open();
    input.select();
    expect(paste(input, raw)).toBe(false);
    expect(input.value).toBe("7");
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("rejects paste when adding valid digits would overflow the existing integer", () => {
    const { open, onChange } = renderCell(INTEGER, MAX_INTEGER);
    const input = open();
    input.setSelectionRange(MAX_INTEGER.length, MAX_INTEGER.length);
    expect(paste(input, "1")).toBe(false);
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each(["1.2", "1e3", "1-2"])('keeps the typed integer draft "%s" without committing it', (raw) => {
    const { open, onChange } = renderCell(INTEGER, "7");
    const input = open();
    change(input, "");
    for (const key of raw) {
      input.setSelectionRange(input.value.length, input.value.length);
      // jsdom does not insert characters after an uncanceled keydown.
      if (fireEvent.keyDown(input, { key })) change(input, input.value + key);
    }
    const draft = input.value;
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    expect(draft).toBe(raw);
  });

  it("preserves a malformed exact decimal inserted without a keydown", () => {
    const { open, onChange } = renderCell(NUMERIC, "7");
    const input = open();
    change(input, "1");
    change(input, "1e3");
    const draft = input.value;
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    expect(draft).toBe("1e3");
  });

  it("still rejects a typed decimal point on a classic integer column", () => {
    const { open, onChange } = renderCell({ id: "value", name: "Value", type: "bigint" }, "1");
    const input = open();
    input.setSelectionRange(1, 1);
    expect(fireEvent.keyDown(input, { key: "." })).toBe(false);
    change(input, "12");
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(12, "initial-revision");
  });

  it.each(["-", "01", "1.20", "1.", ".5", `0.${"1".repeat(129)}`])(
    "does not commit an invalid decimal draft: %s",
    (raw) => {
      const { open, onChange } = renderCell(NUMERIC, "7");
      const input = open();
      change(input, raw);
      fireEvent.blur(input);
      expect(onChange).not.toHaveBeenCalled();
    }
  );

  it("rejects a negative edit when the column disallows it", () => {
    const { open, onChange } = renderCell({ ...NUMERIC, allowNegative: false }, "7");
    const input = open();
    input.select();
    expect(paste(input, "-1.25")).toBe(false);
    change(input, "-1.25");
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("clears a nonempty cell but does not commit an untouched blank", () => {
    const filled = renderCell(INTEGER, "7");
    const input = filled.open();
    change(input, "");
    fireEvent.blur(input);
    expect(filled.onChange).toHaveBeenCalledExactlyOnceWith(null, "initial-revision");
    cleanup();
    const blank = renderCell(INTEGER, null);
    fireEvent.blur(blank.open());
    expect(blank.onChange).not.toHaveBeenCalled();
  });
});
