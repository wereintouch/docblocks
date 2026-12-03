// The number cell's edit-input rules (the pure stand): the column's rules,
// the typed character's filter, the pasted fragment's sanitized stand, and
// the change's fraction cap.
import { describe, expect, it } from "vitest";

import type { BridgeColumn } from "../src/database/bridge";
import {
  allowsNumberCharAt,
  hasInsertableNumber,
  isNumberDraft,
  normalizeNumberDraft,
  numberInputRulesOf,
  sanitizeNumberFragment,
} from "../src/database/grid/cells/number-input";
import type { NumberInputRules } from "../src/database/grid/cells/number-input";

const INTEGER: NumberInputRules = { allowNegative: true, decimals: 0 };
const DECIMAL_2: NumberInputRules = { allowNegative: true, decimals: 2 };
const FLOAT: NumberInputRules = { allowNegative: true, decimals: null };
const UNSIGNED: NumberInputRules = { allowNegative: false, decimals: 0 };

const column = (overrides: Partial<BridgeColumn>): BridgeColumn => ({ id: "c", name: "N", type: "text", ...overrides });

describe("the number column's input rules", () => {
  it("stands the integer type's cap at 0 without the explicit decimals", () => {
    for (const type of ["integer", "int", "smallint", "bigint", "integer[]"]) {
      expect(numberInputRulesOf(column({ type }))).toEqual({ allowNegative: true, decimals: 0 });
    }
  });

  it("stands the explicit decimals as the cap", () => {
    expect(numberInputRulesOf(column({ type: "numeric", decimals: 2 }))).toEqual({
      allowNegative: true,
      decimals: 2,
    });
    expect(numberInputRulesOf(column({ type: "integer", decimals: 4 }))).toEqual({
      allowNegative: true,
      decimals: 4,
    });
  });

  it("stands the unknown cap for a float without the explicit decimals", () => {
    expect(numberInputRulesOf(column({ type: "number" }))).toEqual({ allowNegative: true, decimals: null });
    expect(numberInputRulesOf(column({ type: "numeric" }))).toEqual({ allowNegative: true, decimals: null });
  });

  it("stands the column's allowNegative gate", () => {
    expect(numberInputRulesOf(column({ type: "integer", allowNegative: false })).allowNegative).toBe(false);
  });
});

describe("the typed character's filter (the caret's position's stand)", () => {
  it("accepts the digits anywhere", () => {
    for (const char of ["0", "5", "9"]) expect(allowsNumberCharAt("", 0, 0, char, DECIMAL_2)).toBe(true);
    expect(allowsNumberCharAt("1.2", 3, 3, "7", DECIMAL_2)).toBe(true);
  });

  it("rejects the exponent, the plus, and the letters", () => {
    for (const char of ["e", "E", "+", "a", ",", " "]) {
      expect(allowsNumberCharAt("33", 2, 2, char, INTEGER)).toBe(false);
      expect(allowsNumberCharAt("33", 2, 2, char, DECIMAL_2)).toBe(false);
    }
  });

  it("stands one dot over a decimal column and none over an integer", () => {
    expect(allowsNumberCharAt("33", 2, 2, ".", DECIMAL_2)).toBe(true);
    expect(allowsNumberCharAt("33.5", 2, 2, ".", DECIMAL_2)).toBe(false);
    expect(allowsNumberCharAt("33", 2, 2, ".", INTEGER)).toBe(false);
    expect(allowsNumberCharAt("33", 2, 2, ".", FLOAT)).toBe(true);
  });

  it("stands the minus at the head only (over the allowNegative's gate)", () => {
    // The empty value, the head caret, and the selection's replace stand.
    expect(allowsNumberCharAt("", 0, 0, "-", INTEGER)).toBe(true);
    expect(allowsNumberCharAt("7", 0, 0, "-", INTEGER)).toBe(true);
    expect(allowsNumberCharAt("7", 0, 1, "-", INTEGER)).toBe(true);
    expect(allowsNumberCharAt("12", 0, 1, "-", INTEGER)).toBe(true);
    // The mid-value minus never stands (the selection outside the head
    // keeps the minus in the value's middle).
    expect(allowsNumberCharAt("7", 1, 1, "-", INTEGER)).toBe(false);
    expect(allowsNumberCharAt("12", 1, 1, "-", INTEGER)).toBe(false);
    expect(allowsNumberCharAt("12", 1, 2, "-", INTEGER)).toBe(false);
    // The second minus never stands (the value already carries the sign).
    expect(allowsNumberCharAt("-", 1, 1, "-", INTEGER)).toBe(false);
    expect(allowsNumberCharAt("-7", 0, 0, "-", INTEGER)).toBe(false);
    // The allowNegative's gate.
    expect(allowsNumberCharAt("", 0, 0, "-", UNSIGNED)).toBe(false);
    expect(allowsNumberCharAt("3", 0, 0, "-", UNSIGNED)).toBe(false);
  });
});

describe("the pasted fragment's sanitized stand", () => {
  it("keeps the valid characters and drops the rest", () => {
    expect(sanitizeNumberFragment("1a2", INTEGER)).toBe("12");
    expect(sanitizeNumberFragment("i am 42 kg", INTEGER)).toBe("42");
    expect(sanitizeNumberFragment("+7", INTEGER)).toBe("7");
  });

  it("keeps the leading minus only (over the allowNegative's gate)", () => {
    expect(sanitizeNumberFragment("-42", INTEGER)).toBe("-42");
    expect(sanitizeNumberFragment("42-", INTEGER)).toBe("42");
    expect(sanitizeNumberFragment("-42", UNSIGNED)).toBe("42");
  });

  it("keeps the first dot and cuts the fraction over the cap", () => {
    expect(sanitizeNumberFragment("1.2.3", DECIMAL_2)).toBe("1.23");
    expect(sanitizeNumberFragment("1.234", DECIMAL_2)).toBe("1.23");
    expect(sanitizeNumberFragment("1.234", FLOAT)).toBe("1.234");
  });

  it("drops the dot and the fraction over an integer column", () => {
    expect(sanitizeNumberFragment("33.5", INTEGER)).toBe("33");
  });

  it("stands a fragment with no digits as no insertion", () => {
    for (const raw of ["e", "abc", "+", "-", ".", " "]) {
      expect(hasInsertableNumber(sanitizeNumberFragment(raw, INTEGER))).toBe(false);
    }
  });
});

describe("the change's fraction cap (the normalized draft)", () => {
  it("cuts a typed fraction past the cap", () => {
    expect(normalizeNumberDraft("1.234", "1.2", DECIMAL_2)).toBe("1.23");
    expect(normalizeNumberDraft("1.5", "1", INTEGER)).toBe("1");
    expect(normalizeNumberDraft("1.234", "1", FLOAT)).toBe("1.234");
  });

  it("keeps a stored value's own extra digits", () => {
    expect(normalizeNumberDraft("1.2345", "1.234", DECIMAL_2)).toBe("1.2345");
  });

  it("rejects a value that does not fit the draft's shape", () => {
    expect(normalizeNumberDraft("3-33", "333", INTEGER)).toBeNull();
    expect(normalizeNumberDraft("33e", "33", INTEGER)).toBeNull();
    expect(normalizeNumberDraft("-1", "", UNSIGNED)).toBeNull();
    expect(normalizeNumberDraft("1.2.3", "1", DECIMAL_2)).toBeNull();
  });

  it("stands the partial drafts", () => {
    expect(normalizeNumberDraft("", "1", INTEGER)).toBe("");
    expect(normalizeNumberDraft("-", "", INTEGER)).toBe("-");
    expect(normalizeNumberDraft("1.", "1", DECIMAL_2)).toBe("1.");
    expect(normalizeNumberDraft(".5", "", DECIMAL_2)).toBe(".5");
  });
});

describe("the draft's shape", () => {
  it("stands the number drafts over the allowNegative's gate", () => {
    expect(isNumberDraft("", INTEGER)).toBe(true);
    expect(isNumberDraft("-", INTEGER)).toBe(true);
    expect(isNumberDraft("1.5", INTEGER)).toBe(true);
    expect(isNumberDraft("-1.5", INTEGER)).toBe(true);
    expect(isNumberDraft("-1", UNSIGNED)).toBe(false);
    expect(isNumberDraft("1e3", INTEGER)).toBe(false);
  });
});
