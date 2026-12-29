import type { BridgeColumn } from "../bridge";
import { ADD_COLUMN_TYPES } from "./constants";

function columnTypeLabel(
  { type, refKind, refMany }: Pick<BridgeColumn, "type" | "refKind" | "refMany">,
  t: (key: string) => string
): string {
  const entry = ADD_COLUMN_TYPES.find((entry) => {
    if (entry.refKind !== refKind) return false;
    return refKind === undefined ? entry.type === type : (entry.refMany ?? false) === (refMany ?? false);
  });
  return entry ? t(entry.labelKey) : type;
}

export { columnTypeLabel };
