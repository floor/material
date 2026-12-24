import { PREFIX } from "../../core/config";
import { readBreakpointProfile } from "../../core/layout/breakpoints";
import { observeSize, type SizeObserver } from "../../core/layout/observe-size";
import { createDialogInstance } from "./dialog";
import type { DialogComponent, DialogConfig } from "./types";

export type AdaptiveDialogConfig = Omit<DialogConfig, "size"> & {
  /** The variant used at the compact breakpoint. Defaults to fullscreen. */
  compactSize?: "fullscreen" | "medium";
};

// On the server there is no surface or overlay. Keep the dialog's method
// contract so a caller can use the handle without branching on the runtime.
function inertDialog(): DialogComponent {
  const absent = null as unknown as HTMLElement;
  const keep = (): DialogComponent => dialog;
  const closed = (): boolean => false;
  const empty = (): string => "";
  const missing = (): null => null;
  const dialog: DialogComponent = {
    element: absent, overlay: absent,
    open: keep, close: keep, toggle: keep, isOpen: closed,
    setTitle: keep, getTitle: empty, setSubtitle: keep, getSubtitle: empty,
    setContent: keep, getContent: empty, addButton: keep, removeButton: keep,
    getButtons: () => [], setFooterAlignment: keep, setSize: keep, on: keep, off: keep,
    getHeaderElement: missing, getContentElement: missing, getFooterElement: missing,
    toggleDivider: keep, hasDivider: closed, confirm: async () => false, destroy() {},
  };
  return dialog;
}

/**
 * Adapts the same dialog to the breakpoint of its owning window.
 * Returns a closed, inert handle without DOM elements on the server.
 * @see https://m3.material.io/components/dialogs/guidelines
 * @see https://m3.material.io/components/dialogs/accessibility
 */
export function createAdaptiveDialog(config: AdaptiveDialogConfig = {}): DialogComponent {
  if (typeof window === "undefined" || typeof document === "undefined") return inertDialog();
  const { compactSize = "fullscreen", ...options } = config;
  const sizeFor = (container: HTMLElement): "fullscreen" | "medium" => {
    const { documentElement, defaultView } = container.ownerDocument;
    if (!defaultView) return "medium";
    const { profile } = readBreakpointProfile(documentElement, PREFIX);
    return defaultView.matchMedia(`(min-width: ${profile.medium}px)`).matches ? "medium" : compactSize;
  };
  const dialog = createDialogInstance({ ...options, size: "medium" }, sizeFor);
  let observer: SizeObserver | undefined;
  let destroyed = false;
  const observe = (): void => {
    const view = dialog.element.ownerDocument.defaultView;
    if (destroyed || observer || !dialog.isOpen() || !dialog.element.isConnected || !view) return;
    observer = observeSize(view);
    observer.on("change", size => dialog.setSize(size === "compact" ? compactSize : "medium"));
  };
  dialog.on("open", observe);
  dialog.on("close", () => {
    if (dialog.isOpen()) return;
    observer?.destroy();
    observer = undefined;
  });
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
