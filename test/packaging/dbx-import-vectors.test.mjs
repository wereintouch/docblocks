import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const VECTOR = new URL("../../packages/react-ui/conformance/dbx-v1/X02.json", import.meta.url);
const { cases } = JSON.parse(readFileSync(VECTOR, "utf8"));

function checkTotals({ preview, issuesByCoordinate, importedRowsBySourceKey }) {
  const issues = Object.values(issuesByCoordinate);
  const rowKey = ({ kind, row, index }) => (kind === "grid" ? row : index);
  const rejectedRows = new Set(
    issues.filter(({ disposition }) => disposition === "skipRow").map(({ location }) => rowKey(location))
  );
  const skippedCells = issues.filter(({ disposition }) => disposition === "skipCell");
  for (const { location } of skippedCells) assert.ok(!rejectedRows.has(rowKey(location)));
  assert.deepEqual(preview.totals, {
    dataRows: importedRowsBySourceKey.length + rejectedRows.size,
    createdRows: importedRowsBySourceKey.length,
    skippedRows: rejectedRows.size,
    skippedCells: skippedCells.length,
  });
}

test("XLSX rejects F4 and G5 but keeps row 6 with its missing formula cache recorded at J6", () => {
  const { given, when, then } = cases.find(({ given }) => given.workbook?.sheets.Items);
  const { cells, mergedRanges } = given.workbook.sheets.Items;
  const selected = when.steps.find(({ as }) => as === "selectedPreview");
  assert.equal(selected.headerSelection, "C3:J3");
  assert.deepEqual(selected.settings.range, {
    header: { kind: "header", firstRow: 3, lastRow: 3 },
    firstColumn: 3,
    lastColumn: 10,
  });
  assert.deepEqual(
    selected.settings.overrides.map(({ sourceKey, type }) => [sourceKey, type]),
    [
      ["F", "boolean"],
      ["G", "boolean"],
      ["I", "numeric"],
      ["J", "integer"],
    ]
  );
  assert.deepEqual(mergedRanges, ["D6:E6"]);
  assert.ok(!Object.hasOwn(cells, "E6"));
  assert.equal(cells.F4, "maybe");
  assert.equal(cells.J4, "not an integer");
  assert.equal(cells.G5, "maybe");
  assert.equal(cells.F6, false);
  assert.equal(cells.H6, 3);
  assert.deepEqual(cells.I6, { formula: "=H6*2", cachedValue: 6 });
  assert.deepEqual(cells.J6, { formula: "=H6+2" });
  assert.deepEqual(then.preview.inferredTypes, { C: "text", H: "integer" });
  assert.deepEqual(then.preview.nullableBySourceKey, { F: false, G: false, J: true });
  assert.equal(given.sampleRowLimit, 1);
  assert.equal(then.preview.sampleRowCount, given.sampleRowLimit);
  assert.deepEqual(then.issuesByCoordinate, {
    "Items!F4": {
      location: { kind: "grid", sheet: "Items", row: 4, field: "F" },
      reason: "invalid_boolean",
      disposition: "skipRow",
    },
    "Items!G5": {
      location: { kind: "grid", sheet: "Items", row: 5, field: "G" },
      reason: "invalid_boolean",
      disposition: "skipRow",
    },
    "Items!J6": {
      location: { kind: "grid", sheet: "Items", row: 6, field: "J" },
      reason: "missing_formula_cache",
      disposition: "skipCell",
    },
  });
  assert.deepEqual(then.importedRowsBySourceKey, [
    { C: "00123", D: "Grouped label", E: null, F: false, G: true, H: "3", I: "6", J: null },
  ]);
  checkTotals(then);
  const { dataRows, ...totals } = then.preview.totals;
  assert.equal(then.job.processed, dataRows);
  assert.equal(then.job.total, dataRows);
  assert.deepEqual(then.job.totals, totals);
});

test("CSV preserves leading-zero codes and quoted text, with the boolean issue on physical line 3", () => {
  const { given, when, then } = cases.find(({ given }) => Object.hasOwn(given, "csv"));
  assert.deepEqual(given.csv.trimEnd().split("\n"), [
    "code,active,label",
    '00123,true,"North, depot"',
    '00007,maybe,"South ""annex"""',
    "00000,false,West",
  ]);
  const previews = when.steps.filter(({ action }) => action === "previewImport");
  assert.equal(previews[0].settingsFrom, "stageImport.defaults");
  assert.equal(previews[1].settings.delimiter, ",");
  assert.deepEqual(previews[1].settings.overrides, [{ sourceKey: "active", type: "boolean" }]);
  assert.equal(then.preview.autoDelimiterMatchesExplicit, true);
  assert.deepEqual(Object.values(then.issuesByCoordinate), [
    {
      location: { kind: "grid", sheet: null, row: 3, field: "active" },
      reason: "invalid_boolean",
      disposition: "skipRow",
    },
  ]);
  assert.deepEqual(then.importedRowsBySourceKey, [
    { code: "00123", active: true, label: "North, depot" },
    { code: "00000", active: false, label: "West" },
  ]);
  checkTotals(then);
});

test("JSON distinguishes absent keys from explicit null and preserves native nested numbers", () => {
  const { given, then } = cases.find(({ given }) => Object.hasOwn(given, "json"));
  assert.deepEqual(given.json, [
    { code: "00123", active: true, label: "North", payload: { tags: ["a", 1], ready: true } },
    { code: "00007", active: "maybe", label: "South", note: "flag check" },
    { code: "00000", active: false, label: "West", payload: ["tail", { n: 0 }], note: null },
  ]);
  assert.deepEqual([...then.preview.sourceKeys].sort(), ["active", "code", "label", "note", "payload"]);
  assert.deepEqual(Object.values(then.issuesByCoordinate), [
    { location: { kind: "json", index: 1, key: "active" }, reason: "invalid_boolean", disposition: "skipRow" },
  ]);
  assert.ok(!Object.hasOwn(then.preview.sampleRowsBySourceKey[0], "note"));
  assert.deepEqual(then.preview.sampleRowsBySourceKey, [given.json[0], given.json[2]]);
  assert.deepEqual(then.importedRowsBySourceKey, [{ ...given.json[0], note: null }, given.json[2]]);
  checkTotals(then);
});

test("a merged XLSX header creates eight distinct labels and the boolean override targets source column D", () => {
  const { given, when, then } = cases.find(({ given }) => given.workbook?.sheets.Members);
  const { cells, mergedRanges } = given.workbook.sheets.Members;
  assert.deepEqual(mergedRanges, ["C3:J3"]);
  assert.equal(cells.C3, "Member code");
  assert.ok(!Object.hasOwn(cells, "D3"));
  assert.equal(cells.D5, "maybe");
  assert.deepEqual([cells.F4, cells.F5, cells.F6], [7, 8, 0]);
  const { settings } = when.steps.find(({ as }) => as === "selectedPreview");
  assert.deepEqual(settings.overrides, [{ sourceKey: "D", type: "boolean" }]);
  assert.deepEqual(then.preview.sourceKeysInOrder, ["C", "D", "E", "F", "G", "H", "I", "J"]);
  assert.deepEqual(then.preview.headerLabels, {
    C: "Member code",
    remaining: { count: 7, unique: true, nonEmpty: true, editable: true },
  });
  assert.deepEqual(Object.values(then.issuesByCoordinate), [
    {
      location: { kind: "grid", sheet: "Members", row: 5, field: "D" },
      reason: "invalid_boolean",
      disposition: "skipRow",
    },
  ]);
  assert.deepEqual(
    then.importedRowsBySourceKey.map(({ C, D, F }) => [C, D, F]),
    [
      ["00123", true, "7"],
      ["00000", false, "0"],
    ]
  );
  checkTotals(then);
});

test("each import boundary isolates one ceiling and one extra byte or logical unit", () => {
  const { given, then } = cases.find(({ given }) => Object.hasOwn(given, "boundaryInputs"));
  const { limits, boundaryInputs } = given;
  const {
    maxFileBytes: upload,
    maxExpandedBytes: stream,
    maxRows: rows,
    maxColumns: columns,
    maxCells: cells,
  } = boundaryInputs;
  assert.ok(upload.at > given.bridgeMaxRequestBytes);
  assert.ok(stream.fileBytes <= limits.maxFileBytes);
  const expandedAt = stream.atChunks.reduce((total, chunkBytes) => total + chunkBytes, 0);
  const ceilings = [limits.maxFileBytes, limits.maxExpandedBytes, limits.maxRows, limits.maxColumns, limits.maxCells];
  assert.deepEqual([upload.at, expandedAt, rows.at[0], columns.at[1], cells.at[0] * cells.at[1]], ceilings);
  assert.deepEqual(
    [
      upload.over,
      expandedAt + stream.overAdditionalChunk,
      rows.over[0],
      columns.over[1],
      cells.over[0] * cells.over[1],
    ],
    ceilings.map((max) => max + 1)
  );
  assert.ok(rows.over[1] <= limits.maxColumns && rows.over[0] * rows.over[1] <= limits.maxCells);
  assert.ok(columns.over[0] <= limits.maxRows && columns.over[0] * columns.over[1] <= limits.maxCells);
  assert.ok(cells.over[0] <= limits.maxRows && cells.over[1] <= limits.maxColumns);
  assert.ok(cells.at[0] <= limits.maxRows && cells.at[1] <= limits.maxColumns);
  assert.equal(then.at, "accepted");
  assert.equal(then.expandedStreamStopsOnFirstExcessChunk, true);
  assert.deepEqual(then.afterOver, { committedTableCreations: 0, visibleTables: [] });
  assert.deepEqual(then.overErrorsByLimit, {
    maxFileBytes: { code: "payload_too_large", details: { reason: "max_file_bytes" } },
    maxExpandedBytes: { code: "payload_too_large", details: { reason: "max_expanded_bytes" } },
    maxRows: { code: "limit_exceeded", details: { reason: "max_rows" } },
    maxColumns: { code: "limit_exceeded", details: { reason: "max_columns" } },
    maxCells: { code: "limit_exceeded", details: { reason: "max_cells" } },
  });
});
