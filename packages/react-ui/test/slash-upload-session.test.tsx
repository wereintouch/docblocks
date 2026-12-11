// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { createMemoryBlobStore } from "../src/blob-store";
import { EditorProvider } from "../src/editor-provider";

afterEach(cleanup);

it.each(["view", "view then edit", "unmount"] as const)("drops a pending upload after %s", async (transition) => {
  let finish: (id: string) => void = () => {};
  const upload = vi.fn(
    () =>
      new Promise<string>((resolve) => {
        finish = resolve;
      })
  );
  const blobStore = { ...createMemoryBlobStore(), upload };
  const doc = createDoc({ id: "upload-session" });
  const blockId = doc.insertBlock("paragraph");
  const scene = (mode: "edit" | "view") => (
    <EditorProvider doc={doc} blobStore={blobStore} mode={mode}>
      <Editor />
    </EditorProvider>
  );
  const rendered = render(scene("edit"));
  const wrapper = document.querySelector<HTMLElement>(`[data-block-id="${blockId}"]:not([data-slot="docblocks/row"])`)!;
  const inner = wrapper.querySelector<HTMLElement>('[data-slot="docblocks/block-content"]')!;
  const range = document.createRange();
  range.setStart(inner, 0);
  range.collapse(true);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  fireEvent.keyDown(wrapper, { key: "/" });
  const item = Array.from(document.querySelectorAll<HTMLElement>('[data-slot="docblocks/slash-item"]')).find(
    (el) => el.textContent?.trim() === "File"
  )!;
  fireEvent.click(item);
  const input = document.querySelector<HTMLInputElement>('[data-slot="docblocks/slash-file-input"]')!;
  fireEvent.change(input, { target: { files: [new File(["x"], "file.txt", { type: "text/plain" })] } });
  expect(upload).toHaveBeenCalledOnce();
  const before = doc.toJSON();
  const changes = vi.fn();
  doc.onChange(changes);
  if (transition === "unmount") rendered.unmount();
  else {
    rendered.rerender(scene("view"));
    if (transition === "view then edit") rendered.rerender(scene("edit"));
  }
  await act(async () => finish("file-id"));
  expect(doc.toJSON()).toEqual(before);
  expect(changes).not.toHaveBeenCalled();
});
