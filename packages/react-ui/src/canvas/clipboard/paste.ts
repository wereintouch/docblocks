/** The canvas clipboard's paste: the copy lands at the pointer (the mouse's
 * world position) over the target surface, the ids remap (the container's
 * membership and the connector's endpoints — the internal refs stand the
 * copy's ids, the external ones stand the free points at the offset position
 * with the frozen side), and the commit is ONE transact (one undo step, one
 * wire update): the auto-membership and the inserts stand or fall together.
 */
import type { BlockId, Doc } from "docblocks-core";

import { CanvasPasteError } from "../../shared/errors";
import { autoMembership } from "../membership";
import type { CanvasPoint } from "../viewport";
import { remapEndpoints } from "./grid-endpoints";
import { clipboardBox, clipboardDelta } from "./grid-layout";
import type { CanvasClipboard, ClipboardItem } from "./models";

/**
 * The paste: the copy's items land into the target surface (the append
 * order — the new blocks stand the surface's z-order tail, on top of the
 * existing) with the union-center delta (the copy's union box's center
 * seats at the pointer). The ids remap: the container's membership and
 * the connector's endpoints internal to the copy stand the copy's ids
 * (the port / the position stand), the external refs stand the free
 * points at the offset position (the frozen side stands the resolution's
 * normal — the direction's contract); the unresolvable ref stands as-is
 * (the broken line stays broken). One transact for the whole paste.
 *
 * Returns the new TOP-LEVEL ids (the paste's selection) or `null` (no
 * item landed — the doc refused the insert).
 */
function pasteCanvasItems(
  doc: Doc,
  clipboard: CanvasClipboard,
  targetSurface: BlockId,
  center: CanvasPoint
): BlockId[] | null {
  const { x: dx, y: dy } = clipboardDelta(clipboard, center);

  // The items' topological order (the original id with the item): a
  // container after its members (the membership remap stands the members'
  // new ids).
  const byId = new Map<BlockId, ClipboardItem>();
  for (const entry of clipboard.entries) byId.set(entry.id, entry.item);
  const order: { id: BlockId; item: ClipboardItem }[] = [];
  const done = new Set<BlockId>();
  const visit = (id: BlockId): void => {
    if (done.has(id)) return;
    const item = byId.get(id);
    if (item === undefined) return;
    done.add(id);
    if (item.type === "group") {
      for (const memberId of item.attrs.members) visit(memberId);
    }
    order.push({ id, item });
  };
  for (const id of clipboard.ids) visit(id);

  const idMap = new Map<BlockId, BlockId>();
  const copySet = new Set(clipboard.entries.map((entry) => entry.id));
  const topSet = new Set(clipboard.ids);
  const newTopIds: BlockId[] = [];
  try {
    doc.transact(() => {
      // The items land in two phases: the non-connectors first (the
      // container's membership remap stands the members' new ids — the
      // connectors are never members), the connectors after (the
      // endpoints' remap stands the COMPLETE idMap — the internal refs
      // stand the copy's ids). The geometry shifts with the same delta
      // (the setGeometry over the insert — the geometry is a block field,
      // not an attr).
      for (const { id: originalId, item } of order) {
        if (item.type === "connector") continue;
        const id = insertNonConnector(doc, item, targetSurface, idMap);
        if (item.type === "canvas-text" && item.content !== undefined) {
          // The runs land through the text command (one run per insert,
          // the marks stand — the insertBlock's fresh content is empty).
          let pos = 0;
          for (const run of item.content) {
            if (run.text === "") continue;
            doc.insertText(id, pos, run.text, run.marks);
            pos += run.text.length;
          }
        }
        if (item.geometry !== undefined || dx !== 0 || dy !== 0) {
          const box = clipboardBox(item);
          doc.setGeometry(id, { ...box, x: box.x + dx, y: box.y + dy });
        }
        idMap.set(originalId, id);
        if (topSet.has(originalId)) newTopIds.push(id);
      }
      for (const { id: originalId, item } of order) {
        if (item.type !== "connector") continue;
        const id = doc.insertBlock("connector", remapEndpoints(doc, item.attrs, originalId, copySet, idMap, dx, dy), {
          parent: targetSurface,
        });
        if (item.geometry !== undefined) {
          const box = clipboardBox(item);
          doc.setGeometry(id, { ...box, x: box.x + dx, y: box.y + dy });
        }
        idMap.set(originalId, id);
        if (topSet.has(originalId)) newTopIds.push(id);
      }
      // The auto-membership's candidates: the pasted shapes / texts that
      // stand outside the pasted groups (the fragment's own containers are
      // never the external homes — their membership stands as pasted).
      const pastedGroups = new Set<BlockId>();
      const nested = new Set<BlockId>();
      for (const { id: originalId, item } of order) {
        if (item.type !== "group") continue;
        const newId = idMap.get(originalId);
        if (newId !== undefined) pastedGroups.add(newId);
        for (const memberId of item.attrs.members) {
          const mapped = idMap.get(memberId);
          if (mapped !== undefined) nested.add(mapped);
        }
      }
      for (const [originalId, newId] of idMap) {
        const item = byId.get(originalId);
        if (item === undefined) continue;
        if (item.type !== "shape" && item.type !== "canvas-text" && item.type !== "image") continue;
        if (nested.has(newId)) continue;
        autoMembership(doc, newId, pastedGroups);
      }
    });
  } catch {
    // The doc refused an insert (the target surface gone) — the transact
    // rolled back; the paste stands no partial copy.
    return null;
  }
  return newTopIds.length > 0 ? newTopIds : null;
}

/**
 * The one non-connector item's insert into the target surface (the attrs
 * stand the copy; the container's membership remaps onto the copy's ids
 * — a dangling member stands the original id, the lenient read skips it).
 * Returns the new block id.
 */
function insertNonConnector(
  doc: Doc,
  item: ClipboardItem,
  targetSurface: BlockId,
  idMap: Map<BlockId, BlockId>
): BlockId {
  const at = { parent: targetSurface };
  if (item.type === "group") {
    // The membership remaps onto the copy's ids; a member that stands no
    // copy entry (the frame member — the frame stands the copy out) is
    // dropped — the copy is autonomous (no ref to the original's frame).
    const attrs = {
      ...item.attrs,
      members: item.attrs.members.filter((memberId) => idMap.has(memberId)).map((memberId) => idMap.get(memberId)!),
    };
    return doc.insertBlock("group", attrs, at);
  }
  if (item.type === "canvas-text") {
    return doc.insertBlock("canvas-text", item.attrs, at);
  }
  if (item.type === "image") return doc.insertBlock("image", item.attrs, at);
  // The shape (the connector stands the paste's follow-up pass — never here).
  if (item.type !== "shape") throw new CanvasPasteError("the connector stands the paste's follow-up pass");
  return doc.insertBlock("shape", item.attrs, at);
}

export { pasteCanvasItems };
