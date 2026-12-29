import type { SVGProps } from "react";

import type { DatabaseRating } from "docblocks-core";

import type { IconComponent } from "../../shared/ui/icons";
import { Flag, Heart, Star } from "../../shared/ui/icons";

function RatingThumb(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" {...props}>
      <rect x={3} y={10} width={4} height={11} rx={1} />
      <path d="M7 11 11 3h1a2 2 0 0 1 2 2v4h5a2 2 0 0 1 2 2.4l-1.6 8a2 2 0 0 1-2 1.6H7" />
    </svg>
  );
}

function RatingSmile(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" {...props}>
      <circle cx={12} cy={12} r={9} />
      <path d="M8 14a4.5 4.5 0 0 0 8 0M9 10h.01M15 10h.01" />
    </svg>
  );
}

const RATING_ICONS = {
  star: Star,
  heart: Heart,
  "thumbs-up": RatingThumb,
  flag: Flag,
  smile: RatingSmile,
} satisfies Record<DatabaseRating["style"], IconComponent>;

export { RATING_ICONS };
