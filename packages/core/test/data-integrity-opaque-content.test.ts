import { expect, it } from "vitest";
import * as Y from "yjs";

import { createDoc, fromJSON, loadDoc } from "../src/core";
import type { OpaqueBlock, TextRun } from "../src/schema";

function importOpaque(block: OpaqueBlock) {
  const json = createDoc({ id: "doc" }).toJSON();
  json.blocks.doc = { type: "root", children: ["future"] };
  json.blocks.future = block;
  return fromJSON(json);
}

it("preserves opaque runs and nested extensions exactly across JSON and binary saves", () => {
  const annotation = { labels: ["A", null], payload: { ["__proto__"]: { detail: "retained" } } };
  const content = [
    { text: "a", marks: {}, annotation },
    { text: "b", marks: {}, annotation: "B" },
    { text: "", marks: {}, annotation: "boundary" },
  ];
  const future = { type: "future-block", content } satisfies OpaqueBlock;
  const expected = structuredClone(future);
  const doc = importOpaque(future);
  expect(doc.toJSON().blocks.future).toStrictEqual(expected);
  expect(loadDoc(doc.encode()).toJSON().blocks.future).toStrictEqual(expected);

  annotation.labels.push("input mutation");
  const snapshot = doc.toJSON().blocks.future as typeof future;
  const snapshotAnnotation = snapshot.content[0]?.annotation;
  if (typeof snapshotAnnotation === "object") snapshotAnnotation.labels.push("snapshot mutation");
  expect(doc.toJSON().blocks.future).toStrictEqual(expected);
});

it("keeps explicit empty opaque content distinct from omitted content", () => {
  const future: OpaqueBlock = { type: "future-block", content: [] };
  const doc = importOpaque(future);
  expect(doc.toJSON().blocks.future).toStrictEqual(future);
  expect(loadDoc(doc.encode()).toJSON().blocks.future).toStrictEqual(future);
});

it("keeps opaque characters and marks readable in the canonical binary layout", () => {
  const contentRuns = [
    { text: "a", marks: { bold: true }, annotation: "A" },
    { text: "b", marks: {}, annotation: "B" },
  ] satisfies Array<TextRun & { annotation: string }>;
  const future = { type: "future-block", content: contentRuns, opaqueContent: { futureField: true } };
  const doc = importOpaque(future);
  const bytes = doc.encode();
  const existingReader = new Y.Doc();
  Y.applyUpdate(existingReader, bytes);
  expect([...existingReader.share.keys()].sort()).toEqual(["blocks", "meta", "rootOrder"]);
  const block = existingReader.getMap<Y.Map<unknown>>("blocks").get("future");
  const content = block?.get("content");
  expect(content).toBeInstanceOf(Y.Text);
  expect((content as Y.Text).toDelta()).toEqual([{ insert: "a", attributes: { bold: true } }, { insert: "b" }]);

  // A reader recognizing the type uses the same canonical text field.
  block?.set("type", "paragraph");
  const known = loadDoc(Y.encodeStateAsUpdate(existingReader));
  expect(known.getBlock("future")).toEqual({
    type: "paragraph",
    opaqueContent: { futureField: true },
    content: [
      { text: "a", marks: { bold: true } },
      { text: "b", marks: {} },
    ],
  });

  const reloaded = loadDoc(bytes);
  expect(Y.encodeStateVector(reloaded.raw)).toEqual(Y.encodeStateVector(doc.raw));
  expect(reloaded.toJSON().blocks.future).toStrictEqual(future);
});

it.each([
  {
    name: "text",
    edit: (text: Y.Text) => text.insert(1, "!", { bold: true }),
    expected: [{ text: "a!", marks: { bold: true } }],
  },
  {
    name: "marks without changing text",
    edit: (text: Y.Text) => text.format(0, 1, { bold: null, italic: true }),
    expected: [{ text: "a", marks: { italic: true } }],
  },
])("prefers a peer's fresh $name over imported run data", ({ edit, expected }) => {
  const contentRuns = [{ text: "a", marks: { bold: true }, annotation: "stale" }] satisfies Array<
    TextRun & { annotation: string }
  >;
  const doc = importOpaque({ type: "future-block", content: contentRuns });
  const peer = new Y.Doc();
  Y.applyUpdate(peer, doc.encode());
  const block = peer.getMap<Y.Map<unknown>>("blocks").get("future");
  const content = block?.get("content");
  expect(content).toBeInstanceOf(Y.Text);
  edit(content as Y.Text);
  doc.applyUpdate(Y.encodeStateAsUpdate(peer, Y.encodeStateVector(doc.raw)));

  const future = { type: "future-block", content: expected };
  expect(doc.toJSON().blocks.future).toStrictEqual(future);
  expect(loadDoc(doc.encode()).toJSON().blocks.future).toStrictEqual(future);
});

it("preserves opaque boundaries even without run annotations", () => {
  const future: OpaqueBlock = {
    type: "future-block",
    content: [
      { text: "a", marks: { bold: true } },
      { text: "b", marks: { bold: true } },
    ],
  };
  expect(loadDoc(importOpaque(future).encode()).toJSON().blocks.future).toStrictEqual(future);
});

it("stores opaque runs losslessly without auxiliary data when canonical text is sufficient", () => {
  const future: OpaqueBlock = { type: "future-block", content: [{ text: "a", marks: { bold: true } }] };
  const bytes = importOpaque(future).encode();
  const decoded = new Y.Doc();
  Y.applyUpdate(decoded, bytes);
  const content = decoded.getMap<Y.Map<unknown>>("blocks").get("future")?.get("content");
  expect((content as Y.Text).getAttributes()).toEqual({});
  expect(loadDoc(bytes).toJSON().blocks.future).toStrictEqual(future);
});

it("reads legacy opaque Y.Text content and preserves its unknown marks on resave", () => {
  const doc = importOpaque({ type: "future-block" });
  const block = doc.raw.getMap("blocks").get("future") as Y.Map<unknown>;
  const text = new Y.Text();
  text.applyDelta([{ insert: "a", attributes: { futureMark: { labels: ["A"] } } }, { insert: "b" }]);
  block.set("content", text);
  const expected = {
    type: "future-block",
    content: [
      { text: "a", marks: { futureMark: { labels: ["A"] } } },
      { text: "b", marks: {} },
    ],
  };
  const reloaded = loadDoc(doc.encode());
  expect(reloaded.toJSON().blocks.future).toStrictEqual(expected);
  const reimported = fromJSON(reloaded.toJSON());
  expect(loadDoc(reimported.encode()).toJSON().blocks.future).toStrictEqual(expected);
});
