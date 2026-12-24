import { useContext } from "react";

import type { BridgeColumn } from "../../bridge";
import { LinkedRowContext } from "../linked-row-context";
import { type RefTableData, refEntryKey, refEntryOf } from "../use-ref-tables";
import { RefValueChips } from "./RefValueChips";

interface Props {
  column: BridgeColumn;
  data?: RefTableData;
  value: unknown;
  lines?: number | "all";
  fallback?: string;
}

function RowLinkChips({ column, data, value, lines, fallback }: Props) {
  const open = useContext(LinkedRowContext);
  const entry = refEntryOf(column);
  const values = (Array.isArray(value) ? value : [value]).filter(
    (id): id is string => typeof id === "string" && id !== ""
  );
  const options = values.map((id) => ({ value: id, label: data?.displays[id] || fallback || id }));
  const link = (rowId: string) => {
    if (!entry || !open || !data?.target?.rows.has(rowId) || data.approval?.aborted) return;
    return () => open({ catalog: refEntryKey(entry), rowId });
  };
  return (
    <RefValueChips
      values={values}
      options={options}
      loading={data?.loading && !data.denied}
      link={link}
      lines={lines}
      fade={lines !== undefined && column.refMany}
    />
  );
}
export { RowLinkChips };
