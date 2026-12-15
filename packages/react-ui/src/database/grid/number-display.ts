/** The number column's display's stand: the integer types' catalog and
 * the display's format attributes (the explicit digits' fixed format; the
 * float types without the explicit digits stand the RAW value). */
import type { BridgeColumn } from "../bridge";
import { type NumberFormatAttrs, formatExactNumberValue, formatNumberValue } from "../number-format";

/** The integer column types (the exact digits; the float types stand the
 *  fractional stand unless the explicit `decimals` says otherwise). */
const INTEGER_NUMBER_TYPES = ["integer", "int", "smallint", "bigint"];

/** The display's attributes stand: the explicit `decimals` (or the
 *  integer stand) takes the fixed-digit format; the float types without
 *  the explicit digits stand the RAW value (no rounding — the display
 *  must not lose the value's own stand). */
function numberDisplayAttrs(column: BridgeColumn): NumberFormatAttrs {
  const base = column.type.replace(/\[\]$/, "").trim();
  const integerish = column.decimals !== undefined || INTEGER_NUMBER_TYPES.includes(base) || base === "number";
  return {
    decimals: integerish ? (column.decimals ?? 0) : null,
    thousands: column.thousands,
    prefix: column.prefix,
    suffix: column.suffix,
  };
}

function numberCellDisplay(column: BridgeColumn, raw: string): string {
  if (column.exactNumber !== undefined) return formatExactNumberValue(raw, column.exactNumber, column);
  const numeric = raw === "" ? null : Number(raw);
  return numeric !== null && Number.isFinite(numeric) ? formatNumberValue(numeric, numberDisplayAttrs(column)) : raw;
}

export { INTEGER_NUMBER_TYPES, numberCellDisplay, numberDisplayAttrs };
