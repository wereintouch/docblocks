import type { MouseEvent } from "react";
import { useLayoutEffect, useMemo, useRef } from "react";

import type { DatabaseBridge, TableRef } from "../../database";
import { DatabaseImportWizard } from "../../database";

const VIEWPORT_GUTTER = 8;

/** Keeps the anchored menu reachable when the inline wizard grows. */
function fitImportMenu(action: HTMLDivElement, menu: HTMLElement) {
  menu.style.removeProperty("translate");
  if (action.childElementCount === 0) {
    menu.style.removeProperty("max-height");
    return;
  }
  menu.style.maxHeight = `min(32rem, calc(100dvh - ${2 * VIEWPORT_GUTTER}px))`;
  const { top, left, width, height } = menu.getBoundingClientRect();
  const x = Math.max(VIEWPORT_GUTTER, Math.min(left, window.innerWidth - width - VIEWPORT_GUTTER));
  const y = Math.max(VIEWPORT_GUTTER, Math.min(top, window.innerHeight - height - VIEWPORT_GUTTER));
  menu.style.translate = `${x - left}px ${y - top}px`;
}

function ImportPickerAction({ bridge, onCommit }: { bridge: DatabaseBridge; onCommit: (tableId: string) => void }) {
  const actionRef = useRef<HTMLDivElement | null>(null);
  const session = useMemo(() => {
    const binding = { active: false };
    return {
      binding,
      select(table: TableRef) {
        if (binding.active && actionRef.current?.isConnected) onCommit(table.id);
      },
    };
  }, [bridge, onCommit]);

  useLayoutEffect(() => {
    session.binding.active = true;
    return () => {
      session.binding.active = false;
    };
  }, [session]);

  useLayoutEffect(() => {
    const action = actionRef.current;
    const menu = action?.closest<HTMLElement>('[data-slot="docblocks/slash-menu"]');
    if (action == null || menu == null || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const scheduleFit = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        fitImportMenu(action, menu);
      });
    };
    const observer = new ResizeObserver(scheduleFit);
    observer.observe(action);
    observer.observe(menu);
    window.addEventListener("resize", scheduleFit);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", scheduleFit);
      menu.style.removeProperty("translate");
      menu.style.removeProperty("max-height");
    };
  }, []);

  // A launch button can be replaced by the wizard's next step. Keep Tab inside the flow if focus fell back to the body.
  const onWizardClick = (event: MouseEvent<HTMLDivElement>) => {
    const previous = document.activeElement;
    if (!(event.target instanceof Element) || !event.target.closest("button") || !actionRef.current?.contains(previous))
      return;
    window.requestAnimationFrame(() => {
      if (!previous?.isConnected && document.activeElement === document.body) {
        actionRef.current?.focus({ preventScroll: true });
      }
    });
  };

  return (
    <div
      ref={actionRef}
      data-slot="docblocks/slash-database-import"
      className="min-w-0 overflow-x-auto empty:hidden"
      tabIndex={-1}
      onClick={onWizardClick}
    >
      <DatabaseImportWizard bridge={bridge} canImport={true} onSelect={session.select} />
    </div>
  );
}

export { ImportPickerAction };
