import { DEFAULT_DATABASE_RATING } from "docblocks-core";
import type { DatabaseRating } from "docblocks-core";

import type { RatingSettingsInverse, RatingSettingsPatch } from "./models";

/** Each bridge write carries a complete rating rebased on the current column. */
function ratingPatchOf(current: DatabaseRating | undefined, changes: RatingSettingsPatch): DatabaseRating | undefined {
  const before = current ?? DEFAULT_DATABASE_RATING;
  const { style = before.style, color = before.color, max = before.max } = changes;
  const sameColor = before.color.toLowerCase() === color.toLowerCase();
  if (style === before.style && sameColor && max === before.max) return;
  return { ...before, style, color: sameColor ? before.color : color, max };
}

function ratingInverseOf(previous: DatabaseRating | undefined, next: DatabaseRating): RatingSettingsInverse {
  const before = previous ?? DEFAULT_DATABASE_RATING;
  return {
    values: {
      ...(before.style !== next.style && { style: before.style }),
      ...(before.color !== next.color && { color: before.color }),
      ...(before.max !== next.max && { max: before.max }),
    },
    wasAbsent: previous === undefined,
  };
}

/** An absent rating can be restored only if no remaining settings need the object. */
function ratingUndoPatchOf(
  current: DatabaseRating | undefined,
  inverse: RatingSettingsInverse
): DatabaseRating | null | undefined {
  const restored = ratingPatchOf(current, inverse.values);
  if (restored !== undefined && inverse.wasAbsent && ratingPatchOf(DEFAULT_DATABASE_RATING, restored) === undefined) {
    return null;
  }
  return restored;
}

export { ratingInverseOf, ratingPatchOf, ratingUndoPatchOf };
