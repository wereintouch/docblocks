import type { MutationContext, NamedView, NamedViewConfig, SubscriptionHandle } from "../bridge";
import { listen, notify } from "./named-views-channel";
import type { ViewOptions, ViewState } from "./named-views-utils";
import { EMPTY, ambiguous, code, context, findView, message } from "./named-views-utils";

type ViewPatchSource = "edit" | "repair";

class NamedViewsState {
  state: ViewState = EMPTY;
  private listeners = new Set<() => void>();
  private active = false;
  private generation = 0;
  private handle?: SubscriptionHandle;
  private base?: NamedView;
  private reading = false;
  private pending = false;
  private epoch = 0;
  private denied = false;
  private retry?: { key: string; ctx: MutationContext };
  private unlisten?: () => void;
  private awaitingView?: { id: string; oldRevision?: string };
  constructor(private options: ViewOptions) {}
  configure = (views: ViewOptions["views"], grants: ViewOptions["grants"]) => {
    const changed = views !== this.options.views;
    this.options = { ...this.options, views, grants };
    if (changed && this.active) {
      this.generation++;
      this.handle?.unsubscribe();
      this.handle = undefined;
      this.reading = false;
      this.pending = false;
      if (this.state.busy) this.update({ busy: false });
      if (views && grants?.read) void this.watch(++this.generation);
    }
  };
  readDraft = () => this.state.draft;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  snapshot = () => this.state;
  private update(patch: Partial<ViewState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }
  start = () => {
    this.active = true;
    this.unlisten = listen(this.options.channel, this.options.tableId, this.refresh);
    if (this.options.views && this.options.grants?.read) void this.watch(++this.generation);
  };
  stop = () => {
    this.active = false;
    this.unlisten?.();
    this.unlisten = undefined;
    this.generation++;
    this.handle?.unsubscribe();
    this.handle = undefined;
    this.reading = false;
    this.pending = false;
    if (this.state.busy) this.update({ busy: false });
  };
  private async watch(generation: number) {
    try {
      const handle = await this.options.views!.subscribePersonal(this.options.tableId, {
        onInvalidate: this.refresh,
        onReconnect: () => {
          if (generation !== this.generation) return;
          this.epoch++;
          this.update({ verified: undefined });
          this.refresh();
        },
      });
      if (!this.active || generation !== this.generation) {
        handle.unsubscribe();
        return;
      }
      this.handle = handle;
      this.refresh();
    } catch (error) {
      if (this.active && generation === this.generation) this.update({ error: message(error) });
    }
  }
  refresh = () => {
    if (!this.active || !this.handle) return;
    this.pending = true;
    if (!this.reading && !this.state.busy) void this.read();
  };
  private async read() {
    const readGeneration = this.generation;
    this.reading = true;
    while (this.active && this.pending && !this.state.busy) {
      this.pending = false;
      const epoch = this.epoch;
      const generation = this.generation;
      try {
        const result = await this.options.views!.listViews(this.options.tableId);
        const { common } = result;
        const list = this.options.embedded ? { common, personal: [], lastPersonalOrCommonId: common.id } : result;
        if (!this.active || generation !== this.generation) break;
        if (epoch !== this.epoch) {
          this.pending = true;
          continue;
        }
        this.denied = false;
        this.state = { ...this.state, verified: this.options.views };
        const previous = this.state.draft;
        const selected = findView(list, previous?.id ?? list.lastPersonalOrCommonId);
        if (
          previous &&
          this.awaitingView?.id === previous.id &&
          selected &&
          selected.revision === this.awaitingView.oldRevision
        ) {
          this.update({ list, error: undefined });
        } else if (!selected) {
          // A missing private view may signal revoked access. Never retain its draft or retry body.
          this.retry = this.awaitingView = undefined;
          this.base = list.common;
          this.update({ list, draft: list.common, dirty: false, conflict: false, error: undefined });
        } else if (previous && this.state.dirty) {
          this.awaitingView = undefined;
          this.update({
            list,
            conflict: this.state.conflict || selected.revision !== this.base?.revision,
            error: undefined,
          });
        } else {
          this.awaitingView = undefined;
          this.base = selected;
          this.update({ list, draft: selected, dirty: false, conflict: false, error: undefined });
        }
      } catch (error) {
        if (!this.active || generation !== this.generation) break;
        if (["not_found", "forbidden"].includes(code(error) ?? "")) {
          this.denied = true;
          this.base = undefined;
          this.update({ ...EMPTY, verified: undefined, list: undefined, draft: undefined, error: message(error) });
        } else this.update({ error: message(error) });
      }
    }
    if (readGeneration === this.generation) {
      this.reading = false;
      if (this.active && this.pending && !this.state.busy) this.refresh();
    }
  }
  select = async (id: string) => {
    if (this.state.busy || !this.options.views || !this.state.list) return;
    const view = findView(this.state.list, id) ?? this.state.list.common;
    this.awaitingView = undefined;
    this.base = view;
    this.update({ draft: view, dirty: false, conflict: false, error: undefined });
    await this.remember(view.id);
  };
  private async remember(id: string) {
    if (!this.options.embedded && this.options.views)
      await this.execute("last", { id }, undefined, (ctx) =>
        this.options.views!.setLastView(this.options.tableId, id, ctx)
      );
  }
  patch = (config: Partial<NamedViewConfig>, source: ViewPatchSource = "edit") => {
    const { draft, busy, dirty } = this.state;
    if (!this.active || !draft || busy) return;
    this.update({ draft: { ...draft, config: { ...draft.config, ...config } }, dirty: dirty || source === "edit" });
  };
  rename = (name: string) => {
    if (this.options.views && this.state.draft && !this.state.busy)
      this.update({ draft: { ...this.state.draft, name }, dirty: true });
  };
  discard = () => {
    if (this.state.busy) return;
    const current = this.state.draft && this.state.list && findView(this.state.list, this.state.draft.id);
    this.base = current ?? this.base;
    if (this.base) this.update({ draft: this.base, dirty: false, conflict: false, error: undefined });
  };
  reload = () => {
    if (this.state.busy) return;
    if (this.state.verified === this.options.views) this.discard();
    if (!this.handle && this.active && this.options.views && this.options.grants?.read)
      void this.watch(++this.generation);
    else this.refresh();
  };
  private async execute<T>(
    kind: string,
    body: unknown,
    revision: string | undefined,
    call: (ctx: MutationContext) => Promise<T>
  ): Promise<T | undefined> {
    if (!this.active || this.state.busy) return undefined;
    const generation = this.generation;
    const key = JSON.stringify([kind, body, revision]);
    const ctx = this.retry?.key === key ? this.retry.ctx : context(revision);
    this.epoch++;
    this.update({ busy: true, error: undefined });
    try {
      let result: T;
      try {
        result = await call(ctx);
      } catch (error) {
        if (
          !this.canManage() ||
          kind === "save-common" ||
          !ambiguous(error) ||
          !this.active ||
          generation !== this.generation
        )
          throw error;
        result = await call(ctx);
      }
      if (!this.active || generation !== this.generation || this.denied) return undefined;
      this.epoch++;
      this.retry = undefined;
      return result;
    } catch (error) {
      if (this.active && generation === this.generation) {
        this.retry = ambiguous(error) ? { key, ctx } : undefined;
        if (code(error) === "conflict") this.update({ conflict: true });
        if (["not_found", "forbidden"].includes(code(error) ?? "")) this.refresh();
        this.update({ error: message(error) });
      }
      return undefined;
    } finally {
      if (this.active && generation === this.generation) {
        this.update({ busy: false });
        if (this.pending) this.refresh();
      }
    }
  }
  save = async (config?: NamedViewConfig): Promise<boolean> => {
    const draft = this.state.draft;
    if (
      !draft ||
      !this.options.views ||
      !this.base ||
      this.state.conflict ||
      !this.state.dirty ||
      !this.options.grants?.read ||
      !(draft.scope === "common" ? this.options.grants.saveCommonView : this.options.grants.managePersonalViews)
    )
      return false;
    const input = { name: draft.name, config: config ?? draft.config, expectedRevision: this.base.revision };
    const result = await this.execute(
      draft.scope === "common" ? "save-common" : "save",
      { id: draft.id, input },
      input.expectedRevision,
      (ctx) => this.options.views!.saveView(this.options.tableId, draft.id, input, ctx)
    );
    if (!result || !this.active) return false;
    this.epoch++;
    this.awaitingView = { id: result.id, oldRevision: draft.revision };
    this.base = result;
    this.update({ draft: result, dirty: false, conflict: false });
    if (draft.scope === "personal") notify(this.options.channel, this.options.tableId, this.refresh);
    this.refresh();
    return true;
  };
  copy = async (name: string, config?: NamedViewConfig): Promise<boolean> => {
    if (!this.state.draft || !this.canManage()) return false;
    const input = { name, config: config ?? this.state.draft.config };
    const result = await this.execute("copy", input, undefined, (ctx) =>
      this.options.views!.createView(this.options.tableId, input, ctx)
    );
    if (!result || !this.active) return false;
    this.epoch++;
    this.awaitingView = { id: result.id };
    this.base = result;
    this.update({ draft: result, dirty: false, conflict: false });
    notify(this.options.channel, this.options.tableId, this.refresh);
    await this.remember(result.id);
    this.refresh();
    return true;
  };
  private canManage() {
    const { grants, views } = this.options;
    return !!views && grants?.read && grants.managePersonalViews;
  }
  remove = async (): Promise<boolean> => {
    const draft = this.state.draft;
    if (draft?.scope !== "personal" || !this.base || !this.canManage()) return false;
    const input = { expectedRevision: this.base.revision };
    const result = await this.execute("delete", { id: draft.id, input }, input.expectedRevision, (ctx) =>
      this.options.views!.deleteView(this.options.tableId, draft.id, input, ctx)
    );
    if (!result || !this.active) return false;
    this.epoch++;
    const common = this.state.list?.common;
    this.awaitingView = undefined;
    this.base = common;
    this.update({ draft: common, dirty: false, conflict: false });
    notify(this.options.channel, this.options.tableId, this.refresh);
    if (common) await this.remember(common.id);
    this.refresh();
    return true;
  };
}
export { NamedViewsState };
export type { ViewPatchSource };
