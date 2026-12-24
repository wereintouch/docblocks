import { describe, expect, it } from "vitest";

import { InvalidAttrsError, createDoc, fromJSON, loadDoc } from "../src/core";
import { validateDoc } from "../src/schema";
import type { DatabaseAttrs, DatabaseBlock } from "../src/schema";

const view: DatabaseAttrs = {
  viewSource: "block",
  viewType: "kanban",
  boardGroupColumnId: "status",
  boardTitleColumnId: "title",
  boardFieldIds: ["owner", "date"],
  boardDetailFieldIds: ["description"],
  boardLaneOrder: ["done", null, "todo"],
  boardHiddenLanes: [null, "archived"],
};

describe("database board view attributes", () => {
  it("round-trips, clears the title, and undoes and redoes a patch", () => {
    const doc = createDoc({ id: "doc" });
    const id = doc.insertBlock("database", { tableId: "table", ...view });
    expect(validateDoc(doc.toJSON())).toEqual([]);
    expect((fromJSON(doc.toJSON()).getBlock(id) as DatabaseBlock).attrs).toMatchObject(view);
    doc.updateBlock(id, { boardTitleColumnId: "", viewSource: "common" });
    expect((doc.getBlock(id) as DatabaseBlock).attrs.boardTitleColumnId).toBe("");
    doc.undo();
    expect((doc.getBlock(id) as DatabaseBlock).attrs).toMatchObject(view);
    doc.redo();
    expect((doc.getBlock(id) as DatabaseBlock).attrs).toMatchObject({ boardTitleColumnId: "", viewSource: "common" });
  });

  it.each([
    ["viewSource", "other"],
    ["boardGroupColumnId", ""],
    ["boardGroupColumnId", null],
    ["boardTitleColumnId", 1],
    ["boardFieldIds", [""]],
    ["boardDetailFieldIds", [null]],
    ["boardLaneOrder", [""]],
    ["boardLaneOrder", [42]],
    ["boardHiddenLanes", [false]],
    ["boardHiddenLanes", "lane"],
  ])("rejects invalid %s value %j in commands and JSON", (key, value) => {
    const doc = createDoc({ id: "doc" });
    const id = doc.insertBlock("database", { tableId: "table" });
    const before = doc.encode();
    expect(() => doc.updateBlock(id, { [key]: value })).toThrow(InvalidAttrsError);
    expect(doc.encode()).toEqual(before);
    const json = doc.toJSON();
    const block = json.blocks[id] as DatabaseBlock;
    Object.assign(block.attrs, { [key]: value });
    expect(validateDoc(json).some((error) => error.path.includes(key))).toBe(true);
  });

  it("merges concurrent changes to distinct view fields", () => {
    const left = createDoc({ id: "doc" });
    const id = left.insertBlock("database", { tableId: "table" });
    const right = loadDoc(left.encode());
    left.updateBlock(id, { boardLaneOrder: ["done", null] });
    right.updateBlock(id, { boardFieldIds: ["owner"] });
    const leftUpdate = left.encode();
    const rightUpdate = right.encode();
    left.applyUpdate(rightUpdate);
    right.applyUpdate(leftUpdate);
    const expected = { boardLaneOrder: ["done", null], boardFieldIds: ["owner"] };
    expect((left.getBlock(id) as DatabaseBlock).attrs).toMatchObject(expected);
    expect((right.getBlock(id) as DatabaseBlock).attrs).toMatchObject(expected);
  });
});
