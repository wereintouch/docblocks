/** The data-row track height (px) for the active preset, measured from the
 *  laid-out grid's line-box height (the font metric — the header's auto
 *  height's measurement posture). A detached / unlaid-out grid stands the
 *  shipped default's line-box fallback. */
import { useLayoutEffect, useState } from "react";

import { DEFAULT_DATABASE_LINE_BOX_HEIGHT_PX } from "./constants";
import { type DatabaseRowHeight, databaseRowTrackPx } from "./row-height";

/** The line-box token's px over the host's computed values. A plain px
 *  token parses direct; a `calc()` / `var()` token (the shipped stand)
 *  resolves over a measured probe (the token's computed string is not a
 *  number — the `parseFloat`'s NaN stands the no-update's stand over the
 *  preset's switch). */
function readLineBoxPx(grid: HTMLElement, fallbackPx: number): number {
  const raw = getComputedStyle(grid).getPropertyValue("--docblocks-line-box-height").trim();
  const direct = Number.parseFloat(raw);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const probe = document.createElement("div");
  probe.style.cssText = `position: absolute; visibility: hidden; pointer-events: none; height: ${raw};`;
  grid.appendChild(probe);
  const px = probe.getBoundingClientRect().height;
  grid.removeChild(probe);
  return Number.isFinite(px) && px > 0 ? px : fallbackPx;
}

function useDatabaseRowTrack(tableRef: { current: HTMLDivElement | null }, preset: DatabaseRowHeight): number {
  const [trackPx, setTrackPx] = useState(() => databaseRowTrackPx(preset, DEFAULT_DATABASE_LINE_BOX_HEIGHT_PX));
  useLayoutEffect(() => {
    const grid = tableRef.current;
    if (grid === null) return;
    const lineBox = readLineBoxPx(grid, DEFAULT_DATABASE_LINE_BOX_HEIGHT_PX);
    setTrackPx((current) => {
      const next = databaseRowTrackPx(preset, lineBox);
      return current === next ? current : next;
    });
  }, [tableRef, preset]);
  return trackPx;
}

export { useDatabaseRowTrack };
