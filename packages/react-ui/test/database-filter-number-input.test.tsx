// @vitest-environment jsdom
// The filter's number value input (the text field over the decimal's
// keypad — the cell's number input's parity): the mid-value minus never
// enters, the head minus propagates, the partial draft's hold (the
// trailing dot over the propagated value), the invalid raw's stand (no
// propagation, the draft stands), and the external value's re-seed.
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useState } from "react";

import type { DatabaseFilterPayload } from "docblocks-core";

import type { BridgeColumn } from "../src/database/bridge";
import { FilterBuilder } from "../src/database/filter-builder";

const numberCol: BridgeColumn = { id: "n", name: "N", type: "number" };

/** The controlled stand: the payload lives in the harness's state (the
 * builder's `value` prop re-renders over the draft changes). */
function Harness({ onPayload }: { onPayload: (next: DatabaseFilterPayload | null) => void }) {
  const [payload, setPayload] = useState<DatabaseFilterPayload | null>(null);
  return (
    <FilterBuilder
      value={payload}
      columns={[numberCol]}
      onChange={(next) => {
        setPayload(next);
        onPayload(next);
      }}
    />
  );
}

function openCondition(): {
  input: () => HTMLInputElement;
  payloadValue: () => unknown;
} {
  const payloads: (DatabaseFilterPayload | null)[] = [];
  render(<Harness onPayload={(next) => payloads.push(next)} />);
  fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/filter-add-condition']")!);
  return {
    input: () => document.querySelector<HTMLInputElement>("[data-slot='docblocks/filter-value']")!,
    payloadValue: () => payloads.at(-1)?.conditions[0]?.value,
  };
}

afterEach(() => cleanup());

describe("the filter's number value input", () => {
  it("stands the text field over the decimal keypad (the caret's observability's stand)", () => {
    const { input } = openCondition();
    expect(input().tagName).toBe("INPUT");
    expect(input().getAttribute("type")).toBe("text");
    expect(input().getAttribute("inputmode")).toBe("decimal");
  });

  it("a mid-value minus never enters: the draft and the condition's value stand put", () => {
    const { input, payloadValue } = openCondition();
    // The digits' typed stand (the browser's insertion's stand).
    fireEvent.change(input(), { target: { value: "12" } });
    expect(input().value).toBe("12");
    expect(payloadValue()).toBe(12);
    // The caret over the value's middle: the minus never enters (no
    // blanking, no value's drop over the restore).
    input().setSelectionRange(1, 1);
    expect(fireEvent.keyDown(input(), { key: "-" })).toBe(false);
    expect(input().value).toBe("12");
    expect(input().selectionStart).toBe(1);
    expect(payloadValue()).toBe(12);
    // The head caret's minus stands (the value's sign's flip).
    input().setSelectionRange(0, 0);
    expect(fireEvent.keyDown(input(), { key: "-" })).toBe(true);
    fireEvent.change(input(), { target: { value: "-12" } }); // the browser's insertion's stand
    expect(input().value).toBe("-12");
    expect(payloadValue()).toBe(-12);
  });

  it("the partial draft's hold: the trailing dot stands over the propagated value", () => {
    const { input, payloadValue } = openCondition();
    fireEvent.change(input(), { target: { value: "1." } });
    expect(input().value).toBe("1."); // the draft's precision stands
    expect(payloadValue()).toBe(1); // the parsed's propagate
    fireEvent.change(input(), { target: { value: "1.5" } });
    expect(input().value).toBe("1.5");
    expect(payloadValue()).toBe(1.5);
  });

  it("a lone-minus draft stands no propagation (the last propagated stand)", () => {
    const { input, payloadValue } = openCondition();
    fireEvent.change(input(), { target: { value: "7" } });
    expect(payloadValue()).toBe(7);
    // The select-all's replace with the lone minus: the draft stands, the
    // value keeps the last propagated stand (no NaN, no drop).
    fireEvent.change(input(), { target: { value: "-" } });
    expect(input().value).toBe("-");
    expect(payloadValue()).toBe(7);
    // The digits' completion propagates the negative's value.
    fireEvent.change(input(), { target: { value: "-7" } });
    expect(payloadValue()).toBe(-7);
  });

  it("a raw that does not fit the draft's shape stands no propagation (the draft stands)", () => {
    const { input, payloadValue } = openCondition();
    // The non-typed input's paths (the autofill / the IME's commit).
    fireEvent.change(input(), { target: { value: "1-2" } });
    expect(input().value).toBe("");
    expect(payloadValue()).toBeUndefined();
    // The valid stand stands.
    fireEvent.change(input(), { target: { value: "3" } });
    expect(input().value).toBe("3");
    expect(payloadValue()).toBe(3);
  });

  it("an external value's change re-seeds the draft (the operator's flip's stand)", () => {
    // The harness with the external's value reset (the operator's / the
    // column's flip's stand over the parent's draft change).
    function ResetHarness() {
      const [payload, setPayload] = useState<DatabaseFilterPayload | null>(null);
      const resetValue = () => {
        setPayload((prev) =>
          prev === null
            ? prev
            : { ...prev, conditions: prev.conditions.map((condition) => ({ ...condition, value: undefined })) }
        );
      };
      return (
        <>
          <button data-testid="reset" onClick={resetValue}>
            reset
          </button>
          <FilterBuilder value={payload} columns={[numberCol]} onChange={setPayload} />
        </>
      );
    }
    render(<ResetHarness />);
    fireEvent.click(document.querySelector<HTMLElement>("[data-slot='docblocks/filter-add-condition']")!);
    const input = document.querySelector<HTMLInputElement>("[data-slot='docblocks/filter-value']")!;
    fireEvent.change(input, { target: { value: "7" } });
    expect(input.value).toBe("7");
    // The flip's reset (the value's stand over the parent's change): the
    // draft re-seeds to the empty (no stale draft over the cleared value).
    fireEvent.click(document.querySelector<HTMLButtonElement>("[data-testid='reset']")!);
    expect(input.value).toBe("");
  });
});
