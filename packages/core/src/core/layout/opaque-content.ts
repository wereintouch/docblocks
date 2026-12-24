import type { TextRun } from "@docblocks-core/schema";

import { normalizeRuns } from "../normalize";
import { attrsToMarkSet } from "../text-model";
import type { TextDeltaOp } from "../text-model";
import { isPlainObject } from "./write-value";

// A text-level attribute follows the content's lifetime and is not an inline mark.
const OPAQUE_RUNS_ATTRIBUTE = "docblocks:opaque-runs";

/** Compare JSON records independent of key order, retaining every own key. */
function opaqueContentSignature(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    isPlainObject(entry)
      ? Object.fromEntries(
          Object.keys(entry)
            .sort()
            .map((key) => [key, entry[key]])
        )
      : entry
  );
}

function opaqueTextRuns(delta: readonly TextDeltaOp[]): TextRun[] {
  const raw: TextRun[] = [];
  for (const op of delta) {
    if (typeof op.insert === "string") raw.push({ text: op.insert, marks: attrsToMarkSet(op.attributes) });
  }
  return normalizeRuns(raw);
}

export { OPAQUE_RUNS_ATTRIBUTE, opaqueContentSignature, opaqueTextRuns };
