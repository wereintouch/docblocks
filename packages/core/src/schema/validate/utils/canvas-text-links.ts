import type { ValidationError } from "../models";
import { isPlainObject, linkHrefKindOf } from "./common";

function sameValue(previous: unknown, next: unknown): boolean {
  if (previous === next) return true;
  if (Array.isArray(previous) && Array.isArray(next)) {
    return previous.length === next.length && previous.every((item, index) => sameValue(item, next[index]));
  }
  if (!isPlainObject(previous) || !isPlainObject(next)) return false;
  const keys = Object.keys(previous);
  return (
    keys.length === Object.keys(next).length &&
    keys.every((key) => Object.hasOwn(next, key) && sameValue(previous[key], next[key]))
  );
}

function validateCanvasTextLinks(
  value: unknown,
  path: string,
  errors: ValidationError[],
  lenient: boolean,
  previous: unknown
): void {
  if (!Array.isArray(value)) return;
  // Replacing an array can carry untouched future entries alongside newly authored ranges.
  const retained = new Map<number, unknown>();
  if (!lenient && Array.isArray(previous)) {
    for (const link of previous) {
      if (isPlainObject(link) && typeof link.from === "number" && Object.keys(link).length > 4)
        retained.set(link.from, link);
    }
  }
  let previousEnd = 0;
  Array.from(value).forEach((entry: unknown, index) => {
    const valid =
      isPlainObject(entry) &&
      typeof entry.from === "number" &&
      (lenient || Object.keys(entry).length === 4 || sameValue(retained.get(entry.from), entry)) &&
      Number.isSafeInteger(entry.from) &&
      entry.from >= previousEnd &&
      typeof entry.to === "number" &&
      Number.isSafeInteger(entry.to) &&
      entry.to > entry.from &&
      typeof entry.href === "string" &&
      linkHrefKindOf(entry.href) !== null &&
      typeof entry.text === "string" &&
      entry.text.length === entry.to - entry.from;
    if (!valid) {
      errors.push({
        path: `${path}[${index}]`,
        message: "A text link must have a safe href, matching text length, and a sorted non-overlapping range.",
      });
    }
    if (isPlainObject(entry) && typeof entry.to === "number" && Number.isSafeInteger(entry.to)) previousEnd = entry.to;
  });
}

export { validateCanvasTextLinks };
