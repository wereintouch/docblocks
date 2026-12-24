import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const VECTOR_DIR = new URL("../../packages/react-ui/conformance/dbx-v1/", import.meta.url);
const CANONICAL_DECIMAL = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*[1-9])?$/;
const MIN_INTEGER = -(2n ** 63n);
const MAX_INTEGER = 2n ** 63n - 1n;

function readVector(id) {
  const { revision, scalarProfile, cases } = JSON.parse(readFileSync(new URL(`${id}.json`, VECTOR_DIR), "utf8"));
  assert.deepEqual({ revision, scalarProfile }, { revision: "DBX/1", scalarProfile: "exact-v1" });
  return cases;
}

function scenario(id, action) {
  const matches = readVector(id).filter(({ when }) => when.action === action);
  assert.equal(matches.length, 1, `${id}: expected one ${action} scenario`);
  return matches[0];
}

function scalarError(type, value) {
  if (
    typeof value !== "string" ||
    value !== value.trim() ||
    value === "-0" ||
    !CANONICAL_DECIMAL.test(value) ||
    (type === "integer" && value.includes("."))
  ) {
    return "invalid_scalar";
  }
  if (type === "integer") {
    const n = BigInt(value);
    return n < MIN_INTEGER || n > MAX_INTEGER ? "numeric_overflow" : null;
  }
  const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
  return whole.length + fraction.length > 1000 || fraction.length > 128 ? "numeric_overflow" : null;
}

function decimal(value) {
  assert.equal(scalarError("numeric", value), null);
  const [, fraction = ""] = value.split(".");
  return [BigInt(value.replace(".", "")), fraction.length];
}

function atScale([coefficient, scale], places) {
  return coefficient * 10n ** BigInt(places - scale);
}

function formatDecimal(coefficient, scale) {
  if (scale === 0) return String(coefficient);
  const negative = coefficient < 0n;
  const digits = String(negative ? -coefficient : coefficient).padStart(scale + 1, "0");
  const fraction = digits.slice(-scale).replace(/0+$/, "");
  return `${negative ? "-" : ""}${digits.slice(0, -scale)}${fraction ? `.${fraction}` : ""}`;
}

function roundedQuotient(numerator, denominator) {
  if (denominator < 0n) return roundedQuotient(-numerator, -denominator);
  if (numerator < 0n) return -roundedQuotient(-numerator, denominator);
  return (2n * numerator + denominator) / (2n * denominator);
}

function quotient(a, b) {
  const scale = Math.max(a[1], b[1]);
  return formatDecimal(roundedQuotient(atScale(a, scale) * 10n ** 18n, atScale(b, scale)), 18);
}

test("the exact scalar inputs cover adjacent unsafe integers and inclusive precision, scale, and signed bounds", () => {
  const { given, then } = scenario("X04", "probeExactScalarInputs");
  for (const [id, [type, value]] of Object.entries(given.inputs)) {
    assert.equal(then.rejected[id] ?? null, scalarError(type, value), id);
  }
  const accepted = Object.keys(given.inputs).filter((id) => !Object.hasOwn(then.rejected, id));
  assert.deepEqual(accepted, then.accepted);
  const n = 2n ** 53n;
  const integers = new Set(accepted.filter((id) => given.inputs[id][0] === "integer").map((id) => given.inputs[id][1]));
  for (const v of [n - 1n, n, n + 1n, -n - 1n, -n, -n + 1n, MIN_INTEGER, MAX_INTEGER]) {
    assert.ok(integers.has(String(v)), String(v));
  }
  assert.equal(BigInt(given.inputs.integerAbove[1]), MAX_INTEGER + 1n);
  assert.equal(BigInt(given.inputs.integerBelow[1]), MIN_INTEGER - 1n);
  assert.deepEqual(
    [given.inputs.precisionAt[1], given.inputs.precisionOver[1]].map((v) => v.replace(".", "").length),
    [1000, 1001]
  );
  assert.deepEqual(
    [given.inputs.scaleAt[1], given.inputs.scaleOver[1]].map((v) => v.split(".")[1].length),
    [128, 129]
  );
});

test("arithmetic expectations use exact coefficients, half-away division and round, and domain overflow", () => {
  const { when, then } = readVector("X04").find(({ when }) => Object.hasOwn(when.calls ?? {}, "decimalSum"));
  assert.deepEqual(Object.keys(then.cellErrors), ["precisionOverflow", "scaleOverflow"]);
  for (const [id, [fn, [, a], right]] of Object.entries(when.calls)) {
    if (!["add", "sub", "mul", "div", "round"].includes(fn) || a === null) continue;
    const lhs = decimal(a);
    const rhs = decimal(right[1]);
    const scale = Math.max(lhs[1], rhs[1]);
    let computed;
    if (fn === "div") computed = quotient(lhs, rhs);
    else if (fn === "mul") computed = formatDecimal(lhs[0] * rhs[0], lhs[1] + rhs[1]);
    else if (fn === "round") {
      const places = 2;
      assert.equal(BigInt(right[1]), BigInt(places));
      const workingScale = Math.max(scale, places);
      computed = formatDecimal(
        roundedQuotient(atScale(lhs, workingScale), 10n ** BigInt(workingScale - places)),
        places
      );
    } else {
      computed = formatDecimal(atScale(lhs, scale) + (fn === "sub" ? -1n : 1n) * atScale(rhs, scale), scale);
    }
    const error = scalarError("numeric", computed);
    assert.equal(then.results[id], error ? null : computed, id);
    assert.equal(then.cellErrors[id]?.code ?? null, error, id);
  }
});

test("exact grid keyset pages and board filters distinguish neighboring values, ties, null, and errors", () => {
  const { given, when, then } = readVector("X04")[0];
  const rows = new Map(
    given.rows.map(({ id, orderKey, cells: { a, b } }) => {
      const empty = b === null;
      const errored = b === "0";
      const ratio = empty || errored ? null : quotient(decimal(a), decimal(b));
      assert.deepEqual(then.previewAndGridResultsByRowId[id], {
        cells: { ratio },
        cellErrors: errored ? { ratio: { code: "division_by_zero" } } : {},
      });
      return [id, { orderKey, ratio, rank: errored ? 2 : empty ? 1 : 0 }];
    })
  );
  const compare = (a, b) => {
    const lhs = decimal(a);
    const rhs = decimal(b);
    const scale = Math.max(lhs[1], rhs[1]);
    const delta = atScale(lhs, scale) - atScale(rhs, scale);
    return delta < 0n ? -1 : delta > 0n ? 1 : 0;
  };
  for (const [direction, sign] of [
    ["asc", 1],
    ["desc", -1],
  ]) {
    const { query } = when.steps.find(({ as }) => as === direction);
    const sorted = [...rows].sort(
      ([, a], [, b]) =>
        a.rank - b.rank || (a.rank === 0 ? sign * compare(a.ratio, b.ratio) : 0) || a.orderKey - b.orderKey
    );
    const { pageRowIds, pageAsOfSeqs, lastNextCursor } = then[direction];
    assert.deepEqual(
      pageRowIds.flat(),
      sorted.map(([id]) => id)
    );
    assert.ok(pageRowIds.slice(0, -1).every((page) => page.length === query.limit));
    assert.ok(pageRowIds.at(-1).length > 0 && pageRowIds.at(-1).length <= query.limit);
    assert.deepEqual(
      pageAsOfSeqs,
      pageRowIds.map(() => given.asOfSeq)
    );
    assert.equal(lastNextCursor, null);
  }
  const condition = (name) => when.steps.find(({ as }) => as === name).query.filter.conditions[0];
  assert.equal(condition("empty").op, "empty");
  assert.equal(condition("errors").op, "formula_error");
  assert.deepEqual(
    then.empty.rowIds,
    [...rows].filter(([, row]) => row.rank === 1).map(([id]) => id)
  );
  assert.deepEqual(
    then.errors.rowIds,
    [...rows].filter(([, row]) => row.rank === 2).map(([id]) => id)
  );
  const { op, value } = condition("board");
  assert.equal(op, ">=");
  const laneIds = then.desc.pageRowIds.flat().filter((id) => {
    const { ratio } = rows.get(id);
    return ratio !== null && compare(ratio, value) >= 0;
  });
  assert.deepEqual(then.readLane.rowIds, laneIds);
  assert.deepEqual(
    then.readLane.ratioValues,
    laneIds.map((id) => rows.get(id).ratio)
  );
  assert.equal(then.board.lanes[0].count, laneIds.length);
  assert.equal(condition("boardErrors").op, "formula_error");
  assert.deepEqual(then.errorLane.rowIds, then.errors.rowIds);
  assert.ok(then.errorLane.ratioValues.every((value) => value === null));
  for (const id of then.errorLane.rowIds) {
    assert.deepEqual(then.errorLane.cellErrorsByRowId[id], then.previewAndGridResultsByRowId[id].cellErrors);
  }
  assert.equal(condition("ordinaryErrors").op, "formula_error");
  assert.equal(then.ordinaryErrors.error.code, "invalid_operator");
  const equality = condition("ordinaryEquality");
  assert.equal(equality.op, "is");
  assert.deepEqual(
    then.ordinaryEquality.rowIds,
    given.rows.filter(({ cells }) => compare(cells[equality.columnId], equality.value) === 0).map(({ id }) => id)
  );
});

test("conversion samples, writes and reversal preserve canonical integers and original text respectively", () => {
  const [conversion, conflict, stale, restore, rejected] = readVector("X03");
  const { samples, dependencies } = conversion.then.validPreview;
  assert.deepEqual(dependencies, [
    { kind: "filter", scope: "common" },
    { kind: "filter", scope: "personal" },
  ]);
  for (const { rowId, before, after } of samples) {
    assert.equal(after, String(BigInt(before)));
    assert.equal(scalarError("integer", after), null);
    assert.equal(conversion.then.convert.codeCellsByRow[rowId], after);
    assert.equal(conversion.then.undo.codeCellsByRow[rowId], before);
  }
  assert.deepEqual(conversion.then.convert.receipt.result, { reversible: true });
  const [{ cells }] = conflict.when.steps[0].input.ops;
  assert.equal(scalarError("integer", cells.code), null);
  assert.equal(conflict.then.codeCellsByRow.r2, cells.code);
  assert.equal(stale.then.preview.columnRevision, stale.then.apply.columnRevision);
  assert.ok(stale.then.apply.asOfSeq > stale.then.preview.asOfSeq);
  assert.deepEqual(stale.then.apply.committedEnvelopes, []);
  const restored = restore.then.restore.receipt.result.rows[0];
  assert.equal(restored.cells.code, restore.given.rows.find(({ id }) => id === restored.id).cells.code);
  assert.equal(scalarError("numeric", restored.cells.code), null);
  assert.deepEqual(restore.then.restore.liveEvent, { type: "row.restored", payload: { row: restored } });
  assert.deepEqual(restore.then.restore.replayedEvent, restore.then.restore.liveEvent);
  const issues = rejected.given.rows.flatMap(({ id, cells: { code } }) => {
    assert.equal(scalarError("numeric", code), null);
    const error = scalarError("integer", code);
    return error ? [{ rowId: id, reason: error === "invalid_scalar" ? "invalid_integer" : error }] : [];
  });
  assert.deepEqual(rejected.then.preview.issues, issues);
  assert.equal(rejected.then.preview.invalidCount, issues.length);
  assert.deepEqual(rejected.then.apply.committedEnvelopes, []);
});

function limitExpression({ wrapConcat = 0, wrapIsEmpty = 0, concatLeaves = 1, perLiteral }) {
  const literal = {
    kind: "literal",
    type: "text",
    value: perLiteral.text.repeat(perLiteral.count) + (perLiteral.suffix ?? ""),
  };
  const call = (fn, ...args) => ({ kind: "call", fn, args });
  const tree = (leaves) => {
    if (leaves === 1) return literal;
    const left = Math.floor(leaves / 2);
    return call("concat", tree(left), tree(leaves - left));
  };
  let expr = tree(concatLeaves);
  for (let n = 0; n < wrapConcat; n++) expr = call("concat", expr, { ...literal, value: "" });
  for (let n = 0; n < wrapIsEmpty; n++) expr = call("is_empty", expr);
  return expr;
}

function astSize(expr) {
  if (expr.kind === "literal") return [1, 1, Buffer.byteLength(expr.value, "utf8")];
  const sizes = expr.args.map(astSize);
  return [
    1 + Math.max(...sizes.map(([depth]) => depth)),
    1 + sizes.reduce((n, [, count]) => n + count, 0),
    Math.max(...sizes.map(([, , bytes]) => bytes)),
  ];
}

test("formula AST limits are inclusive and apply to root depth, nodes, and each decoded UTF-8 literal", () => {
  const { when, then } = scenario("X04", "previewAndSaveFormulaBoundaries");
  const { maxDepth, maxNodes, maxLiteralBytes } = then.registry.limits;
  assert.deepEqual([maxDepth, maxNodes, maxLiteralBytes], [32, 256, 4096]);
  for (const [id, limits, index, error] of [
    ["depth", maxDepth, 0, "limit_exceeded"],
    ["nodes", maxNodes, 1, "limit_exceeded"],
    ["literal", maxLiteralBytes, 2, "payload_too_large"],
  ]) {
    for (const [suffix, excess] of [
      ["At", 0],
      ["Over", 1],
    ]) {
      const key = id + suffix;
      const size = astSize(limitExpression(when.expressions[key]));
      assert.equal(size[index], limits + excess, key);
      assert.ok(
        size.every((count, i) => i === index || count <= [maxDepth, maxNodes, maxLiteralBytes][i]),
        key
      );
      assert.equal(then.rejected[key], excess ? error : undefined);
      assert.equal(then.accepted.includes(key), excess === 0);
    }
  }
  assert.equal(astSize(limitExpression(when.expressions.twoLiteralsAt))[2], maxLiteralBytes);
  assert.equal(when.expressions.twoLiteralsAt.concatLeaves, 2);
  assert.ok(then.accepted.includes("twoLiteralsAt"));
});
