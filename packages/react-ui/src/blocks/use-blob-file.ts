import { useEffect, useRef, useState } from "react";

import type { BlobMeta, BlobRef } from "../blob-store";
import { useEditorContext } from "../editor-provider";
import { BlobNotFoundError } from "../shared/errors";
import { useInView } from "../shared/hooks/use-in-view";
import { decideUrlStand } from "./blob-file-view";
import type { BlobFileState, BlobUrlState, BlobView } from "./blob-file-view";

interface BlobFileOptions {
  /** The eager stand: the bytes resolve at mount over the viewport gate's
   *  absence (the cover, the consumer's own gallery). */
  eager?: boolean;
  /** The MIME predicate for the store's direct-URL stand: a `true` over a
   *  store that supplies `downloadUrl` renders the block from that URL (the
   *  browser's own cacheable subrequest) instead of fetching the bytes into
   *  an object URL. Undeclared — every renderable MIME resolves the bytes. */
  rendersFromUrl?: (mimeType: string) => boolean;
}

interface BlobFileResult {
  /** The resolution's state. */
  state: BlobFileState;
  /** The observed element (the block's stable wrapper): the viewport gate's
   *  target. Unused when the eager option is set. */
  ref: (node: HTMLElement | null) => void;
}

/**
 * Resolve a file id and keep the object URL synchronized with store
 * changes. The resolution stands in two phases: the metadata's lookup (the
 * store's opt-in `getMeta` — no body transfer) runs at mount, and the
 * bytes' fetch (`get` + the object URL) runs only once the block's box
 * stands in the viewport's preload band (framed by the consumer's
 * `scrollContainer` when the document scrolls inside one) — the
 * viewport-gated lazy loading. The gate waits for the head's metadata over a store that offers
 * it: the reserved aspect ratio is the layout the band's decision is made
 * on (a document of images resolves its first screen only).
 *
 * With a `getMeta` member the non-renderable MIME (the predicate) stands
 * the meta-only view when the store supplies a `downloadUrl`; a renderable
 * MIME the `rendersFromUrl` predicate claims stands the direct-URL view (the
 * image's own `<img>` subrequest, no bytes in the JS heap) over the same
 * store member; the remaining renderable MIME (and the absent
 * `downloadUrl`) resolves the bytes over `get` as before. Without `getMeta`
 * the resolution stands the legacy path's phases: no metadata before the
 * bytes, the bytes over `get` once the block is in view.
 *
 * The gate observes the block's stable wrapper (the element the caller
 * attaches `ref` to) and keeps tracking it as it moves. A store change
 * re-resolves while the block is inside the band; outside the band the
 * re-read is deferred, and the next time the block re-enters the band the
 * fresh state is resolved. A resolved view never falls back to the
 * placeholder on a transient read failure: the last successful view stays,
 * and the next store notification or band re-entry re-reads. A definitive
 * store rejection — the id maps to no blob in this store (unknown, removed,
 * or access denied), which the store signals by rejecting with
 * `BlobNotFoundError` — and an id or store switch discard the resolved
 * view. An empty `fileId` shows the missing state without any store read.
 */
function useBlobFile(
  fileId: string,
  rendersBytes?: (mimeType: string) => boolean,
  options: BlobFileOptions = {}
): BlobFileResult {
  const { blobStore, scrollContainer } = useEditorContext();
  // The store's optional head lookup (captured for the effect's closure —
  // its presence narrows the member type once, not per read).
  const getMeta = blobStore.getMeta;
  const rendersFromUrl = options.rendersFromUrl;
  const [ref, setRef] = useState<BlobRef | null>(null);
  const [urlView, setUrlView] = useState<BlobUrlState | null>(null);
  /** The head's metadata (the loading stand's aspect-ratio input). */
  const [headMeta, setHeadMeta] = useState<BlobMeta | null>(null);
  /** The resolution's rejection (the missing stand) — a resolve clears it. */
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<BlobView | null>(null);

  // The head's phase is in (or the store stands none): the gate's layout is
  // the one the placeholder reserves from the metadata.
  const headSettled =
    options.eager === true || blobStore.getMeta === undefined || headMeta !== null || urlView !== null || failed;
  // Continuous tracking: the in-view flag follows the block's later moves
  // (scrolling away and back), so a store change's re-read is gated on the
  // block's actual position.
  const { ref: observeRef, inView } = useInView({
    disabled: options.eager === true,
    ready: headSettled,
    root: scrollContainer,
    persistent: true,
  });

  // The gate's live stand: the effects below read it without re-running the
  // resolution effect over every flip (the entry triggers its own load).
  const inViewRef = useRef(inView);
  /** True once the bytes resolved: a later store change re-resolves them
   *  only over the band (the previous view keeps standing outside it). */
  const loadedRef = useRef(false);
  /** A store change arrived outside the band and waits for a re-read: the
   *  next band re-entry picks it up. The flag also stays set when the retry
   *  itself fails transiently, so the following re-entry retries again. */
  const pendingRefreshRef = useRef(false);
  const loadRef = useRef<((freshHead: boolean) => void) | null>(null);
  const firstInViewRun = useRef(true);
  /** Whether the block was in view when the mount load ran. The gate
   *  effect's first in-view run issues the entry load only if the mount
   *  load ran while out of band (then the first-screen load is deferred to
   *  that entry). */
  const mountLoadSawInViewRef = useRef(false);

  useEffect(() => {
    let alive = true;
    let sequence = 0;
    setRef(null);
    setUrlView(null);
    setHeadMeta(null);
    setFailed(false);
    loadedRef.current = false;
    pendingRefreshRef.current = false;
    mountLoadSawInViewRef.current = inViewRef.current;
    // The empty id stands no store key (an absent cover's row): the missing
    // stand without a read.
    if (fileId === "") {
      setFailed(true);
      return;
    }

    /** The head's resolved stand over this resolution's lifetime: the
     *  band's entry reuses it (the store's change re-reads it fresh). */
    let head: BlobMeta | null = null;
    /** The head's in-flight request: a non-fresh load joins it instead of
     *  issuing a second lookup while one is pending. */
    let headRequest: Promise<BlobMeta> | null = null;
    /** The head decided a store-URL stand (no bytes stand over any band). */
    let urlOnly = false;
    /** Whether a view resolved in this resolution's lifetime: a transient
     *  rejection then keeps the current view instead of showing the missing
     *  card. */
    let lastStand = false;

    const load = async (freshHead: boolean): Promise<void> => {
      if (fileId === "") return;
      const request = ++sequence;
      const current = (): boolean => alive && request === sequence;
      try {
        // The meta's stand (the store's opt-in): the lightweight metadata's
        // lookup over the body's transfer — the meta-only view stands when
        // the MIME is not the block's renderable one and the store supplies
        // the download's URL (otherwise the bytes' phase stands). The band's
        // entry reuses the head the mount's phase resolved; a store change
        // re-reads it (the store's metadata is the source of truth).
        if (getMeta !== undefined) {
          if (freshHead || head === null) {
            // A non-fresh load joins a pending lookup: the head stands once
            // per resolution (a store change starts a fresh one).
            const pending = freshHead || headRequest === null ? getMeta(fileId) : headRequest;
            headRequest = pending;
            const meta = await pending.catch((error: unknown) => {
              if (headRequest === pending) headRequest = null;
              throw error;
            });
            if (!current()) return;
            head = meta;
            setHeadMeta(meta);
            // The store-URL decision (meta-only card or direct image URL):
            // once the head decides a store-URL view, the bytes never load.
            const stand = decideUrlStand(meta, fileId, blobStore.downloadUrl, rendersBytes, rendersFromUrl);
            urlOnly = stand.urlOnly;
            if (stand.view !== null) {
              lastStand = true;
              pendingRefreshRef.current = false;
              setRef(null);
              setUrlView(stand.view);
              setFailed(false);
              return;
            }
          } else if (urlOnly) {
            // The head decided a store-URL stand: its bytes never resolve.
            return;
          }
        }
        // The bytes' phase waits for the box's entry into the preload band;
        // a resolved view stands over the store's change outside the band
        // (the rename's in-place update, no placeholder's return).
        if (!inViewRef.current) return;
        const next = await blobStore.get(fileId);
        if (!current()) return;
        loadedRef.current = true;
        lastStand = true;
        pendingRefreshRef.current = false;
        setRef(next);
        setUrlView(null);
        setFailed(false);
      } catch (error) {
        if (!current()) return;
        // A definitive rejection (BlobNotFoundError — the id maps to no blob
        // in this store: unknown, removed, or access denied) discards the
        // resolved view. Any other rejection is a transient read failure: a
        // resolved view keeps showing (the next store notification or band
        // re-entry re-reads); an initial read failure shows the missing card.
        if (error instanceof BlobNotFoundError) {
          lastStand = false;
          loadedRef.current = false;
          pendingRefreshRef.current = false;
          setRef(null);
          setUrlView(null);
          setFailed(true);
          return;
        }
        if (lastStand) {
          // Keep the retry armed so the next band re-entry re-reads.
          pendingRefreshRef.current = true;
          return;
        }
        setFailed(true);
      }
    };
    loadRef.current = (freshHead: boolean) => {
      void load(freshHead);
    };
    const unsubscribe = blobStore.subscribe(fileId, () => {
      // A store change (a rename or a byte replacement) re-reads the head:
      // the store's metadata is the source of truth. Outside the band the
      // re-read is deferred — no transfer while the block is away — and the
      // next band re-entry picks it up.
      if (inViewRef.current) {
        pendingRefreshRef.current = false;
        void load(true);
      } else {
        pendingRefreshRef.current = true;
      }
    });
    void load(false);

    return () => {
      alive = false;
      unsubscribe();
    };
  }, [blobStore, fileId, rendersBytes, rendersFromUrl]);

  useEffect(() => {
    inViewRef.current = inView;
    if (!inView) return;
    if (firstInViewRun.current) {
      firstInViewRun.current = false;
      // The mount load is the resolution effect's own load: the entry load
      // runs only when that load ran while out of band (the first-screen
      // load is then deferred to this entry).
      if (!mountLoadSawInViewRef.current || pendingRefreshRef.current) loadRef.current?.(pendingRefreshRef.current);
      return;
    }
    // A resolved view re-reads only when a deferred store change is pending.
    // The pending flag is cleared by the load itself, so a transient failure
    // keeps it set and the next band re-entry retries.
    if (loadedRef.current && !pendingRefreshRef.current) return;
    loadRef.current?.(pendingRefreshRef.current);
  }, [inView]);

  useEffect(() => {
    if (ref === null) {
      setView(null);
      return;
    }
    const url = URL.createObjectURL(ref.blob);
    setView({ ...ref, url });
    return () => URL.revokeObjectURL(url);
  }, [ref]);

  if (view !== null) return { state: { status: "ready", ...view }, ref: observeRef };
  if (urlView !== null) return { state: urlView, ref: observeRef };
  if (failed) return { state: { status: "missing" }, ref: observeRef };
  return { state: { status: "loading", meta: headMeta, animatePlaceholder: !headSettled || inView }, ref: observeRef };
}

export { useBlobFile };
export type { BlobFileOptions, BlobFileResult };
export type { BlobFileState, BlobUrlView, BlobView } from "./blob-file-view";
