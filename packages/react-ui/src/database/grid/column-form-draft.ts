import type { AddColumnFormDraft, AddColumnTypeEntry } from "./models";

function emptyColumnForm(entry: AddColumnTypeEntry, name: string): AddColumnFormDraft {
  return {
    key: entry.key,
    type: entry.type,
    name,
    numberKind: entry.numberKind,
    decimals: entry.numberKind === "decimal" ? 2 : 0,
    thousands: false,
    prefix: "",
    suffix: "",
    allowNegative: true,
    refKind: entry.refKind,
    refMany: entry.refMany,
    refPick: "",
    newTableName: "",
  };
}

export { emptyColumnForm };
