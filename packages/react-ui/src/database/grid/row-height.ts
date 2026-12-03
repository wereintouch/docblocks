/** The data-row height presets: the line counts, the track-height
 *  derivation over the font's line-box metric, and the unknown-value
 *  fallback (the cross-minor reader's tolerance). */
import { DEFAULT_DATABASE_ROW_HEIGHT_PX } from "./constants";

/** The data-row height preset (the `DatabaseAttrs.rowHeight` value). */
type DatabaseRowHeight = "normal" | "medium" | "large";

/** The preset's displayed line count (the text cell's line-clamp and the
 *  track's height factor). */
const DATABASE_ROW_HEIGHT_LINES: Record<DatabaseRowHeight, number> = {
  normal: 1,
  medium: 2,
  large: 4,
};

/** The cell's vertical padding (px, one side — the
 *  `--docblocks-table-cell-padding`'s top / bottom value): the derived
 *  track adds both sides around the text's line boxes. */
const DATABASE_CELL_PADDING_Y_PX = 4;

/** An absent or unknown value falls back to the normal preset (a newer
 *  writer's preset this reader does not know renders as the one-line
 *  stand). */
function resolveDatabaseRowHeight(value?: string): DatabaseRowHeight {
  if (value === "medium" || value === "large") return value;
  return "normal";
}

/** The preset's data-row track height in px. The normal preset keeps the
 *  fixed default track; the medium / large tracks derive from the font
 *  metric (the line-box height) times the line count plus the cell's
 *  vertical padding. */
function databaseRowTrackPx(preset: DatabaseRowHeight, lineBoxHeightPx: number): number {
  if (preset === "normal") return DEFAULT_DATABASE_ROW_HEIGHT_PX;
  return Math.round(DATABASE_ROW_HEIGHT_LINES[preset] * lineBoxHeightPx + 2 * DATABASE_CELL_PADDING_Y_PX);
}

export { DATABASE_ROW_HEIGHT_LINES, databaseRowTrackPx, resolveDatabaseRowHeight };
export type { DatabaseRowHeight };
