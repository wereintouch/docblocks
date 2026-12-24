import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

type LaneAnchor = { top: number; offset: number; ids: string[]; index: number };
type Saved = { left: number; lanes: Map<string, LaneAnchor>; focus?: string };
interface BoardAnchorMemory {
  saved?: Saved;
  depths: Map<string | null, number>;
}

const laneSelector = '[data-slot="docblocks/board-lane"]';
const scrollSelector = '[data-slot="docblocks/board-scroll"]';
const cardSelector = '[data-slot="docblocks/board-card"]';

function cards(element: Element) {
  return Array.from(element.querySelectorAll<HTMLElement>(cardSelector));
}

function remember(state: Saved, lane: HTMLElement) {
  const key = lane.dataset.laneKey;
  const scroll = lane.querySelector<HTMLElement>(scrollSelector);
  if (!scroll || key === undefined) return;
  const all = cards(scroll);
  if (!all.length) return;
  const top = scroll.getBoundingClientRect().top;
  const index = Math.max(
    0,
    all.findIndex((card) => card.getBoundingClientRect().bottom > top)
  );
  state.lanes.set(key, {
    top: scroll.scrollTop,
    offset: all[index]!.getBoundingClientRect().top - top,
    index,
    ids: all.map((card) => card.dataset.rowId ?? ""),
  });
}

function restore(scroll: HTMLElement, current: HTMLElement[], anchor: LaneAnchor) {
  const ordered = [...anchor.ids.slice(anchor.index), ...anchor.ids.slice(0, anchor.index).reverse()];
  const nodes = new Map(current.map((card) => [card.dataset.rowId, card]));
  const found = nodes.get(ordered.find((id) => nodes.has(id)));
  const target = found
    ? scroll.scrollTop + found.getBoundingClientRect().top - scroll.getBoundingClientRect().top - anchor.offset
    : anchor.top;
  scroll.scrollTop = Math.max(0, Math.min(target, scroll.scrollHeight - scroll.clientHeight));
}

/** Capture while the old cards are mounted. Layout-effect cleanup after a
 * refresh can already see an empty scroller, including a reset scrollLeft. */
function useBoardAnchor(ref: RefObject<HTMLDivElement | null>, ready: boolean, memory?: BoardAnchorMemory) {
  const saved = useRef<Saved>(memory?.saved ?? { left: 0, lanes: new Map() });
  const pending = useRef<Saved | null>(null);
  const restoringLeft = useRef(false);
  useLayoutEffect(() => {
    const board = ref.current;
    if (!board) return;
    if (memory) memory.saved = saved.current;
    const onFocus = (event: FocusEvent) => {
      const target = event.target;
      if (pending.current) pending.current.focus = undefined;
      saved.current.focus =
        target instanceof Element && board.contains(target)
          ? target.closest<HTMLElement>(cardSelector)?.dataset.rowId
          : undefined;
      if (saved.current.focus) {
        saved.current.left = board.scrollLeft;
        for (const lane of board.querySelectorAll<HTMLElement>(laneSelector)) remember(saved.current, lane);
      }
    };
    const onScroll = (event: Event) => {
      if (!board.childElementCount) return;
      if (event.target === board) {
        saved.current.left = board.scrollLeft;
        if (pending.current) pending.current.left = board.scrollLeft;
      } else if (event.target instanceof Element) {
        const lane = event.target.closest<HTMLElement>(laneSelector);
        if (!lane?.dataset.laneKey) return;
        pending.current?.lanes.delete(lane.dataset.laneKey);
        remember(saved.current, lane);
      }
    };
    document.addEventListener("focusin", onFocus);
    board.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("focusin", onFocus);
      board.removeEventListener("scroll", onScroll, true);
    };
  }, [ref, memory]);
  useLayoutEffect(() => {
    const board = ref.current;
    if (!board) return;
    if (!ready) {
      pending.current = { ...saved.current, lanes: new Map(saved.current.lanes) };
      restoringLeft.current = true;
      return;
    }
    const state = pending.current;
    if (state && restoringLeft.current) board.scrollLeft = state.left;
    restoringLeft.current = false;
    saved.current.left = board.scrollLeft;
    const lanes = Array.from(board.querySelectorAll<HTMLElement>(laneSelector));
    const present = new Set(lanes.map((lane) => lane.dataset.laneKey));
    for (const key of saved.current.lanes.keys())
      if (!present.has(key)) {
        saved.current.lanes.delete(key);
        state?.lanes.delete(key);
      }
    for (const lane of lanes) {
      const key = lane.dataset.laneKey;
      const scroll = lane.querySelector<HTMLElement>(scrollSelector);
      if (!scroll || key === undefined) continue;
      const anchor = state?.lanes.get(key);
      if (anchor) {
        const current = cards(scroll);
        if (!current.length && lane.querySelector('[data-slot="docblocks/board-count"]')?.textContent !== "0") continue;
        restore(scroll, current, anchor);
        state?.lanes.delete(key);
      }
      remember(saved.current, lane);
    }
    if (state?.focus && document.activeElement === document.body) {
      cards(board)
        .find((card) => card.dataset.rowId === state.focus)
        ?.focus({ preventScroll: true });
    }
    if (!state?.lanes.size) pending.current = null;
  });
}

export { useBoardAnchor };
export type { BoardAnchorMemory };
