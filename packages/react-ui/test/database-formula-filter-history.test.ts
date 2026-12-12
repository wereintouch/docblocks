// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { DatabaseFilterPayload } from "docblocks-core";

import { useFormulaFilters } from "../src/database/grid/use-formula-filters";
import type { GridViewAttrs } from "../src/database/grid/view-state";

afterEach(cleanup);

const COLUMN = "converted";
const OLD = { columnId: COLUMN, op: "is", value: "001" };
const NEW = { columnId: COLUMN, op: "is", value: 1 };
const KEEP = { columnId: "label", op: "is", value: "keep" };
const EXTRA = { columnId: "other", op: "is", value: "extra" };
const SORT = [{ columnId: COLUMN, direction: "desc" }] satisfies GridViewAttrs["sort"];

function group(
  conditions: DatabaseFilterPayload["conditions"],
  groups?: DatabaseFilterPayload[],
  logic: DatabaseFilterPayload["logic"] = "and"
): DatabaseFilterPayload {
  return { logic, conditions, ...(groups?.length ? { groups } : {}) };
}

function setup(filter: DatabaseFilterPayload) {
  let view: GridViewAttrs = { filter, sort: SORT };
  let lifetime = 0;
  const captureTail = () => {
    const issued = lifetime;
    return () => lifetime === issued;
  };
  const onViewChange = vi.fn((patch: Partial<GridViewAttrs>) => {
    view = { ...view, ...patch };
  });
  const initialProps: { schemaRevision: string | null; readOnly: boolean } = {
    schemaRevision: "original",
    readOnly: false,
  };
  const hook = renderHook(
    ({ schemaRevision, readOnly }) =>
      useFormulaFilters({ schemaRevision, readOnly, captureTail, readView: () => structuredClone(view), onViewChange }),
    { initialProps }
  );
  return {
    ...hook,
    onViewChange,
    read: () => view,
    edit: (filter: DatabaseFilterPayload) => {
      view = { ...view, filter };
    },
    changeScope: () => {
      lifetime++;
    },
    schema: (schemaRevision: string | null, readOnly = false) => hook.rerender({ schemaRevision, readOnly }),
    begin: () => hook.result.current(COLUMN)!,
  };
}

it("restores only what was removed across undo, redo, and another undo without writing sort", () => {
  const vanished = group([OLD, OLD], undefined, "or");
  const survivor = group([OLD, KEEP, OLD], undefined, "or");
  const h = setup(group([KEEP, OLD], [vanished, survivor]));
  const finish = h.begin();
  finish(true);
  expect(h.read().filter).toEqual(group([KEEP], [group([KEEP], undefined, "or")]));

  h.schema("converted");
  h.edit(group([EXTRA, KEEP], [group([EXTRA]), group([KEEP, EXTRA], undefined, "or")]));
  finish.beginReverse()!(true);
  expect(h.read().filter).toEqual(
    group([EXTRA, OLD, KEEP], [vanished, group([EXTRA]), group([OLD, KEEP, OLD, EXTRA], undefined, "or")])
  );
  expect(h.read().sort).toEqual(SORT);
  expect(h.onViewChange.mock.calls.every(([patch]) => Object.keys(patch).join() === "filter")).toBe(true);

  h.schema("undone");
  const redo = finish.beginReverse()!;
  const editedOld = { ...OLD, value: "002" };
  const groups = [vanished, group([EXTRA]), group([OLD, KEEP, OLD, EXTRA], undefined, "or")];
  h.edit(group([EXTRA, OLD, KEEP, editedOld], groups));
  h.schema("undone");
  h.schema("redone");
  redo(true);
  expect(h.read().filter).toEqual(group([EXTRA, KEEP], [group([EXTRA]), group([KEEP, EXTRA], undefined, "or")]));

  finish.beginReverse()!(true);
  expect(h.read().filter).toEqual(group([EXTRA, OLD, KEEP, editedOld], groups));
});

it("uses the schema at redo start and does not prune new predicates in moved groups", () => {
  const h = setup(group([OLD], [group([OLD]), group([KEEP, OLD], undefined, "or")]));
  const finish = h.begin();
  finish(true);
  h.schema("converted");
  finish.beginReverse()!(true);
  h.schema("undone");
  const redo = finish.beginReverse()!;
  const addedBeforeSchema = { ...OLD, value: "002" };
  h.edit(group([OLD, addedBeforeSchema], [group([OLD]), group([KEEP, OLD], undefined, "or")]));
  h.schema("undone");
  h.schema("redone");
  const otherGroup = group([EXTRA, OLD], undefined, "or");
  const editedOriginal = group([EXTRA, OLD, NEW]);
  h.edit(group([OLD, addedBeforeSchema, NEW], [otherGroup, editedOriginal]));
  redo(true);
  expect(h.read().filter).toEqual(group([NEW], [otherGroup, group([EXTRA, NEW])]));
});

it("does not duplicate a branch re-created by someone else before undo", () => {
  const vanished = group([OLD], undefined, "or");
  const h = setup(group([KEEP], [vanished, vanished]));
  const finish = h.begin();
  finish(true);
  const peerFilter = group([KEEP], [vanished]);
  h.edit(peerFilter);
  finish.beginReverse()!(true);
  expect(h.read().filter).toEqual(peerFilter);
  expect(h.onViewChange).toHaveBeenCalledTimes(1);
});

it("restores a removed duplicate beside a retained duplicate in the same unique group", () => {
  const h = setup(group([KEEP], [group([OLD], undefined, "or")]));
  const finish = h.begin();
  h.schema("converted");
  const edited = group([KEEP], [group([OLD, OLD], undefined, "or")]);
  h.edit(edited);
  finish(true);
  expect(h.read().filter).toEqual(group([KEEP], [group([OLD], undefined, "or")]));
  finish.beginReverse()!(true);
  expect(h.read().filter).toEqual(edited);
});

it.each(["root", "nested"])("does not resurrect a %s condition removed before the original receipt", (location) => {
  const filter = (conditions: DatabaseFilterPayload["conditions"]) =>
    location === "root" ? group(conditions) : group([], [group(conditions, undefined, "or")]);
  const h = setup(filter([OLD, OLD]));
  const finish = h.begin();
  h.schema("converted");
  h.edit(filter([OLD]));
  h.schema("converted");
  finish(true);
  expect(h.read().filter).toEqual(group([]));
  finish.beginReverse()!(true);
  expect(h.read().filter).toEqual(filter([OLD]));
});

it("restores both disjunctions when pruning makes them identical and the view has not changed", () => {
  const secondOld = { ...OLD, value: "002" };
  const original = group([], [group([OLD, KEEP], undefined, "or"), group([secondOld, KEEP], undefined, "or")]);
  const pruned = group([], [group([KEEP], undefined, "or"), group([KEEP], undefined, "or")]);
  const h = setup(original);
  const finish = h.begin();
  finish(true);
  expect(h.read().filter).toEqual(pruned);

  h.schema("converted");
  finish.beginReverse()!(true);
  expect(h.read().filter).toEqual(original);

  h.schema("undone");
  finish.beginReverse()!(true);
  expect(h.read().filter).toEqual(pruned);

  h.schema("redone");
  finish.beginReverse()!(true);
  expect(h.read().filter).toEqual(original);
});

it("restores unchanged sibling groups even after an unrelated edit at the root", () => {
  const groups = [group([OLD, KEEP]), group([KEEP])];
  const h = setup(group([], groups));
  const finish = h.begin();
  finish(true);
  h.edit(group([EXTRA], [group([KEEP]), group([KEEP])]));
  finish.beginReverse()!(true);
  expect(h.read().filter).toEqual(group([EXTRA], groups));
});

it("does not guess between indistinguishable surviving groups or overwrite a target edit", () => {
  const h = setup(group([OLD], [group([OLD, KEEP]), group([OLD, KEEP]), group([OLD, EXTRA], undefined, "or")]));
  const finish = h.begin();
  finish(true);
  const edited = group([NEW], [group([KEEP]), group([KEEP]), group([EXTRA], undefined, "or")]);
  h.edit(edited);
  finish.beginReverse()!(true);
  expect(h.read().filter).toEqual(group([NEW], [group([KEEP]), group([KEEP]), group([OLD, EXTRA], undefined, "or")]));
});

it("keeps rejected reversals retryable and never patches them even after observing a schema change", () => {
  const h = setup(group([OLD], undefined, "or"));
  const finish = h.begin();
  expect(finish.beginReverse()).toBeUndefined();
  finish(true);
  h.schema("converted");
  const undo = finish.beginReverse()!;
  expect(finish.beginReverse()).toBeUndefined();
  h.schema("updated elsewhere");
  undo(false);
  undo(true);
  expect(h.onViewChange).toHaveBeenCalledTimes(1);
  expect(h.read().filter).toEqual(group([]));
  finish.beginReverse()!(true);
  expect(h.read().filter).toEqual(group([OLD], undefined, "or"));
});

it.each(["read-only", "no schema", "unmount", "scope"])("does not replay a pending undo after %s", (exit) => {
  const h = setup(group([OLD]));
  const finish = h.begin();
  finish(true);
  h.schema("converted");
  const undo = finish.beginReverse()!;
  if (exit === "read-only") {
    h.schema("converted", true);
    h.schema("converted");
  } else if (exit === "no schema") {
    h.schema(null);
    h.schema("converted");
  } else if (exit === "unmount") h.unmount();
  else h.changeScope();
  undo(true);
  expect(finish.beginReverse()).toBeUndefined();
  expect(h.onViewChange).toHaveBeenCalledTimes(1);
});
