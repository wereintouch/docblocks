// @vitest-environment jsdom
import { createMemoryDatabaseBridge } from "@playground/memory-bridge";
import { act, cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ImportJob, ProjectedDatabaseBridge, ProtocolDescriptor } from "../src";
import {
  OFFER,
  RUNNING,
  SUCCEEDED,
  TABLE,
  clickButton,
  deferred,
  renderWizard,
  wizardBridge,
} from "./database-import-wizard.helpers";
import type { ProjectedDescriptor } from "./database-import-wizard.helpers";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("DatabaseImportWizard", () => {
  it("does not negotiate an import without the host grant", async () => {
    const { bridge, projected } = wizardBridge();
    await act(async () => renderWizard(bridge, false));

    expect(screen.queryByRole("button", { name: "Import table" })).toBeNull();
    expect(bridge.openProjection).not.toHaveBeenCalled();
    expect(projected.describeProtocol).not.toHaveBeenCalled();
  });

  it("does not offer imports from a classic extension without projection support", async () => {
    const { imports } = wizardBridge();
    const classic = { ...createMemoryDatabaseBridge(), extensions: { imports } };
    await act(async () => renderWizard(classic));

    expect(screen.queryByRole("button", { name: "Import table" })).toBeNull();
    expect(imports.listImports).not.toHaveBeenCalled();
  });

  it.each([
    ["a missing descriptor", () => undefined],
    ["a wrong protocol version", (d) => ({ ...d, protocolVersion: 1 })],
    ["a missing projection echo", (d) => ({ ...d, projection: undefined })],
    ["the wrong projection revision", (d) => ({ ...d, projection: { ...OFFER, revision: "DBX/2" } })],
    ["the wrong scalar profile", (d) => ({ ...d, projection: { ...OFFER, scalarProfile: "classic" } })],
    ["a missing baseline capability", (d) => ({ ...d, capabilities: ["importJobsV1"] })],
    [
      "a missing import capability",
      (d) => ({ ...d, capabilities: d.capabilities.filter((c) => c !== "importJobsV1") }),
    ],
  ] satisfies [string, (descriptor: ProtocolDescriptor) => unknown][])(
    "hides import for %s",
    async (_label, invalidate) => {
      const { bridge, projected, describe, imports } = wizardBridge();
      // The adapter can return data that does not match its declared contract.
      projected.describeProtocol.mockImplementation(async () => invalidate(await describe()) as ProjectedDescriptor);
      await act(async () => renderWizard(bridge));

      expect(bridge.openProjection).toHaveBeenCalledExactlyOnceWith(OFFER);
      expect(projected.describeProtocol).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("button", { name: "Import table" })).toBeNull();
      expect(imports.listImports).not.toHaveBeenCalled();
    }
  );

  it.each(["absent extension", "missing method", "non-callable method"] as const)(
    "hides import despite the advertised capability (%s)",
    async (defect) => {
      const { bridge, projected, imports } = wizardBridge();
      const invalid = { ...imports };
      if (defect === "missing method") Reflect.deleteProperty(invalid, "cancelImport");
      if (defect === "non-callable method") Reflect.set(invalid, "cancelImport", "not a method");
      bridge.openProjection.mockResolvedValue({
        ...projected,
        extensions: defect === "absent extension" ? {} : { imports: invalid },
      });
      await act(async () => renderWizard(bridge));

      expect(projected.describeProtocol).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("button", { name: "Import table" })).toBeNull();
      expect(imports.listImports).not.toHaveBeenCalled();
    }
  );

  it.each(["projection", "descriptor"] as const)("ignores a stale %s reply after a bridge change", async (phase) => {
    const old = wizardBridge();
    const next = wizardBridge();
    const oldProjection = deferred<ProjectedDatabaseBridge>();
    const oldDescriptor = deferred<ProjectedDescriptor>();
    if (phase === "projection") old.bridge.openProjection.mockReturnValue(oldProjection.promise);
    else old.projected.describeProtocol.mockReturnValue(oldDescriptor.promise);
    const nextDescriptor = deferred<ProjectedDescriptor>();
    next.projected.describeProtocol.mockReturnValue(nextDescriptor.promise);
    const { update } = await act(async () => renderWizard(old.bridge));
    expect(old.bridge.openProjection).toHaveBeenCalledExactlyOnceWith(OFFER);
    expect(old.projected.describeProtocol).toHaveBeenCalledTimes(phase === "projection" ? 0 : 1);

    update(next.bridge);
    const descriptor = await old.describe();
    await act(async () => {
      oldProjection.resolve(old.projected);
      oldDescriptor.resolve(descriptor);
    });
    expect(screen.queryByRole("button", { name: "Import table" })).toBeNull();
    expect(old.projected.describeProtocol).toHaveBeenCalledTimes(phase === "projection" ? 0 : 1);

    const currentDescriptor = await next.describe();
    await act(async () => nextDescriptor.resolve(currentDescriptor));
    await clickButton("Import table");
    expect(next.imports.listImports).toHaveBeenCalledTimes(1);
    expect(old.imports.listImports).not.toHaveBeenCalled();
  });

  it("clears the open session on grant revocation and ignores its late job reply after regrant", async () => {
    const { bridge, imports } = wizardBridge();
    const pending = deferred<ImportJob>();
    imports.listImports.mockResolvedValueOnce([RUNNING]);
    imports.getImport.mockReturnValueOnce(pending.promise);
    const { onSelect, update } = renderWizard(bridge);
    await screen.findByRole("button", { name: "Import table" });
    await clickButton("Import table");
    await clickButton("inventory-import · Importing");
    expect(imports.getImport).toHaveBeenCalledExactlyOnceWith(RUNNING.jobId);
    expect(screen.getByRole("status").textContent).toBe("Waiting for job status…");

    update(bridge, false);
    expect(screen.queryByRole("region", { name: "Import table" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Import table" })).toBeNull();
    update(bridge);
    await screen.findByRole("button", { name: "Import table" });
    await clickButton("Import table");
    await act(async () => pending.resolve(SUCCEEDED));

    expect(bridge.openProjection.mock.calls).toEqual([[OFFER], [OFFER]]);
    expect(imports.listImports).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("region", { name: "Recent imports" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Select table" })).toBeNull();
    expect(imports.cancelImport).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("stops polling without cancelling a job, then reopens it through the projected bridge", async () => {
    vi.useFakeTimers();
    const { bridge, imports } = wizardBridge();
    const classicImports = wizardBridge().imports;
    const readClassicExtensions = vi.fn(() => ({ imports: classicImports }));
    const classic = {
      ...bridge,
      get extensions() {
        return readClassicExtensions();
      },
    };
    imports.listImports.mockResolvedValue([RUNNING]);
    imports.getImport.mockResolvedValueOnce(RUNNING).mockResolvedValueOnce(RUNNING).mockResolvedValueOnce(SUCCEEDED);
    const { onSelect } = await act(async () => renderWizard(classic));
    expect(bridge.openProjection).toHaveBeenCalledExactlyOnceWith(OFFER);
    await clickButton("Import table");
    await clickButton("inventory-import · Importing");
    expect(screen.getByRole("progressbar", { name: "Import progress" })).toBeTruthy();
    await act(async () => vi.runOnlyPendingTimersAsync());
    expect(imports.getImport).toHaveBeenCalledTimes(2);

    await clickButton("Close import");
    expect(screen.queryByRole("progressbar", { name: "Import progress" })).toBeNull();
    await act(async () => vi.runOnlyPendingTimersAsync());
    expect(imports.getImport).toHaveBeenCalledTimes(2);
    expect(imports.cancelImport).not.toHaveBeenCalled();

    await clickButton("Import table");
    await clickButton("inventory-import · Importing");
    expect(imports.listImports).toHaveBeenCalledTimes(2);
    expect(imports.getImport.mock.calls).toEqual([[RUNNING.jobId], [RUNNING.jobId], [RUNNING.jobId]]);
    expect(imports.cancelImport).not.toHaveBeenCalled();
    expect(bridge.describeProtocol).not.toHaveBeenCalled();
    expect(readClassicExtensions).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    await clickButton("Select table");
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(TABLE);
  });
});
