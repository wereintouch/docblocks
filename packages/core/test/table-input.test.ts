import { describe, expect, it } from "vitest";

import type { TableInput } from "../src/core/commands/table/input";
import { prepareTableInput } from "../src/core/commands/table/prepare-input";
import { DocBlocksError, InvalidMarkError } from "../src/core/errors";

const run = (text: string) => ({ text, marks: {} });
const invalid = (value: unknown) => () => prepareTableInput(value as TableInput);

describe("prepareTableInput", () => {
  it("preserves text and marks while emitting only merge anchors and uncovered cells", () => {
    const marks = { mention: { kind: "user" as const, id: "1", title: "Name" } };
    const input: TableInput = {
      rows: [
        [[{ text: "hello\n", marks }], []],
        [[], [run("last")]],
      ],
      merges: [{ row: 0, col: 0, rowspan: 2, colspan: 1 }],
      indent: 2,
    };
    const result = prepareTableInput(input);
    expect(result).toEqual({
      cols: 2,
      rows: [
        [
          { col: 0, runs: [{ text: "hello\n", marks }], rowspan: 2, colspan: 1 },
          { col: 1, runs: [] },
        ],
        [{ col: 1, runs: [run("last")] }],
      ],
    });
    marks.mention.title = "Changed";
    expect(result.rows[0]![0]!.runs[0]!.marks.mention?.title).toBe("Name");
  });

  it.each([
    null,
    {},
    { rows: [] },
    { rows: [[]] },
    { rows: [[[]], []] },
    { rows: Array(1) },
    { rows: [Array(1)] },
    { rows: [[Array(1)]] },
    { rows: [[[]]], extra: true },
    { rows: [[[]]], indent: -1 },
    { rows: [[[]]], indent: 1.5 },
    { rows: [[[{ text: "x", marks: {}, extra: true }]]] },
    { rows: [[[{ text: 1, marks: {} }]]] },
    { rows: [[[]]], merges: Array(1) },
    { rows: [[[]]], merges: [{ row: 0, col: 0, rowspan: Number.MAX_SAFE_INTEGER, colspan: 1 }] },
    { rows: [[[]]], merges: [{ row: 0, col: 0, rowspan: 1, colspan: 1, extra: true }] },
    { rows: [[[run("a")], [run("b")]]], merges: [{ row: 0, col: 0, rowspan: 1, colspan: 2 }] },
    {
      rows: [[[], []]],
      merges: [
        { row: 0, col: 0, rowspan: 1, colspan: 2 },
        { row: 0, col: 1, rowspan: 1, colspan: 1 },
      ],
    },
  ])("rejects malformed or inconsistent input %#", (input) => {
    expect(invalid(input)).toThrow(DocBlocksError);
  });

  it.each([
    { unknown: true },
    { link: { href: "javascript:alert(1)" } },
    { mention: { kind: "user", id: "" } },
    { mention: { kind: "doc", id: "x", extra: "x" } },
    { code: true, bold: true },
  ])("rejects invalid marks %#", (marks) => {
    expect(invalid({ rows: [[[{ text: "", marks }]]] })).toThrow(InvalidMarkError);
  });
});
