/** The data-row track height (px) for the active preset, measured from the
 *  laid-out grid's line-box height (the font metric — the header's auto
 *  height's measurement posture). A detached / unlaid-out grid stands the
 *  shipped default's line-box fallback. */
import { useLayoutEffect, useState } from "react";

import { DEFAULT_DATABASE_LINE_BOX_HEIGHT_PX } from "./constants";
import { type DatabaseRowHeight, databaseRowTrackPx } from "./row-height";

function useDatabaseRowTrack(tableRef: { current: HTMLDivElement | null }, preset: DatabaseRowHeight): number {
  const [trackPx, setTrackPx] = useState(() => databaseRowTrackPx(preset, DEFAULT_DATABASE_LINE_BOX_HEIGHT_PX));
  useLayoutEffect(() => {
    const grid = tableRef.current;
    if (grid === null) return;
    const raw = getComputedStyle(grid).getPropertyValue("--docblocks-line-box-height");
    const lineBox = Number.parseFloat(raw);
    if (!Number.isFinite(lineBox) || lineBox <= 0) return;
    setTrackPx((current) => {
      const next = databaseRowTrackPx(preset, lineBox);
      return current === next ? current : next;
    });
  }, [tableRef, preset]);
  return trackPx;
}

export { useDatabaseRowTrack };
