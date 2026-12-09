// @vitest-environment jsdom
// The lazy blob resolution's shared stand: the IntersectionObserver stub
// (a realistic lifecycle — the observer delivers entries only while it is
// connected and the target stands observed), the below-the-fold geometry,
// the band's entry / exit, the store fixture with the metadata's head
// phase, the image doc's render, and the DOM reads.
import { act, render } from "@testing-library/react";
import { expect, vi } from "vitest";

import { createDoc } from "docblocks-core";
import type { Doc } from "docblocks-core";

import { Editor } from "../src/Editor";
import type { BlobMeta, BlobRef, BlobStore } from "../src/blob-store";
import { EditorProvider } from "../src/editor-provider";
import type { EditorProviderProps } from "../src/editor-provider";

const CREATED_AT = "2026-11-23T00:00:00.000Z";
const IMAGE_ID = "img-1";

interface ObserverRecord {
  callback: IntersectionObserverCallback;
  options: IntersectionObserverInit | undefined;
  /** The observed targets (a real observer's `observe` / `unobserve`). */
  targets: Set<Element>;
  /** A real observer delivers no entry once `disconnect`'d. */
  connected: boolean;
}

const observers: ObserverRecord[] = [];

class FakeIntersectionObserver {
  readonly record: ObserverRecord;

  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.record = { callback, options, targets: new Set(), connected: true };
    observers.push(this.record);
  }

  observe(element: Element): void {
    this.record.targets.add(element);
  }

  unobserve(element: Element): void {
    this.record.targets.delete(element);
  }

  disconnect(): void {
    this.record.connected = false;
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

/** Every element's box sits below the fold (the observer's band decides). */
function standBelowFold(): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    top: 2_000,
    bottom: 2_100,
    left: 0,
    right: 100,
    width: 100,
    height: 100,
    x: 0,
    y: 2_000,
    toJSON: () => ({}),
  } as DOMRect);
}

/** Every element's box stands in the viewport (the first screen's stand). */
function standAboveFold(): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    top: 100,
    bottom: 200,
    left: 0,
    right: 100,
    width: 100,
    height: 100,
    x: 0,
    y: 100,
    toJSON: () => ({}),
  } as DOMRect);
}

/** Stand the observer stub over the page (the fixture's teardown resets it). */
function standObservers(): void {
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
}

/** Deliver a band's entry / exit over the `index`'th observer's target —
 *  the real lifecycle's stand: the entry lands only while the observer is
 *  connected and the target stands observed (the leaver's fake observation
 *  stands no real stand, so an impossible delivery throws). */
function deliverBand(isIntersecting: boolean, index = 0): void {
  const record = observers[index];
  expect(record, "the viewport observer should stand").toBeDefined();
  const target = [...record!.targets].pop();
  expect(record!.connected, "the observer should stand connected (the real lifecycle's stand)").toBe(true);
  expect(target, "the observer should stand an observed target").toBeDefined();
  act(() => {
    record!.callback(
      [{ isIntersecting, target: target! } as IntersectionObserverEntry],
      record as unknown as IntersectionObserver
    );
  });
}

/** The block enters the preload band (the band's entry's stand). */
function enterBand(index = 0): void {
  deliverBand(true, index);
}

/** The block leaves the preload band (the band's exit's stand). */
function exitBand(index = 0): void {
  deliverBand(false, index);
}

/** The `index`'th observer's observed target (the gate's stable box). */
function observed(index = 0): Element | undefined {
  return [...(observers[index]?.targets ?? [])].pop();
}

interface StoreHarness {
  store: BlobStore;
  get: ReturnType<typeof vi.fn>;
  getMeta: ReturnType<typeof vi.fn>;
  /** Notify the `fileId`'s subscribers without a rename (a byte replacement's
   *  stand). */
  emit: (fileId: string) => void;
}

function makeStore(options: {
  meta: BlobMeta;
  /** `true` stands the default head lookup over the mutable meta; a function
   *  stands its own (the failure's scripting). Absent — the store stands no
   *  `getMeta` member (the legacy's path). */
  getMeta?: boolean | ((fileId: string) => Promise<BlobMeta>);
  get?: (fileId: string) => Promise<BlobRef>;
}): StoreHarness {
  const metaState = { ...options.meta };
  const get = vi.fn(
    options.get ?? (async (): Promise<BlobRef> => ({ blob: new Blob(["bytes"]), meta: { ...metaState } }))
  );
  const defaultGetMeta = async (): Promise<BlobMeta> => ({ ...metaState });
  const getMeta = vi.fn(typeof options.getMeta === "function" ? options.getMeta : defaultGetMeta);
  const listeners = new Map<string, Set<() => void>>();
  const store: BlobStore = {
    get,
    upload: async () => "up-1",
    rename: async (fileId, name) => {
      metaState.name = name;
      for (const listener of listeners.get(fileId) ?? []) listener();
      return { ...metaState };
    },
    subscribe: (fileId, onChange) => {
      let entries = listeners.get(fileId);
      if (entries === undefined) {
        entries = new Set();
        listeners.set(fileId, entries);
      }
      entries.add(onChange);
      return () => {
        entries.delete(onChange);
      };
    },
  };
  if (options.getMeta !== undefined) store.getMeta = getMeta;
  const emit = (fileId: string): void => {
    for (const listener of listeners.get(fileId) ?? []) listener();
  };
  return { store, get, getMeta, emit };
}

function imageDoc(): { doc: Doc; imageId: string } {
  const doc = createDoc({ id: "doc-lazy", createdAt: CREATED_AT });
  const imageId = doc.insertBlock("image", { src: IMAGE_ID });
  return { doc, imageId };
}

function renderImage(store: BlobStore, props: Partial<EditorProviderProps> = {}) {
  const { doc, imageId } = imageDoc();
  const utils = render(
    <EditorProvider doc={doc} blobStore={store} {...props}>
      <Editor />
    </EditorProvider>
  );
  return { doc, imageId, ...utils };
}

function placeholder(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-slot="docblocks/image-placeholder"]');
}

function image(): HTMLImageElement | null {
  return document.querySelector<HTMLImageElement>('[data-slot="docblocks/image"]');
}

/** Reset the per-test stands (the suite's afterEach). */
function resetLazyStand(): void {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  observers.length = 0;
}

export {
  CREATED_AT,
  IMAGE_ID,
  enterBand,
  exitBand,
  image,
  imageDoc,
  makeStore,
  observed,
  observers,
  placeholder,
  renderImage,
  resetLazyStand,
  standAboveFold,
  standBelowFold,
  standObservers,
};
