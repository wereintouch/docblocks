import type { ReactNode } from "react";

import { PLAYGROUND_VIEWS, type PlaygroundView, SCENARIO_VIEWS, WORKSPACE_VIEWS } from "./playground-views";

function ViewLinks({
  title,
  views,
  active,
}: {
  title: string;
  views: readonly PlaygroundView[];
  active: PlaygroundView;
}) {
  return (
    <div className="playground-nav-group">
      <h2 className="playground-label">{title}</h2>
      <ul className="playground-nav-list">
        {views.map((view) => {
          const { path, label } = PLAYGROUND_VIEWS[view];
          return (
            <li key={view}>
              <a className="playground-nav-link" href={path} aria-current={active === view ? "page" : undefined}>
                {label}
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function PlaygroundLayout({ active, children }: { active: PlaygroundView; children: ReactNode }) {
  return (
    <div className="playground-layout">
      <nav className="playground-nav" aria-label="Playground views">
        <p className="playground-brand">
          docblocks<span>Playground</span>
        </p>
        <ViewLinks title="Workspace" views={WORKSPACE_VIEWS} active={active} />
        <ViewLinks title="Scenarios" views={SCENARIO_VIEWS} active={active} />
      </nav>
      {children}
    </div>
  );
}

export { PlaygroundLayout };
