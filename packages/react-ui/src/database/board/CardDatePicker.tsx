import { useTranslation } from "react-i18next";

import { useId, useState } from "react";

import { Button } from "../../shared/ui/Button";
import { Calendar } from "../../shared/ui/Calendar";
import { Separator } from "../../shared/ui/Separator";
import { TimeSegments } from "../../shared/ui/TimeSegments";
import { dateOnly, formatCellDateTime, hasTime, parseCellDateTime } from "../grid/cell-datetime";

interface Props {
  draft: string;
  withTime: boolean;
  onChange: (value: string) => void;
  onPick: () => void;
}

/** Keep the picker in the native modal's top layer. The time can be entered before the day. */
function CardDatePicker({ draft, withTime, onChange, onPick }: Props) {
  const { t } = useTranslation("common");
  const id = useId();
  const selected = parseCellDateTime(draft);
  const [time, setTime] = useState(() => (selected && hasTime(selected) ? selected.toTimeString().slice(0, 8) : null));
  function update(day: Date, clock: string | null, milliseconds = 0) {
    const next = dateOnly(day);
    if (clock) {
      const [hours, minutes, seconds] = clock.split(":");
      next.setHours(Number(hours), Number(minutes), Number(seconds));
    }
    next.setMilliseconds(milliseconds);
    onChange(milliseconds ? next.toISOString() : (formatCellDateTime(next) ?? ""));
  }
  function clear() {
    setTime(null);
    onChange("");
    onPick();
  }
  function pick(day: Date | undefined) {
    if (!day) {
      if (!withTime) clear();
      return;
    }
    // A calendar gesture changes only the day, not the precision of the stored instant.
    update(day, withTime ? time : null, withTime ? selected?.getMilliseconds() : 0);
    if (!withTime) onPick();
  }
  function changeTime(next: string | null) {
    setTime(next);
    if (selected) update(selected, next);
  }
  return (
    <div className="w-fit max-w-full rounded-md border border-border bg-popover shadow-md">
      <Calendar
        mode="single"
        autoFocus
        selected={selected ?? undefined}
        defaultMonth={selected ?? undefined}
        onSelect={pick}
      />
      {withTime && <Separator />}
      {withTime && (
        <div className="flex items-center justify-between gap-1 p-2">
          <TimeSegments id={id} value={time} onChange={changeTime} clearable />
          <Button size="sm" variant="ghost" onClick={clear}>
            {t("clear")}
          </Button>
        </div>
      )}
    </div>
  );
}

export { CardDatePicker };
