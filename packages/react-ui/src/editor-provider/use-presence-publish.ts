/** The provider's awareness publish: the local selection state travels
 *  into the provider's awareness over the sharing contract — the grant is
 *  session state (the store's sharing slice, the default "off"): "off" /
 *  the read-only stand publishes the identity only, "everyone" publishes
 *  the plaintext selection (the legacy stand), and a targeted grant
 *  encrypts per target over the consumer's cipher (no cipher — the
 *  publish stands dropped). Debounced on change, identity-only
 *  immediately on window blur or page unload, and an immediate re-publish
 *  on window focus (closing the stale-null gap after a blur). The cleanup
 *  disposes the whole publish surface: window listeners (focus included —
 *  a post-unmount focus must not resurrect a publish) and any in-flight
 *  async publish (the cipher's encrypt landing over the unmount or a
 *  provider swap is dropped, never sent over the stale provider). A transport
 *  that re-sends the local awareness state on (re)connect
 *  (WsSyncProvider does) restores the payload automatically after a
 *  reconnect. */
import { useEffect, useLayoutEffect, useRef } from "react";

import { presenceSelectionOf } from "docblocks-core";
import type { Selection, SyncProvider } from "docblocks-core";

import { buildPresencePayload } from "../presence";
import type { EditorStore } from "../state";
import { AWARENESS_DEBOUNCE_MS } from "./constants";
import type { PresenceConfig } from "./models";

function usePresencePublish(
  provider: SyncProvider | undefined,
  store: EditorStore,
  presence: PresenceConfig | undefined,
  viewMode: boolean
): void {
  const sessionRef = useRef({ provider, store, presence, viewMode });
  const clearSelectionRef = useRef<(() => void) | null>(null);
  const refreshSelectionRef = useRef<(() => void) | null>(null);

  // Invalidate pending publications on the committed mode change without
  // restarting the subscription or resetting its sequence counter.
  useLayoutEffect(() => {
    const previous = sessionRef.current;
    sessionRef.current = { provider, store, presence, viewMode };
    if (previous.provider !== provider || previous.store !== store) return;
    const presenceChanged =
      previous.presence?.userId !== presence?.userId ||
      previous.presence?.name !== presence?.name ||
      previous.presence?.crypto !== presence?.crypto;
    if (presenceChanged) {
      clearSelectionRef.current?.();
      if (!viewMode) refreshSelectionRef.current?.();
    } else if (viewMode && !previous.viewMode) {
      clearSelectionRef.current?.();
    }
  }, [provider, store, presence, viewMode]);

  useEffect(() => {
    if (provider === undefined) return;

    // The monotonic publication counter (every publish increments it — the
    // recipient's seq guard orders the async decrypts).
    let seq = 0;
    // The async publish's token: a grant that changed in flight (the
    // cipher's await) must not land over the newer state.
    let publishToken = 0;
    // The effect's disposed stand: cleanup (the unmount or a provider /
    // store swap) drops every in-flight async publish — the awaited cipher
    // must not land over the stale provider afterwards.
    let disposed = false;
    const isCurrentSession = (): boolean =>
      !disposed && sessionRef.current.provider === provider && sessionRef.current.store === store;

    const publish = (selection: Selection): void => {
      if (!isCurrentSession()) return;
      const token = ++publishToken;
      const { presence, viewMode } = sessionRef.current;
      const sharing = store.getState().sharing;
      if (selection.kind === "none") {
        const payload: Record<string, unknown> = { selection: null, seq: ++seq, updatedAt: Date.now() };
        if (presence?.userId !== undefined) payload.userId = presence.userId;
        if (presence?.name !== undefined) payload.name = presence.name;
        provider.setAwareness(payload);
        return;
      }
      void (async () => {
        const payload = await buildPresencePayload({
          selection: presenceSelectionOf(selection),
          sharing,
          viewMode,
          identity: presence ?? {},
          crypto: presence?.crypto ?? null,
          seq: ++seq,
          updatedAt: Date.now(),
        });
        if (!isCurrentSession() || token !== publishToken || payload === null) return;
        provider.setAwareness(payload);
      })();
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const queue = (selection: Selection): void => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        publish(selection);
      }, AWARENESS_DEBOUNCE_MS);
    };
    const publishNow = (selection: Selection): void => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      publish(selection);
    };

    const unsubscribe = store.subscribe((state, prev) => {
      if (state.selection !== prev.selection) queue(state.selection);
      if (state.sharing !== prev.sharing) publish(store.getState().selection);
    });
    const clearSelection = (): void => publishNow({ kind: "none" });
    clearSelectionRef.current = clearSelection;
    refreshSelectionRef.current = () => publishNow(store.getState().selection);
    const onFocus = (): void => {
      if (timer !== undefined) return; // a queued publish carries the newest state
      publishNow(store.getState().selection);
    };
    window.addEventListener("blur", clearSelection);
    window.addEventListener("beforeunload", clearSelection);
    window.addEventListener("focus", onFocus);

    return () => {
      unsubscribe();
      disposed = true;
      clearSelectionRef.current = null;
      refreshSelectionRef.current = null;
      window.removeEventListener("blur", clearSelection);
      window.removeEventListener("beforeunload", clearSelection);
      window.removeEventListener("focus", onFocus);
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [provider, store]);
}

export { usePresencePublish };
