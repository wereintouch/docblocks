import * as Y from "yjs";

import { deriveSurfaceZIndex } from "./commands/z-order";
import { rawBlockMap } from "./layout/owned-children";

function attachCanvasChanges(ydoc: Y.Doc, report: (id: string) => void): () => void {
  const blocks = ydoc.getMap("blocks");
  const surfaces = new Map<string, Map<string, number>>();
  const owners = new Map<string, string>();
  const refresh = (id: string, notify: boolean): void => {
    const previous = surfaces.get(id) ?? new Map<string, number>();
    const next =
      rawBlockMap(ydoc, id)?.get("type") === "surface" ? deriveSurfaceZIndex(ydoc, id) : new Map<string, number>();
    for (const child of previous.keys()) if (owners.get(child) === id) owners.delete(child);
    for (const child of next.keys()) owners.set(child, id);
    if (notify) {
      for (const child of new Set([...previous.keys(), ...next.keys()])) {
        if (previous.get(child) !== next.get(child)) report(child);
      }
    }
    if (rawBlockMap(ydoc, id)?.get("type") === "surface") surfaces.set(id, next);
    else surfaces.delete(id);
  };
  blocks.forEach((block, id) => {
    if (block instanceof Y.Map && block.get("type") === "surface") refresh(id, false);
  });
  const observe = (events: Y.YEvent<Y.AbstractType<unknown>>[]): void => {
    const affected = new Set<string>();
    const consider = (id: string): void => {
      if (surfaces.has(id) || rawBlockMap(ydoc, id)?.get("type") === "surface") affected.add(id);
      const oldOwner = owners.get(id);
      if (oldOwner !== undefined) affected.add(oldOwner);
      const block = rawBlockMap(ydoc, id);
      const parent = block?.get("parent");
      if (typeof parent === "string" && rawBlockMap(ydoc, parent)?.get("type") === "surface") affected.add(parent);
    };
    for (const event of events) {
      const path = event.path;
      if (path.length === 0) {
        event.keys.forEach((_change, id) => consider(id));
      } else if (typeof path[0] === "string") {
        if (
          (path.length === 1 &&
            (event.keys.has("children") ||
              event.keys.has("parent") ||
              event.keys.has("type") ||
              event.keys.has("attrs"))) ||
          (path.length === 2 && (path[1] === "children" || (path[1] === "attrs" && event.keys.has("zIndex"))))
        )
          consider(path[0]);
      }
    }
    for (const id of affected) refresh(id, true);
  };
  blocks.observeDeep(observe);
  return () => blocks.unobserveDeep(observe);
}

export { attachCanvasChanges };
