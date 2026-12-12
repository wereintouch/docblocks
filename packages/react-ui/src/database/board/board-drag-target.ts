import type { BoardCardPlacement, BoardLane, BoardLaneKey } from "../bridge";

const BOARD = '[data-slot="docblocks/board-lanes"]';
const LANE = '[data-slot="docblocks/board-lane"][data-lane-key]';
const CARD = '[data-slot="docblocks/board-card"][data-row-id]';

type BoardTarget = { key: BoardLaneKey; placement: BoardCardPlacement };

function boardLaneElement(card: HTMLElement, key: BoardLaneKey): HTMLElement | undefined {
  const board = card.closest(BOARD);
  return Array.from(board?.querySelectorAll<HTMLElement>(LANE) ?? []).find(
    (lane) => lane.closest(BOARD) === board && lane.dataset.laneKey === JSON.stringify(key)
  );
}

function boardLaneCards(lane: HTMLElement, excluding: string): HTMLElement[] {
  return Array.from(lane.querySelectorAll<HTMLElement>(CARD)).filter(
    (card) => card.closest(LANE) === lane && card.dataset.rowId !== excluding
  );
}

function boardLaneEnd(card: HTMLElement, lane: BoardLane, rowId: string): BoardCardPlacement | undefined {
  const element = boardLaneElement(card, lane.key);
  if (!element) return undefined;
  const cards = boardLaneCards(element, rowId);
  const last = cards.at(-1)?.dataset.rowId;
  if (last) return { mode: "after", anchorRowId: last };
  return lane.count === 0 ? { mode: "emptyLane" } : undefined;
}

function boardDropTarget(
  card: HTMLElement,
  lanes: readonly BoardLane[],
  source: BoardLaneKey,
  rowId: string,
  sorted: boolean,
  x: number,
  y: number
): BoardTarget | undefined {
  for (const lane of lanes) {
    const element = boardLaneElement(card, lane.key);
    if (!element) continue;
    const bounds = element.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) continue;
    if (sorted) return lane.key === source ? undefined : { key: lane.key, placement: { mode: "keepOrder" } };
    const cards = boardLaneCards(element, rowId);
    for (const target of cards) {
      const rect = target.getBoundingClientRect();
      if (y < (rect.top + rect.bottom) / 2) {
        return { key: lane.key, placement: { mode: "before", anchorRowId: target.dataset.rowId! } };
      }
    }
    const placement = boardLaneEnd(card, lane, rowId);
    return placement ? { key: lane.key, placement } : undefined;
  }
  return undefined;
}

export { boardDropTarget, boardLaneCards, boardLaneElement, boardLaneEnd };
