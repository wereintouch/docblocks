/**
 * The external-form database grid: the live table view over the bridge
 * (the schema + the rows + the live events). The view settings are the
 * block's attrs (the `filter`, the `columnOrder`, the `hiddenColumns`, the
 * `name` display override) written via `updateBlock` (CRDT data,
 * undo-able); the table data itself is the consumer's database (the
 * bridge is the source of truth). The cell editing commits one
 * `bridge.updateRow` per cell (the optimistic layer + the forward-only
 * undo live in the `useDatabaseTable` provider).
 *
 * Without a bridge the grid renders the disconnected placeholder (the
 * consumer supplied no `databaseBridge` prop) — the block stands in the
 * document, the gutter / the selection and the block commands keep
 * working over it, and the data itself stays in the consumer's own stand
 * (the document keeps only the `tableId` reference).
 *
 * The layout is a single CSS grid (the header row and the data rows share
 * the column tracks, so the header and the rows always stand aligned):
 * one `minmax` track per visible column + the row-menu track. The column
 * drag (a press-drag over a header cell, like the table block's column
 * handles) previews the live transform (pure view state) and commits the
 * `columnOrder` attr on the release — one `updateBlock`, one undo step,
 * one wire update; a stale drop (a peer restructured the columns) issues
 * nothing.
 */
import { useTranslation } from "react-i18next";

import type { BlockId, DatabaseBlock as DatabaseBlockType, DatabaseFilterPayload } from "docblocks-core";

import { useEditorContext } from "../../editor-provider";
import { Badge } from "../../shared/ui/Badge";
import { Card, CardContent } from "../../shared/ui/Card";
import { deepEqual } from "../../state";
import { GridBody } from "./GridBody";
import { gridSessionKey } from "./grid-session-key";
import { GridMentionContext } from "./mention-context";
import { storedFilter } from "./view-state";

/** The no-bridge stand: the consumer supplied no `databaseBridge` — the
 *  block's data lives in the consumer's own stand, and the grid renders
 *  the disconnected note (the block stays selectable / movable over the
 *  gutter, the inline form stands unchanged). */
function DatabaseDisconnected({ name }: { name?: string }) {
  const { t } = useTranslation("database");
  return (
    <Card
      data-slot="docblocks/database-disconnected"
      className="
        my-(--docblocks-block-spacing) rounded-(--docblocks-radius) border-(length:--docblocks-table-border-width)
        border-(--docblocks-table-border-color) outline-none
      "
    >
      <CardContent
        data-slot="docblocks/database"
        className="flex items-center justify-between gap-(--docblocks-block-spacing)"
      >
        <span className="font-(--docblocks-heading-font-weight)">{name ?? t("disconnected.name")}</span>
        <Badge data-slot="docblocks/database-disconnected-note" variant="secondary" className="shrink-0">
          {t("disconnected.note")}
        </Badge>
      </CardContent>
    </Card>
  );
}

function DatabaseGrid({ id, block }: { id: BlockId; block: DatabaseBlockType }) {
  const {
    doc,
    databaseBridge,
    databaseProjection,
    databaseTableGrants,
    databaseTableSection,
    viewMode,
    mentionProvider,
  } = useEditorContext();
  const tableId = block.attrs.tableId;
  if (tableId === undefined) {
    // The inline form: the built-in placeholder card stands (the caller
    // branches); this is the unreachable guard.
    return null;
  }
  if (databaseBridge === undefined) {
    // The consumer supplied no bridge: the disconnected stand (the block
    // stands in the document, the data stays in the consumer's own stand).
    return <DatabaseDisconnected name={block.attrs.name} />;
  }
  const grants = databaseTableGrants?.(tableId);
  if (databaseTableGrants !== undefined && grants?.read !== true) return null;
  const readOnly = viewMode || grants?.editData === false;

  // The document can relink the block before React commits the next grid session.
  const readLinkedBlock = () => {
    const current = doc.getBlock(id);
    return current?.type === "database" && current.attrs.tableId === tableId ? current : undefined;
  };
  const updateView = (patch: Record<string, unknown>) => {
    const current = readLinkedBlock();
    if (viewMode || !current || current.attrs.viewSource !== block.attrs.viewSource) return;
    const attrs: Record<string, unknown> = { ...current.attrs };
    const changes = Object.entries(patch).filter(
      ([key, value]) => value !== undefined && !deepEqual(attrs[key], value)
    );
    if (changes.length) doc.updateBlock(id, Object.fromEntries(changes));
  };
  const repairFilter = (patch: Record<string, unknown>) => {
    const filter = patch.filter as DatabaseFilterPayload | undefined;
    const current = readLinkedBlock();
    if (!viewMode && filter && current && current.attrs.viewSource === block.attrs.viewSource) {
      doc.applyMaintenancePatches([{ id, attrs: { filter: storedFilter(filter) } }]);
    }
  };
  return (
    <GridMentionContext value={mentionProvider ?? undefined}>
      <GridBody
        summaries={block.attrs.summaries}
        key={gridSessionKey(databaseBridge, tableId, databaseProjection)}
        projection={databaseProjection}
        blockId={id}
        blockAttrs={block.attrs}
        bridge={databaseBridge}
        tableId={tableId}
        grants={grants}
        filter={block.attrs.filter}
        sort={block.attrs.sort}
        columnOrder={block.attrs.columnOrder}
        hiddenColumns={block.attrs.hiddenColumns}
        columnWidths={block.attrs.columnWidths}
        frozenColumns={block.attrs.frozenColumns}
        rowHeight={block.attrs.rowHeight}
        height={block.attrs.height}
        // The header-row height: the block's own attr (the document-level
        // stand) over the table section's value (the consumer's per-table
        // persistence — one height over every block of the table).
        headerHeight={block.attrs.headerHeight}
        sectionHeaderHeight={databaseTableSection?.getHeaderHeight?.(tableId)}
        getRowCount={databaseTableSection?.getRowCount}
        onHeightChange={(height) => doc.updateBlock(id, { height })}
        // The drag's commit: the block's attr over the document (CRDT data,
        // one undo step, the wire update).
        onHeaderHeightChange={(height) => doc.updateBlock(id, { headerHeight: height })}
        // The double-click's reset (the default height's return): the
        // block's own attr stands first (its removal stands the section's
        // value / the auto's stand over it); an absent attr stands the
        // section's value's clear (the resolved stand's provider); the
        // auto's stand (no attr, no section's value) stands the no-op's
        // stand (no write).
        onHeaderHeightReset={() => {
          const current = doc.getBlock(id);
          if (current === null || current.type !== "database") return;
          if (current.attrs.headerHeight !== undefined) {
            doc.removeBlockAttr(id, "headerHeight");
          } else if (databaseTableSection?.getHeaderHeight?.(tableId) !== undefined) {
            databaseTableSection.setHeaderHeight?.(tableId, undefined);
          }
        }}
        // The view-attrs' write stand: one `updateBlock` (the CRDT data,
        // the undo step, the wire update).
        onViewChange={updateView}
        onFilterRepair={repairFilter}
        // Read the linked view's current order when an async column write settles.
        readColumnOrder={() => readLinkedBlock()?.attrs.columnOrder}
        readView={() => readLinkedBlock()?.attrs}
        // The read-only stand (view / published): the grid's data stands
        // rendered, the editing's paths stand off.
        readOnly={readOnly}
        lockView={viewMode}
      />
    </GridMentionContext>
  );
}

export { DatabaseGrid };
