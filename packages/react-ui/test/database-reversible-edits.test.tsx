// @vitest-environment jsdom
import { createMemoryDatabaseBridge, withFormulaProjection } from "@playground/memory-bridge";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { BridgeError } from "../src/database/bridge";
import { DatabaseTable } from "../src/database/standalone/DatabaseTable";
import { openFormulaEditor } from "./database-formula-menu.helpers";
import { deferred, seed } from "./database-stream-recovery.helpers";
import { stubPointerApi } from "./database-system-columns.helpers";

beforeAll(stubPointerApi);
afterEach(cleanup);
const button = (name: string) => document.querySelector<HTMLButtonElement>(`[data-slot='docblocks/database-${name}']`)!;
async function setup() {
  const bridge = withFormulaProjection(createMemoryDatabaseBridge());
  const { tableId } = await seed(bridge);
  const offer = { revision: "DBX/1", scalarProfile: "exact-v1" } as const;
  const handle = await bridge.openProjection!(offer);
  const history = handle.extensions!.history!;
  const formulas = handle.extensions!.formulas!;
  const commit = formulas.saveFormula.bind(formulas);
  const revert = history.reverse.bind(history);
  const lookup = history.getInverse.bind(history);
  const save = vi.spyOn(formulas, "saveFormula");
  const inverse = vi.spyOn(history, "getInverse");
  const reverse = vi.spyOn(history, "reverse");
  const status = vi.spyOn(handle, "getOperationStatus");
  const subscribe = vi.spyOn(handle, "subscribeTable");
  const grants = { read: true, editData: true, saveCommonView: false, managePersonalViews: false };
  const table = (readOnly = false) => (
    <DatabaseTable readOnly={readOnly} grants={grants} bridge={handle} projection={offer} tableId={tableId} />
  );
  const mount = () => render(table());
  async function add() {
    await openFormulaEditor();
    fireEvent.change(button("formula-name"), { target: { value: "Amount" } });
    fireEvent.change(button("formula-expression"), { target: { value: "3" } });
    const submit = Array.from(button("formula-editor").querySelectorAll("button")).find((b) =>
      /Save|Сохранить/.test(b.textContent)
    )!;
    await waitFor(() => expect(submit.disabled).toBe(false));
    fireEvent.click(submit);
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
  }
  return {
    mount,
    table,
    subscribe,
    handle,
    add,
    history,
    commit,
    revert,
    lookup,
    save,
    inverse,
    reverse,
    status,
    tableId,
  };
}

it("recovers a lost write and reverse with private keys and one new operation per direction", async () => {
  const { mount, add, commit, revert, save, inverse, reverse, status, tableId } = await setup();
  save.mockImplementationOnce(async (...args) => {
    await commit(...args);
    throw new Error("lost");
  });
  reverse.mockImplementationOnce(async (...args) => {
    await revert(...args);
    throw new BridgeError("timeout", "lost");
  });
  status.mockResolvedValueOnce({ state: "pending" });
  mount();
  await add();
  await waitFor(() => expect(inverse).toHaveBeenCalledOnce());
  const first = save.mock.calls[0]![2].operationId;
  expect(status.mock.calls).toEqual([[first], [first]]);
  expect(inverse.mock.calls[0]).toEqual([tableId, { operationId: first }]);
  fireEvent.click(button("undo"));
  await waitFor(() => expect(button("redo").disabled).toBe(false));
  expect(document.body.textContent).not.toContain("Amount");
  fireEvent.click(button("redo"));
  await waitFor(() => expect(inverse).toHaveBeenCalledTimes(3));
  expect(document.body.textContent).toContain("Amount");
  const ids = reverse.mock.calls.map(([, , context]) => context.operationId);
  expect(new Set([first, ...ids]).size).toBe(3);
  expect(status.mock.calls[2]).toEqual([ids[0]]);
  expect(inverse.mock.calls.map(([, input]) => input.operationId)).toEqual([first, ...ids]);
  expect(save).toHaveBeenCalledOnce();
});

it("keeps a pending mutation recoverable without resending the write", async () => {
  const { mount, add, commit, save, inverse, status } = await setup();
  save.mockImplementationOnce(async (...args) => {
    await commit(...args);
    throw new Error("lost");
  });
  status.mockResolvedValueOnce({ state: "pending" }).mockResolvedValueOnce({ state: "pending" });
  mount();
  await add();
  await waitFor(() => expect(button("check-status")).toBeTruthy());
  expect(inverse).not.toHaveBeenCalled();
  fireEvent.click(button("check-status"));
  await waitFor(() => expect(inverse).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledOnce();
  expect(button("formula-editor")).toBeNull();
});

it("retains pending status recovery across a matching reconnect", async () => {
  const { mount, add, subscribe, handle, save, commit, inverse, status } = await setup();
  save.mockImplementationOnce(async (...args) => {
    await commit(...args);
    throw new Error("lost");
  });
  status.mockResolvedValueOnce({ state: "pending" }).mockResolvedValueOnce({ state: "pending" });
  mount();
  await add();
  await waitFor(() => expect(button("check-status")).toBeTruthy());
  const [, { afterSeq }, observer] = subscribe.mock.calls[0]!;
  act(() => observer.status("connecting"));
  expect(button("grid")).toBeNull();
  await act(async () => observer.ready({ protocol: await handle.describeProtocol(), afterSeq, headSeq: afterSeq }));
  await waitFor(() => expect(button("check-status")).toBeTruthy());
  fireEvent.click(button("check-status"));
  await waitFor(() => expect(inverse).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledOnce();
});

it("can check the pending operation when a reconnect snapshot rejects the obsolete filter", async () => {
  const { mount, add, subscribe, handle, save, commit, inverse, status } = await setup();
  save.mockImplementationOnce(async (...args) => {
    await commit(...args);
    throw new Error("lost");
  });
  status.mockResolvedValueOnce({ state: "pending" }).mockResolvedValueOnce({ state: "pending" });
  mount();
  await add();
  await waitFor(() => expect(button("check-status")).toBeTruthy());
  const [, { afterSeq }, observer] = subscribe.mock.calls[0]!;
  act(() => observer.status("connecting"));
  vi.spyOn(handle, "snapshotTable").mockRejectedValueOnce(new BridgeError("invalid_operator", "obsolete"));
  await act(async () => observer.ready({ protocol: await handle.describeProtocol(), afterSeq, headSeq: afterSeq }));
  await waitFor(() => expect(button("check-status")).toBeTruthy());
  fireEvent.click(button("check-status"));
  await waitFor(() => expect(inverse).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledOnce();
});

it("checks an expired reversal once, reports clock guidance and drops the stale step", async () => {
  const { mount, add, reverse, inverse, status, handle } = await setup();
  mount();
  await add();
  await waitFor(() => expect(inverse).toHaveBeenCalledOnce());
  const snapshot = vi.spyOn(handle, "snapshotTable");
  reverse.mockRejectedValueOnce(new BridgeError("idempotency_expired", "410"));
  status.mockRejectedValueOnce(new BridgeError("operation_unknown", "unknown"));
  fireEvent.click(button("undo"));
  await waitFor(() => expect(button("error")?.dataset.code).toBe("idempotency_expired"));
  expect(status.mock.calls).toEqual([[reverse.mock.calls[0]![2].operationId]]);
  expect(button("error").textContent).toMatch(/device|устройств/i);
  expect(button("undo").disabled).toBe(true);
  expect(button("redo").disabled).toBe(true);
  expect(snapshot).toHaveBeenCalled();
  expect(reverse).toHaveBeenCalledOnce();
});

it("reports an unknown reversal and never reuses the step", async () => {
  const { mount, add, reverse, inverse, status } = await setup();
  mount();
  await add();
  await waitFor(() => expect(inverse).toHaveBeenCalledOnce());
  reverse.mockRejectedValueOnce(new Error("lost"));
  status.mockRejectedValueOnce(new BridgeError("operation_unknown", "unknown"));
  fireEvent.click(button("undo"));
  await waitFor(() => expect(button("error")?.dataset.code).toBe("operation_unknown"));
  expect(button("undo").disabled).toBe(true);
  expect(button("redo").disabled).toBe(true);
});

it("drops private history when the edit grant is revoked", async () => {
  const { mount, add, table, inverse } = await setup();
  const view = mount();
  await add();
  await waitFor(() => expect(inverse).toHaveBeenCalledOnce());
  view.rerender(table(true));
  view.rerender(table());
  expect(button("undo").disabled).toBe(true);
});

it("retries a failed inverse read but never repeats the committed reverse", async () => {
  const { mount, add, inverse, reverse, lookup } = await setup();
  mount();
  await add();
  await waitFor(() => expect(inverse).toHaveBeenCalledOnce());
  inverse.mockRejectedValueOnce(new Error("no key yet"));
  fireEvent.click(button("undo"));
  await waitFor(() => expect(button("redo").disabled).toBe(false));
  inverse.mockImplementationOnce(lookup);
  fireEvent.click(button("redo"));
  await waitFor(() => expect(reverse).toHaveBeenCalledTimes(2));
  expect(inverse.mock.calls[1]).toEqual(inverse.mock.calls[2]);
});

it("never sends an expired credential or invents a client inverse", async () => {
  const { mount, add, inverse, reverse } = await setup();
  inverse.mockResolvedValue({ token: "private", expiresAt: "2000-01-01T00:00:00Z" });
  mount();
  await add();
  await waitFor(() => expect(inverse).toHaveBeenCalledOnce());
  fireEvent.click(button("undo"));
  await waitFor(() => expect(button("error")?.textContent).toMatch(/expired|ист[её]к/i));
  expect(reverse).not.toHaveBeenCalled();
  expect(button("undo").disabled).toBe(true);
  expect(document.body.textContent).not.toContain("private");
});

it("does not reverse after unmount while awaiting the private key", async () => {
  const { mount, add, inverse, reverse, lookup } = await setup();
  const { gate, release } = deferred();
  inverse.mockImplementation(async (...args) => {
    await gate;
    return lookup(...args);
  });
  const view = mount();
  await add();
  await waitFor(() => expect(inverse).toHaveBeenCalledOnce());
  expect(button("undo").disabled).toBe(false);
  fireEvent.click(button("undo"));
  view.unmount();
  await act(async () => {
    release();
    await gate;
  });
  expect(reverse).not.toHaveBeenCalled();
});

it("never records a peer action or a mismatched status receipt", async () => {
  const { mount, add, save, commit, status, inverse } = await setup();
  save.mockImplementationOnce(async (...args) => {
    const receipt = await commit(...args);
    status.mockResolvedValue({ state: "committed", receipt: { ...receipt, operationId: "peer" } });
    throw new Error("lost");
  });
  mount();
  await add();
  await waitFor(() => expect(status).toHaveBeenCalled());
  expect(inverse).not.toHaveBeenCalled();
  expect(button("undo").disabled).toBe(true);
});
