import { Button, cn } from "docblocks-react-ui";

import { useState } from "react";

import type { PresenceState } from "docblocks-core";

import { BridgeInspector } from "./inspect/BridgeInspector";
import { JsonInspector } from "./inspect/JsonInspector";
import { PresencePanel } from "./inspect/PresencePanel";
import { type WireEvent, WireLog } from "./inspect/WireLog";
import type { Runtime } from "./use-sync-runtime";

const TABS = [
  { id: "json", label: "JSON" },
  { id: "wire", label: "Wire" },
  { id: "presence", label: "Presence" },
  { id: "bridge", label: "Bridge" },
] as const;

type InspectTab = (typeof TABS)[number]["id"];

function PaneInspectors({
  client,
  runtime,
  wire,
  presence,
  peerLetter,
}: {
  client: "a" | "b";
  runtime: Runtime;
  wire: WireEvent[];
  presence: PresenceState[];
  peerLetter: "a" | "b";
}) {
  const [tab, setTab] = useState<InspectTab>("json");
  return (
    <section className="playground-panel-card" aria-label="Live inspectors">
      <h3 className="playground-label">Live inspectors</h3>
      <div className="playground-control-row" role="group" aria-label="Inspector view">
        {TABS.map(({ id, label }) => (
          <Button
            key={id}
            type="button"
            variant="outline"
            size="sm"
            data-testid={`inspecttab-${client}-${id}`}
            aria-pressed={tab === id}
            className={cn(
              "h-auto gap-0 rounded px-2 py-0.5 text-xs font-normal shadow-none",
              tab === id && "bg-accent"
            )}
            onClick={() => setTab(id)}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="playground-inspector-body">
        <div hidden={tab !== "json"}>
          <JsonInspector client={client} doc={runtime.doc} />
        </div>
        <div hidden={tab !== "wire"}>
          <WireLog client={client} events={wire} />
        </div>
        <div hidden={tab !== "presence"}>
          <PresencePanel client={client} peerLabel={peerLetter} mountAt={runtime.mountedAt} peers={presence} />
        </div>
        <div hidden={tab !== "bridge"}>
          <BridgeInspector client={client} />
        </div>
      </div>
    </section>
  );
}

export { PaneInspectors };
