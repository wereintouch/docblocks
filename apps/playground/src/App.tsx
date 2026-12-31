import { DsPanel } from "./DsPanel";
import { LargeArticle } from "./LargeArticle";
import { PlaygroundLayout } from "./PlaygroundLayout";
import { SyncPane } from "./SyncPane";
import { TablesSection } from "./TablesSection";
import { parseLongdocCount } from "./longdoc-seed";
import { readPlaygroundLocation } from "./playground-views";

const RELAY_ORIGIN = `ws://localhost:${import.meta.env.VITE_DOCBLOCKS_RELAY_PORT}`;

function defaultRoom(canvas: boolean, heavy: boolean, longdoc: number): string {
  if (heavy) return "heavy-demo";
  if (longdoc > 0) return "longdoc-demo";
  return canvas ? "canvas-demo" : "doc-1";
}

function PlaygroundScreen({ params, room }: { params: URLSearchParams; room: string | undefined }) {
  if (params.get("tables") === "1") return <TablesSection />;
  if (params.get("ds") === "1") return <DsPanel />;
  if (params.get("article") === "1") return <LargeArticle edit={params.get("mode") === "edit"} />;
  const client = params.get("client") === "b" ? "b" : "a";
  const canvas = params.get("canvas") === "1";
  const heavy = params.get("heavy") === "1";
  const longdocParam = params.get("longdoc");
  // The longdoc seed is opt-in: an absent flag or `?longdoc=0` keeps the
  // pane's default seed (the starter paragraph's stand); the bare flag or
  // a malformed value seeds the default count (200) over its own room.
  const longdocCount = longdocParam === null || longdocParam === "0" ? 0 : parseLongdocCount(longdocParam);
  const role = params.get("role") === "viewer" ? "viewer" : "editor";
  const syncUrl = params.get("syncUrl") ?? `${RELAY_ORIGIN}/${room ?? defaultRoom(canvas, heavy, longdocCount)}`;
  const catalog = params.get("catalog") === "1";
  const blobEager = params.get("blobEager") === "1";
  const innerScroll = params.get("innerScroll") === "1";
  const publishedCopyable = params.get("publishedCopyable") === "1";
  // The document's initial mode (`?mode=view` — the read-mode's open's
  // stand: the pane's provider mounts over the view's mode, the
  // read-only → edit's switch's e2e's repro).
  const initialMode = params.get("mode") === "view" ? ("view" as const) : ("edit" as const);
  const cycle = params.get("cycle") === "1";
  const attrDemo = params.get("attrDemo") === "1";
  return (
    <SyncPane
      client={client}
      syncUrl={syncUrl}
      catalog={catalog}
      canvas={canvas}
      heavy={heavy}
      longdoc={longdocCount}
      cycle={cycle}
      role={role}
      attrDemo={attrDemo}
      blobEager={blobEager}
      innerScroll={innerScroll}
      publishedCopyable={publishedCopyable}
      initialMode={initialMode}
    />
  );
}

function App() {
  const { params, view, room } = readPlaygroundLocation(window.location);
  return (
    <PlaygroundLayout active={view}>
      <PlaygroundScreen params={params} room={room} />
    </PlaygroundLayout>
  );
}

export { App };
