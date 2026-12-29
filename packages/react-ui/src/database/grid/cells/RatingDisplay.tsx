import { useTranslation } from "react-i18next";

import type { DatabaseRating } from "docblocks-core";

import { RatingIcon } from "./RatingIcon";

const MAX_PREVIEW_ICONS = 5;

function RatingDisplay({ value, config }: { value: number | null; config: DatabaseRating }) {
  const { t } = useTranslation("database");
  if (value === null) return <span className="block w-full" />;
  const compact = config.max > MAX_PREVIEW_ICONS;
  const icons = Array.from({ length: compact ? 1 : config.max }, (_, index) => index + 1);
  return (
    <span
      role="img"
      aria-label={t("special.ratingValue", { value, max: config.max })}
      data-slot="docblocks/database-rating-display"
      className="flex w-full min-w-0 items-center gap-0.5 overflow-hidden px-1 text-(length:--docblocks-font-size)"
    >
      {icons.map((score) => (
        <RatingIcon key={score} style={config.style} color={config.color} filled={score <= value} />
      ))}
      {compact && <span className="truncate tabular-nums">{`${value}/${config.max}`}</span>}
    </span>
  );
}

export { RatingDisplay };
