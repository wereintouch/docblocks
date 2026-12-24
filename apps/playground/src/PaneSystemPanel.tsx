import { Button } from "docblocks-react-ui";

import type { Ref } from "react";

import type { PresenceState } from "docblocks-core";

import { ChaosBar } from "./ChaosBar";
import { PaneInspectors } from "./PaneInspectors";
import type { WireEvent } from "./inspect/WireLog";
import { paneHref } from "./playground-views";
import type { ConnectionStatus, Runtime } from "./use-sync-runtime";

const TOGGLE_BTN = "h-auto gap-0 rounded-md px-2.5 py-0.5 text-[13px] font-normal shadow-none";

function SettingToggle({
  label,
  enabled,
  options: [on, off],
  testId,
  onChange,
}: {
  label: string;
  enabled: boolean;
  options: [string, string];
  testId: string;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <div className="playground-setting" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="playground-control-row">
        <Button
          type="button"
          variant={enabled ? "default" : "outline"}
          size="sm"
          data-testid={`${testId}-${on}`}
          aria-pressed={enabled}
          className={TOGGLE_BTN}
          onClick={() => onChange(true)}
        >
          {on}
        </Button>
        <Button
          type="button"
          variant={!enabled ? "default" : "outline"}
          size="sm"
          data-testid={`${testId}-${off}`}
          aria-pressed={!enabled}
          className={TOGGLE_BTN}
          onClick={() => onChange(false)}
        >
          {off}
        </Button>
      </div>
    </div>
  );
}

function PaneSystemPanel({
  client,
  role,
  syncUrl,
  connection,
  onReconnect,
  dark,
  onDarkChange,
  coverPresetsOn,
  onCoverPresetsChange,
  runtime,
  onPublish,
  presenceControlsRef,
  wire,
  presence,
  peerLetter,
}: {
  client: "a" | "b";
  role: "editor" | "viewer";
  syncUrl: string;
  connection: ConnectionStatus;
  onReconnect: () => void;
  dark: boolean;
  onDarkChange: (dark: boolean) => void;
  coverPresetsOn: boolean;
  onCoverPresetsChange: (on: boolean) => void;
  runtime: Runtime | null;
  onPublish?: () => void;
  presenceControlsRef: Ref<HTMLDivElement>;
  wire: WireEvent[];
  presence: PresenceState[];
  peerLetter: "a" | "b";
}) {
  const { connected, reason } = connection;
  const status = connected ? "connected" : "disconnected";
  const statusText = reason === undefined ? status : `${status}: ${reason}`;
  return (
    <aside className="playground-side-panel" aria-label="Document controls and diagnostics">
      <header className="playground-panel-header">
        <h2>Debug panel</h2>
        <span className="playground-tag">Client {client.toUpperCase()}</span>
      </header>
      <section className="playground-panel-card" aria-label="Document controls">
        <h3 className="playground-label">Document controls</h3>
        <SettingToggle
          label="Theme"
          enabled={dark}
          options={["dark", "light"]}
          testId={`theme-${client}`}
          onChange={onDarkChange}
        />
        <SettingToggle
          label="Cover presets"
          enabled={coverPresetsOn}
          options={["on", "off"]}
          testId={`coverpresets-${client}`}
          onChange={onCoverPresetsChange}
        />
        <div className="playground-presence-slot" ref={presenceControlsRef} />
        {onPublish !== undefined && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={`publish-${client}`}
            className={TOGGLE_BTN}
            onClick={onPublish}
          >
            Publish snapshot
          </Button>
        )}
      </section>
      <section className="playground-panel-card" aria-label="Connection and relay">
        <h3 className="playground-label">Connection & relay</h3>
        <div className="playground-setting">
          <span role="status" className="playground-status" data-connected={connected} data-testid={`status-${client}`}>
            {statusText}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={`reconnect-${client}`}
            className={TOGGLE_BTN}
            onClick={onReconnect}
          >
            reconnect
          </Button>
        </div>
        {role === "editor" && (
          <>
            <ChaosBar syncUrl={syncUrl} />
            <div className="playground-control-row">
              <Button asChild variant="outline" size="sm" className={TOGGLE_BTN}>
                <a href={paneHref(peerLetter, "editor")} target="_blank" rel="noopener">
                  Open client {peerLetter.toUpperCase()}
                </a>
              </Button>
              <Button asChild variant="outline" size="sm" className={TOGGLE_BTN}>
                <a href={paneHref(client, "viewer")} target="_blank" rel="noopener">
                  Open reader
                </a>
              </Button>
            </div>
          </>
        )}
      </section>
      {runtime !== null && (
        <PaneInspectors client={client} runtime={runtime} wire={wire} presence={presence} peerLetter={peerLetter} />
      )}
    </aside>
  );
}

export { PaneSystemPanel };
