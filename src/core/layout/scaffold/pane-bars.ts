export const PANE_BARS = "pane-bars";
export const PANE_BAR_EDGES = ["top", "bottom"] as const;

export const declaredPaneBars = (value: string | null | undefined): Set<string> =>
  new Set(value?.match(/[^\t\n\f\r ]+/g) ?? []);

/**
 * A bar may move directly into another scaffold. The receiving scaffold can
 * ask the former owner to release that node before claiming it. There is no
 * shared collection to walk when any scaffold changes.
 */
const releaseRole = new WeakMap<Element, () => void>();

export function createPaneBannerRoles() {
  const owned = new WeakSet<Element>();
  const pending = new WeakSet<Element>();
  let bars: ReadonlySet<Element> = new Set();
  let targets = new Set<Element>();

  const restore = (node: Element): void => {
    if (!owned.delete(node)) return;
    releaseRole.delete(node);
    if (node.getAttribute("role") === "group") node.setAttribute("role", "banner");
  };

  const selector = '[role="banner"],[role="group"]';
  const sync = (active: ReadonlySet<Element>): void => {
    bars = active;
    const next = new Set<Element>();
    for (const bar of bars) {
      next.add(bar);
      for (const node of bar.querySelectorAll(selector)) next.add(node);
      for (const node of bar.shadowRoot?.querySelectorAll(selector) ?? []) next.add(node);

      const registry = bar.ownerDocument.defaultView?.customElements;
      if (registry && bar.localName.includes("-") && !registry.get(bar.localName) && !pending.has(bar)) {
        pending.add(bar);
        void registry.whenDefined(bar.localName).then(() => {
          pending.delete(bar);
          if (bars.has(bar)) sync(bars);
        });
      }
    }
    for (const node of targets) if (!next.has(node)) restore(node);
    for (const node of next) {
      if (owned.has(node)) continue;
      releaseRole.get(node)?.();
      if (node.getAttribute("role") !== "banner") continue;
      owned.add(node);
      releaseRole.set(node, () => restore(node));
      node.setAttribute("role", "group");
    }
    targets = next;
  };

  return { sync, clear: () => sync(new Set()) };
}

/** The known tokens for one layout; invalid names never create a wrapper. */
export const paneBarSlots = (panes: readonly string[]): Set<string> =>
  new Set(panes.flatMap((pane) => PANE_BAR_EDGES.map((edge) => `${pane}-${edge}`)));
