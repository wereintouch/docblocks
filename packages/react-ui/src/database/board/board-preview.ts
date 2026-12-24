import type { BoardCardPlacement, BoardLaneKey, BoardSnapshot, RowWire } from "../bridge";
import type { useBoardLanes } from "./use-board-lanes";

interface CardPreview {
  snapshot: BoardSnapshot;
  row: RowWire;
  key: BoardLaneKey;
  placement: BoardCardPlacement;
}

/** A move changes presentation only. The next write always uses the confirmed pages. */
function boardPreview(result: ReturnType<typeof useBoardLanes>, groupId: string, preview?: CardPreview) {
  if (!preview || preview.snapshot !== result.snapshot) return result;
  const { row, key, placement, snapshot } = preview;
  const lanes = new Map(result.lanes);
  const source = snapshot.lanes.find((lane) => lanes.get(lane.key)?.rows.some((card) => card.id === row.id));
  if (!source) return result;
  const original = lanes.get(source.key)!;
  lanes.set(source.key, { ...original, rows: original.rows.filter((card) => card.id !== row.id) });
  const destination = lanes.get(key);
  if (destination) {
    const rows = [...destination.rows];
    const anchor = "anchorRowId" in placement ? rows.findIndex((card) => card.id === placement.anchorRowId) : -1;
    const at = anchor < 0 ? rows.length : anchor + Number(placement.mode === "after");
    rows.splice(at, 0, { ...row, cells: { ...row.cells, [groupId]: key } });
    lanes.set(key, { ...destination, rows });
  }
  const counts = snapshot.lanes.map((lane) => ({
    ...lane,
    count: lane.count + Number(key === lane.key) - Number(source.key === lane.key),
  }));
  return { ...result, lanes, snapshot: { ...snapshot, lanes: counts } };
}

export { boardPreview };
export type { CardPreview };
