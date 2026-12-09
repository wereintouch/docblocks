import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { createDoc, fromJSON, loadDoc } from "../src/core";
import { normalizeRuns } from "../src/core/normalize";
import { validateDoc } from "../src/schema";
import type { DocJSON, MarkSet, OpaqueBlock, TextRun } from "../src/schema";

/** The additive geometry stand: the four known coordinates plus a future
 *  minor's string field, a nested object and an array (any value shape). */
const ADDITIVE_GEOMETRY = { x: 0, y: 0, w: 100, h: 40, unit: "px", extra: { nested: [1, 2] } };

const withAdditiveGeometry = (): { json: DocJSON; id: string } => {
  const base = createDoc({ id: "pin" });
  const id = base.insertBlock("paragraph");
  const json = base.toJSON();
  const block = json.blocks[id] as Record<string, unknown>;
  block.geometry = { ...ADDITIVE_GEOMETRY, extra: { nested: [1, 2] } };
  return { json, id };
};

const geometryOf = (blocks: DocJSON["blocks"], id: string): Record<string, unknown> | undefined =>
  (blocks[id] as { geometry?: Record<string, unknown> } | undefined)?.geometry;

describe("additive geometry fields survive serialization", () => {
  // The cross-minor contract: the lenient load
  // keeps an additive / legacy geometry field as-is, and the save never
  // loses it — the JSON -> Doc -> JSON and the binary round trips keep the
  // whole object (shape included), on a known and an unknown type.
  it("additive geometry fields survive JSON -> Doc -> JSON on a known type", () => {
    const { json, id } = withAdditiveGeometry();
    // The lenient boundary accepts the document; the strict posture rejects
    // the additive field (the writer's stand).
    expect(validateDoc(json, true)).toEqual([]);
    expect(validateDoc(json).map((error) => error.path)).toContain(`blocks.${id}.geometry.unit`);
    const doc = fromJSON(json);
    expect(geometryOf(doc.toJSON().blocks, id)).toEqual(ADDITIVE_GEOMETRY);
    // The binary round trip (Doc -> bytes -> Doc -> JSON) keeps it too.
    const again = loadDoc(doc.encode());
    expect(geometryOf(again.toJSON().blocks, id)).toEqual(ADDITIVE_GEOMETRY);
  });

  it("additive geometry fields survive the round trip on an unknown type (opaque stand)", () => {
    const base = createDoc({ id: "pin" });
    base.insertBlock("paragraph");
    const json = base.toJSON();
    const id = "future-geo";
    const future: OpaqueBlock = {
      type: "future-block",
      // The additive stand is data-level (any value shape); the typed
      // geometry is the numbers-only known shape (the cast stands the
      // cross-minor data, like the JSON.parse stand of the hostile shapes).
      geometry: { ...ADDITIVE_GEOMETRY, extra: { nested: [1, 2] } } as unknown as Record<string, number>,
    };
    const root = json.blocks[json.id] as { children?: string[] };
    root.children = [...(root.children ?? []), id];
    const doc = fromJSON({ ...json, blocks: { ...json.blocks, [id]: future } });
    expect(doc.toJSON().blocks[id]).toEqual(future);
    const again = loadDoc(doc.encode());
    expect(again.toJSON().blocks[id]).toEqual(future);
  });

  // The write boundary must not alias the caller's object into the layout
  // (a post-call mutation would change the doc outside any transaction).
  it("the geometry write stands no aliasing to the caller's JSON", () => {
    const { json, id } = withAdditiveGeometry();
    const doc = fromJSON(json);
    const block = json.blocks[id] as { geometry: Record<string, unknown> };
    block.geometry.unit = "clobbered";
    (block.geometry.extra as { nested: number[] }).nested.push(99);
    expect(geometryOf(doc.toJSON().blocks, id)).toEqual(ADDITIVE_GEOMETRY);
  });
});

/** The run marks of a block, read from the export. */
const marksOf = (doc: ReturnType<typeof createDoc>, id: string): Record<string, unknown> =>
  (doc.toJSON().blocks[id] as OpaqueBlock).content?.[0]?.marks as Record<string, unknown>;

describe("opaque mark values retain their shape without sharing references", () => {
  // A future mark's array value (the shape the Object.entries conversion
  // would destroy — an array reborn as a numerically-keyed object): the
  // lenient load and the save keep the array an array.
  it("an unknown mark's array value keeps its shape across the JSON round trip", () => {
    const base = createDoc({ id: "pin" });
    const id = base.insertBlock("paragraph");
    const json = base.toJSON();
    (json.blocks[id] as { content?: unknown[] }).content = [{ text: "abcdef", marks: { futureMark: [1, 2] } }];
    expect(validateDoc(json, true)).toEqual([]);
    const doc = fromJSON(json);
    expect(marksOf(doc, id)).toMatchObject({ futureMark: [1, 2] });
    const again = loadDoc(doc.encode());
    expect(marksOf(again, id)).toMatchObject({ futureMark: [1, 2] });
  });

  it("an unknown mark's array value survives the wire write and read", () => {
    const a = createDoc({ id: "pin" });
    const id = a.insertBlock("paragraph");
    a.insertText(id, 0, "abcdef");
    const content = (a.raw.getMap("blocks").get(id) as Y.Map<unknown>).get("content") as Y.Text;
    content.format(0, 3, { futureMark: [1, 2] });
    expect(marksOf(a, id)).toMatchObject({ futureMark: [1, 2] });
    const again = loadDoc(a.encode());
    expect(marksOf(again, id)).toMatchObject({ futureMark: [1, 2] });
    expect(a.getText(id)).toBe("abcdef");
  });

  // The snapshot boundary hands out an independent copy: mutating a nested
  // value of the returned run must not reach the doc (0 change events) nor
  // the next read nor the binary snapshot.
  it("a nested mark value stands no aliasing over the attribute store", () => {
    const a = createDoc({ id: "pin" });
    const id = a.insertBlock("paragraph");
    a.insertText(id, 0, "hello");
    const content = (a.raw.getMap("blocks").get(id) as Y.Map<unknown>).get("content") as Y.Text;
    content.format(0, 5, { link: { href: "https://example.com", data: { deep: true } } });
    let changes = 0;
    a.onChange(() => changes++);
    const data = (marksOf(a, id).link as { data?: { deep: boolean } }).data;
    expect(data).toEqual({ deep: true });
    // The mutation over the returned snapshot: the store stands untouched.
    data!.deep = false;
    expect(changes).toBe(0);
    expect((marksOf(a, id).link as { data?: { deep: boolean } }).data ?? {}).toEqual({ deep: true });
    expect((marksOf(loadDoc(a.encode()), id).link as { data?: { deep: boolean } }).data ?? {}).toEqual({
      deep: true,
    });
  });

  it("adjacent runs with deep-equal additive mark fields export as one run", () => {
    const base = createDoc({ id: "pin" });
    const id = base.insertBlock("paragraph");
    const json = base.toJSON();
    (json.blocks[id] as { content?: unknown[] }).content = [
      { text: "ab", marks: { link: { href: "/a", extra: { tags: ["x"] } } } },
      { text: "cd", marks: { link: { href: "/a", extra: { tags: ["x"] } } } },
    ];
    const doc = fromJSON(json);
    expect(doc.toJSON().blocks[id]).toEqual({
      type: "paragraph",
      content: [{ text: "abcd", marks: { link: { href: "/a", extra: { tags: ["x"] } } } }],
    });
  });

  it("an unknown mark's nested object stands no aliasing over the store", () => {
    const a = createDoc({ id: "pin" });
    const id = a.insertBlock("paragraph");
    a.insertText(id, 0, "hello");
    const content = (a.raw.getMap("blocks").get(id) as Y.Map<unknown>).get("content") as Y.Text;
    content.format(0, 5, { futureMark: { level: { value: 2 } } });
    let changes = 0;
    a.onChange(() => changes++);
    const level = (marksOf(a, id).futureMark as { level?: { value: number } }).level;
    expect(level).toEqual({ value: 2 });
    level!.value = 99;
    expect(changes).toBe(0);
    expect((marksOf(a, id).futureMark as { level?: { value: number } }).level ?? {}).toEqual({ value: 2 });
    const again = loadDoc(a.encode());
    expect((marksOf(again, id).futureMark as { level?: { value: number } }).level ?? {}).toEqual({ value: 2 });
  });
});

// The normalization merge decision compares mark values deeply: the container
// type is data (an array is not a numerically-keyed object), and additive
// fields nested inside a known mark's attribute object compare by value.
describe("normalization compares nested mark values by content", () => {
  const run = (text: string, marks: MarkSet): TextRun => ({ text, marks });

  it("does not merge an array mark value with a numerically-keyed object", () => {
    const result = normalizeRuns([
      run("a", { futureMark: [1, 2] }),
      run("b", { futureMark: { 0: 1, 1: 2 } } as MarkSet),
    ]);
    expect(result).toEqual([run("a", { futureMark: [1, 2] }), run("b", { futureMark: { 0: 1, 1: 2 } } as MarkSet)]);
  });

  it("merges adjacent runs whose nested additive mark fields are deeply equal", () => {
    const marks = (): MarkSet => ({ link: { href: "/a", extra: { tags: ["x"] } } }) as unknown as MarkSet;
    expect(normalizeRuns([run("a", marks()), run("b", marks())])).toEqual([run("ab", marks())]);
  });

  it("does not merge nested additive mark fields that differ at depth", () => {
    const result = normalizeRuns([
      run("a", { link: { href: "/a", extra: { tags: ["x"] } } } as unknown as MarkSet),
      run("b", { link: { href: "/a", extra: { tags: ["y"] } } } as unknown as MarkSet),
    ]);
    expect(result).toHaveLength(2);
  });
});
