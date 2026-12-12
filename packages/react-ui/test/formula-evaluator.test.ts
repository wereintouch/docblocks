/**
 * The reference evaluator's conformance over the shared X09 vectors:
 * the fixture is the oracle — the static rejection's reason and the
 * evaluated value / error stand over the agreed registry-1 descriptors.
 */
import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";

import type { Expr, FormulaScalarType } from "../src/database/bridge/extensions/formulas";
import { FORMULA_REGISTRY_1, evaluateFormula, validateFormula } from "../src/formula";
import type { FormulaFieldSpec } from "../src/formula";

interface X09Case {
  name: string;
  given: { registryVersion: string; expr: Expr; fields?: { id: string; name: string; type: FormulaScalarType }[] };
  when: { action: string };
  then:
    | { rejected: string }
    | { resultType: FormulaScalarType; value: string | boolean | null; error?: { code: string } };
}

interface X09Vector {
  id: string;
  revision: string;
  scalarProfile: string;
  cases: X09Case[];
}

const VECTOR = JSON.parse(
  readFileSync(new URL("../conformance/dbx-v1/X09.json", import.meta.url), "utf8")
) as X09Vector;

describe("the X09 vector's stand over the reference evaluator", () => {
  it("stands the shared suite's identity (the candidate.4's X09 group)", () => {
    expect(VECTOR.id).toBe("X09");
    expect(VECTOR.revision).toBe("DBX/1");
    expect(VECTOR.scalarProfile).toBe("exact-v1");
    expect(VECTOR.cases.length).toBeGreaterThan(0);
  });

  for (const scenario of VECTOR.cases) {
    it(scenario.name, () => {
      const fields: FormulaFieldSpec[] = (scenario.given.fields ?? []).map((entry) => ({
        id: entry.id,
        name: entry.name,
        type: entry.type,
      }));
      const validation = validateFormula({ expr: scenario.given.expr, registry: FORMULA_REGISTRY_1, fields });
      const expected = scenario.then as Exclude<typeof scenario.then, { rejected: string }>;
      if ("rejected" in scenario.then) {
        const expectedCode = (scenario.then as { rejected: string }).rejected;
        expect(validation.diagnostics.map((diagnostic) => diagnostic.code)).toContain(expectedCode);
        expect(validation.resultType).toBeNull();
        return;
      }
      expect(validation.diagnostics).toEqual([]);
      expect(validation.resultType).toBe(expected.resultType);
      const sample = evaluateFormula({
        expr: scenario.given.expr,
        registry: FORMULA_REGISTRY_1,
        fields,
        row: {},
        resultKind: expected.resultType,
      });
      expect(sample.value).toBe(expected.value);
      if (expected.error !== undefined) {
        expect(sample.error).toEqual(expected.error);
      } else {
        expect(sample.error).toBeUndefined();
      }
    });
  }
});
