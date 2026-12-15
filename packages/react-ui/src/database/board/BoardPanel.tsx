import { useTranslation } from "react-i18next";

import { type ReactNode, useLayoutEffect, useState } from "react";

import { Button } from "../../shared/ui";
import { ScrollArea } from "../../shared/ui/ScrollArea";
import type { BoardExtension, BoardLaneKey, BoardQuery, BridgeColumn, NamedViewConfig } from "../bridge";
import { type RefTableDataMap, refEntryKey, refEntryOf } from "../grid/use-ref-tables";
import type { useDatabaseTableSession } from "../use-database-table";
import { projectedFilter } from "../use-database-table/projected-filter";
import { BoardLaneColumn } from "./BoardLaneColumn";
import { BoardRowDialog } from "./BoardRowDialog";
import { BoardSettings } from "./BoardSettings";
import { useBoardActions } from "./use-board-actions";
import { type BoardAnchorMemory, useBoardAnchor } from "./use-board-anchor";
import { useBoardLanes } from "./use-board-lanes";
import { useVisibleLanes } from "./use-visible-lanes";

interface PanelProps {
  memory?: BoardAnchorMemory;
  tableId: string;
  config: NamedViewConfig;
  extension: BoardExtension;
  columns: BridgeColumn[];
  refs: RefTableDataMap;
  session: ReturnType<typeof useDatabaseTableSession>;
  bar?: ReactNode;
  onChange?(patch: Partial<NamedViewConfig>): void;
  readOnly: boolean;
  disabled: boolean;
}

function BoardControls({
  bar,
  config,
  columns,
  onChange,
  disabled,
  lanes,
}: PanelProps & { lanes: Parameters<typeof BoardSettings>[0]["lanes"] }) {
  if (!onChange && !bar) return null;
  return (
    <div data-slot="docblocks/database-views" className="flex flex-wrap items-center justify-between gap-1">
      {bar}
      {onChange && (
        <BoardSettings config={config} columns={columns} lanes={lanes} onChange={onChange} disabled={disabled} />
      )}
    </div>
  );
}

function BoardPanel(props: PanelProps) {
  const { config, columns } = props;
  const group = columns.find(
    (c) => c.id === config.board.groupColumnId && c.refKind === "enum" && !c.refMany && !c.computed
  );
  if (!group) return <BoardControls {...props} lanes={[]} />;
  const query: BoardQuery = {
    groupColumnId: group.id,
    ...(config.filter.conditions.length || config.filter.groups?.length
      ? { filter: projectedFilter(config.filter, columns) }
      : {}),
    ...(config.sort.length ? { sort: config.sort } : {}),
  };
  return <ActiveBoard {...props} group={group} query={query} />;
}

function ActiveBoard(props: PanelProps & { group: BridgeColumn; query: BoardQuery }) {
  const { config, memory, tableId, columns, refs, group, query, extension, session, readOnly } = props;
  const active = config.kind === "kanban";
  const enabled = active && !session.refreshing;
  const { t } = useTranslation("databaseBoard");
  const { board } = config;
  const entry = refEntryOf(group);
  const catalog = entry && refs[refEntryKey(entry)];
  const catalogVersion = JSON.stringify([catalog?.rowIds, catalog?.displays, catalog?.colors]);
  const [keys, setKeys] = useState<BoardLaneKey[]>([]);
  const { visible, scrollerRef } = useVisibleLanes(keys);
  const result = useBoardLanes({
    extension,
    enabled,
    tableId,
    query,
    visible: visible.filter((key) => !board.hiddenLanes.includes(key)),
    version: session.boardVersion,
    catalogVersion,
    previousDepths: memory?.depths,
    onRevoke: session.revokeBoard,
  });
  const actions = useBoardActions({ tableId, query, session, extension, result, readOnly, enabled });
  const { snapshot, refresh, error } = actions.display;
  useBoardAnchor(scrollerRef, active && !!snapshot && !result.refreshing, memory);
  const lanes = snapshot?.lanes ?? [];
  const order = [...new Set([...board.laneOrder, ...lanes.map((lane) => lane.key)])];
  const byKey = new Map(lanes.map((lane) => [lane.key, lane]));
  const hidden = new Set(board.hiddenLanes);
  const shown = order.flatMap((key) => {
    const lane = byKey.get(key);
    return hidden.has(key) || !lane ? [] : [lane];
  });
  const shownKeys = JSON.stringify(shown.map((lane) => lane.key));
  useLayoutEffect(() => {
    if (snapshot) setKeys(JSON.parse(shownKeys) as BoardLaneKey[]);
  }, [!!snapshot, shownKeys]);
  return (
    <>
      <BoardControls {...props} lanes={lanes} />
      {active && actions.details && (
        <BoardRowDialog
          row={actions.details.row}
          autoEdit={actions.details.autoEdit}
          columns={columns}
          preferences={board.detailFieldIds ? { titleColumnId: null, fieldIds: board.detailFieldIds } : board}
          refs={refs}
          onSave={actions.save}
          onClose={actions.close}
        />
      )}
      {active && actions.notice && (
        <div role="status" data-slot="docblocks/board-notice">
          {actions.notice}
          {actions.undo && (
            <Button data-slot="docblocks/board-undo" size="sm" onClick={actions.undo}>
              {t("database:toolbar.undo")}
            </Button>
          )}
        </div>
      )}
      {active && error && (
        <div role="alert">
          {error}{" "}
          <Button size="sm" onClick={refresh}>
            {t("retry")}
          </Button>
        </div>
      )}
      {active && !error && !snapshot && <span role="status">{t("loading")}</span>}
      {active && snapshot && !shown.length && <span role="status">{t("hidden")}</span>}
      <ScrollArea
        ref={scrollerRef}
        data-slot="docblocks/board-lanes"
        hidden={!active}
        className={active ? "flex min-h-0 min-w-0 flex-1 gap-3 overflow-x-auto overflow-y-hidden" : "hidden"}
      >
        {shown.map((lane) => (
          <BoardLaneColumn
            key={JSON.stringify(lane.key)}
            lane={lane}
            lanes={shown}
            result={actions.display}
            columns={columns}
            refs={refs}
            preferences={board}
            sorted={!!query.sort?.length}
            actions={actions}
          />
        ))}
      </ScrollArea>
    </>
  );
}

export { BoardPanel };
