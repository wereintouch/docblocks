import { describe, expect, it } from "vitest";

import type { DatabaseFilterPayload, DatabaseSortKey } from "docblocks-core";

import type { BridgeColumn } from "../src/database/bridge";
import { filterOverColumns, pruneColumnFromView, sortOverColumns } from "../src/database/grid/view-state";

// The view state over the live schema: a deleted column's residue drops
// from the filter / the sort / the column view attrs — the query never
// sends the unknown column (the consumer rejects it), and the attrs heal.

const COLUMNS: BridgeColumn[] = [
  { id: "title", name: "Title", type: "text" },
  { id: "count", name: "Count", type: "integer" },
  { id: "done", name: "Done", type: "boolean" },
];

describe("the filter over the live columns", () => {
  it("drops a condition whose column is unknown and keeps the others", () => {
    const filter: DatabaseFilterPayload = {
      logic: "and",
      conditions: [
        { columnId: "count", op: "is", value: 2 },
        { columnId: "gone", op: "is", value: "x" },
        { columnId: "title", op: "contains", value: "a" },
      ],
    };
    expect(filterOverColumns(filter, COLUMNS)).toEqual({
      logic: "and",
      conditions: [
        { columnId: "count", op: "is", value: 2 },
        { columnId: "title", op: "contains", value: "a" },
      ],
    });
  });

  it("drops a nested group left empty (an empty OR group matches nothing) and the empty root", () => {
    const filter: DatabaseFilterPayload = {
      logic: "or",
      conditions: [],
      groups: [
        { logic: "and", conditions: [{ columnId: "gone", op: "is" }] },
        { logic: "and", conditions: [{ columnId: "title", op: "is", value: "a" }] },
      ],
    };
    expect(filterOverColumns(filter, COLUMNS)).toEqual({
      logic: "or",
      conditions: [],
      groups: [{ logic: "and", conditions: [{ columnId: "title", op: "is", value: "a" }] }],
    });
    // The root left with nothing stands "no filter".
    const stale: DatabaseFilterPayload = { logic: "or", conditions: [{ columnId: "gone", op: "is" }] };
    expect(filterOverColumns(stale, COLUMNS)).toBeUndefined();
    expect(filterOverColumns(undefined, COLUMNS)).toBeUndefined();
  });
});

describe("the sort over the live columns", () => {
  it("drops the unknown columns' keys and stands undefined when nothing remains", () => {
    const sort: DatabaseSortKey[] = [
      { columnId: "gone", direction: "asc" },
      { columnId: "count", direction: "desc" },
    ];
    expect(sortOverColumns(sort, COLUMNS)).toEqual([{ columnId: "count", direction: "desc" }]);
    expect(sortOverColumns([{ columnId: "gone", direction: "asc" }], COLUMNS)).toBeUndefined();
    expect(sortOverColumns(undefined, COLUMNS)).toBeUndefined();
  });
});

describe("the delete's view prune", () => {
  it("drops the deleted column from the filter, the sort, the order, the hidden list and the widths", () => {
    const patch = pruneColumnFromView(
      {
        filter: {
          logic: "and",
          conditions: [{ columnId: "count", op: "is", value: 2 }],
          groups: [{ logic: "or", conditions: [{ columnId: "gone", op: "is" }] }],
        },
        sort: [{ columnId: "count", direction: "desc" }],
        columnOrder: ["title", "count", "done"],
        hiddenColumns: ["count"],
        // The visible sequence: title, count, done.
        columnWidths: [120, 200, 90],
      },
      "count",
      COLUMNS
    );
    // The root left with nothing stands the canonical empty payload: the
    // `and` logic matches everything (an empty `or` would match nothing),
    // and the group whose only condition was deleted drops whole.
    expect(patch.filter).toEqual({ logic: "and", conditions: [] });
    expect(patch.sort).toEqual([]);
    expect(patch.columnOrder).toEqual(["title", "done"]);
    expect(patch.hiddenColumns).toEqual([]);
    // The positional widths drop the deleted visible column's entry.
    expect(patch.columnWidths).toEqual([120, 90]);
  });

  it("keeps the surviving conditions / groups and writes nothing for the untouched keys", () => {
    const patch = pruneColumnFromView(
      {
        filter: {
          logic: "or",
          conditions: [{ columnId: "title", op: "is", value: "a" }],
          groups: [{ logic: "and", conditions: [{ columnId: "count", op: "is", value: 2 }] }],
        },
        sort: [
          { columnId: "done", direction: "asc" },
          { columnId: "count", direction: "desc" },
        ],
        columnOrder: ["title", "count", "done"],
      },
      "count",
      COLUMNS
    );
    // The group left with only the deleted column's condition drops whole
    // (an empty group matches nothing over the consumer's evaluation).
    expect(patch.filter).toEqual({
      logic: "or",
      conditions: [{ columnId: "title", op: "is", value: "a" }],
    });
    expect(patch.sort).toEqual([{ columnId: "done", direction: "asc" }]);
    expect(patch.columnOrder).toEqual(["title", "done"]);
    // The absent attrs stay untouched (no key stands in the patch).
    expect("hiddenColumns" in patch).toBe(false);
    expect("columnWidths" in patch).toBe(false);
  });
});
