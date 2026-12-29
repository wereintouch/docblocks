import type { DatabaseRating } from "docblocks-core";

import { RATING_ICONS } from "../rating-icons";

function RatingIcon({ style, color, filled }: { style: DatabaseRating["style"]; color: string; filled: boolean }) {
  const Icon = RATING_ICONS[style];
  return <Icon className="size-4 shrink-0" aria-hidden="true" fill={filled ? color : "none"} />;
}

export { RatingIcon };
