import { validateBlockAttrs, validateCanvasBlock } from "docblocks-core";
import type { Block, CanvasRef, ConnectorAttrs, Geometry } from "docblocks-core";

import { DEFAULT_CANVAS_ITEM_SIZE } from "../geometry/constants";
import { snapGrid, snapSize } from "../grid";
import { gridPort } from "../grid-ports";

type Patch = {
  id: string;
  geometry?: Partial<Geometry>;
  attrs?: Partial<Pick<ConnectorAttrs, "start" | "end" | "points" | "sectors">>;
};

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function geometryPatch(block: Block): Partial<Geometry> | undefined {
  const geometry = block.geometry;
  if (!record(geometry) || ![geometry.x, geometry.y, geometry.w, geometry.h].every(finite)) return undefined;
  const pen = block.type === "shape" && record(block.attrs) && Array.isArray(block.attrs.points);
  const patch: Partial<Geometry> = {};
  for (const key of ["x", "y", "w", "h"] as const) {
    const value = geometry[key];
    if (!finite(value) || (pen && (key === "w" || key === "h"))) continue;
    const next = key === "x" || key === "y" ? snapGrid(value) : snapSize(value);
    if (value !== next) patch[key] = next;
  }
  return Object.keys(patch).length ? patch : undefined;
}

function point(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length !== 2 || !finite(value[0]) || !finite(value[1])) return null;
  return [snapGrid(value[0]), snapGrid(value[1])];
}

function endpoint(value: unknown, boxes: Map<string, Geometry>): CanvasRef | undefined {
  if (!record(value)) return undefined;
  if (typeof value.blockId === "string" && value.docId === undefined) {
    const box = boxes.get(value.blockId);
    if (!box || !finite(value.portT) || !["north", "east", "south", "west"].includes(String(value.port)))
      return undefined;
    const next = gridPort(value as CanvasRef, box);
    return next === value ? undefined : next;
  }
  if (value.blockId !== undefined || value.docId !== undefined || !finite(value.x) || !finite(value.y))
    return undefined;
  const x = snapGrid(value.x),
    y = snapGrid(value.y);
  return x === value.x && y === value.y ? undefined : ({ ...value, x, y } as CanvasRef);
}

function validConnectorAttrs(attrs: Record<string, unknown>, keys: string[]): boolean {
  const errors = validateBlockAttrs("connector", attrs, true, new Set(keys));
  validateCanvasBlock("connector", { type: "connector", attrs }, "connector", errors);
  return errors.length === 0;
}

function connectorPatch(block: Extract<Block, { type: "connector" }>, boxes: Map<string, Geometry>): Patch["attrs"] {
  if (!record(block.attrs)) return undefined;
  const attrs: NonNullable<Patch["attrs"]> = {};
  for (const key of ["start", "end"] as const) {
    const next = endpoint(block.attrs[key], boxes);
    if (next) attrs[key] = next;
  }
  if (Array.isArray(block.attrs.points) && block.attrs.points.every((value) => point(value) !== null)) {
    let changed = false;
    const points = block.attrs.points.map((old) => {
      const next = point(old);
      if (!next || (next[0] === old[0] && next[1] === old[1])) return old;
      changed = true;
      return next;
    });
    if (changed) attrs.points = points;
  }
  if (
    Array.isArray(block.attrs.sectors) &&
    block.attrs.sectors.every(
      (value) =>
        record(value) &&
        (value.axis === "h" || value.axis === "v") &&
        finite(value.offset) &&
        point(value.from) !== null &&
        point(value.to) !== null
    )
  ) {
    let changed = false;
    const sectors = block.attrs.sectors.map((old) => {
      if (!record(old) || (old.axis !== "h" && old.axis !== "v") || !finite(old.offset)) return old;
      const from = point(old.from),
        to = point(old.to);
      if (!from || !to) return old;
      const offset = snapGrid(old.offset);
      const axis = old.axis === "h" ? 1 : 0;
      from[axis] = offset;
      to[axis] = offset;
      if (
        offset === old.offset &&
        from[0] === old.from[0] &&
        from[1] === old.from[1] &&
        to[0] === old.to[0] &&
        to[1] === old.to[1]
      )
        return old;
      changed = true;
      return { ...old, offset, from, to };
    });
    if (changed) attrs.sectors = sectors as ConnectorAttrs["sectors"];
  }
  const keys = Object.keys(attrs);
  return keys.length && validConnectorAttrs({ ...block.attrs, ...attrs }, keys) ? attrs : undefined;
}

function normalizeGrid(blocks: Record<string, Block>, rootId: string, rootChildren: readonly string[]): Patch[] {
  const patches = new Map<string, Patch>();
  const addGeometry = (id: string) => {
    const block = blocks[id];
    if (!block) return;
    const geometry = geometryPatch(block);
    if (geometry) patches.set(id, { id, geometry });
  };
  addGeometry(rootId);
  for (const surfaceId of rootChildren) {
    const surface = blocks[surfaceId];
    if (surface?.type !== "surface" || !Array.isArray(surface.children)) continue;
    const boxes = new Map<string, Geometry>();
    for (const id of surface.children) {
      const block = blocks[id];
      if (!block) continue;
      addGeometry(id);
      const fallback = { x: 0, y: 0, w: DEFAULT_CANVAS_ITEM_SIZE, h: DEFAULT_CANVAS_ITEM_SIZE };
      const box = { ...(block.geometry ?? fallback), ...patches.get(id)?.geometry };
      if (finite(box.x) && finite(box.y) && finite(box.w) && finite(box.h) && box.w > 0 && box.h > 0)
        boxes.set(id, box as Geometry);
    }
    for (const id of surface.children) {
      const block = blocks[id];
      if (block?.type !== "connector") continue;
      const attrs = connectorPatch(block, boxes);
      if (attrs) patches.set(id, { ...patches.get(id), id, attrs });
    }
  }
  return [...patches.values()];
}

export { normalizeGrid };
