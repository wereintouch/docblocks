/**
 * The grid's transient error note: the bridge's write / read failure over
 * an overlay at the grid's lower-left corner (the layout stands untouched).
 * The text is the consumer's own `BridgeError.message` (localized on its
 * side); the note stands until the reader closes it — no auto-hide — and a
 * different failure's message re-shows it. The code stands the
 * `data-code` hook for the consumer's styling. The retry's button (the
 * optional stand) re-reads the page over the failure — the re-mutation's
 * stand is absent.
 */
import { useTranslation } from "react-i18next";

import { useEffect, useState } from "react";

import { Button } from "../../shared/ui/Button";
import { cn } from "../../shared/ui/cn";
import { X } from "../../shared/ui/icons";
import { GRID_BUTTON_HOVER, GRID_CHROME_FRAME } from "./constants";

interface GridErrorNoteProps {
  /** The last failure's message (null = no failure stands). */
  error: string | null;
  /** The failure's machine code (the `data-code` hook). */
  code?: string | null;
  /** The read's retry stand (the re-read over the failure). Absent = the
   *  note stands the dismissal only. */
  onRetry?: () => void;
}

function GridErrorNote({ error, code, onRetry }: GridErrorNoteProps) {
  const { t } = useTranslation("database");
  // The dismissal stands the message it closed: a different failure's
  // message re-shows the note; a cleared state resets the dismissal (the
  // same failure later shows again).
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    if (error === null) setDismissed(null);
  }, [error]);
  if (error === null || error === dismissed) return null;
  const dismiss = () => setDismissed(error);
  return (
    <div
      data-slot="docblocks/database-error"
      data-code={code ?? undefined}
      role="alert"
      aria-live="polite"
      className="
        absolute bottom-2 left-2 z-20 flex max-w-[min(28rem,calc(100%-1rem))] items-start gap-2 rounded-md border
        border-destructive/50 bg-card px-3 py-2 text-sm text-destructive shadow-md
      "
    >
      <span className="min-w-0 text-pretty">{error}</span>
      {onRetry !== undefined && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-slot="docblocks/database-error-retry"
          className={cn(GRID_CHROME_FRAME, GRID_BUTTON_HOVER, "h-6 shrink-0 px-2 text-xs font-normal")}
          onClick={onRetry}
        >
          {t("state.retry")}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        data-slot="docblocks/database-error-dismiss"
        aria-label={t("common:close")}
        className="size-6 shrink-0 text-inherit hover:bg-destructive/10 dark:hover:bg-destructive/20"
        onClick={dismiss}
      >
        <X className="size-3.5" />
      </Button>
    </div>
  );
}

export { GridErrorNote };
