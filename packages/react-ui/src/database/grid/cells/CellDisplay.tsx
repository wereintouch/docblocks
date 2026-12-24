/** The cell's read-only display (the single-press stand: the value text or
 *  the empty stand). */
import { cn } from "../../../shared/ui/cn";

/** The cell's read-only display (the single-press stand): the value text
 *  or the empty stand (the content-less cell is empty — no placeholder, no
 *  trigger chrome). */
function CellDisplay({
  text,
  alignRight,
  mono,
  lines = 1,
  ...props
}: {
  text: string;
  /** The number column's right align (the type's contract — the value and
   *  the overflow's ellipsis stand the right edge). */
  alignRight?: boolean;
  /** The monospace stand (the system id column — the opaque identifier). */
  mono?: boolean;
  /** The display's line count (the row-height preset's stand): 1 = the
   *  single-line truncate, 2 / 4 = the two / four-line clamp with the
   *  ellipsis on the last line. */
  lines?: number | "all";
} & React.ComponentPropsWithoutRef<"span"> & { ref?: React.Ref<HTMLSpanElement> }) {
  // The read-only display stands one line over the normal preset (no wrap):
  // the overflowing text ends with the ellipsis (the multi-ref's stand
  // stands the right fade instead — the `RefValueChips`' own stand, not
  // this text's). The medium / large presets stand the line-clamp over the
  // preset's line count (the ellipsis on the last line). The number's
  // stand is the right align (the column's type's contract — the overflow's
  // ellipsis stands the left edge over the right-aligned text, the
  // browser's own stand).
  return (
    <span
      data-slot="docblocks/database-cell-display"
      className={cn(
        "w-full px-1 text-(length:--docblocks-font-size)",
        lines === "all" && "block wrap-anywhere whitespace-pre-wrap",
        lines === 1 && "block truncate",
        lines === 2 && "line-clamp-2",
        typeof lines === "number" && lines > 2 && "line-clamp-4",
        alignRight && "text-right",
        mono && "font-(family-name:--docblocks-mono-font-family)"
      )}
      {...props}
    >
      {text === "" ? null : text}
    </span>
  );
}

export { CellDisplay };
