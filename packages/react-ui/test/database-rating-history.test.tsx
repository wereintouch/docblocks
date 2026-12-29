// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { DEFAULT_DATABASE_RATING } from "docblocks-core";
import type { DatabaseRating } from "docblocks-core";

import type { ColumnUpdatePatch, DatabaseBridge } from "../src/database/bridge";
import { AddColumnControl } from "../src/database/grid/AddColumnControl";
import { useColumnForm } from "../src/database/grid/use-column-form";
import { useDatabaseTable } from "../src/database/use-database-table";
import { DocblocksI18nProvider } from "../src/i18n";
import { ctx } from "./database-integrity.helpers";

afterEach(cleanup);

const FLAG_RATING = { style: "flag", color: "#15803d", max: 8 } satisfies DatabaseRating;
const noop = () => undefined;
const noOptions = () => null;

async function openRating(rating?: DatabaseRating) {
  const base = createMemoryDatabaseBridge();
  const tableId = (await base.createTable({ name: "Reviews" }, ctx())).result.id;
  const column = { name: "Score", type: "rating", position: 0, nullable: true, rating };
  const columnId = (await base.createColumn(tableId, { column }, ctx())).result.id;
  const readColumn = async () => (await base.describeTable(tableId)).columns.find((item) => item.id === columnId)!;
  const peerPatch = (patch: ColumnUpdatePatch) => base.updateColumn(tableId, columnId, patch, ctx());
  let race: ColumnUpdatePatch | undefined;
  const updateColumn = vi.fn<DatabaseBridge["updateColumn"]>(async (id, field, patch, context) => {
    if (race !== undefined) {
      const peer = race;
      race = undefined;
      await peerPatch(peer);
    }
    return base.updateColumn(id, field, patch, context);
  });
  const bridge: DatabaseBridge = { ...base, updateColumn };

  function RatingEditor() {
    const data = useDatabaseTable(bridge, tableId);
    const form = useColumnForm({ bridge, tableId, data, refTableData: {}, readColumnOrder: noop, onViewChange: noop });
    const score = data.table?.columns.find((item) => item.id === columnId);
    const open = () => {
      if (score !== undefined) form.openColumnFormEdit(score);
    };
    const undo = () => void data.undo();
    const redo = () => void data.redo();
    return (
      <>
        <button type="button" onClick={open} disabled={score === undefined}>
          Edit {score?.name ?? "rating"}
        </button>
        <button type="button" onClick={undo} disabled={!data.canUndo}>
          Undo
        </button>
        <button type="button" onClick={redo} disabled={!data.canRedo}>
          Redo
        </button>
        <AddColumnControl form={form} systemRoles={[]} OptionsEditor={noOptions} />
      </>
    );
  }

  render(
    <DocblocksI18nProvider locale="en">
      <RatingEditor />
    </DocblocksI18nProvider>
  );
  fireEvent.click(await screen.findByRole("button", { name: "Edit Score" }));
  const form = within(await screen.findByRole("dialog"));
  const save = async () => {
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  };
  return {
    form,
    save,
    readColumn,
    updateColumn,
    peerPatch,
    raceNextWrite: (patch: ColumnUpdatePatch) => {
      race = patch;
    },
  };
}

it("keeps peer settings and name on save and rebases rating history on each CAS retry", async () => {
  const { form, save, readColumn, updateColumn, peerPatch, raceNextWrite } = await openRating(FLAG_RATING);
  fireEvent.click(form.getByRole("button", { name: "Heart" }));
  await act(async () => {
    await peerPatch({ name: "Review", rating: { ...FLAG_RATING, max: 6 } });
  });
  await screen.findByRole("button", { name: "Edit Review", hidden: true });
  const savePeerRating = { style: "smile", color: "#012345", max: 6 } satisfies DatabaseRating;
  raceNextWrite({ rating: savePeerRating });
  await save();
  const saved = { ...savePeerRating, style: "heart" };
  expect(await readColumn()).toMatchObject({ name: "Review", rating: saved });
  expect(updateColumn).toHaveBeenCalledTimes(2);
  expect(updateColumn.mock.calls[1]?.[2]).toEqual({ rating: saved });

  const undoPeerRating = { ...savePeerRating, style: "heart", color: "#abcdef" } satisfies DatabaseRating;
  raceNextWrite({ rating: undoPeerRating });
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Redo" })).toHaveProperty("disabled", false));
  expect((await readColumn()).rating).toEqual({ ...undoPeerRating, style: "smile" });
  expect(updateColumn).toHaveBeenCalledTimes(4);

  const redoPeerRating = { ...undoPeerRating, style: "star", max: 10 } satisfies DatabaseRating;
  raceNextWrite({ rating: redoPeerRating });
  fireEvent.click(screen.getByRole("button", { name: "Redo" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", false));
  expect((await readColumn()).rating).toEqual({ ...redoPeerRating, style: "heart" });
  expect(updateColumn).toHaveBeenCalledTimes(6);

  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Redo" })).toHaveProperty("disabled", false));
  expect((await readColumn()).rating).toEqual(redoPeerRating);
  expect(updateColumn).toHaveBeenCalledTimes(7);
});

it("does not write or add undo when the requested color is already current", async () => {
  const { form, save, readColumn, updateColumn, peerPatch } = await openRating(FLAG_RATING);
  const rating = { ...FLAG_RATING, color: "#ABCDEF", max: 10 };
  fireEvent.change(form.getByLabelText("Rating color"), { target: { value: "#abcdef" } });
  await act(async () => {
    await peerPatch({ rating });
  });
  await save();
  expect((await readColumn()).rating).toEqual(rating);
  expect(updateColumn).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", true);
});

it("does not retry or create undo history if the peer already made the edit during CAS", async () => {
  const { form, save, readColumn, updateColumn, raceNextWrite } = await openRating(FLAG_RATING);
  const rating = { ...FLAG_RATING, max: 10, color: "#123456" };
  fireEvent.change(form.getByRole("spinbutton", { name: "Maximum rating" }), { target: { value: "10" } });
  raceNextWrite({ rating });
  await save();
  expect((await readColumn()).rating).toEqual(rating);
  expect(updateColumn).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", true);
});

it("does not undo a peer's change when redo did not write", async () => {
  const { form, save, readColumn, updateColumn, peerPatch } = await openRating(FLAG_RATING);
  fireEvent.change(form.getByRole("spinbutton", { name: "Maximum rating" }), { target: { value: "10" } });
  await save();
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Redo" })).toHaveProperty("disabled", false));
  const rating = { ...FLAG_RATING, max: 10 };
  await act(async () => {
    await peerPatch({ rating });
  });
  fireEvent.click(screen.getByRole("button", { name: "Redo" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", false));
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Redo" })).toHaveProperty("disabled", false));
  expect((await readColumn()).rating).toEqual(rating);
  expect(updateColumn).toHaveBeenCalledTimes(2);
});

it.each([false, true])("undoes the first rating edit with a concurrent sibling change: %s", async (peerChanges) => {
  const { form, save, readColumn, updateColumn, raceNextWrite } = await openRating();
  fireEvent.change(form.getByRole("spinbutton", { name: "Maximum rating" }), { target: { value: "10" } });
  await save();
  const saved = { ...DEFAULT_DATABASE_RATING, max: 10 };
  expect((await readColumn()).rating).toEqual(saved);
  expect(updateColumn.mock.calls[0]?.[2]).toEqual({ rating: saved });

  const color = "#123456";
  if (peerChanges) raceNextWrite({ rating: { ...saved, color } });
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Redo" })).toHaveProperty("disabled", false));
  if (peerChanges) expect((await readColumn()).rating).toEqual({ ...DEFAULT_DATABASE_RATING, color });
  else expect(await readColumn()).not.toHaveProperty("rating");

  fireEvent.click(screen.getByRole("button", { name: "Redo" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", false));
  expect((await readColumn()).rating).toEqual(peerChanges ? { ...saved, color } : saved);
});
