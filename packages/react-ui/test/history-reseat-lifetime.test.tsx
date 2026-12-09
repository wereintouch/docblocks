// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { restoreSelectionIn } from "../src/editing/block-commands/utils/focus-restore";
import { EditorProvider, useEditorContext } from "../src/editor-provider";
import type { EditorContextValue } from "../src/editor-provider";

function Probe({ captured }: { captured: { ctx: EditorContextValue | null } }) {
  captured.ctx = useEditorContext();
  return null;
}

async function deliverMutation(target: Node): Promise<void> {
  await new Promise<void>((resolve) => {
    const observer = new MutationObserver(() => {
      observer.disconnect();
      resolve();
    });
    observer.observe(target, { childList: true });
    target.appendChild(document.createElement("span"));
  });
}

function seat(inner: HTMLElement, offset: number): void {
  const text = inner.firstChild;
  if (text === null) throw new Error("Missing text node");
  const range = document.createRange();
  range.setStart(text, offset);
  range.collapse(true);
  const selection = window.getSelection();
  if (selection === null) throw new Error("Missing selection");
  inner.focus();
  selection.removeAllRanges();
  selection.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("does not keep watching after an already seated fast path", async () => {
  const doc = createDoc({ id: "doc-fast", createdAt: "2026-10-10T00:00:00.000Z" });
  const id = doc.insertBlock("paragraph");
  doc.insertText(id, 0, "hello");
  const { container } = render(
    <EditorProvider doc={doc}>
      <Editor />
    </EditorProvider>
  );
  const inner = container.querySelector<HTMLElement>(`[data-block-id="${id}"][data-slot="docblocks/block-content"]`)!;
  seat(inner, 2);
  const focus = vi.spyOn(inner, "focus");
  restoreSelectionIn(doc, id, 2, null, container);
  expect(focus).toHaveBeenCalledTimes(1);
  await deliverMutation(container);
  expect(focus).toHaveBeenCalledTimes(1);
});

it("cancels an unresolved history observer on unmount", async () => {
  const doc = createDoc({ id: "doc-pending", createdAt: "2026-10-10T00:00:00.000Z" });
  const id = doc.insertBlock("paragraph");
  doc.insertText(id, 0, "hello");
  const captured: { ctx: EditorContextValue | null } = { ctx: null };
  const first = render(
    <EditorProvider doc={doc}>
      <Editor />
      <Probe captured={captured} />
    </EditorProvider>
  );
  const view = captured.ctx!.selection.view!;
  act(() => view.set({ kind: "text", from: { blockId: id, offset: 2 }, to: null }));
  act(() => doc.insertText(id, 5, "!"));
  const root = first.container.querySelector<HTMLDivElement>('[data-slot="docblocks/editor"]')!;
  root.querySelector(`[data-block-id="${id}"][data-slot="docblocks/block-content"]`)!.removeAttribute("data-slot");
  window.getSelection()?.removeAllRanges();
  const observe = vi.spyOn(MutationObserver.prototype, "observe");
  fireEvent.keyDown(root, { key: "z", code: "KeyZ", ctrlKey: true });
  expect(observe).toHaveBeenCalledWith(root, { childList: true, subtree: true });
  first.unmount();
  const replacement = render(
    <EditorProvider doc={doc}>
      <Editor />
    </EditorProvider>
  );
  const inner = replacement.container.querySelector<HTMLElement>(
    `[data-block-id="${id}"][data-slot="docblocks/block-content"]`
  )!;
  const outside = document.createElement("input");
  document.body.append(outside);
  outside.focus();
  window.getSelection()?.removeAllRanges();
  await deliverMutation(root);
  expect(document.activeElement).toBe(outside);
  expect(document.activeElement).not.toBe(inner);
  outside.remove();
});

it("does not move focus into a replacement editor after undo and unmount", () => {
  const doc = createDoc({ id: "doc-lifetime", createdAt: "2026-10-10T00:00:00.000Z" });
  const id = doc.insertBlock("paragraph");
  doc.insertText(id, 0, "hello");
  const first = render(
    <EditorProvider doc={doc}>
      <Editor />
    </EditorProvider>
  );
  const selector = `[data-block-id="${id}"][data-slot="docblocks/block-content"]`;
  const inner = first.container.querySelector<HTMLElement>(selector);
  expect(inner).not.toBeNull();
  act(() => seat(inner!, 2));
  act(() => doc.insertText(id, 5, "!"));
  fireEvent.keyDown(inner!, { key: "z", code: "KeyZ", ctrlKey: true });
  expect(doc.getText(id)).toBe("hello");

  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  act(() => seat(inner!, 3));
  expect(frames.length).toBeGreaterThan(0);
  first.unmount();

  const replacement = render(
    <EditorProvider doc={doc}>
      <Editor />
    </EditorProvider>
  );
  const replacementInner = replacement.container.querySelector<HTMLElement>(selector);
  expect(replacementInner).not.toBeNull();
  const outside = document.createElement("input");
  document.body.append(outside);
  outside.focus();
  window.getSelection()?.removeAllRanges();
  act(() => frames.forEach((frame) => frame(0)));
  expect(document.activeElement).toBe(outside);
  outside.remove();
});
