/** The floating text editor saves on Enter or blur, inserts a newline on Shift+Enter, and cancels on Escape. */
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "../../../shared/ui/Popover";
import { preventDefault } from "../../../shared/utils";
import { CellTextarea } from "./CellTextarea";

interface DatabaseCellTextProps {
  /** The cell's box (the popover's trigger's child). */
  cell: ReactNode;
  editing: boolean;
  textDraft: string | null;
  setTextDraft: (draft: string) => void;
  commitTextDraft: () => void;
  cancelTextDraft: () => void;
  textCancelledRef: { current: boolean };
  textSettledRef: { current: boolean };
  onEditEnd: () => void;
}

function DatabaseCellText({
  cell,
  editing,
  textDraft,
  setTextDraft,
  commitTextDraft,
  cancelTextDraft,
  textCancelledRef,
  textSettledRef,
  onEditEnd,
}: DatabaseCellTextProps) {
  // The multi-line edit's caret seat (the autoFocus's start seat): the
  // session's open focuses the editor and seats the caret at the value's
  // end (the edit stands over the existing text's tail). The seat stands
  // the textarea's ref callback (the portal's content attaches after the
  // commit's effects — a commit-time effect stands the null ref out), the
  // element's identity keeps the re-renders' re-focus out (the typing's
  // caret is never moved), the close's reset stands the next open's
  // re-seat.
  const multiLineSeatRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    if (!editing) multiLineSeatRef.current = null;
  }, [editing]);
  const multiLineRefCallback = (el: HTMLTextAreaElement | null) => {
    if (el !== null && editing && multiLineSeatRef.current !== el) {
      multiLineSeatRef.current = el;
      el.focus();
      const end = el.value.length;
      el.setSelectionRange(end, end);
    }
  };

  const multiOnOpenChange = (open: boolean) => {
    if (!open) {
      // A popover close settles the draft before teardown can commit it again.
      if (!textCancelledRef.current) {
        textSettledRef.current = true;
        commitTextDraft();
      }
      onEditEnd();
    }
  };
  const onMultiChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => setTextDraft(event.target.value);
  const onMultiKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      cancelTextDraft();
      return;
    }
    if (
      event.defaultPrevented ||
      event.key !== "Enter" ||
      event.nativeEvent.isComposing ||
      event.shiftKey ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    // Enter ends the session like blur; teardown owns the draft commit.
    onEditEnd();
  };

  return (
    <Popover open={editing} onOpenChange={multiOnOpenChange}>
      <PopoverTrigger asChild>{cell}</PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        // The editor's top edge stands the cell's top edge over (the box
        // opens over the row's top): the cell's 32px's height + the 8px's
        // stand, the negative offset over the anchor's bottom edge.
        sideOffset={-40}
        onEscapeKeyDown={preventDefault}
        className="w-(--radix-popover-trigger-width) rounded-md border border-border bg-popover p-0 shadow-md ring-0"
      >
        <CellTextarea
          ref={multiLineRefCallback}
          value={textDraft ?? ""}
          onChange={onMultiChange}
          onBlur={onEditEnd}
          onKeyDown={onMultiKeyDown}
        />
      </PopoverContent>
    </Popover>
  );
}

export { DatabaseCellText };
