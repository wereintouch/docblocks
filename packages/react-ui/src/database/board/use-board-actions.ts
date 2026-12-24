import { useTranslation } from "react-i18next";

import { useLayoutEffect, useRef, useState } from "react";

import { toBridgeError } from "../bridge";
import type { BoardCardPlacement, BoardExtension, BoardLaneKey, BoardQuery, BoardSnapshot, RowWire } from "../bridge";
import type { useDatabaseTableSession } from "../use-database-table";
import { type CardPreview, boardPreview } from "./board-preview";
import type { useBoardLanes } from "./use-board-lanes";
import { useRowDetails } from "./use-row-details";

interface ActionsProps {
  extension: BoardExtension;
  query: BoardQuery;
  tableId: string;
  result: ReturnType<typeof useBoardLanes>;
  session: ReturnType<typeof useDatabaseTableSession>;
  readOnly: boolean;
  enabled: boolean;
}

function useBoardActions({ extension, query, tableId, result, session, readOnly: locked, enabled }: ActionsProps) {
  const readOnly = locked || !enabled;
  const { snapshot, refresh } = result;
  const [preview, setPreview] = useState<CardPreview>();
  const { open, close, details, save } = useRowDetails(session.cards, readOnly, (id, committed) => {
    if (!snapshot || snapshot.asOfSeq < committed) return undefined;
    return [...result.lanes.values()].flatMap((lane) => lane.rows).find((row) => row.id === id);
  });
  useLayoutEffect(() => {
    setPreview(undefined);
  }, [snapshot]);
  const [target, setTarget] = useState<{
    snapshot: BoardSnapshot;
    row: RowWire;
    key: BoardLaneKey;
    placement?: BoardCardPlacement;
  }>();
  const active = useRef(false);
  const [hiddenAt, setHiddenAt] = useState<number>();
  const { t } = useTranslation("databaseBoard");
  const { run, busy } = session.reversible;
  const [notice, setNotice] = useState("");
  const [expected, setExpected] = useState<{ head: number; total: number; committed?: number }>();
  const current = useRef<BoardSnapshot | undefined>(undefined);
  const live = useRef(false);
  const latestRefresh = useRef(refresh);
  useLayoutEffect(() => {
    live.current = !readOnly;
    current.current = busy || readOnly ? undefined : snapshot;
    latestRefresh.current = refresh;
    return () => {
      live.current = false;
      current.current = undefined;
    };
  }, [snapshot, busy, readOnly, refresh]);
  const total = snapshot?.lanes.reduce((sum, lane) => sum + lane.count, 0) ?? 0;
  useLayoutEffect(() => {
    if (snapshot && expected && snapshot.asOfSeq > expected.head) {
      if (expected.committed !== undefined && snapshot.asOfSeq < expected.committed) return;
      if (total < expected.total && (expected.committed === undefined || snapshot.asOfSeq === expected.committed))
        setHiddenAt(snapshot.asOfSeq);
      setExpected(undefined);
    }
  }, [expected, snapshot, total]);
  const context = JSON.stringify([snapshot?.asOfSeq, snapshot?.queryFingerprint]);
  async function act(write: () => Promise<number | undefined>, delta: number) {
    if (!snapshot || current.current !== snapshot || active.current) return;
    active.current = true;
    setTarget(undefined);
    setNotice("");
    setHiddenAt(undefined);
    const valid = session.captureTail();
    try {
      const committed = await write();
      if (live.current && valid() && query.filter && committed !== snapshot.asOfSeq)
        setExpected({ head: snapshot.asOfSeq, total: total + delta, committed });
    } catch (error) {
      setPreview(undefined);
      if (!live.current || !valid()) return;
      const failure = toBridgeError(error);
      if (failure.code === "conflict" || failure.code === "not_found") {
        setNotice(t("stale"));
        latestRefresh.current();
      } else setNotice(failure.message || t("failed"));
    } finally {
      active.current = false;
    }
  }
  function move(row: RowWire, toLane: BoardLaneKey, placement: BoardCardPlacement) {
    if (!snapshot || current.current !== snapshot || !run || busy || readOnly) return;
    if (result.checking) {
      setTarget({ snapshot, row, key: toLane, placement });
      return;
    }
    const { asOfSeq, queryFingerprint } = snapshot;
    const input = {
      rowId: row.id,
      expectedRowRevision: row.revision,
      query,
      asOfSeq,
      queryFingerprint,
      toLane,
      placement,
    };
    void act(async () => {
      setPreview({ snapshot, row, key: toLane, placement });
      let committed: number | undefined;
      await run(
        "moveCard",
        (ctx) => extension.moveCard(tableId, input, ctx),
        undefined,
        (seq) => {
          committed = seq;
          if (live.current) {
            if (seq === snapshot.asOfSeq) setPreview(undefined);
            else session.confirmMove();
          }
        }
      );
      return committed;
    }, 0);
  }
  function add(key: BoardLaneKey) {
    if (readOnly || busy || result.checking) return;
    void act(async () => {
      await session.cards.addCard({ [query.groupColumnId]: key }, (row) => {
        if (live.current) open(row, true);
      });
      return undefined;
    }, 1);
  }
  function reveal(row: RowWire, key: BoardLaneKey) {
    if (snapshot && current.current === snapshot) setTarget({ snapshot, row, key });
  }
  // A move waits for catalog confirmation and, for an off-screen lane,
  // the last loaded anchor. Neither can cross a snapshot change.
  useLayoutEffect(() => {
    if (!target) return;
    const lane = result.lanes.get(target.key);
    if (target.snapshot !== snapshot || readOnly || busy || !run || lane?.error) {
      setTarget(undefined);
      return;
    }
    if (result.checking) return;
    const anchorRowId = lane?.rows.at(-1)?.id;
    const placement = target.placement ?? (anchorRowId ? { mode: "after" as const, anchorRowId } : undefined);
    if (!placement) return;
    setTarget(undefined);
    move(target.row, target.key, placement);
  });
  const filtered = hiddenAt !== undefined && snapshot?.asOfSeq === hiddenAt && !readOnly;
  return {
    context,
    open,
    close,
    details,
    save,
    display: boardPreview(result, query.groupColumnId, preview),
    move,
    add,
    reveal,
    notice: filtered ? t("filtered") : notice,
    undo: filtered && session.data.canUndo ? session.data.undo : undefined,
    // A pending operation disables the controls without changing card or lane height.
    showMove: !locked && !!run,
    showAdd: !locked,
    canMove: !readOnly && !!run && !busy && !preview && !result.refreshing,
    canAdd: !readOnly && !busy && !result.checking,
  };
}

export { useBoardActions };
