import { BridgeError } from "docblocks-react-ui";

import { LIMITS, UNCACHED } from "./constants";
import type { GridRecord, SourceCell } from "./models";
import { dateStyles, dateValue } from "./xlsx-dates";
import { readZip } from "./zip";

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const MAX_ROW = 1_048_576;
const MAX_COLUMN = 16_384;
const MAX_MERGE_CHECKS = 10_000_000;

function invalid(): never {
  throw new BridgeError("validation", "Invalid XLSX file.");
}
function limit(reason: string): never {
  throw new BridgeError("limit_exceeded", "The workbook exceeds the import limits.", { details: { reason } });
}

function documentAt(files: Map<string, Uint8Array<ArrayBuffer>>, path: string): Document {
  const bytes = files.get(path);
  if (!bytes) return invalid();
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) return invalid();
  // Bound DOM expansion before materializing nodes. Physical coordinates do
  // not determine the size of the selected import range.
  let tags = 0;
  for (const char of text) if (char === "<" && ++tags > 8 * LIMITS.maxCells) limit("max_cells");
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) return invalid();
  return doc;
}

function elements(node: Document | Element, name: string): Element[] {
  return Array.from(node.getElementsByTagNameNS(MAIN, name));
}

function coordinate(ref: string): [number, number] {
  const match = /^\$?([A-Z]{1,3})\$?([1-9][0-9]*)$/.exec(ref);
  if (!match || !match[1] || !match[2]) return invalid();
  let col = 0;
  for (const char of match[1]) col = col * 26 + char.charCodeAt(0) - 64;
  const row = Number(match[2]);
  if (!Number.isSafeInteger(row)) return invalid();
  if (col > MAX_COLUMN || row > MAX_ROW) return invalid();
  return [row, col - 1];
}

function targetPath(target: string): string {
  if (target.includes("\\") || target.includes("?") || target.includes("#") || target.includes(":")) return invalid();
  const parts: string[] = target.startsWith("/") ? [] : ["xl"];
  for (const part of target.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return invalid();
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}

function readSheet(
  doc: Document,
  shared: string[],
  budget: { text: number; cells: number },
  styles: Set<number>,
  date1904: boolean,
  collect: boolean
): GridRecord[] {
  const merges = elements(doc, "mergeCell").map((el) => {
    const refs = (el.getAttribute("ref") ?? "").split(":");
    if (refs.length !== 2 || !refs[0] || !refs[1]) return invalid();
    const [r1, c1] = coordinate(refs[0]),
      [r2, c2] = coordinate(refs[1]);
    if (r2 < r1 || c2 < c1) return invalid();
    return [r1, c1, r2, c2] as const;
  });
  const cells = doc.getElementsByTagNameNS(MAIN, "c");
  budget.cells += cells.length;
  if (budget.cells > 2 * LIMITS.maxCells) limit("max_cells");
  if (merges.length * cells.length > MAX_MERGE_CHECKS) return limit("max_cells");
  const rows = new Map<number, SourceCell[]>();
  const dates = new Map<number, Set<number>>();
  const seen = new Set<string>();
  for (const cell of cells) {
    const [row, col] = coordinate(cell.getAttribute("r") ?? "");
    const key = `${row}:${col}`;
    if (seen.has(key)) return invalid();
    seen.add(key);
    if (
      merges.some(([r1, c1, r2, c2]) => row >= r1 && row <= r2 && col >= c1 && col <= c2 && (row !== r1 || col !== c1))
    )
      continue;
    const type = cell.getAttribute("t") ?? "n";
    const value = elements(cell, "v")[0]?.textContent;
    let parsed: SourceCell;
    if (
      elements(cell, "f").length &&
      (value === undefined || (type === "n" && value.trim() === "")) &&
      type !== "inlineStr"
    )
      parsed = UNCACHED;
    else if (type === "inlineStr")
      parsed = elements(cell, "is")
        .flatMap((node) => elements(node, "t"))
        .map((node) => node.textContent ?? "")
        .join("");
    else if (value === undefined) continue;
    else if (type === "b") {
      if (value !== "0" && value !== "1") return invalid();
      parsed = value === "1";
    } else if (type === "s") {
      if (!/^(0|[1-9][0-9]*)$/.test(value) || Number(value) >= shared.length) return invalid();
      parsed = shared[Number(value)];
    } else if (type === "n" || type === "str" || type === "e" || type === "d") {
      const style = cell.getAttribute("s");
      parsed =
        type === "n" && style !== null && /^(0|[1-9][0-9]*)$/.test(style) && styles.has(Number(style))
          ? dateValue(value, date1904)
          : value;
      if (collect && parsed !== value) {
        const columns = dates.get(row) ?? new Set<number>();
        columns.add(col);
        dates.set(row, columns);
      }
    } else return invalid();
    if (typeof parsed === "string") {
      budget.text += parsed.length;
      if (budget.text > LIMITS.maxExpandedBytes) return limit("max_cells");
    }
    if (!collect) continue;
    const record = rows.get(row) ?? [];
    record[col] = parsed;
    rows.set(row, record);
  }
  return [...rows]
    .sort(([a], [b]) => a - b)
    .map(([row, cells]) => {
      const dateColumns = dates.get(row);
      return dateColumns ? { row, cells, dateColumns } : { row, cells };
    });
}

interface Workbook {
  keys(): IterableIterator<string>;
  get(name: string): GridRecord[] | undefined;
}

async function readWorkbook(bytes: Uint8Array<ArrayBuffer>): Promise<Workbook> {
  const files = await readZip(bytes);
  const workbook = documentAt(files, "xl/workbook.xml");
  const rels = documentAt(files, "xl/_rels/workbook.xml.rels");
  const relationships = new Map<string, string>();
  for (const rel of Array.from(rels.getElementsByTagNameNS(PACKAGE_REL, "Relationship"))) {
    const id = rel.getAttribute("Id"),
      target = rel.getAttribute("Target");
    if (!id || !target || relationships.has(id)) return invalid();
    if (rel.getAttribute("TargetMode") !== "External" && rel.getAttribute("Type") === `${REL}/worksheet`)
      relationships.set(id, targetPath(target));
  }
  const shared = files.has("xl/sharedStrings.xml")
    ? elements(documentAt(files, "xl/sharedStrings.xml"), "si").map((si) =>
        elements(si, "t")
          .map((t) => t.textContent ?? "")
          .join("")
      )
    : [];
  const styles = dateStyles(files.has("xl/styles.xml") ? documentAt(files, "xl/styles.xml") : undefined);
  const date1904 = /^(1|true)$/.test(elements(workbook, "workbookPr")[0]?.getAttribute("date1904") ?? "");
  const result = new Map<string, Uint8Array<ArrayBuffer>>();
  const budget = { text: 0, cells: 0 };
  const usedPaths = new Set<string>();
  for (const sheet of elements(workbook, "sheet")) {
    const name = sheet.getAttribute("name"),
      id = sheet.getAttributeNS(REL, "id");
    const path = id && relationships.get(id);
    if (!name || !path || result.has(name) || usedPaths.has(path)) return invalid();
    usedPaths.add(path);
    readSheet(documentAt(files, path), shared, budget, styles, date1904, false);
    result.set(name, files.get(path)!);
  }
  if (!result.size) return invalid();
  return stagedWorkbook(result, shared, styles, date1904);
}

function stagedWorkbook(
  result: Map<string, Uint8Array<ArrayBuffer>>,
  shared: string[],
  styles: Set<number>,
  date1904: boolean
): Workbook {
  return {
    keys: () => result.keys(),
    get(name) {
      const data = result.get(name);
      if (!data) return undefined;
      return readSheet(
        documentAt(new Map([[name, data]]), name),
        shared,
        { text: 0, cells: 0 },
        styles,
        date1904,
        true
      );
    },
  };
}

export { readWorkbook };
export type { Workbook };
