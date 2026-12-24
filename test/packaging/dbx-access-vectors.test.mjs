import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const VECTOR_DIR = new URL("../../packages/react-ui/conformance/dbx-v1/", import.meta.url);
const EXACT_PROJECTION = { revision: "DBX/1", scalarProfile: "exact-v1" };
const DENIED = { code: "forbidden", details: { reason: "permission_denied" } };

function findCase(file, name) {
  const { cases } = JSON.parse(readFileSync(new URL(`${file}.json`, VECTOR_DIR), "utf8"));
  const scenario = cases.find((candidate) => candidate.name.startsWith(name));
  assert.ok(scenario, `${file} must specify ${name}`);
  return scenario;
}

function namedStep(scenario, name) {
  const step = scenario.when.steps.find(({ as }) => as === name);
  assert.ok(step, `${scenario.name} must include ${name}`);
  return step;
}

// Validate adapter-facing scenario projections without simulating an adapter that does not exist here.
test("the baseline stays usable without optional capabilities or a projection request", () => {
  const { given, then } = findCase("X01", "A baseline protocol 2");
  assert.equal(given.protocolVersion, 2);
  assert.deepEqual(given.capabilities, [
    "orderedRows",
    "snapshotReplay",
    "idempotentWrites",
    "structuredErrors",
    "viewInvalidation",
  ]);
  assert.equal(Object.hasOwn(given, "projection"), false);
  assert.equal(given.openProjectionAvailable, false);
  assert.equal(given.grants.editData, true);
  assert.deepEqual(then.extensionCalls, []);
  assert.equal(then.visibleCells.embed.r1.label, "Ready");
});

test("an exact offer takes effect on an isolated bridge, not on the classic bridge", () => {
  const scenario = findCase("X01", "An exact projection offer");
  const { then } = scenario;
  const offer = namedStep(scenario, "exact");
  assert.equal(offer.action, "openProjection");
  assert.deepEqual(offer.input, EXACT_PROJECTION);
  assert.deepEqual(then.exactDescriptor.projection, offer.input);
  assert.equal(then.exact.isOriginalBridge, false);
  assert.equal(Object.hasOwn(then.classicDescriptor, "projection"), false);
  assert.deepEqual(then.exactSnapshot.row.cells, { amount: "2.5", units: "2" });
  assert.deepEqual(then.classicSnapshot.row.cells, { amount: 2.5, units: 2 });
  assert.equal(then.exactSnapshot.row.orderKey, then.classicSnapshot.row.orderKey);
  assert.equal(typeof then.exactSnapshot.row.orderKey, "number");
  assert.equal(typeof then.exactSnapshot.asOfSeq, "number");
  assert.deepEqual(then.classicDisplays, { r1: "2.5", missing: null });
  assert.deepEqual(then.exactDisplays, then.classicDisplays);
  assert.deepEqual(namedStep(scenario, "exactSnapshot").query.filter.conditions, [
    { columnId: "amount", op: ">=", value: "2.5" },
    { columnId: "units", op: "is", value: "2" },
    { columnId: "label", op: "empty" },
  ]);
  assert.deepEqual(then.classicFormulaError, { error: { code: "invalid_operator" }, rowsDelivered: false });
});

test("a formula-free table keeps the exact boundary string and withholds only incompatible classic payloads", () => {
  const scenario = findCase("X01", "An ordinary numeric outside the finite classic range");
  const { given, then } = scenario;
  const link = new URL(given.amountFrom, new URL("X01.json", VECTOR_DIR));
  const pointer = link.hash.slice(2).split("/");
  link.hash = "";
  assert.equal(link.href, new URL("X04.json", VECTOR_DIR).href);
  assert.deepEqual(pointer.slice(-2), ["precisionAt", "1"]);
  const value = pointer.reduce((node, key) => node[key], JSON.parse(readFileSync(link, "utf8")));
  assert.equal(typeof value, "string");
  assert.equal(Number.isFinite(Number(value)), false);
  assert.deepEqual(given.columns, [{ id: "amount", type: "numeric" }]);
  const write = namedStep(scenario, "write");
  assert.equal(write.bridgeFrom, "exact");
  assert.equal(write.input.ops[0].op, "create");
  assert.equal(write.input.ops[0].row.amount.valueFrom, "given.amountFrom");
  assert.equal(then.finiteSnapshot.amount, Number(given.rows[0].cells.amount));
  for (const result of [then.exactSnapshot, then.exactLive, then.exactReplay]) {
    assert.equal(result.amountMatches, "given.amountFrom");
    assert.equal(result.rowIdFrom, "write.result.rows[0].id");
  }
  for (const result of [then.classicSnapshot, then.classicStatus, then.classicLive, then.classicReplay]) {
    assert.deepEqual(result.error, { code: "protocol_mismatch" });
    assert.equal(result.dataDelivered, false);
  }
  assert.equal(then.classicLive.closed, true);
  const actions = scenario.when.steps.map(({ action }) => action);
  assert.deepEqual(
    actions.filter((action) =>
      ["holdBeforeDeliveryAuthorization", "batchRows", "revokeTableRead", "resumeDelivery"].includes(action)
    ),
    ["holdBeforeDeliveryAuthorization", "batchRows", "revokeTableRead", "resumeDelivery"]
  );
  const step = (action) => scenario.when.steps.find((entry) => entry.action === action);
  assert.equal(step("holdBeforeDeliveryAuthorization").subscription, "revokedLive");
  assert.equal(step("revokeTableRead").sessionId, namedStep(scenario, "revokedLive").sessionId);
  assert.equal(step("resumeDelivery").subscription, "revokedLive");
  assert.equal(step("resumeDelivery").seqFrom, "write.committedSeq");
  assert.deepEqual(then.revokedLive, {
    reset: { code: "permission_lost" },
    dataDelivered: false,
    events: [],
    closed: true,
    protocolMismatchReported: false,
  });
  assert.deepEqual(then.hiddenSnapshot.error, { code: "not_found" });
});

test("formula predicates use the public filter IDs and distinguish errors from ordinary emptiness", () => {
  const formula = findCase("X04", "Division errors trail values and null");
  const filter = (name) => namedStep(formula, name).query.filter.conditions[0];
  assert.deepEqual(filter("empty"), { columnId: "ratio", op: "empty" });
  assert.deepEqual(filter("errors"), { columnId: "ratio", op: "formula_error" });
  assert.equal(filter("ordinaryEquality").op, "is");
  assert.equal(filter("board").op, ">=");
  assert.notDeepEqual(formula.then.empty.rowIds, formula.then.errors.rowIds);
});

test("legacy reads and feed are closed and the computed write fails on column access, not scalar encoding", () => {
  const scenario = findCase("X01", "A server requiring a compatible client");
  const { given, then } = scenario;
  assert.equal(given.grants.editData, true);
  const write = namedStep(scenario, "legacyWrite").input.ops[0];
  assert.equal(write.expectedRevision, given.serverRows[0].revision);
  assert.deepEqual(then.serverRow.cells, given.serverRows[0].cells);
  assert.equal(typeof write.cells.computed, "number");
  assert.deepEqual(then.legacyWrite.error, { code: "validation", details: { reason: "computed_column_read_only" } });
  for (const request of ["legacySchema", "legacySnapshot", "legacyFeed", "existingLegacyFeed"]) {
    namedStep(scenario, request);
    assert.deepEqual(then[request].error, { code: "protocol_mismatch" });
  }
  assert.deepEqual(then.legacyFeed.events, []);
  assert.deepEqual(then.existingLegacyFeed.events, []);
  assert.equal(then.existingLegacyFeed.activeSubscriptions, 0);
  assert.equal(then.legacyFeed.ready, false);
  assert.deepEqual(then.committedEnvelopes, []);
});

test("hidden and missing errors are indistinguishable and private transport details do not surface", () => {
  const scenario = findCase("X01", "Access defaults to deny");
  const { then } = scenario;
  assert.deepEqual(then.hidden.error, { code: "not_found", message: "Table not found." });
  assert.deepEqual(then.missing.error, then.hidden.error);
  assert.deepEqual(then.visibleDenied.error, { ...DENIED, message: "Permission denied." });
  assert.deepEqual(then.unknownGrants, { visibleExtensionControls: [], extensionCalls: [] });
  assert.deepEqual(then.safeError.error, {
    code: "validation",
    message: "The request failed.",
    path: "ops.0.cells.label",
    retryAfter: 2,
    details: { reason: "invalid_value" },
  });
  const host = findCase("X01", "Catalog import is allowed before a table exists");
  assert.deepEqual(host.then.blockLinksBySession, { canImportOnly: [], documentOnly: [] });
  assert.deepEqual(host.then.createdTableIdsBySession, { canImportOnly: ["imported"], documentOnly: [] });
});

test("named views distinguish conflicting CAS inputs from stale revisions and preserve private delivery", () => {
  const scenario = findCase("X05", "Personal copy, rename and deletion");
  for (const action of ["saveView", "deleteView"]) {
    const mismatched = scenario.when.steps.find((step) => step.action === action && step.as.endsWith("Mismatch"));
    assert.ok(mismatched);
    assert.notEqual(mismatched.ctx.expectedRevision, mismatched.input.expectedRevision);
    assert.deepEqual(scenario.then[mismatched.as].error, {
      code: "validation",
      details: { reason: "revision_mismatch" },
    });
    const stale = scenario.when.steps.find((step) => step.action === action && step.as.endsWith("Stale"));
    assert.ok(stale);
    assert.equal(stale.input.expectedRevision, scenario.given.personalView.revision);
    assert.deepEqual(scenario.then[stale.as].error, { code: "conflict" });
  }
  assert.deepEqual(scenario.then.publicTableEnvelopes, []);
  assert.deepEqual(scenario.then.publicOperationReceipts, []);
  assert.equal(scenario.then.tableHeadSeq, scenario.given.tableHeadSeq);
  assert.equal(scenario.then.afterPersonalChoice.lastPersonalOrCommonId, scenario.given.personalView.id);
  for (const result of ["afterDelete", "afterRevoke"]) {
    assert.equal(scenario.then[result].lastPersonalOrCommonId, scenario.given.commonView.id);
  }
  const { then } = findCase("X05", "A reader can save a personal view");
  assert.deepEqual(then.saveCommon.error, DENIED);
  assert.deepEqual(then.initialReadOrderPerSession, ["watchRequested", "watchAcknowledged", "listViews"]);
  assert.deepEqual(then.privateRemoteInvalidationsBySession, { a1: [], a2: [{ tableId: "t" }], b1: [] });
  const reconnect = findCase("X05", "Personal reconnect rereads").then;
  assert.deepEqual(reconnect.a2ReconnectOrder, ["watchRequested", "watchAcknowledged", "onReconnect", "listViews"]);
  const common = findCase("X05", "Two editors saving").then;
  assert.equal(common.publicConfigurationInvalidations.length, 1);
  assert.deepEqual(common.publicConfigurationInvalidations[0], {
    kind: "invalidate",
    tableId: "t",
    prevSeq: 55,
    seq: 56,
    txId: "tx-56",
    originSessionId: "editor-1",
    operationId: "00000000-0000-4000-8000-000000000503",
    receipt: null,
    events: [],
  });
});

test("board pages are scoped to a snapshot and lane, and labels do not change lane identity", () => {
  const paged = findCase("X06", "A filtered lane has 12 cards");
  assert.equal(paged.given.query.filter.conditions[0].op, "is");
  assert.equal(paged.then.baseline.countsByLane.open, 12);
  assert.equal(paged.then.firstPage.rowIds.length, 10);
  assert.equal(paged.then.secondPage.rowIds.length, 2);
  assert.equal(paged.then.secondPage.nextCursor, null);
  const continuation = namedStep(paged, "secondPage");
  assert.equal(continuation.cursorFrom, "firstPage.nextCursor");
  assert.notEqual(namedStep(paged, "wrongLane").key, continuation.key);
  assert.notDeepEqual(namedStep(paged, "wrongQuery").query, paged.given.query);
  assert.equal(typeof namedStep(paged, "wrongFingerprint").queryFingerprint, "string");
  for (const attempt of ["wrongLane", "wrongQuery", "wrongFingerprint", "stalePage"]) {
    assert.equal(namedStep(paged, attempt).requestFrom, continuation.as);
    assert.deepEqual(paged.then[attempt], { error: { code: "cursor_expired" }, rowsDelivered: false });
  }
  const renamed = findCase("X06", "Renaming an enum option").then;
  assert.equal(renamed.afterRename.row.cells.lane, renamed.afterRename.lanes[0].key);
  assert.notEqual(renamed.afterRename.lanes[0].label, renamed.afterRename.lanes[0].key);
  assert.deepEqual(renamed.emptyPage, { rows: [], nextCursor: null });
  assert.deepEqual(renamed.nullPage, { rowIds: ["r2"], nextCursor: null });
  assert.deepEqual(renamed.multiEnum, { error: { code: "validation" }, lanesDelivered: false });
  assert.equal(renamed.afterEmptyLaneMove.row.orderKey, renamed.beforeRename.row.orderKey);
  assert.equal(renamed.afterEmptyLaneMove.row.cells.lane, "done");
  const revoked = findCase("X06", "Revoking board read access").then;
  assert.deepEqual(revoked.deniedMove.error, DENIED);
  assert.deepEqual(revoked.committedEnvelopes, []);
  assert.deepEqual(revoked.stalePage, { error: { code: "not_found" }, rowsDelivered: false });
  assert.deepEqual(revoked.visibleBoard, { lanes: [], cards: [] });
});
