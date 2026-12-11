import { useEffect, useMemo, useRef, useState } from "react";

import type { BlobMeta, BlobRef, BlobStore } from "../blob-store";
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

interface BlobFileResource {
  blobStore: BlobStore;
  fileId: string;
  rendersBytes: ((mimeType: string) => boolean) | undefined;
  rendersFromUrl: BlobFileOptions["rendersFromUrl"];
}

interface BlobFileSnapshot {
  ref: BlobRef | null;
  urlView: BlobUrlState | null;
  headMeta: BlobMeta | null;
  failed: boolean;
}

const EMPTY_SNAPSHOT: BlobFileSnapshot = { ref: null, urlView: null, headMeta: null, failed: false };

/**
 * Resolve metadata before loading bytes in the viewport's preload band.
 * Metadata reserves the layout and may allow a direct store URL instead of
 * an object URL. Store notifications outside the band defer reloading until
 * re-entry. A transient failure preserves the previous result for the same
 * resource; a missing file or resource switch discards it.
 */
function useBlobFile(
  fileId: string,
  rendersBytes?: (mimeType: string) => boolean,
  options: BlobFileOptions = {}
): BlobFileResult {
  const { blobStore, scrollContainer } = useEditorContext();
  const { rendersFromUrl } = options;
  const resource = useMemo<BlobFileResource>(
    () => ({ blobStore, fileId, rendersBytes, rendersFromUrl }),
    [blobStore, fileId, rendersBytes, rendersFromUrl]
  );
  const [snapshot, setSnapshot] = useState<(BlobFileSnapshot & { resource: BlobFileResource }) | null>(null);
  const [view, setView] = useState<(BlobView & { resource: BlobFileResource }) | null>(null);

  // A new resource must never render the previous resource's data, even
  // before the effects that unsubscribe and revoke its object URL run.
  const { ref, urlView, headMeta, failed } = snapshot?.resource === resource ? snapshot : EMPTY_SNAPSHOT;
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
    const { blobStore, fileId, rendersBytes, rendersFromUrl } = resource;
    const getMeta = blobStore.getMeta;
    let alive = true;
    let sequence = 0;
    setSnapshot(null);
    loadedRef.current = false;
    pendingRefreshRef.current = false;
    mountLoadSawInViewRef.current = inViewRef.current;
    if (fileId === "") {
      loadRef.current = null;
      return;
    }

    const updateSnapshot = (patch: Partial<BlobFileSnapshot>): void => {
      setSnapshot((previous) => ({
        ...(previous?.resource === resource ? previous : EMPTY_SNAPSHOT),
        ...patch,
        resource,
      }));
    };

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
            // A meta-only card or direct image URL needs no bytes.
            const stand = decideUrlStand(meta, fileId, blobStore.downloadUrl, rendersBytes, rendersFromUrl);
            urlOnly = stand.urlOnly;
            if (stand.view !== null) {
              lastStand = true;
              pendingRefreshRef.current = false;
              updateSnapshot({ ref: null, urlView: stand.view, headMeta: meta, failed: false });
              return;
            }
            updateSnapshot({ headMeta: meta });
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
        updateSnapshot({ ref: next, urlView: null, failed: false });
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
          updateSnapshot({ ref: null, urlView: null, failed: true });
          return;
        }
        if (lastStand) {
          // Keep the retry armed so the next band re-entry re-reads.
          pendingRefreshRef.current = true;
          return;
        }
        updateSnapshot({ failed: true });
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
  }, [resource]);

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
    setView({ ...ref, url, resource });
    return () => URL.revokeObjectURL(url);
  }, [ref, resource]);

  if (ref !== null && view?.resource === resource) {
    return { state: { status: "ready", blob: view.blob, meta: view.meta, url: view.url }, ref: observeRef };
  }
  if (urlView !== null) return { state: urlView, ref: observeRef };
  if (fileId === "" || failed) return { state: { status: "missing" }, ref: observeRef };
  return { state: { status: "loading", meta: headMeta, animatePlaceholder: !headSettled || inView }, ref: observeRef };
}

export { useBlobFile };
export type { BlobFileOptions, BlobFileResult };
export type { BlobFileState, BlobUrlView, BlobView } from "./blob-file-view";
