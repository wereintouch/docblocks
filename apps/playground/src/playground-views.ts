const WORKSPACE_VIEWS = ["document", "canvas", "tables", "ds"] as const;
const SCENARIO_VIEWS = ["catalog", "attrDemo", "longdoc", "article", "heavy", "cycle"] as const;
type PlaygroundView = (typeof WORKSPACE_VIEWS)[number] | (typeof SCENARIO_VIEWS)[number];

type ViewLink = { path: string; label: string; room?: string };

const PLAYGROUND_VIEWS: Record<PlaygroundView, ViewLink> = {
  document: { path: "/", label: "Document" },
  canvas: { path: "/canvas", label: "Canvas" },
  tables: { path: "/tables", label: "Tables" },
  ds: { path: "/design-system", label: "Design system" },
  catalog: { path: "/catalog", label: "Block catalog", room: "catalog-demo" },
  attrDemo: { path: "/attributes", label: "Custom attributes" },
  longdoc: { path: "/long-document", label: "Long document" },
  article: { path: "/large-article", label: "Large article" },
  heavy: { path: "/heavy-canvas", label: "Heavy canvas" },
  cycle: { path: "/sync-embed-cycle", label: "Sync-embed cycle", room: "cycle-demo" },
};

// Standalone views take precedence over editor presets, as in the query URLs.
const VIEW_PRIORITY = [
  "tables",
  "ds",
  "article",
  "longdoc",
  "heavy",
  "canvas",
  "catalog",
  "attrDemo",
  "cycle",
] as const;

/** A named path supplies its legacy query flag unless the URL sets it explicitly. */
function readPlaygroundLocation({ pathname, search }: Pick<Location, "pathname" | "search">) {
  const params = new URLSearchParams(search);
  const path = pathname.replace(/\/$/, "");
  const preset = VIEW_PRIORITY.find((name) => PLAYGROUND_VIEWS[name].path === path);
  if (preset !== undefined && !params.has(preset)) params.set(preset, "1");
  const view: PlaygroundView =
    VIEW_PRIORITY.find((name) => {
      const value = params.get(name);
      return name === "longdoc" ? value !== null && value !== "0" : value === "1";
    }) ?? "document";
  const room = view === preset ? PLAYGROUND_VIEWS[view].room : undefined;
  return { params, view, room };
}

function paneHref(client: "a" | "b", role: "editor" | "viewer"): string {
  const url = new URL(window.location.href);
  url.searchParams.set("client", client);
  if (role === "viewer") url.searchParams.set("role", role);
  else url.searchParams.delete("role");
  return `${url.pathname}${url.search}`;
}

export { PLAYGROUND_VIEWS, SCENARIO_VIEWS, WORKSPACE_VIEWS, paneHref, readPlaygroundLocation };
export type { PlaygroundView };
