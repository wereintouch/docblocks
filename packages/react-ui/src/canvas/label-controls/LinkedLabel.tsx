import type { ReactNode } from "react";

import { type ShapeAttrs, linkHrefKindOf } from "docblocks-core";

function LinkedLabel({ text, links }: { text: string; links: ShapeAttrs["textLinks"] }) {
  if (!Array.isArray(links) || !links.length) return text;
  const parts: ReactNode[] = [];
  let offset = 0;
  for (const link of links) {
    if (
      !link ||
      !Number.isSafeInteger(link.from) ||
      !Number.isSafeInteger(link.to) ||
      link.from < offset ||
      link.to <= link.from ||
      link.to > text.length ||
      text.slice(link.from, link.to) !== link.text ||
      typeof link.href !== "string"
    )
      continue;
    const kind = linkHrefKindOf(link.href);
    if (!kind) continue;
    parts.push(text.slice(offset, link.from));
    parts.push(
      <a
        key={link.from}
        className="pointer-events-auto cursor-pointer underline"
        href={link.href}
        target={kind === "web" ? "_blank" : undefined}
        rel="noopener noreferrer"
        draggable={false}
      >
        {link.text}
      </a>
    );
    offset = link.to;
  }
  parts.push(text.slice(offset));
  return parts;
}

export { LinkedLabel };
