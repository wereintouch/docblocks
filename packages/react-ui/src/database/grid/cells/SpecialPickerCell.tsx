import { useContext, useLayoutEffect, useRef } from "react";
import type { SyntheticEvent } from "react";

import { Popover, PopoverAnchor, PopoverContent } from "../../../shared/ui/Popover";
import type { BridgeColumn } from "../../bridge";
import { PICKER_SIDE_OFFSET_PX } from "../constants";
import { GridMentionContext } from "../mention-context";
import { DATABASE_ROW_HEIGHT_LINES } from "../row-height";
import type { DatabaseRowHeight } from "../row-height";
import { CellDisplay } from "./CellDisplay";
import { RatingDisplay } from "./RatingDisplay";
import { RatingPicker } from "./RatingPicker";
import { UserPicker } from "./UserPicker";
import { ratingConfig, ratingValue } from "./rating-value";

function stopGridEvent(event: SyntheticEvent) {
  event.stopPropagation();
}

function SpecialPickerCell({
  column,
  value,
  rowHeight,
  open,
  revision,
  onChange,
  onEditEnd,
}: {
  column: BridgeColumn;
  value: unknown;
  rowHeight: DatabaseRowHeight;
  open: boolean;
  revision: string | undefined;
  onChange: (value: unknown, expectedRevision?: string) => void;
  onEditEnd: () => void;
}) {
  const provider = useContext(GridMentionContext);
  const anchor = useRef<HTMLSpanElement>(null);
  const baseline = useRef({ type: column.type, value, revision });
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (!open) return;
    baseline.current = { type: column.type, value, revision };
    restoreFocus.current = false;
  }, [open]);

  function onOpenChange(next: boolean) {
    if (!next) onEditEnd();
  }
  function restoreGridFocus() {
    restoreFocus.current = true;
  }
  function onCloseAutoFocus(event: Event) {
    event.preventDefault();
    if (restoreFocus.current) {
      anchor.current?.closest<HTMLElement>('[data-slot="docblocks/database-table"]')?.focus({ preventScroll: true });
    }
  }
  function pick(next: string | number | null, current: string | number | null) {
    if (!open) return;
    const start = baseline.current;
    const sameCellValue = start.type === column.type && Object.is(start.value, value);
    if (sameCellValue && next !== current) onChange(next, start.revision);
    restoreGridFocus();
    onEditEnd();
  }

  let display;
  let picker;
  if (column.type === "user") {
    const userId = typeof value === "string" && value !== "" ? value : null;
    const label = userId === null ? "" : `@${provider?.resolveLabel?.("user", userId) || userId}`;
    const pickUser = (id: string | null) => pick(id, userId);
    display = <CellDisplay text={label} lines={DATABASE_ROW_HEIGHT_LINES[rowHeight]} />;
    picker = <UserPicker value={userId} onChange={pickUser} />;
  } else {
    const config = ratingConfig(column.rating);
    const score = ratingValue(value, config.max);
    const pickScore = (next: number | null) => pick(next, score);
    display = <RatingDisplay value={score} config={config} />;
    picker = <RatingPicker config={config} value={score} onChange={pickScore} />;
  }
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor asChild>
        <span ref={anchor} className="block w-full min-w-0">
          {display}
        </span>
      </PopoverAnchor>
      <PopoverContent
        sideOffset={PICKER_SIDE_OFFSET_PX}
        align="start"
        aria-label={column.name}
        className="w-60 max-w-(--radix-popover-content-available-width) gap-1 p-2"
        onKeyDown={stopGridEvent}
        onDoubleClick={stopGridEvent}
        onEscapeKeyDown={restoreGridFocus}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {picker}
      </PopoverContent>
    </Popover>
  );
}

export { SpecialPickerCell };
