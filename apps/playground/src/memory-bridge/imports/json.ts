import { BridgeError } from "docblocks-react-ui";
import type { ImportSampleValue } from "docblocks-react-ui";

import { LIMITS } from "./constants";
import type { ImportSelection } from "./models";
import { checkLimits, fail, uniqueLabels } from "./selection-helpers";

function selectJson(bytes: Uint8Array): ImportSelection {
  if (bytes.length > LIMITS.maxFileBytes)
    throw new BridgeError("payload_too_large", "File is too large.", { details: { reason: "max_file_bytes" } });
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return fail("invalid_file");
  }
  let position = 0;
  let nodes = 0;
  const whitespace = () => {
    while (/[\t\n\r ]/.test(text[position] ?? "") && position < text.length) position++;
  };
  whitespace();
  if (text[position++] !== "[") fail("invalid_file");
  const records: Record<string, ImportSampleValue>[] = [];
  const sources: Map<string, string>[] = [];
  const keys: string[] = [];
  const seen = new Set<string>();
  whitespace();
  while (text[position] !== "]") {
    if (records.length >= LIMITS.maxRows) fail("max_rows", true);
    if (text[position] !== "{") fail("invalid_file");
    const start = position;
    let depth = 0;
    let quoted = false;
    let escaped = false;
    let stringStart = 0;
    const scannedKeys = new Set(seen);
    const numericSources = new Map<string, string>();
    for (; position < text.length; position++) {
      const ch = text[position];
      if (quoted) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') {
          quoted = false;
          if (depth === 1) {
            let next = position + 1;
            while (next < text.length && /[\t\n\r ]/.test(text[next]!)) next++;
            if (text[next] === ":") {
              let key: unknown;
              try {
                key = JSON.parse(text.slice(stringStart, position + 1));
              } catch {
                return fail("invalid_file");
              }
              if (typeof key !== "string") fail("invalid_file");
              scannedKeys.add(key);
              checkLimits(records.length + 1, scannedKeys.size);
              next++;
              while (next < text.length && /[\t\n\r ]/.test(text[next]!)) next++;
              const numeric = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?(?=[\s,}])/.exec(text.slice(next));
              if (numeric) numericSources.set(key, numeric[0]);
              else numericSources.delete(key);
            }
          }
        }
      } else if (ch === '"') {
        quoted = true;
        stringStart = position;
      } else if (ch === "{" || ch === "[") {
        if (++depth > 256) fail("max_cells", true);
        if (++nodes > LIMITS.maxCells * 4) fail("max_cells", true);
      } else if (ch === "}" || ch === "]") {
        if (--depth === 0) {
          position++;
          break;
        }
      } else if (ch === "," || ch === ":") {
        if (++nodes > LIMITS.maxCells * 4) fail("max_cells", true);
      }
    }
    if (depth !== 0 || quoted) fail("invalid_file");
    const nonfiniteHolders = new Set<object>();
    let item: Record<string, ImportSampleValue>;
    try {
      item = JSON.parse(
        text.slice(start, position),
        function (this: object, key: string, value: unknown, context?: { source?: string }) {
          if (typeof value === "number") {
            if (!Number.isFinite(value)) {
              if (!context?.source) throw new Error("invalid number");
              nonfiniteHolders.add(this);
            }
            if (!context?.source && Number.isInteger(value) && !Number.isSafeInteger(value))
              throw new Error("unsafe number");
          }
          return value;
        }
      ) as Record<string, ImportSampleValue>;
    } catch {
      return fail("invalid_file");
    }
    if ([...nonfiniteHolders].some((holder) => holder !== item)) fail("invalid_file");
    records.push(item);
    sources.push(numericSources);
    for (const key of Object.keys(item)) {
      if (!seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    }
    checkLimits(records.length, keys.length);
    whitespace();
    if (text[position] === ",") {
      position++;
      whitespace();
      if (text[position] === "]") fail("invalid_file");
    } else if (text[position] !== "]") fail("invalid_file");
  }
  position++;
  whitespace();
  if (position !== text.length) fail("invalid_file");
  const labels = uniqueLabels(keys);
  return {
    sheet: null,
    range: { kind: "json", firstIndex: 0, lastIndex: records.length ? records.length - 1 : null },
    fields: keys.map((key, index) => ({ key, label: labels[index]! })),
    records: records.map((item, index) => ({
      location: { kind: "json", index },
      nativeNumbers: new Map(Array.from(sources[index]!.keys(), (key) => [key, item[key] as number])),
      cells: keys.map((key) => (Object.hasOwn(item, key) ? (sources[index]!.get(key) ?? item[key]) : undefined)),
    })),
  };
}

export { selectJson };
