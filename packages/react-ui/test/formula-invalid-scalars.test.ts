import { describe, expect, it } from "vitest";

import type { Expr } from "../src/database/bridge/extensions/formulas";
import { FORMULA_REGISTRY_1, isCanonicalInteger, isCanonicalNumeric, validateFormula } from "../src/formula";

function validateLiteral(type: "integer" | "numeric", value: unknown) {
  const expr = { kind: "literal", type, value } as Expr;
  return validateFormula({ expr, registry: FORMULA_REGISTRY_1, fields: [] });
}

describe("numeric formula literal validation", () => {
  for (const type of ["integer", "numeric"] as const) {
    for (const value of [0, 1, -1, 1.5, true, false, [], {}, [1]]) {
      it(`rejects non-string ${type} literal ${JSON.stringify(value)}`, () => {
        expect(validateLiteral(type, value)).toEqual({
          resultType: null,
          diagnostics: [{ code: "invalid_scalar", path: [] }],
        });
      });
    }

    it(`accepts valid ${type} strings and null`, () => {
      for (const value of type === "integer"
        ? ["0", "-12", "9223372036854775807", null]
        : ["0", "-12", "0.125", null]) {
        expect(validateLiteral(type, value)).toEqual({ resultType: type, diagnostics: [] });
      }
    });
  }

  it.each([
    ["integer", "9223372036854775808"],
    ["numeric", "1".repeat(1001)],
    ["numeric", `0.${"0".repeat(128)}1`],
  ] as const)("reports overflow for %s literal", (type, value) => {
    expect(validateLiteral(type, value)).toEqual({
      resultType: null,
      diagnostics: [{ code: "numeric_overflow", path: [] }],
    });
  });

  it.each([isCanonicalInteger, isCanonicalNumeric])("rejects runtime non-strings without throwing", (check) => {
    for (const value of [0, 1, 1.5, true, false, null, undefined, [], {}, [1]]) {
      expect(check(value as string)).toBe(false);
    }
  });

  it("checks canonical strings and overflow through the scalar helpers", () => {
    expect(isCanonicalInteger("-9223372036854775808")).toBe(true);
    expect(isCanonicalInteger("9223372036854775808")).toBe(false);
    expect(isCanonicalNumeric("0.125")).toBe(true);
    expect(isCanonicalNumeric("1".repeat(1001))).toBe(false);
  });
});
