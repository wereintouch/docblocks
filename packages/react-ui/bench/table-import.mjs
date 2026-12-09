/** Run against built packages: node packages/react-ui/bench/table-import.mjs [size] [plain|merged]. */
import { importDocument } from "docblocks-react-ui";
import { JSDOM } from "jsdom";
import assert from "node:assert/strict";
import console from "node:console";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import process from "node:process";

import { createDoc, fromJSON, validateDoc } from "docblocks-core";

const size = Number(process.argv[2] ?? 50);
const kind = process.argv[3] ?? "plain";
assert(Number.isInteger(size) && size >= 2 && size <= 100, "size must be in [2, 100]");
assert(["plain", "merged"].includes(kind), "expected plain or merged");
const { window } = new JSDOM();
Object.assign(globalThis, { DOMParser: window.DOMParser, Node: window.Node, document: window.document });

function run(width, merged) {
  const pair = merged ? '<td colspan="2">x</td>' : "<td>x</td><td>x</td>";
  const row = `<tr>${pair.repeat(Math.floor(width / 2))}${width % 2 ? "<td>x</td>" : ""}</tr>`;
  const html = `<table>${row.repeat(width)}</table>`;
  let id = 0;
  const doc = createDoc({ id: "bench", createdAt: "2026-01-01T00:00:00.000Z", generateId: () => `b${++id}` });
  const start = performance.now();
  importDocument(doc, html, "html");
  const importMs = performance.now() - start;
  const json = doc.toJSON();
  assert.deepEqual(validateDoc(json), []);
  const [table] = doc.getChildren(doc.meta.id);
  assert.equal(doc.getChildren(table).length, width);
  assert.equal(doc.getBlock(table).columnOrder.length, width);
  const control = performance.now();
  const restored = fromJSON(json);
  const fromJsonMs = performance.now() - control;
  assert.deepEqual(restored.toJSON(), json);
  return {
    importMs: Math.round(importMs),
    fromJsonMs: Math.round(fromJsonMs),
    sha256: createHash("sha256").update(JSON.stringify(json)).digest("hex"),
  };
}

try {
  run(4, kind === "merged");
  console.log(JSON.stringify({ node: process.version, size, kind, ...run(size, kind === "merged") }));
} finally {
  window.close();
}
