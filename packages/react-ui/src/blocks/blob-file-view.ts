import type { BlobMeta } from "../blob-store";
import { isSafeDownloadHref } from "../shared/utils";

/**
 * The resolved file view: the blob, its authoritative metadata, and the
 * object URL owned by the library.
 */
interface BlobView {
  blob: Blob;
  meta: BlobMeta;
  url: string;
}

/**
 * The store-URL view: the authoritative metadata plus the store's direct
 * URL (`downloadUrl`). The bytes never enter the JS heap and no object URL
 * is created. The URL serves either the download card for a payload the
 * block does not render (`ready-meta`) or an image's `src` (`ready-url` —
 * the browser's own cacheable subrequest; a payload fetched into an object
 * URL never reuses the native cache on WebKit).
 */
interface BlobUrlView {
  meta: BlobMeta;
  /** The download href (`ready-meta`) or the image's src (`ready-url`): the
   *  store's `downloadUrl`. */
  url: string;
}

/**
 * The file's resolution state over the blob store: `loading` while the
 * resolution is in flight (the block renders its placeholder) with the
 * metadata the head lookup already returned (the placeholder reserves the
 * aspect ratio from it); `missing` when the resolution was rejected (the id
 * maps to no blob in this store); `ready` with the object URL over the
 * resolved ref (a store change re-fetches while the previous view keeps
 * showing, so a rename updates in place instead of flashing the
 * placeholder); `ready-meta` over the meta-only view (the store's `getMeta`
 * + `downloadUrl` — no bytes, no object URL); and `ready-url` over the
 * direct-URL view (a renderable image served by the store's `downloadUrl` —
 * the browser fetches the bytes itself).
 */
type BlobFileState =
  | { status: "loading"; meta: BlobMeta | null; animatePlaceholder: boolean }
  | { status: "missing" }
  | ({ status: "ready" } & BlobView)
  | ({ status: "ready-meta" } & BlobUrlView)
  | ({ status: "ready-url" } & BlobUrlView);

/** The store-URL view's resolved state (the card's href or the image's src). */
type BlobUrlState = Extract<BlobFileState, { status: "ready-meta" | "ready-url" }>;

/** The store-URL decision: whether the head decided a store-URL view (the
 *  bytes then never load) and, when it did, that view. */
interface BlobUrlStand {
  urlOnly: boolean;
  view: BlobUrlState | null;
}

/**
 * The store-URL decision over the resolved metadata. A MIME the block does
 * not render (the `rendersBytes` predicate) gets the meta-only view: the
 * store's `downloadUrl` as the download href, no bytes. A renderable MIME
 * the `rendersFromUrl` predicate claims gets the direct-URL view: the
 * image's own `<img>` subrequest, so the browser fetches and caches the
 * payload natively and the block neither holds the bytes nor loses the
 * response cache on the next mount. An absent URL, an unclaimed MIME, and
 * an executable-scheme URL keep the bytes' path (the store's URL is
 * untrusted — the same gate as the download href).
 */
function decideUrlStand(
  meta: BlobMeta,
  fileId: string,
  downloadUrl: ((fileId: string) => string) | undefined,
  rendersBytes: ((mimeType: string) => boolean) | undefined,
  rendersFromUrl: ((mimeType: string) => boolean) | undefined
): BlobUrlStand {
  const url = downloadUrl === undefined ? null : downloadUrl(fileId);
  if (url !== null && rendersBytes !== undefined && !rendersBytes(meta.mimeType)) {
    return { urlOnly: true, view: { status: "ready-meta", meta, url } };
  }
  if (url !== null && rendersFromUrl !== undefined && rendersFromUrl(meta.mimeType) && isSafeDownloadHref(url)) {
    return { urlOnly: true, view: { status: "ready-url", meta, url } };
  }
  return { urlOnly: false, view: null };
}

export type { BlobFileState, BlobUrlState, BlobUrlStand, BlobUrlView, BlobView };
export { decideUrlStand };
