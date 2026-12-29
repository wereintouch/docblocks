import { DATABASE_RATING_STYLES, DEFAULT_DATABASE_RATING, MAX_DATABASE_RATING } from "docblocks-core";
import type { DatabaseRating } from "docblocks-core";

import type { AddColumnFormDraft, AddColumnTypeEntry, RatingSettingsDraft } from "./models";

const MIN_RATING_MAX = 1;
const RATING_COLOR = /^#[\da-f]{6}$/i;

function ratingSettingsDraft(rating: DatabaseRating = DEFAULT_DATABASE_RATING): RatingSettingsDraft {
  return { ...rating, max: String(rating.max) };
}

function parseRatingMax(raw: string): number | undefined {
  const max = Number(raw);
  if (Number.isInteger(max) && max >= MIN_RATING_MAX && max <= MAX_DATABASE_RATING) return max;
}

function parseRatingSettings(draft: RatingSettingsDraft): DatabaseRating | undefined {
  const max = parseRatingMax(draft.max);
  if (max === undefined || !RATING_COLOR.test(draft.color) || !DATABASE_RATING_STYLES.includes(draft.style)) return;
  return { ...draft, max };
}

function ratingSettingsChanges(before: DatabaseRating, after: DatabaseRating): Partial<DatabaseRating> | undefined {
  const changes = {
    ...(before.style !== after.style && { style: after.style }),
    ...(before.color.toLowerCase() !== after.color.toLowerCase() && { color: after.color }),
    ...(before.max !== after.max && { max: after.max }),
  };
  return Object.keys(changes).length > 0 ? changes : undefined;
}

function emptyColumnForm(entry: AddColumnTypeEntry, name: string): AddColumnFormDraft {
  return {
    key: entry.key,
    type: entry.type,
    name,
    numberKind: entry.numberKind,
    decimals: entry.numberKind === "decimal" ? 2 : 0,
    thousands: false,
    prefix: "",
    suffix: "",
    allowNegative: true,
    rating: entry.type === "rating" && entry.refKind === undefined ? ratingSettingsDraft() : undefined,
    refKind: entry.refKind,
    refMany: entry.refMany,
    refPick: "",
    newTableName: "",
  };
}

export {
  MIN_RATING_MAX,
  emptyColumnForm,
  parseRatingMax,
  parseRatingSettings,
  ratingSettingsChanges,
  ratingSettingsDraft,
};
