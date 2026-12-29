import { useTranslation } from "react-i18next";

import type { ChangeEvent } from "react";

import { DATABASE_RATING_STYLES, MAX_DATABASE_RATING } from "docblocks-core";
import type { DatabaseRating } from "docblocks-core";

import { Button } from "../../shared/ui/Button";
import { Input } from "../../shared/ui/Input";
import { Label } from "../../shared/ui/Label";
import { MIN_RATING_MAX, parseRatingMax } from "./column-form-draft";
import type { RatingSettingsDraft } from "./models";
import { RATING_ICONS } from "./rating-icons";

interface RatingSettingsProps {
  value: RatingSettingsDraft;
  onChange: (value: RatingSettingsDraft) => void;
}

function RatingSettings({ value, onChange }: RatingSettingsProps) {
  const { t } = useTranslation("database");
  const selectStyle = (style: DatabaseRating["style"]) => () => onChange({ ...value, style });
  const changeColor = (event: ChangeEvent<HTMLInputElement>) => onChange({ ...value, color: event.target.value });
  const changeMax = (event: ChangeEvent<HTMLInputElement>) => onChange({ ...value, max: event.target.value });
  const invalidMax = parseRatingMax(value.max) === undefined;
  return (
    <>
      <div role="group" aria-label={t("form.rating.style")} className="flex items-center gap-1">
        {DATABASE_RATING_STYLES.map((style) => {
          const Icon = RATING_ICONS[style];
          const label = t(`form.rating.styles.${style}`);
          const selected = value.style === style;
          return (
            <Button
              key={style}
              type="button"
              variant={selected ? "outline" : "ghost"}
              size="icon"
              className="size-8"
              aria-label={label}
              aria-pressed={selected}
              title={label}
              onClick={selectStyle(style)}
            >
              <Icon aria-hidden="true" style={selected ? { color: value.color } : undefined} />
            </Button>
          );
        })}
      </div>
      <Label>
        {t("form.rating.color")}
        <Input
          type="color"
          size="sm"
          data-slot="docblocks/database-rating-color"
          className="w-12 cursor-pointer px-1 focus-visible:ring-2 focus-visible:ring-ring/40"
          value={value.color}
          onChange={changeColor}
        />
      </Label>
      <Label>
        {t("form.rating.max")}
        <Input
          type="number"
          size="sm"
          data-slot="docblocks/database-rating-max"
          className="w-20 px-1 focus-visible:ring-2 focus-visible:ring-ring/40 aria-invalid:border-destructive"
          min={MIN_RATING_MAX}
          max={MAX_DATABASE_RATING}
          step={1}
          required
          aria-invalid={invalidMax}
          value={value.max}
          onChange={changeMax}
        />
      </Label>
    </>
  );
}

export { RatingSettings };
