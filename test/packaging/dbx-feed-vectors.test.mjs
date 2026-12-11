import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const VECTOR_DIR = new URL("../../packages/react-ui/conformance/dbx-v1/", import.meta.url);
const EXACT_PROFILE = { revision: "DBX/1", scalarProfile: "exact-v1" };
const PRIVATE_KEYS =
  /^(?:token|inverseToken|expiresAt|preimage|inversePreimage|privateQuery|query|queryFingerprint|filter|viewConfig)$/i;

function loadCases(file) {
  return JSON.parse(readFileSync(new URL(file, VECTOR_DIR), "utf8")).cases;
}

const [liveSurfaces, published, feed] = loadCases("X07.json");
const [history, recovery] = loadCases("X08.json");

function assertPublic(value, privateValues = []) {
  if (typeof value === "string") {
    for (const secret of privateValues) assert.ok(!value.includes(secret), "private value in public output");
  } else if (value !== null && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      assert.doesNotMatch(key, PRIVATE_KEYS, "private field in public output");
      assertPublic(key, privateValues);
      assertPublic(nested, privateValues);
    }
  }
}

function assertChain(frames, afterSeq, tableId) {
  const applied = new Set([afterSeq]);
  let head = afterSeq;
  for (const frame of frames) {
    const { seq, prevSeq } = frame;
    assert.equal(frame.tableId, tableId);
    assert.ok(Number.isSafeInteger(seq));
    if (applied.has(seq)) continue;
    assert.equal(prevSeq, head);
    assert.ok(seq > head);
    applied.add(seq);
    head = seq;
  }
  return [...applied].slice(1);
}

test("public frames keep the ordered table chain when a retained commit replays as an invalidate", () => {
  const { given, then: expected } = feed;
  const [commit, common, reference, unknownOrigin, unmatched] = expected.liveFrames;
  const expired = expected.expiredReplay.firstFrame;
  const tail = expected.expiredReplay.remainingFramesMatchLiveSeqs.map((seq) =>
    expected.liveFrames.find((frame) => frame.seq === seq)
  );
  const expiredReplay = [expired, ...tail];
  const seqs = [102, 105, 108, 110, 112];
  assert.deepEqual(assertChain(expected.liveFrames, given.asOfSeq, given.tableId), seqs);
  assert.deepEqual(assertChain(expiredReplay, given.asOfSeq, given.tableId), seqs);
  assert.deepEqual(expected.appliedSeqsAfterDuplicateReplay, seqs);
  assert.deepEqual(assertChain([...expected.liveFrames, ...expiredReplay], given.asOfSeq, given.tableId), seqs);
  assert.deepEqual(expired, { ...commit, kind: "invalidate", receipt: null, events: [] });
  assert.deepEqual(expected.retainedReplay, { framesMatch: "then.liveFrames" });
  assert.equal(commit.kind, "commit");
  assert.equal(commit.originSessionId, given.writer.sessionId);
  assert.notEqual(commit.originSessionId, given.writer.actorId);
  assert.notEqual(commit.originSessionId, given.sameActorOtherTab.sessionId);
  assert.equal(commit.operationId, commit.receipt.operationId);
  assert.equal(commit.txId, commit.receipt.txId);
  assert.equal(commit.seq, commit.receipt.committedSeq);
  assert.deepEqual(
    commit.events.map(({ type }) => type),
    ["row.updated", "row.moved"]
  );
  for (const event of commit.events) assert.deepEqual(Object.keys(event), ["type", "payload"]);
  for (const frame of [common, reference, unknownOrigin, unmatched]) {
    assert.equal(frame.kind, "invalidate");
    assert.deepEqual(frame.events, []);
  }
  assert.equal(common.originSessionId, given.writer.sessionId);
  assert.equal(common.receipt, null);
  assert.equal(reference.originSessionId, null);
  assert.equal(reference.operationId, null);
  assert.equal(reference.receipt, null);
  assert.equal(unknownOrigin.originSessionId, null);
  assert.equal(unknownOrigin.receipt.operationId, unknownOrigin.operationId);
  assert.equal(unmatched.originSessionId, given.writer.sessionId);
  assert.equal(unmatched.receipt, null);
  assertPublic(expected);
});

test("the exact profile keeps ordinary and computed scalars lossless without changing structural numbers", () => {
  const { given, when, then: expected } = feed;
  for (const scenario of [liveSurfaces, feed, history, recovery])
    assert.deepEqual(scenario.given.profile, EXACT_PROFILE);
  assert.equal(liveSurfaces.given.columnTypes.units, "integer");
  assert.equal(liveSurfaces.given.columnTypes.price, "numeric");
  const write = when.steps.find(({ action }) => action === "batchRows");
  const [updated, moved] = expected.liveFrames[0].events.map(({ payload }) => payload.row);
  assert.deepEqual(write.input.ops[0].cells, { units: "9007199254740993", price: "0.12345678901234567890123456789" });
  assert.deepEqual(updated.cells, {
    ...write.input.ops[0].cells,
    computedUnits: "9007199254740993",
    computedPrice: "0.12345678901234567890123456789",
  });
  assert.ok(BigInt(updated.cells.units) > BigInt(Number.MAX_SAFE_INTEGER));
  assert.deepEqual(moved.cells, given.rows[1].cells);
  assert.deepEqual([updated.orderKey, moved.orderKey], [10, 5]);
  assert.deepEqual(history.then.undo.rowCells, {
    amount: "9007199254740993.1234567890123456789",
    label: "Pencil",
    note: "Kept",
    computed: "9007199254740993.1234567890123456789",
  });
  assert.deepEqual(liveSurfaces.given.boardQuery.filter.conditions[0], { columnId: "total", op: ">=", value: "1" });
  assert.deepEqual(liveSurfaces.given.filterConditions, [
    { columnId: "lane", op: "is", value: "hold" },
    { columnId: "ratio", op: "empty" },
    { columnId: "ratio", op: "formula_error" },
  ]);
  assert.deepEqual(liveSurfaces.then.rowIdsByFilterOperator, { is: ["r1"], empty: ["r5"], formula_error: ["r6"] });
  assert.deepEqual(liveSurfaces.then.nullableLane, { key: null, count: 1, rowIds: ["r5"] });
  assert.deepEqual(liveSurfaces.then.afterEnumRename, {
    rowId: "r1",
    cellLane: "open",
    laneKey: "open",
    laneLabel: "In progress",
  });
});

test("status, idempotent retry and both readers' feeds expose only the retained public receipt", () => {
  const { given, then: expected } = recovery;
  const { publicEnvelope, status, otherReaderStatus, replay, absentReceiptStatus } = expected;
  assert.equal(publicEnvelope.kind, "commit");
  assert.deepEqual(assertChain([publicEnvelope], given.asOfSeq, given.tableId), [92]);
  assert.equal(publicEnvelope.originSessionId, "a1");
  assert.notEqual(publicEnvelope.originSessionId, given.sessions.a1.userId);
  assert.equal(given.sessions.a1.cookie, given.sessions.a2.cookie);
  assert.deepEqual(given.sessions.b1.grants, ["read"]);
  assert.equal(publicEnvelope.events.length, 1);
  assert.equal(publicEnvelope.events[0].type, "field.created");
  assert.deepEqual(status, { state: "committed", receiptMatches: "then.publicEnvelope.receipt" });
  assert.deepEqual(otherReaderStatus, { matches: "then.status" });
  assert.deepEqual(replay, { receiptMatches: "then.publicEnvelope.receipt", additionalEnvelopes: [] });
  assert.deepEqual(absentReceiptStatus, { state: "pending" });
  assert.deepEqual(publicEnvelope.receipt, {
    operationId: publicEnvelope.operationId,
    txId: publicEnvelope.txId,
    committedSeq: publicEnvelope.seq,
    result: { reversible: true },
    revisions: { computed: "computed-v1" },
  });
  assert.deepEqual(expected.publicEnvelopeCountsBySubscriber, { a1: 1, b1: 1 });
  assert.deepEqual(expected.publicEnvelopeMatchesBySubscriber, {
    a1: "then.publicEnvelope",
    b1: "then.publicEnvelope",
  });
  assert.deepEqual(expected.subscribedReplay, { framesMatch: ["then.publicEnvelope"] });
  assert.deepEqual(expected.publicOutputsForbid, {
    outputs: ["absentReceiptStatus", "status", "otherReaderStatus", "replay", "liveEnvelopes", "subscribedReplay"],
    anyDepth: ["token", "preimage", "privateQuery"],
  });
  const { originKey, ...publicProjections } = expected;
  const privateValues = [originKey.token, ...Object.values(given.privateMaterial)];
  assertPublic(publicProjections, privateValues);
  for (const [key, secret] of Object.entries(given.privateMaterial)) {
    assert.throws(() => assertPublic([{ receipt: { result: { [key]: true } } }]), /private field/);
    assert.throws(() => assertPublic([{ receipt: { result: { text: secret } } }], privateValues), /private value/);
  }
});

test("only the original authenticated session retrieves a key; safe public errors do not disclose ownership", () => {
  const { given, then: expected } = recovery;
  assert.equal(expected.originKey.token, given.privateMaterial.token);
  assert.equal(expected.originKey.expiresAt, "2030-01-01T00:10:00Z");
  assert.deepEqual(expected.originKeyRetry, { matches: "originKey" });
  const notFound = { code: "not_found", message: "Operation not found." };
  for (const outcome of [expected.sameUserOtherTab, expected.otherUser, expected.unknownOperation]) {
    assert.deepEqual(outcome.error, notFound);
  }
  assert.deepEqual(expected.expiredKey.error, {
    code: "conflict",
    message: "The inverse has expired.",
    details: { reason: "inverse_expired" },
  });
  assert.deepEqual(expected.visibleDenied.error, {
    code: "forbidden",
    message: "Permission denied.",
    details: { reason: "permission_denied" },
  });
});

test("reconnect requires the negotiated profile and a published embed keeps its independent table grant", () => {
  const { then: expected } = liveSurfaces;
  assert.deepEqual(expected.afterProfileMismatch, { code: "protocol_mismatch", replayedSeqs: [], activeTableFeeds: 0 });
  assert.deepEqual(expected.initialTableSubscriptionsByTransport, { "transport-a": 1, "transport-b": 1 });
  assert.equal(expected.additionalSockets, 0);
  assert.equal(expected.laneSubscriptions, 0);
  assert.equal(expected.afterGap.gapResets, 1);
  assert.deepEqual(expected.afterReconnect.block2Draft, liveSurfaces.given.block2Draft);
  assert.deepEqual(published.given.viewerTableGrant, ["read"]);
  assert.equal(published.then.afterRevoke.activeViewerTableFeeds, 0);
  assert.equal(published.then.afterRevoke.viewerReauthorized, false);
  assert.equal(published.then.liveDocumentSubscriptions, 0);
});

test("complete feed, receipt and status fixtures satisfy the existing bridge declarations", () => {
  const { then: expected } = recovery;
  const json = JSON.stringify;
  const source = `
    import type { TableEvent, MutationReceipt, OperationStatus } from "../../packages/react-ui/src/database/bridge/event-types";
    import type { InverseCredential, Reversible } from "../../packages/react-ui/src/database/bridge/extensions/history";
    import type { BridgeError } from "../../packages/react-ui/src/database/bridge/errors";
    ${json([...feed.then.liveFrames, feed.then.expiredReplay.firstFrame, expected.publicEnvelope])} satisfies TableEvent[];
    ${json([expected.unknownOperation.error, expected.expiredKey.error, expected.visibleDenied.error])} satisfies Pick<BridgeError, "code" | "message" | "details">[];
    ${json([{ state: expected.status.state, receipt: expected.publicEnvelope.receipt }, expected.absentReceiptStatus])} satisfies OperationStatus<Reversible>[];
    (${json(expected.publicEnvelope.receipt)}) satisfies MutationReceipt<Reversible>;
    (${json(expected.originKey)}) satisfies InverseCredential;
  `;
  const filename = fileURLToPath(new URL("dbx-feed-vectors.virtual.ts", import.meta.url));
  const options = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  const readSource = host.getSourceFile.bind(host);
  host.getSourceFile = (name, languageVersion, ...rest) =>
    name === filename ? ts.createSourceFile(name, source, languageVersion) : readSource(name, languageVersion, ...rest);
  const program = ts.createProgram([filename], options, host);
  assert.equal(ts.formatDiagnostics(ts.getPreEmitDiagnostics(program), host), "");
});
