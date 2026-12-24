/**
 * The canvas block entries of the registry (v2). Kept in a sibling module
 * (the registry's single Record is assembled from the v1 entries and this
 * table); `BlockSpec` is a type-only import, so there is no runtime cycle.
 */
import { SURFACE_ELEMENT_TYPES } from "./block-type-lists";
import type { BlockType } from "./block-union";
import type { BlockSpec } from "./registry";

const CANVAS_BLOCK_SPECS: Pick<
  Record<BlockType, BlockSpec>,
  "surface" | "shape" | "connector" | "frame" | "canvas-text" | "group"
> = {
  surface: {
    content: false,
    children: true,
    rows: false,
    childrenTypes: SURFACE_ELEMENT_TYPES,
    // Z-ORDER semantics: for a surface the children order is the Z-ORDER
    // (paint order), not the reading order — the only such case in the
    // schema (every other container's children order is the reading order).
    // The canvas elements (shape / connector / canvas-text / group /
    // frame) carry an explicit `zIndex` attr (dense 1..N, unique) that
    // mirrors this order;
    // a moveBlock within the surface's children is a z-order change.
  },
  shape: {
    content: false,
    children: false,
    rows: false,
    attrs: {
      variant: {
        kind: "enum",
        values: ["rect", "rounded", "ellipse", "diamond", "cylinder", "cloud"],
        required: true,
      },
      stroke: { kind: "string" },
      fill: { kind: "string" },
      strokeWidth: { kind: "number", positive: true },
      strokeStyle: { kind: "enum", values: ["solid", "dash", "dot"] },
      opacity: { kind: "number", min: 0, max: 1 },
      // A tuple shape ([x, y] pairs) the AttrSpec array kind cannot
      // express: the spec passes any array, the validator's canvas branch
      // checks the tuple shape.
      points: { kind: "array" },
      // The shape's TEXT (a plain string, soft breaks as \n — the shape
      // is not a text block, so no runs / marks: the style is uniform per
      // shape). Absent / empty — the shape stands textless.
      text: { kind: "string" },
      bold: { kind: "boolean" },
      textLinks: { kind: "array" },
      fontSize: { kind: "number", positive: true, min: 8, max: 512 },
      fontFamily: { kind: "string", nonEmpty: true },
      textColor: { kind: "string", hexColor: true },
      // The text's style (the weight x the slant): light (300) /
      // regular (400) / semibold (600), the upright / italic slant.
      textStyle: {
        kind: "enum",
        values: ["regular", "semibold", "light", "light-italic", "italic", "semibold-italic"],
      },
      textAlign: { kind: "enum", values: ["left", "center", "right"] },
      // The explicit z-order index (dense 1..N over the surface's canvas
      // elements; the order's mirror — the paint order, 1 = bottom).
      zIndex: { kind: "number", positive: true, integer: true },
    },
  },
  connector: {
    content: false,
    children: false,
    rows: false,
    attrs: {
      // Endpoint shapes (each of start / end): a weak block ref
      // { docId?, blockId? } with an optional port (the block's edge
      // midpoint), or a free point { x, y } in surface-local px (the
      // surface's center origin). The object spec cannot express the
      // "a ref or a free point" rule; the canvas validator branch does.
      start: {
        kind: "object",
        required: true,
        fields: {
          docId: { kind: "string", nonEmpty: true },
          blockId: { kind: "string", nonEmpty: true },
          port: { kind: "enum", values: ["north", "east", "south", "west"] },
          portT: { kind: "number" },
          x: { kind: "number" },
          y: { kind: "number" },
        },
      },
      end: {
        kind: "object",
        required: true,
        fields: {
          docId: { kind: "string", nonEmpty: true },
          blockId: { kind: "string", nonEmpty: true },
          port: { kind: "enum", values: ["north", "east", "south", "west"] },
          portT: { kind: "number" },
          x: { kind: "number" },
          y: { kind: "number" },
        },
      },
      points: { kind: "array" },
      // The user's fixed sectors (the parallel-drag's commitment — the
      // carrier line + the boundary's angles). The tuple / object's shape
      // is the validator's canvas branch's check (like points's);
      // the registry's spec lets through any array.
      sectors: { kind: "array" },
      label: { kind: "string" },
      bold: { kind: "boolean" },
      textLinks: { kind: "array" },
      // The line's shape (absent = "straight"): straight = the edge-to-
      // edge segment, orthogonal = the right-angled elbow, curved = the
      // bezier bow. Pure rendering data — the endpoints stay the block
      // refs (the line re-derives from the blocks' geometry).
      variant: { kind: "enum", values: ["straight", "orthogonal", "curved"] },
      strokeStyle: { kind: "enum", values: ["solid", "dash", "dot"] },
      // The line's style attrs: the color
      // is data (a hex string — like the shape's fill / stroke, the free
      // string kind: the consumer's data is not rewritten), the width is
      // the 1–4 px stand (the shape's border selector's parity), the
      // arrowhead's figure at each end (absent = no marker; the end
      // defaults to "arrow" at render, the start has no default).
      strokeColor: { kind: "string" },
      strokeWidth: { kind: "number", integer: true, min: 1, max: 4 },
      arrowHead: { kind: "enum", values: ["none", "arrow", "circle"] },
      arrowStart: { kind: "enum", values: ["none", "arrow", "circle"] },
      // The explicit z-order index (dense 1..N over the surface's canvas
      // elements; the order's mirror — the paint order, 1 = bottom). The
      // connector's line stands at its zIndex (over / under the shapes).
      zIndex: { kind: "number", positive: true, integer: true },
    },
  },
  // The frame: a childless region marker (the transparent box + the thin
  // border + the optional `title`'s chip — the canvas's figures stand
  // behind the box; the content's mirror stands on the page-frame block's
  // side). Two contexts, one type: the surface child is
  // the canvas frame (the optional `title` label, `frameId` is
  // forbidden), the root child is the page-frame block (the required
  // `frameId` weak reference to a canvas frame, `title` is forbidden) —
  // the context presence rules stand in the strict validator (they are
  // not expressible per-attr).
  frame: {
    content: false,
    children: false,
    rows: false,
    attrs: {
      title: { kind: "string" },
      bold: { kind: "boolean" },
      fontSize: { kind: "number", min: 8, max: 512 },
      textLinks: { kind: "array" },
      frameId: { kind: "string", nonEmpty: true },
      // The explicit z-order index (dense 1..N over the surface's canvas
      // elements; the order's mirror — the paint order, 1 = bottom).
      zIndex: { kind: "number", positive: true, integer: true },
    },
  },
  "canvas-text": {
    content: true,
    children: false,
    rows: false,
    attrs: {
      bold: { kind: "boolean" },
      fontSize: { kind: "number", positive: true },
      fontFamily: { kind: "string" },
      // The text style attrs (the shape's text parity): the color and the
      // weight x slant stand on the text wrapper at render.
      textColor: { kind: "string", hexColor: true },
      textStyle: {
        kind: "enum",
        values: ["regular", "semibold", "light", "light-italic", "italic", "semibold-italic"],
      },
      textAlign: { kind: "string" },
      // The explicit z-order index (dense 1..N over the surface's canvas
      // elements; the order's mirror — the paint order, 1 = bottom).
      zIndex: { kind: "number", positive: true, integer: true },
    },
  },
  // The canvas group (the container): the
  // members are weak refs to the surface's sibling blocks (the registry's
  // array + items checks the shape; the dangling member stands the lenient
  // read). The group carries its own geometry (a free box) + the optional
  // title (the empty-string convention) — the setGeometry command stands
  // the box.
  group: {
    content: false,
    children: false,
    rows: false,
    attrs: {
      members: { kind: "array", required: true, items: { kind: "string", nonEmpty: true } },
      bold: { kind: "boolean" },
      fontSize: { kind: "number", min: 8, max: 512 },
      textLinks: { kind: "array" },
      title: { kind: "string" },
      // The explicit z-order index (dense 1..N over the surface's canvas
      // elements; the order's mirror — the paint order, 1 = bottom).
      zIndex: { kind: "number", positive: true, integer: true },
    },
  },
};

export { CANVAS_BLOCK_SPECS };
