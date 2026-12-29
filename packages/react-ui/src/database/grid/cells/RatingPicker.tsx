import { useTranslation } from "react-i18next";

import { useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import type { DatabaseRating } from "docblocks-core";

import { Button } from "../../../shared/ui/Button";
import { cn } from "../../../shared/ui/cn";
import { RatingIcon } from "./RatingIcon";

const RATING_PICKER_COLUMNS = 5;

function RatingPicker({
  config,
  value,
  onChange,
}: {
  config: DatabaseRating;
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  const { t } = useTranslation("database");
  const [focused, setFocused] = useState(value ?? 1);
  const active = Math.min(focused, config.max);
  const options = useRef<HTMLDivElement>(null);

  function onOptionsKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    let next: number;
    switch (event.key) {
      case "Home":
        next = 1;
        break;
      case "End":
        next = config.max;
        break;
      case "ArrowLeft":
        next = active - 1;
        break;
      case "ArrowRight":
        next = active + 1;
        break;
      case "ArrowUp":
        next = active - RATING_PICKER_COLUMNS;
        break;
      case "ArrowDown":
        next = active + RATING_PICKER_COLUMNS;
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        onChange(active);
        return;
      default:
        return;
    }
    event.preventDefault();
    const index = Math.max(1, Math.min(config.max, next));
    const button = options.current?.children.item(index - 1);
    if (button instanceof HTMLButtonElement) button.focus();
  }
  const focusRating = (score: number) => () => setFocused(score);
  const pickRating = (score: number) => () => onChange(score);
  const clear = () => onChange(null);
  const optionValues = Array.from({ length: config.max }, (_, index) => index + 1);

  return (
    <>
      <div
        ref={options}
        data-slot="docblocks/database-rating-options"
        className="grid max-h-52 grid-cols-5 gap-1 overflow-y-auto p-1"
        onKeyDown={onOptionsKeyDown}
      >
        {optionValues.map((score) => (
          <Button
            key={score}
            aria-label={t("special.ratingValue", { value: score, max: config.max })}
            aria-pressed={score === value}
            variant="ghost"
            size="sm"
            className={cn("h-auto min-w-0 flex-col gap-0.5 p-1 tabular-nums", score === value && "bg-accent")}
            autoFocus={score === (value ?? 1)}
            tabIndex={active === score ? 0 : -1}
            onFocus={focusRating(score)}
            onClick={pickRating(score)}
          >
            <RatingIcon style={config.style} color={config.color} filled={value !== null && score <= value} />
            <span className="text-xs">{score}</span>
          </Button>
        ))}
      </div>
      <Button size="sm" variant="ghost" onClick={clear} disabled={value === null}>
        {t("special.ratingClear")}
      </Button>
    </>
  );
}

export { RatingPicker };
