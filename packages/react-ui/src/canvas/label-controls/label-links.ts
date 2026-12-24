import type { Block } from "docblocks-core";

type CanvasTextLink = NonNullable<NonNullable<Extract<Block, { type: "shape" }>["attrs"]>["textLinks"]>[number];

function labelOf(block: Block): string | null {
  switch (block.type) {
    case "shape":
      return block.attrs?.text ?? "";
    case "connector":
      return block.attrs.label ?? "";
    case "group":
    case "frame":
      return block.attrs?.title ?? "";
    case "canvas-text":
      return block.content?.map((run) => run.text).join("") ?? "";
    default:
      return null;
  }
}

function replaceLabelLinks(
  links: CanvasTextLink[],
  text: string,
  from: number,
  to: number,
  href: string | null
): CanvasTextLink[] {
  const overlapping = links.filter((link) => link.from < to && link.to > from);
  if (href === null && overlapping.length === 0) return links;
  if (href !== null) {
    let covered = from;
    for (const link of overlapping) {
      if (link.href !== href || link.from > covered) break;
      covered = Math.max(covered, link.to);
    }
    if (covered >= to) return links;
  }
  const result: CanvasTextLink[] = [];
  for (const link of links) {
    if (link.to <= from || link.from >= to) result.push(link);
    else {
      if (link.from < from)
        result.push({ from: link.from, to: from, href: link.href, text: text.slice(link.from, from) });
      if (link.to > to) result.push({ from: to, to: link.to, href: link.href, text: text.slice(to, link.to) });
    }
  }
  if (href !== null) result.push({ from, to, href, text: text.slice(from, to) });
  return result.sort((a, b) => a.from - b.from);
}

function markNeedsChange(
  block: Extract<Block, { type: "canvas-text" }>,
  from: number,
  to: number,
  href: string | null
): boolean {
  let offset = 0;
  for (const run of block.content ?? []) {
    const end = offset + run.text.length;
    if (offset < to && end > from && (run.marks.link?.href ?? null) !== href) return true;
    offset = end;
  }
  return false;
}

export { labelOf, markNeedsChange, replaceLabelLinks };
