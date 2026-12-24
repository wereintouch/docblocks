import { BridgeError } from "docblocks-react-ui";
import type { ImportSettings, StagedImport } from "docblocks-react-ui";

import { LIMITS } from "./constants";
import type { ImportSelection } from "./models";
import { fail, readCsv, selectGrid, selectJson } from "./select";
import { readWorkbook } from "./xlsx";
import type { Workbook } from "./xlsx";

interface Source {
  staged: StagedImport;
  bytes: Uint8Array<ArrayBuffer>;
  workbook?: Workbook;
}

function checkSize(size: number) {
  if (size > LIMITS.maxFileBytes)
    throw new BridgeError("payload_too_large", "Import file too large.", { details: { reason: "max_file_bytes" } });
}

async function stageSource(file: File, previous?: Source): Promise<Source> {
  checkSize(file.size);
  const format = file.name.split(".").at(-1)?.toLowerCase();
  if (format !== "csv" && format !== "json" && format !== "xlsx") fail("invalid_file");
  const bytes = new Uint8Array(await file.arrayBuffer());
  checkSize(bytes.length);
  if (previous) {
    if (
      previous.staged.defaults.format !== format ||
      previous.bytes.length !== bytes.length ||
      !bytes.every((byte, i) => byte === previous.bytes[i])
    )
      throw new BridgeError("idempotency_conflict", "The upload request has changed.");
    return previous;
  }
  const range = { header: { kind: "auto" } } as const;
  const workbook = format === "xlsx" ? await readWorkbook(bytes) : undefined;
  const sheets = Array.from(workbook?.keys() ?? [], (name) => ({ id: name, name }));
  const defaults: ImportSettings =
    format === "xlsx"
      ? { format, sheet: sheets[0]!.id, range }
      : format === "csv"
        ? { format, encoding: "utf-8", range }
        : { format };
  return { bytes, workbook, staged: { sourceId: crypto.randomUUID(), limits: LIMITS, sheets, defaults } };
}

function selectSource(source: Source, settings: ImportSettings): ImportSelection {
  if (settings?.format !== source.staged.defaults.format) fail("invalid_settings");
  switch (settings.format) {
    case "csv":
      return selectGrid(readCsv(source.bytes, settings), settings);
    case "json":
      return selectJson(source.bytes);
    case "xlsx": {
      const records = source.workbook?.get(settings.sheet);
      if (!records) fail("invalid_sheet");
      return selectGrid(records, settings);
    }
  }
}

export { selectSource, stageSource };
export type { Source };
