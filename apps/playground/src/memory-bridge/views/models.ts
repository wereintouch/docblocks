import type { DatabaseTableGrants, NamedView, NamedViewConfig, PersonalViewObserver } from "docblocks-react-ui";

interface ViewSessionOptions {
  ownerId: string;
  sessionId: string;
  grants: DatabaseTableGrants;
  legacyPreferences?: Partial<NamedViewConfig>;
}

interface ViewEntry {
  ownerId?: string;
  view: NamedView;
}

interface ViewWatch {
  ownerId: string;
  sessionId: string;
  grants: DatabaseTableGrants;
  observer: PersonalViewObserver;
}

export type { ViewEntry, ViewSessionOptions, ViewWatch };
