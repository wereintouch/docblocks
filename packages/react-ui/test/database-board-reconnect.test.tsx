// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { SubscriptionObserver, TableEvent } from "../src/database/bridge";
import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { ctx, flush, seed } from "./database-stream-recovery.helpers";

const offer = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
const grants = { read: true, editData: true, saveCommonView: true, managePersonalViews: true };
const slots = (key: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>(`[data-slot='docblocks/${key}']`));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function setup() {
  const base = withFormulaProjection(createMemoryDatabaseBridge(), true);
  const { tableId, nameColumnId } = await seed(base);
  const column = (
    await base.createColumn(
      tableId,
      {
        column: { name: "Status", type: "text", nullable: true, position: 1, reference: { kind: "enum", many: false } },
        enumOptions: [{ name: "Ready" }, { name: "Done" }],
      },
      ctx()
    )
  ).result;
  const exact = await base.openProjection!(offer);
  const views = exact.extensions!.views!;
  const { common } = await views.listViews(tableId);
  await views.saveView(
    tableId,
    common.id,
    {
      name: common.name,
      expectedRevision: common.revision,
      config: {
        ...common.config,
        kind: "kanban",
        board: { ...common.config.board, groupColumnId: column.id, titleColumnId: nameColumnId, laneOrder: [null] },
      },
    },
    ctx()
  );
  const protocol = await exact.describeProtocol();
  let observer!: SubscriptionObserver;
  let afterSeq = 0;
  let hold = false;
  const events: TableEvent[] = [];
  const unsubscribe = vi.fn();
  const subscribe = vi.fn((id: string, input: { afterSeq: number }, next: SubscriptionObserver) => {
    if (!observer || (id === tableId && input.afterSeq > afterSeq)) {
      observer = next;
      afterSeq = input.afterSeq;
    }
    const handle = exact.subscribeTable(id, input, {
      ...next,
      event: (event) => {
        if (next === observer) {
          events.push(event);
          if (!hold) next.event(event);
        } else next.event(event);
      },
    });
    return {
      unsubscribe: () => {
        unsubscribe();
        handle.unsubscribe();
      },
    };
  });
  const bridge = { ...exact, subscribeTable: subscribe };
  render(<DatabaseTable bridge={bridge} projection={offer} tableId={tableId} grants={grants} />);
  await waitFor(() => expect(slots("board-card")).toHaveLength(2));
  return {
    exact,
    tableId,
    nameColumnId,
    protocol,
    events,
    subscribe,
    unsubscribe,
    observer: () => observer,
    afterSeq: () => afterSeq,
    hold: (value: boolean) => {
      hold = value;
    },
  };
}

it("retains the dirty lane layout and focused card through replay and a gap reset", async () => {
  const s = await setup();
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true;
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false;
      },
    },
  });
  fireEvent.click(slots("board-settings-trigger")[0]!);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Ready" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  expect(slots("database-view-dirty")).toHaveLength(1);
  const card = slots("board-card")[0]!;
  card.focus();
  expect(document.activeElement).toBe(card);

  s.hold(true);
  act(() => s.observer().status("connecting"));
  await act(async () => {
    await s.exact.batchRows(
      s.tableId,
      { ops: [{ op: "create", row: { [s.nameColumnId]: "Carol" }, beforeRowId: null }] },
      ctx()
    );
  });
  await waitFor(() => expect(s.events).toHaveLength(1));
  act(() => {
    s.observer().ready({ afterSeq: s.afterSeq(), headSeq: s.events[0]!.seq, protocol: s.protocol });
    s.observer().event(s.events[0]!);
    s.observer().event(s.events[0]!);
  });
  s.hold(false);
  await waitFor(() => expect(slots("board-card")).toHaveLength(3));
  await waitFor(() => expect(slots("board-card").some((item) => item.textContent?.includes("Carol"))).toBe(true));
  expect(slots("board-lane")).toHaveLength(2);
  expect(slots("database-view-dirty")).toHaveLength(1);
  const focusAfterReplay = document.activeElement === slots("board-card")[0];
  slots("board-card")[0]!.focus();

  const last = s.events[0]!;
  const subscriptions = s.subscribe.mock.calls.length;
  act(() => s.observer().event({ ...last, seq: last.seq + 2, prevSeq: last.seq + 1 }));
  await waitFor(() => expect(s.subscribe.mock.calls.length).toBeGreaterThan(subscriptions));
  await waitFor(() => expect(slots("board-card")).toHaveLength(3));
  expect(slots("board-lane")).toHaveLength(2);
  expect(slots("database-view-dirty")).toHaveLength(1);
  const focusAfterGap = document.activeElement === slots("board-card")[0];
  expect({ focusAfterReplay, focusAfterGap }).toEqual({ focusAfterReplay: true, focusAfterGap: true });
});

it("does not resume on a mismatched ready and clears the table on revocation", async () => {
  const s = await setup();
  act(() => {
    s.observer().status("connecting");
    s.observer().ready({
      afterSeq: s.afterSeq(),
      headSeq: s.afterSeq(),
      protocol: { ...s.protocol, capabilities: [] },
    });
  });
  await waitFor(() => expect(slots("database-broken")).toHaveLength(1));
  expect(slots("board-card")).toHaveLength(0);
  expect(slots("database-view-select")).toHaveLength(0);
  expect(s.unsubscribe).toHaveBeenCalled();
});

it("removes private board data on terminal revocation", async () => {
  const s = await setup();
  const subscriptions = s.subscribe.mock.calls.length;
  act(() => s.observer().reset({ code: "permission_lost" }));
  await waitFor(() => expect(slots("database-broken")).toHaveLength(1));
  expect(screen.queryByText("Alice")).toBeNull();
  expect(screen.queryByText("Bob")).toBeNull();
  expect(slots("board-card")).toHaveLength(0);
  expect(slots("database-view-select")).toHaveLength(0);
  expect(s.unsubscribe).toHaveBeenCalled();
  await flush();
  expect(s.subscribe).toHaveBeenCalledTimes(subscriptions);
});
