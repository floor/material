import { observeSize, type SizeObserver } from "../../core/layout/observe-size";
import { createDialogInstance } from "./dialog";
import type { DialogComponent, DialogConfig } from "./types";

export type AdaptiveDialogConfig = Omit<DialogConfig, "size"> & {
  /** The variant used at the compact breakpoint. Defaults to fullscreen. */
  compactSize?: "fullscreen" | "medium";
};

/** Adapts the same dialog to the breakpoint of its owning window. */
export function createAdaptiveDialog(config: AdaptiveDialogConfig = {}): DialogComponent {
  const { compactSize = "fullscreen", ...options } = config;
  const dialog = createDialogInstance({ ...options, size: "medium" }, true);
  let observer: SizeObserver | undefined;
  let destroyed = false;
  const observe = (): void => {
    const view = dialog.element.ownerDocument.defaultView;
    if (destroyed || observer || !dialog.element.isConnected || !view) return;
    observer = observeSize(view);
    observer.on("change", size => dialog.setSize(size === "compact" ? compactSize : "medium"));
  };
  dialog.on("open", observe);
  if (dialog.isOpen()) observe();
  const destroy = dialog.destroy.bind(dialog);
  dialog.destroy = () => {
    if (destroyed) return;
    destroyed = true;
    observer?.destroy();
    destroy();
  };
  return dialog;
}
