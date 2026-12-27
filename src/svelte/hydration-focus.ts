import { deepActiveElement } from "../core/dom/focus";

// Svelte moves hydrated dynamic elements before actions run. A focus change
// resets the mutation history, so only a move of the latest target can restore it.
let restore: ((node: HTMLElement) => void) | undefined;

export function watchHydrationFocus(): void {
  if (restore || typeof document === "undefined") return;
  const doc = document;
  const controller = new doc.defaultView!.AbortController();
  const options = { capture: true, signal: controller.signal };
  const observer = new MutationObserver(() => {});
  let target: HTMLElement | null;
  let path: Element[];
  let visible: boolean;
  const capture = (): void => {
    const next = deepActiveElement() as HTMLElement | null;
    if (next === target) return;
    target = next;
    visible = !!target?.matches(":focus-visible");
    path = [];
    observer.disconnect();
    for (let node: Element | null = target; node;) {
      path.push(node);
      const parent: (Node & { host?: Element }) | null = node.parentNode;
      if (parent) observer.observe(parent, { childList: true });
      if (parent?.host) parent.addEventListener("focusin", capture, options);
      node = node.assignedSlot ?? node.parentElement ?? parent?.host ?? null;
    }
  };
  capture();
  doc.addEventListener("focusin", capture, options);
  restore = (node) => {
    const current = doc.activeElement;
    if (!target?.isConnected || node.ownerDocument !== doc ||
        (current && current !== doc.body && current !== doc.documentElement) ||
        !path.some(el => el.localName === node.localName)) return;
    if (observer.takeRecords().some(record => Array.from(record.removedNodes).some(
      removed => path.includes(removed as Element),
    )) && !path.some(el => el.matches(":disabled,[disabled],[aria-disabled=true],[hidden],[inert],dialog:not([open])"))) {
      target.focus?.({ preventScroll: true, focusVisible: visible } as FocusOptions);
    }
  };
  queueMicrotask(() => {
    restore = undefined;
    observer.disconnect();
    controller.abort();
  });
}

export function restoreHydrationFocus(node: HTMLElement): void {
  restore?.(node);
}
