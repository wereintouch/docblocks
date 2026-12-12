import { useEffect, useMemo, useSyncExternalStore } from "react";

import { NamedViewsState } from "./named-views-state";
import type { ViewOptions } from "./named-views-utils";

function useNamedViews({ tableId, views, grants, embedded, version, channel }: ViewOptions & { version: number }) {
  const read = grants?.read;
  const editData = grants?.editData;
  const saveCommonView = grants?.saveCommonView;
  const managePersonalViews = grants?.managePersonalViews;
  const controller = useMemo(
    () =>
      new NamedViewsState({
        tableId,
        views,
        embedded,
        channel,
        grants:
          read === undefined
            ? undefined
            : {
                read,
                editData: !!editData,
                saveCommonView: !!saveCommonView,
                managePersonalViews: !!managePersonalViews,
              },
      }),
    [tableId, channel, embedded, read]
  );
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot);
  useEffect(() => {
    controller.start();
    return controller.stop;
  }, [controller]);
  useEffect(() => {
    controller.configure(views, grants);
  }, [controller, views, read, editData, saveCommonView, managePersonalViews]);
  useEffect(() => {
    controller.refresh();
  }, [controller, version]);
  return {
    ...state,
    readDraft: controller.readDraft,
    select: controller.select,
    patch: controller.patch,
    rename: controller.rename,
    save: controller.save,
    copy: controller.copy,
    remove: controller.remove,
    discard: controller.discard,
    reload: controller.reload,
  };
}
export { useNamedViews };
