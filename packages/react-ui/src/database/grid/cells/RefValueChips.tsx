/** The many value's chips stand (the multi-enum / the row-links): the train
 * of the option labels over the cell. */
import { Button } from "../../../shared/ui/Button";
import { Skeleton } from "../../../shared/ui/Skeleton";
import { cn } from "../../../shared/ui/cn";
import { stopPropagation } from "../../../shared/utils";
import { OPTION_CHIP_INK } from "./constants";
import type { RefOption } from "./models";

/** The chip's rendered line height (px — the `leading-5`'s stand plus the
 *  wrap's row gap): the wrapped stand's height clamp per the preset's line
 *  count. */
const DATABASE_CHIP_LINE_HEIGHT_PX = 24;

function RefValueChips({
  values,
  options,
  fade,
  link,
  lines = 1,
  loading = false,
}: {
  values: string[];
  options: RefOption[];
  fade?: boolean;
  link?: (value: string) => (() => void) | undefined;
  /** The display's line count (the row-height preset's stand): 1 = the
   *  single-line train with the right fade, 2 / 4 = the wrapped chips
   *  clamped at the preset's line count. */
  lines?: number | "all";
  /** The ref table's first load: the chips stand the skeletons (never the
   *  raw row ids). */
  loading?: boolean;
}) {
  // The many value's stand (the multi's): the overflowing train's right edge
  // stands the fade (the `data-fade`'s mask — the chips clip without the
  // ellipsis); the chip stands its text's natural width (the shrink stands
  // none — the train overflows and the fade stands, the chip's text never
  // compresses). The single's stand (the fade stands none) keeps the chip's
  // ellipsis over the long label (the text's stand). The wrapped stand
  // (the medium / large presets) flows the chips onto lines and clamps the
  // container's height at the preset's line count.
  if (values.length === 0) return null;
  const wrap = lines === "all" || lines > 1;
  return (
    <span
      data-slot="docblocks/database-ref-chips"
      data-fade={fade && !wrap ? "true" : undefined}
      data-wrap={wrap ? "true" : undefined}
      className={cn(
        "flex w-full items-center gap-1 overflow-hidden px-1 text-(length:--docblocks-font-size)",
        wrap ? "flex-wrap content-start" : "flex-nowrap"
      )}
      style={wrap && lines !== "all" ? { maxHeight: `${lines * DATABASE_CHIP_LINE_HEIGHT_PX}px` } : undefined}
    >
      {values.map((value) => {
        if (loading) {
          return (
            <Skeleton
              key={value}
              data-slot="docblocks/database-ref-chip-loading"
              className={cn("h-5 shrink-0 rounded-lg", fade && !wrap ? "w-16" : "w-24")}
            />
          );
        }
        const option = options.find((entry) => entry.value === value);
        const open = link?.(value);
        if (open)
          return (
            <Button
              key={value}
              type="button"
              size="sm"
              variant="secondary"
              aria-haspopup="dialog"
              data-slot="docblocks/database-ref-chip"
              data-option-value={value}
              className={cn(
                `
                  pointer-events-auto relative h-5 max-w-full rounded-lg border border-border/50 bg-accent px-1.5
                  font-normal
                  hover:underline
                `,
                fade && !wrap && "shrink-0"
              )}
              onPointerDown={stopPropagation}
              onDoubleClick={stopPropagation}
              onKeyDown={stopPropagation}
              onClick={(event) => {
                event.stopPropagation();
                open();
              }}
            >
              <span className="truncate">{option?.label ?? value}</span>
            </Button>
          );
        return (
          <span
            key={value}
            data-slot="docblocks/database-ref-chip"
            data-option-value={value}
            style={option?.color !== undefined ? { backgroundColor: option.color, color: OPTION_CHIP_INK } : undefined}
            className={cn(
              // The standard token's radius (the portaled stand: the
              // --docblocks-radius is mapped on the editor's root, absent
              // over the popper content — the square-corners' stand).
              "overflow-hidden rounded-lg px-1.5 leading-5 whitespace-nowrap",
              fade && !wrap ? "shrink-0" : "max-w-full shrink text-ellipsis",
              option?.color === undefined && "bg-muted"
            )}
          >
            {option?.label ?? value}
          </span>
        );
      })}
    </span>
  );
}

export { RefValueChips };
