import { DEFAULT_DATABASE_RATING, MAX_DATABASE_RATING } from "docblocks-core";
import type { DatabaseRating } from "docblocks-core";

import { RATING_ICONS } from "../rating-icons";

const HEX_COLOR = /^#[\da-f]{6}$/i;

function ratingConfig(rating: DatabaseRating | undefined): DatabaseRating {
  if (rating === undefined) return DEFAULT_DATABASE_RATING;
  return {
    style: Object.hasOwn(RATING_ICONS, rating.style) ? rating.style : DEFAULT_DATABASE_RATING.style,
    color: HEX_COLOR.test(rating.color) ? rating.color : DEFAULT_DATABASE_RATING.color,
    max: Number.isInteger(rating.max)
      ? Math.min(MAX_DATABASE_RATING, Math.max(1, rating.max))
      : DEFAULT_DATABASE_RATING.max,
  };
}

function ratingValue(value: unknown, max: number): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max ? value : null;
}

export { ratingConfig, ratingValue };
