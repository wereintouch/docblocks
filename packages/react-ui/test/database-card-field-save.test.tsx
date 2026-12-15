// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { BoardRowDialog } from "../src/database/board/BoardRowDialog";
import type { BridgeColumn, RowWire } from "../src/database/bridge";
import { refEntryKey, refEntryOf } from "../src/database/grid/use-ref-tables";
import { deferred } from "./database-stream-recovery.helpers";

afterEach(cleanup);

const row: RowWire = { id: "row", orderKey: 0, revision: "1", cells: { tags: ["a"], done: false } };
const tags: BridgeColumn = {
  id: "tags",
  type: "text",
  name: "Tags",
  refKind: "enum",
  refMany: true,
  refTableId: "options",
};
const done: BridgeColumn = { id: "done", type: "boolean", name: "Done" };
const key = refEntryKey(refEntryOf(tags)!);
const options = { rowIds: ["a", "b"], displays: { a: "Blue", b: "Red" }, colors: { a: "#123456" } };
const props = { row, preferences: { titleColumnId: null, fieldIds: ["done", "tags"] }, onClose: vi.fn() };

it("does not toggle the first checkbox when auto-edit opens on a new card", async () => {
  const save = vi.fn();
  render(<BoardRowDialog {...props} columns={[done]} refs={{}} onSave={save} autoEdit />);
  expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe("false");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Close" })));
  expect(save).not.toHaveBeenCalled();
});

it("keeps focus on the next field when a single choice finishes saving", async () => {
  const { gate, release } = deferred();
  const save = vi.fn().mockReturnValue(gate.then(() => "2"));
  const columns = [done, { ...tags, refMany: false }];
  const current = { ...row, cells: { done: false, tags: "a" } };
  render(<BoardRowDialog {...props} row={current} columns={columns} refs={{ [key]: options }} onSave={save} />);
  fireEvent.click(screen.getByRole("button", { name: /Tags:/ }));
  fireEvent.click(screen.getByRole("button", { name: "Red" }));
  const next = screen.getByRole("button", { name: /Done:/ });
  next.focus();
  await act(async () => release());
  expect(save).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(document.activeElement).toBe(next);
});

it("does not send a queued choice after a reference catalog loses approval", async () => {
  const { gate, release } = deferred();
  const save = vi.fn().mockReturnValue(gate.then(() => "2"));
  const approval = new AbortController();
  const refs = { [key]: { ...options, approval: approval.signal } };
  const { rerender } = render(<BoardRowDialog {...props} columns={[tags]} refs={refs} onSave={save} autoEdit />);
  const search = screen.getByRole("searchbox");
  fireEvent.click(screen.getByRole("checkbox", { name: "Red" }));
  fireEvent.keyDown(search, { key: "Enter" });
  expect(save).toHaveBeenCalledWith("tags", ["a", "b"], "1");
  fireEvent.click(screen.getByRole("checkbox", { name: "Blue" }));
  fireEvent.keyDown(search, { key: "Enter" });
  approval.abort();
  rerender(<BoardRowDialog {...props} columns={[tags]} refs={{}} onSave={save} autoEdit />);
  await act(async () => release());
  expect(save).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Blue")).toBeNull();
  expect(screen.getByRole("alert")).toBeTruthy();
});
