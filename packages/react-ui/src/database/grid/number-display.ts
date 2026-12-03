/** The number column's display's stand: the input's step (the explicit
 * `decimals`'s `10^-decimals` step, the integer types' "1") and the
 * display's format attributes (the explicit digits' fixed format; the
 * float types without the explicit digits stand the RAW value). */
import type { BridgeColumn } from "../bridge";
import type { NumberFormatAttrs } from "../number-format";

/** The integer column types (the exact digits; the float types stand the
 *  fractional stand unless the explicit `decimals` says otherwise). */
const INTEGER_NUMBER_TYPES = ["integer", "int", "smallint", "bigint"];

/** The number input's step stand: the explicit `decimals` stands the
 *  `10^-decimals` step; the absent stand follows the integer types only
 *  (the float types stand no step — the 0.5 must be typeable). */
function numberStepFor(column: BridgeColumn): string | undefined {
  if (column.decimals !== undefined) {
    const decimals = Math.max(0, Math.min(10, Math.trunc(Number(column.decimals)) || 0));
    return decimals === 0 ? "1" : String(10 ** -decimals);
  }
  const base = column.type.replace(/\[\]$/, "").trim();
  return INTEGER_NUMBER_TYPES.includes(base) ? "1" : undefined;
}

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

export { INTEGER_NUMBER_TYPES, numberDisplayAttrs, numberStepFor };
