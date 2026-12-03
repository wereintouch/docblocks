// @vitest-environment jsdom
// The number cell's edit input over the grid: the typed filter (the
// rejected characters never enter), the fraction's cap, the minus's gate,
// the pasted fragment's sanitized stand, the badInput residue's restore,
// and the unchanged commit.
import { cleanup, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { cellValue, openCell, renderGrid, settleGrid, typeChange, typeKey } from "./database-number-input.helpers";

afterEach(() => cleanup());

describe("the number cell's typed filter", () => {
  it("never lets the exponent / the letters / the plus into an integer cell (the caret's stand)", async () => {
    const { seeded } = await renderGrid();
    const input = await openCell(1);
    expect(input.value).toBe("7");
    for (const key of ["e", "E", "+", "a", ","]) {
      expect(typeKey(input, key), `the "${key}" key should not enter the integer cell`).toBe(false);
    }
    expect(input.value).toBe("7");
    // The digits stand.
    expect(typeKey(input, "8")).toBe(true);
    // Nothing committed: the value stays the stored integer.
    fireEvent.blur(input);
    await settleGrid();
    expect(await cellValue(seeded, seeded.columns.n)).toBe(7);
  });

  it("blocks the dot over an integer cell and the second dot over a decimal", async () => {
    const { seeded } = await renderGrid();
    const integer = await openCell(1);
    expect(typeKey(integer, ".")).toBe(false);
    fireEvent.blur(integer);
    await settleGrid();

    const decimal = await openCell(2);
    expect(decimal.value).toBe("1.2");
    expect(typeKey(decimal, ".")).toBe(false);
    // The integer column's dot is rejected by the keydown filter; the
    // decimal's second dot by the same filter over the draft's own dot.
    expect(await cellValue(seeded, seeded.columns.dec)).toBe(1.2);
  });

  it("stands the minus over the allowNegative's gate", async () => {
    const { seeded } = await renderGrid();
    const negative = await openCell(1);
    // The integer column allows the negative values (the absent stand).
    expect(typeKey(negative, "-")).toBe(true);
    fireEvent.blur(negative);
    await settleGrid();

    const unsigned = await openCell(3);
    expect(unsigned.value).toBe("3");
    expect(typeKey(unsigned, "-")).toBe(false);
    fireEvent.blur(unsigned);
    await settleGrid();
    expect(await cellValue(seeded, seeded.columns.unsigned)).toBe(3);
  });

  it("cuts the typed fraction past the decimals' cap", async () => {
    const { seeded } = await renderGrid();
    const input = await openCell(2);
    typeChange(input, "1.234");
    expect(input.value).toBe("1.23");
    fireEvent.blur(input);
    await settleGrid();
    expect(await cellValue(seeded, seeded.columns.dec)).toBe(1.23);
  });

  it("commits a typed decimal as before (the dot's value)", async () => {
    const { seeded } = await renderGrid();
    const input = await openCell(2);
    typeChange(input, "33.5");
    expect(input.value).toBe("33.5");
    fireEvent.blur(input);
    await settleGrid();
    expect(await cellValue(seeded, seeded.columns.dec)).toBe(33.5);
  });
});

describe("the number cell's badInput residue", () => {
  it("restores the draft instead of blanking the field (the value never nulls)", async () => {
    const { seeded } = await renderGrid();
    const input = await openCell(1);
    expect(input.value).toBe("7");
    // The engine's rejected typed character: the field's value is blank
    // while the user's text stands on screen — the badInput flag.
    Object.defineProperty(input, "validity", {
      configurable: true,
      value: { badInput: true, valid: false },
    });
    typeChange(input, "");
    expect(input.value).toBe("7");
    fireEvent.blur(input);
    await settleGrid();
    expect(await cellValue(seeded, seeded.columns.n)).toBe(7);
  });
});

describe("the number cell's pasted fragment", () => {
  const paste = (input: HTMLInputElement, text: string): boolean =>
    fireEvent.paste(input, { clipboardData: { getData: () => text } });

  it("inserts a partially valid fragment's sanitized stand", async () => {
    const { seeded } = await renderGrid();
    const input = await openCell(1);
    expect(paste(input, "1a2")).toBe(false);
    expect(input.value).toBe("12");
    fireEvent.blur(input);
    await settleGrid();
    expect(await cellValue(seeded, seeded.columns.n)).toBe(12);
  });

  it("stands a fragment with no digits as no insertion", async () => {
    const { seeded } = await renderGrid();
    const input = await openCell(1);
    expect(paste(input, "e")).toBe(false);
    expect(input.value).toBe("7");
    fireEvent.blur(input);
    await settleGrid();
    expect(await cellValue(seeded, seeded.columns.n)).toBe(7);
  });

  it("leaves a valid fragment to the browser's own insertion", async () => {
    const { seeded } = await renderGrid();
    const input = await openCell(2);
    expect(paste(input, "2.5")).toBe(true);
    expect(input.value).toBe("1.2");
    fireEvent.blur(input);
    await settleGrid();
    expect(await cellValue(seeded, seeded.columns.dec)).toBe(1.2);
  });
});
