import type { DatabaseSummary } from "docblocks-core";

import { isCanonicalInteger, isCanonicalNumeric } from "../../formula";
import type { BridgeColumn } from "./grid-types";

const NUMBER_SUMMARY_OPS = [
  "max",
  "min",
  "average",
  "sum",
  "median",
] as const satisfies readonly DatabaseSummary["op"][];
type NumberSummaryOp = (typeof NUMBER_SUMMARY_OPS)[number];
const SUMMARY_DIVISION_SCALE = 18;

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function classicMedian(values: number[]): number | null {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  const upper = values[middle];
  if (upper === undefined) return null;
  if (values.length % 2 !== 0) return upper;
  const lower = values[middle - 1] ?? upper;
  const sum = lower + upper;
  return Number.isFinite(sum) ? sum / 2 : lower / 2 + upper / 2;
}

function classicAverage(values: number[]): number {
  const sum = values.reduce((total, value) => total + value, 0);
  if (Number.isFinite(sum)) return sum / values.length;
  // Scaling keeps the mean finite even when the intermediate sum overflows.
  const scale = values.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  const scaledSum = values.reduce((total, value) => total + value / scale, 0);
  return (scaledSum / values.length) * scale;
}

function summarizeClassicNumbers(raw: readonly unknown[], op: NumberSummaryOp): number | null {
  const values = raw.filter(finiteNumber);
  const first = values[0];
  if (first === undefined) return op === "sum" ? 0 : null;
  switch (op) {
    case "max":
      return values.reduce((max, value) => Math.max(max, value), first);
    case "min":
      return values.reduce((min, value) => Math.min(min, value), first);
    case "average":
      return classicAverage(values);
    case "sum": {
      const sum = values.reduce((total, value) => total + value, 0);
      return Number.isFinite(sum) ? sum : null;
    }
    case "median":
      return classicMedian(values);
  }
}

function summaryDecimal(unscaled: bigint, scale: number): string {
  if (scale === 0 || unscaled === 0n) return unscaled.toString();
  const sign = unscaled < 0n ? "-" : "";
  const magnitude = (unscaled < 0n ? -unscaled : unscaled).toString().padStart(scale + 1, "0");
  const whole = magnitude.slice(0, -scale);
  const fraction = magnitude.slice(-scale).replace(/0+$/, "");
  return sign + whole + (fraction === "" ? "" : `.${fraction}`);
}

/** Rounds the quotient once, independently of the input scale or magnitude. */
function divideSummaryDecimal(unscaled: bigint, scale: number, divisor: bigint): string {
  const shift = SUMMARY_DIVISION_SCALE - scale;
  const magnitude = unscaled < 0n ? -unscaled : unscaled;
  const numerator = shift >= 0 ? magnitude * 10n ** BigInt(shift) : magnitude;
  const denominator = shift < 0 ? divisor * 10n ** BigInt(-shift) : divisor;
  const quotient = numerator / denominator;
  const rounded = (numerator % denominator) * 2n >= denominator ? quotient + 1n : quotient;
  return summaryDecimal(unscaled < 0n ? -rounded : rounded, SUMMARY_DIVISION_SCALE);
}

function exactMedian(values: bigint[], scale: number): string | null {
  values.sort((a, b) => {
    if (a < b) return -1;
    return a > b ? 1 : 0;
  });
  const middle = Math.floor(values.length / 2);
  const upper = values[middle];
  if (upper === undefined) return null;
  if (values.length % 2 !== 0) return summaryDecimal(upper, scale);
  return divideSummaryDecimal((values[middle - 1] ?? upper) + upper, scale, 2n);
}

function summarizeExactNumbers(
  raw: readonly unknown[],
  op: NumberSummaryOp,
  kind: NonNullable<BridgeColumn["exactNumber"]>
): string | null {
  const isCanonical = kind === "integer" ? isCanonicalInteger : isCanonicalNumeric;
  const decimals: { digits: string; scale: number }[] = [];
  let scale = 0;
  for (const value of raw) {
    if (typeof value !== "string" || !isCanonical(value)) continue;
    const point = value.indexOf(".");
    const places = point === -1 ? 0 : value.length - point - 1;
    decimals.push({ digits: value.replace(".", ""), scale: places });
    scale = Math.max(scale, places);
  }
  // Align the entire population at a single scale without imposing the wire bounds on aggregate results.
  const values = decimals.map((value) => BigInt(value.digits) * 10n ** BigInt(scale - value.scale));
  const first = values[0];
  if (first === undefined) return op === "sum" ? "0" : null;
  switch (op) {
    case "max":
      return summaryDecimal(
        values.reduce((max, value) => (value > max ? value : max), first),
        scale
      );
    case "min":
      return summaryDecimal(
        values.reduce((min, value) => (value < min ? value : min), first),
        scale
      );
    case "average":
      return divideSummaryDecimal(
        values.reduce((sum, value) => sum + value, 0n),
        scale,
        BigInt(values.length)
      );
    case "sum":
      return summaryDecimal(
        values.reduce((sum, value) => sum + value, 0n),
        scale
      );
    case "median":
      return exactMedian(values, scale);
  }
}

function summarizeNumbers(
  raw: readonly unknown[],
  op: NumberSummaryOp,
  kind: BridgeColumn["exactNumber"]
): number | string | null {
  return kind === undefined ? summarizeClassicNumbers(raw, op) : summarizeExactNumbers(raw, op, kind);
}

export { NUMBER_SUMMARY_OPS, summarizeNumbers };
