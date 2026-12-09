// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { createDoc } from "docblocks-core";

import { Editor } from "../src/Editor";
import { EditorProvider, useEditorContext } from "../src/editor-provider";
import type { EditorStore } from "../src/state";

afterEach(cleanup);

function globalNotifications(count: number) {
  const doc = createDoc({ id: "paragraphs" });
  const ids = Array.from({ length: count }, () => doc.insertBlock("paragraph"));
  const edited = ids[Math.floor(count / 2)]!;
  let store!: EditorStore;
  function Capture() {
    store = useEditorContext().store;
    return null;
  }
  const view = render(
    <EditorProvider doc={doc}>
      <Capture />
    </EditorProvider>
  );
  const subscribe = store.subscribe;
  let notifications = 0;
  vi.spyOn(store, "subscribe").mockImplementation((listener) =>
    subscribe((state, prev) => {
      notifications++;
      listener(state, prev);
    })
  );
  view.rerender(
    <EditorProvider doc={doc}>
      <Editor />
    </EditorProvider>
  );
  const inners = view.container.querySelectorAll('[data-slot="docblocks/block-content"]');
  expect(inners).toHaveLength(count);
  act(() => store.getState().setSelection({ kind: "text", from: { blockId: edited, offset: 0 }, to: null }));
  notifications = 0;
  act(() => doc.insertText(edited, 0, "hello"));
  expect(inners[Math.floor(count / 2)]?.textContent).toBe("hello");
  const typing = notifications;
  notifications = 0;
  act(() => store.getState().setSelection({ kind: "text", from: { blockId: edited, offset: 3 }, to: null }));
  const caret = notifications;
  view.unmount();
  return { typing, caret };
}

it("does not add per-paragraph global callbacks for edits or caret movement", () => {
  const short = globalNotifications(3);
  expect(short.typing).toBeGreaterThan(0);
  expect(short.caret).toBeGreaterThan(0);
  expect(globalNotifications(50)).toEqual(short);
});
