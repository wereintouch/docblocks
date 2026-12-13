import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { BoardExtension, BoardLaneKey, BoardQuery, BoardSnapshot, RowWire } from "../bridge";
import { BridgeError, toBridgeError } from "../bridge";

interface LaneState {
  rows: RowWire[];
  loading: boolean;
  more: boolean;
  error?: string;
}

interface BoardState {
  confirmedCatalog?: object;
  snapshot?: BoardSnapshot;
  lanes: ReadonlyMap<BoardLaneKey, LaneState>;
  error?: string;
}

interface LaneSession {
  active: boolean;
  staging?: boolean;
  generation?: object;
  confirmedCatalog?: object;
  snapshot?: BoardSnapshot;
  lanes: Map<BoardLaneKey, LaneState>;
  cursors: Map<BoardLaneKey, string | null>;
  requests: Map<BoardLaneKey, object>;
  revoked: boolean;
}

const EMPTY: BoardState = { lanes: new Map() };

function sameBoard(previous: BoardSnapshot | undefined, next: BoardSnapshot) {
  if (!previous || previous.asOfSeq !== next.asOfSeq || previous.queryFingerprint !== next.queryFingerprint)
    return false;
  return (
    previous.lanes.length === next.lanes.length &&
    previous.lanes.every((lane, index) => {
      const other = next.lanes[index]!;
      return (
        lane.key === other.key && lane.count === other.count && lane.label === other.label && lane.color === other.color
      );
    })
  );
}

function useBoardLanes({
  extension,
  tableId,
  query,
  version,
  catalogVersion,
  previousDepths,
  visible,
  onRevoke,
  enabled = true,
}: {
  enabled?: boolean;
  extension: BoardExtension;
  tableId: string;
  query: BoardQuery;
  version: number | string;
  catalogVersion?: string;
  previousDepths?: Map<BoardLaneKey, number>;
  visible: readonly BoardLaneKey[];
  onRevoke: () => void;
}) {
  // Equal contents after an intervening change still require a new confirmation.
  const catalog = useMemo(() => ({ catalogVersion }), [catalogVersion]);
  const queryKey = JSON.stringify(query);
  const visibleKey = JSON.stringify(visible);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ session: LaneSession; value: BoardState; generation?: object }>();
  const depths = useRef(previousDepths ?? new Map<BoardLaneKey, number>());
  const revoked = useRef(false);
  const expirations = useRef(new Set<BoardLaneKey>());
  const lastIdentity = useRef({ extension, tableId, queryKey });
  if (
    lastIdentity.current.extension !== extension ||
    lastIdentity.current.tableId !== tableId ||
    lastIdentity.current.queryKey !== queryKey
  ) {
    depths.current = new Map();
    revoked.current = false;
    expirations.current.clear();
    lastIdentity.current = { extension, tableId, queryKey };
  }
  const session = useMemo<LaneSession>(
    () => ({ active: true, lanes: new Map(), cursors: new Map(), requests: new Map(), revoked: false }),
    [extension, tableId]
  );
  const generation = useMemo(() => ({ session, queryKey, version, revision }), [session, queryKey, version, revision]);
  const current = useRef(generation);
  current.current = generation;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const revokeRef = useRef(onRevoke);
  revokeRef.current = onRevoke;
  const isCurrent = useCallback(
    () => current.current === generation && session.active && !session.revoked,
    [session, generation]
  );
  const publish = useCallback(
    (error?: string) => {
      if (isCurrent() && !session.staging)
        setState({
          session,
          generation: session.generation,
          value: {
            snapshot: session.snapshot,
            confirmedCatalog: session.confirmedCatalog,
            lanes: new Map(session.lanes),
            error,
          },
        });
    },
    [isCurrent, session]
  );
  const refresh = useCallback(() => {
    if (isCurrent()) {
      session.requests.clear();
      session.snapshot = undefined;
      setRevision((value) => value + 1);
    }
  }, [isCurrent, session]);
  const fail = useCallback(
    (failure: unknown, key?: BoardLaneKey) => {
      if (!isCurrent()) return;
      const error = toBridgeError(failure);
      if (error.code === "forbidden" || error.code === "not_found") {
        session.revoked = true;
        revoked.current = true;
        session.lanes.clear();
        session.snapshot = undefined;
        depths.current.clear();
        setState({ session, value: EMPTY });
        revokeRef.current();
      } else if (error.code === "cursor_expired" && key !== undefined && !expirations.current.has(key)) {
        expirations.current.add(key);
        refresh();
      } else if (key !== undefined) {
        const lane = session.lanes.get(key);
        if (lane) session.lanes.set(key, { ...lane, loading: false, error: error.message });
        publish();
      } else {
        publish(error.message);
      }
    },
    [isCurrent, publish, refresh, session]
  );

  const read = useCallback(
    async (key: BoardLaneKey, target: number) => {
      const snapshot = session.snapshot;
      if (!snapshot || !isCurrent() || !visibleRef.current.includes(key) || session.requests.has(key)) return;
      const token = {};
      session.requests.set(key, token);
      // A sibling can publish the shared map between pages. Keep the rows and
      // cursor private until this lane reaches its saved depth or runs out.
      let cursor = session.cursors.get(key) ?? null;
      let lane = session.lanes.get(key) ?? { rows: [], loading: false, more: true };
      session.lanes.set(key, { ...lane, loading: true, error: undefined });
      publish();
      try {
        do {
          const result = await extension.readLane(tableId, {
            query: JSON.parse(queryKey) as BoardQuery,
            key,
            asOfSeq: snapshot.asOfSeq,
            queryFingerprint: snapshot.queryFingerprint,
            cursor,
          });
          if (!isCurrent() || session.requests.get(key) !== token || !visibleRef.current.includes(key)) return;
          if (result.asOfSeq !== snapshot.asOfSeq || result.queryFingerprint !== snapshot.queryFingerprint)
            throw new BridgeError("validation", "Board page does not match the snapshot.");
          if (result.nextCursor !== null && (!result.rows.length || result.nextCursor === cursor))
            throw new BridgeError("validation", "Board cursor did not advance.");
          lane = { rows: [...lane.rows, ...result.rows], loading: false, more: result.nextCursor !== null };
          cursor = result.nextCursor;
        } while (lane.more && lane.rows.length < target);
        session.cursors.set(key, cursor);
        session.lanes.set(key, lane);
        depths.current.set(key, lane.rows.length);
        expirations.current.delete(key);
        publish();
      } catch (error) {
        if (session.requests.get(key) === token && visibleRef.current.includes(key)) fail(error, key);
      } finally {
        if (session.requests.get(key) === token) session.requests.delete(key);
      }
    },
    [extension, fail, isCurrent, publish, queryKey, session, tableId]
  );

  useEffect(() => {
    session.active = true;
    return () => {
      session.active = false;
      session.requests.clear();
    };
  }, [session]);

  useEffect(() => {
    if (
      !enabled ||
      (session.generation === generation &&
        session.confirmedCatalog === catalog &&
        !session.staging &&
        session.snapshot)
    )
      return;
    let live = true;
    function clearPages() {
      session.requests.clear();
      session.lanes.clear();
      session.cursors.clear();
      session.snapshot = undefined;
    }
    async function start() {
      if (revoked.current) return;
      try {
        const snapshot = await extension.snapshotBoard(tableId, JSON.parse(queryKey) as BoardQuery);
        if (!live || !isCurrent()) return;
        // Catalog delivery can confirm the board already on screen. Keep the
        // same snapshot, lane requests and card instances in that case.
        session.confirmedCatalog = catalog;
        const reuse = !session.staging && !session.requests.size && sameBoard(session.snapshot, snapshot);
        session.generation = generation;
        if (reuse) {
          publish();
          return;
        }
        clearPages();
        session.snapshot = snapshot;
        // Publish the replacement as one head, never a partially refilled board.
        session.staging = true;
        const keys = visibleRef.current.filter((key) => snapshot.lanes.some((lane) => lane.key === key));
        await Promise.all(keys.map((key) => read(key, depths.current.get(key) ?? 0)));
        if (!live || !isCurrent()) return;
        session.staging = false;
        publish();
      } catch (error) {
        if (!live || !isCurrent()) return;
        session.staging = false;
        fail(error);
      }
    }
    void start();
    return () => {
      live = false;
    };
  }, [enabled, generation, catalog, extension, fail, isCurrent, publish, queryKey, read, session, tableId]);

  useEffect(() => {
    if (!isCurrent() || !session.snapshot || session.generation !== generation) return;
    for (const [key, lane] of session.lanes) {
      if (lane.loading && (!visibleRef.current.includes(key) || !session.requests.has(key))) {
        session.requests.delete(key);
        if (!lane.rows.length) session.lanes.delete(key);
        else session.lanes.set(key, { ...lane, loading: false });
      }
    }
    if (!enabled) return;
    publish();
    for (const key of visibleRef.current) {
      if (session.snapshot.lanes.some((lane) => lane.key === key) && !session.lanes.has(key))
        void read(key, depths.current.get(key) ?? 0);
    }
  }, [enabled, generation, visibleKey, isCurrent, publish, read, session]);

  const loadMore = useCallback(
    (key: BoardLaneKey) => {
      const lane = session.lanes.get(key);
      if (
        isCurrent() &&
        session.generation === generation &&
        !session.staging &&
        lane?.more &&
        !lane.loading &&
        visibleRef.current.includes(key)
      )
        void read(key, Math.max(lane.rows.length + 1, depths.current.get(key) ?? 0));
    },
    [isCurrent, read, session, generation]
  );
  const value = state?.session === session ? state.value : EMPTY;
  const refreshing = state?.generation !== generation || session.staging === true;
  return { ...value, refreshing, checking: refreshing || value.confirmedCatalog !== catalog, loadMore, refresh };
}

export { useBoardLanes };
