import type { BoardExtension, BoardQuery, BoardSnapshot, Column, DatabaseTableGrants } from "docblocks-react-ui";
import { BridgeError } from "docblocks-react-ui";

import { MAX_REQUEST_BYTES } from "../constants";
import type { MemoryBridgeCore } from "../core";
import { queryFingerprintOf, signCursor, verifyCursor } from "../cursor";
import type { MemoryRow } from "../models";
import { projectRow, projectionSchema } from "../projection";
import { orderedQueryRows, semanticsOf, validateQuery } from "../query";
import { liveRows, rowWireOf } from "../rows";
import { jsonSizeOf } from "../utils";

const PAGE_SIZE = 10;

function invalidBoard(): never {
  throw new BridgeError("validation", "The board grouping or enum catalog is invalid.");
}

function boardState(
  core: MemoryBridgeCore,
  tableId: string,
  query: BoardQuery
): { snapshot: BoardSnapshot; rows: MemoryRow[]; column: Column } {
  const table = core.tableOf(tableId);
  if (jsonSizeOf(query ?? null) > MAX_REQUEST_BYTES)
    throw new BridgeError("payload_too_large", "The query is too large.");
  if (typeof query !== "object" || query === null || typeof query.groupColumnId !== "string") invalidBoard();
  validateQuery(table, { filter: query.filter, sort: query.sort }, true);
  const column = table.columns.find((item) => item.id === query.groupColumnId);
  if (
    !column ||
    column.reference?.kind !== "enum" ||
    column.reference.many !== false ||
    column.formula ||
    column.system
  )
    invalidBoard();
  const reference = column.reference;
  const catalog = core.tables.get(reference.tableId);
  if (!catalog) invalidBoard();
  const display =
    reference.displayColumnId !== undefined
      ? catalog.columns.find((item) => item.id === reference.displayColumnId)
      : catalog.columns.find((item) => item.type === "text");
  const color =
    reference.colorColumnId !== undefined
      ? catalog.columns.find((item) => item.id === reference.colorColumnId)
      : undefined;
  if (
    !display ||
    display.type !== "text" ||
    (reference.colorColumnId !== undefined && (!color || color.type !== "text"))
  )
    invalidBoard();
  const options = liveRows(catalog);
  const ids = new Set<string>();
  const lanes = options.map((option) => {
    const label = option.cells[display.id];
    const shade = color ? option.cells[color.id] : undefined;
    if (
      !option.id ||
      ids.has(option.id) ||
      typeof label !== "string" ||
      !label.trim() ||
      (shade != null && typeof shade !== "string")
    )
      invalidBoard();
    ids.add(option.id);
    return {
      key: option.id as string | null,
      label,
      ...(typeof shade === "string" && shade ? { color: shade } : {}),
      count: 0,
    };
  });
  if (column.nullable) lanes.push({ key: null, label: "No value", count: 0 });
  const rows = orderedQueryRows(table, query.filter, query.sort, true);
  for (const row of rows) {
    const value = row.cells[column.id] ?? null;
    const lane = lanes.find((entry) => entry.key === value);
    if (!lane) invalidBoard();
    lane.count++;
  }
  const queryFingerprint = queryFingerprintOf(core.cursorKey, {
    kind: "board",
    tableId,
    head: table.headSeq,
    schemaRevision: table.schemaRevision,
    query: { groupColumnId: query.groupColumnId, filter: query.filter ?? null, sort: query.sort ?? null },
    catalog: {
      id: catalog.id,
      head: catalog.headSeq,
      schemaRevision: catalog.schemaRevision,
      reference,
      options: lanes.map(({ key, label, color }) => ({ key, label, color })),
    },
  });
  return { snapshot: { asOfSeq: table.headSeq, queryFingerprint, lanes }, rows, column };
}

function buildBoardReads(
  core: MemoryBridgeCore,
  grants: DatabaseTableGrants
): Pick<BoardExtension, "snapshotBoard" | "readLane"> {
  function checkRead(): void {
    if (!grants.read) throw new BridgeError("not_found", "Table not found.");
  }
  function expired(): never {
    throw new BridgeError("cursor_expired", "The board cursor is stale or invalid.");
  }
  return {
    async snapshotBoard(tableId, query) {
      checkRead();
      return boardState(core, tableId, query).snapshot;
    },
    async readLane(tableId, input) {
      checkRead();
      const state = boardState(core, tableId, input.query);
      if (
        state.snapshot.asOfSeq !== input.asOfSeq ||
        state.snapshot.queryFingerprint !== input.queryFingerprint ||
        !state.snapshot.lanes.some((lane) => lane.key === input.key)
      )
        expired();
      const laneFingerprint = queryFingerprintOf(core.cursorKey, {
        kind: "board-lane",
        fingerprint: input.queryFingerprint,
        tableId,
        key: input.key,
      });
      const rows = state.rows.filter((row) => (row.cells[state.column.id] ?? null) === input.key);
      let start = 0;
      if (input.cursor !== null) {
        const cursor = verifyCursor(core.cursorKey, input.cursor);
        if (
          !cursor ||
          cursor.tableId !== tableId ||
          cursor.R !== input.asOfSeq ||
          cursor.fp !== laneFingerprint ||
          cursor.limit !== PAGE_SIZE ||
          cursor.afterRowId === null ||
          cursor.afterOrderKey === null
        )
          expired();
        const index = rows.findIndex((row) => row.id === cursor.afterRowId && row.orderKey === cursor.afterOrderKey);
        if (index < 0) expired();
        start = index + 1;
      }
      const page = rows.slice(start, start + PAGE_SIZE);
      const last = page[page.length - 1];
      const nextCursor =
        last && start + page.length < rows.length
          ? signCursor(core.cursorKey, {
              tableId,
              R: input.asOfSeq,
              fp: laneFingerprint,
              filter: null,
              sort: null,
              limit: PAGE_SIZE,
              afterOrderKey: last.orderKey,
              afterRowId: last.id,
            })
          : null;
      const table = core.tableOf(tableId);
      return {
        rows: page.map((row) => projectRow(projectionSchema(table), rowWireOf(table, row), true)),
        nextCursor,
        asOfSeq: input.asOfSeq,
        schemaRevision: table.schemaRevision,
        queryFingerprint: input.queryFingerprint,
        semantics: semanticsOf(table, true),
      };
    },
  };
}

export { boardState, buildBoardReads };
