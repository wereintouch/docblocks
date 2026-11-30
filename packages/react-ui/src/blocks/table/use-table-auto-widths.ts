/** The table's auto-sizing stand: a table with no stored column widths
 * (the import / the paste stand) sizes its columns to the header text (one
 * line, the minimum floor) and stretches the sum to the container's content
 * width; a table with stored widths stands the doc's widths (the explicit
 * stand takes priority). The stand is view state only — no doc write (the
 * first seam gesture materializes the layout over the seam's commit). */
import { useStore } from "zustand";

import { useLayoutEffect, useMemo, useState } from "react";
import type { RefObject } from "react";

import type { BlockId, TableBlock as TableBlockType } from "docblocks-core";

import type { EditorStore } from "../../state/models";
import { HANDLE_ZONE } from "./constants";
import { autoTableWidths, headerColumnTexts } from "./table-auto-widths";

// The measurement's fallbacks (the tokens' stands over the absent style).
const FALLBACK_FONT_FAMILY = "Inter, sans-serif";
const FALLBACK_FONT_SIZE_PX = 16;
const FALLBACK_FONT_WEIGHT = "400";
const FALLBACK_CELL_PADDING_X = 8;
const FALLBACK_BORDER_WIDTH = 1;

/** The measuring canvas (one per page — the 2D context's `measureText`). */
let measureContext: CanvasRenderingContext2D | null | undefined;

/** The text's width in the given font (the canvas's `measureText` — the
 * DOM's rendering stand without the layout). */
function measuredTextWidth(text: string, font: string): number {
  if (typeof document === "undefined" || text === "") return 0;
  if (measureContext === undefined) {
    const canvas = document.createElement("canvas");
    measureContext = canvas.getContext("2d") ?? null;
  }
  const ctx = measureContext;
  if (ctx === null) return 0;
  ctx.font = font;
  // The DOM's rendering collapses the whitespace runs; the measurement
  // stands the same (a raw canvas measure would keep them).
  return ctx.measureText(text.replace(/\s+/g, " ").trim()).width;
}

/** The cell padding's x component (the token's `y x` stand; the single
 * value stands both axes). */
function cellPaddingXOf(value: string): number {
  const parts = value
    .trim()
    .split(/\s+/)
    .filter((part) => part !== "");
  const of = (part: string): number => {
    const parsed = Number.parseFloat(part);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  if (parts.length === 0) return FALLBACK_CELL_PADDING_X;
  return parts.length === 1 ? of(parts[0]!) : of(parts[1]!);
}

interface UseTableAutoWidthsDeps {
  /** The per-instance store (the header text's reactive read). */
  store: EditorStore;
  /** The table's id. */
  id: BlockId;
  /** The table's snapshot (the explicit-widths' stand reads its attr). */
  block: TableBlockType;
  /** The table's root element (the container's width stands its content box). */
  rootRef: RefObject<HTMLDivElement | null>;
}

/**
 * The auto-sized widths over a widthless table (null = no stand: an
 * explicit-widths table or an unmeasurable stand). The container's width
 * reads the block's root (it spans the page column's content — the
 * consumer's width override stands, the token's value does not); the
 * header's font reads the root's computed style (the cells inherit the
 * editor's text font — no per-cell override stands), over the editor
 * fonts' readiness re-stand.
 */
function useTableAutoWidths({ store, id, block, rootRef }: UseTableAutoWidthsDeps): number[] | null {
  const explicit = block.attrs?.columnWidths !== undefined;
  // The header text's reactivity (the store's snapshots — a header edit
  // stands the widths' re-stand; the joined string stands the stable key).
  const headerKey = useStore(store, (state) => {
    if (explicit) return "";
    const table = state.blocks[id];
    if (table === undefined || table.type !== "table") return "";
    return headerColumnTexts(state.blocks, table).join("\u0000");
  });
  const [containerWidth, setContainerWidth] = useState(0);
  const [textWidths, setTextWidths] = useState<number[] | null>(null);
  const [fontReady, setFontReady] = useState(0);

  // The container's width (the ResizeObserver's stand; the absent runtime
  // — the jsdom's test stand — keeps the unmeasured zero). The target is
  // the width the table's box fits the frame without the scroll: the
  // table's box stands after the handle's band (the frame's left padding)
  // and the collapsed border's width over the style's stand (the frame's
  // right edge stands the content's right edge — no 1 px's scroll).
  useLayoutEffect(() => {
    if (explicit) return;
    const el = rootRef.current;
    if (el === null || typeof ResizeObserver === "undefined") return;
    const measure = (): void => {
      const border = Number.parseFloat(getComputedStyle(el).getPropertyValue("--docblocks-table-border-width")) || 0;
      setContainerWidth(el.clientWidth - HANDLE_ZONE - border);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [rootRef, explicit]);

  // The editor fonts' readiness: a measurement over the fallback face
  // stands the re-measure when the webfont's load lands.
  useLayoutEffect(() => {
    if (explicit) return;
    if (typeof document === "undefined" || document.fonts === undefined) return;
    let cancelled = false;
    void document.fonts.ready
      .then(() => {
        if (!cancelled) setFontReady((tick) => tick + 1);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [explicit]);

  // The header texts' measurement (the canvas's `measureText` over the
  // root's computed font + the cell box's overhead — the padding pair +
  // the border; the token's values stand the consumer's override). The
  // measurement does not depend on the container's size — the stretch's
  // math stands the width at render time. The runtime's ResizeObserver's
  // presence is the layout runtime's gate (the jsdom's test stand skips it
  // — the container's width stands no measurement there).
  useLayoutEffect(() => {
    if (explicit) return;
    if (typeof ResizeObserver === "undefined") return;
    const el = rootRef.current;
    if (el === null) return;
    const blocks = store.getState().blocks;
    const table = blocks[id];
    if (table === undefined || table.type !== "table") return;
    const style = getComputedStyle(el);
    const fontFamily = style.fontFamily !== "" ? style.fontFamily : FALLBACK_FONT_FAMILY;
    const fontSize = Number.parseFloat(style.fontSize) || FALLBACK_FONT_SIZE_PX;
    const fontWeight = style.fontWeight !== "" ? style.fontWeight : FALLBACK_FONT_WEIGHT;
    const font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    const overhead =
      2 * cellPaddingXOf(style.getPropertyValue("--docblocks-table-cell-padding")) +
      (Number.parseFloat(style.getPropertyValue("--docblocks-table-border-width")) || FALLBACK_BORDER_WIDTH);
    setTextWidths(headerColumnTexts(blocks, table).map((text) => measuredTextWidth(text, font) + overhead));
  }, [store, id, explicit, fontReady, headerKey, rootRef]);

  return useMemo(() => {
    if (explicit || containerWidth <= 0 || textWidths === null) return null;
    return autoTableWidths(textWidths, containerWidth);
  }, [explicit, textWidths, containerWidth]);
}

export { useTableAutoWidths };
