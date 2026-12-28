// Private lazy leaf for <m-toolbar> slotted rows: loaded with the menu styles
// on the first More click. Up front the element only decides whether a slotted
// button has a name; the row text, icons and live state live here.

const attr = (element: HTMLElement, name: string): string => (element.getAttribute(name) ?? "").trim();

const visibleText = (node: Node): string =>
  node.nodeType === 3 ? node.textContent! :
  node.nodeType === 1 && !(node as Element).matches("svg,[aria-hidden=true]")
    ? Array.from(node.childNodes).map(visibleText).join(" ") : "";

const labelOf = (element: HTMLElement): string => {
  const labelled = attr(element, "aria-labelledby");
  const text = labelled && labelled.split(/\s+/).map((id) => {
    const ref = (element.getRootNode() as Document | ShadowRoot).getElementById(id);
    return ref ? visibleText(ref) : "";
  }).join(" ");
  return (text.trim() || attr(element, "aria-label") || attr(element, "label")
    || visibleText(element).trim()).replace(/\s+/g, " ");
};

export default (element: HTMLElement) => {
  const text = labelOf(element);
  if (!text) return undefined;
  const has = (name: string): boolean => element.hasAttribute(name);
  const get = (name: string): string => attr(element, name);
  return {
    text,
    icon: get("icon"),
    selectedIcon: get("selected-icon"),
    iconDirectional: has("icon-directional"),
    selectedIconDirectional: has("selected-icon-directional"),
    toggle: has("toggle") || has("aria-pressed"),
    _p: !!(element as { selected?: unknown }).selected || (!has("toggle") && get("aria-pressed") === "true"),
    _a: () => !element.matches(":disabled,[disabled],[aria-disabled=true]")
      && (((element as { component?: { element?: HTMLElement } }).component?.element ?? element).click(), true),
  };
};

export const watch = (host: HTMLElement, bar: HTMLElement & { _u?: () => void; _w?: boolean }): (() => void) => {
  const component = (host as HTMLElement & {
    component?: {
      bar?: HTMLElement;
      resources?: { destroyed?: boolean; add(cleanup: () => void): void };
    } | null;
  }).component;
  const resources = component?.resources;
  if (bar._w || !resources || resources.destroyed || component?.bar !== bar) return () => {};
  bar._w = true;
  const foreign = (node: Node): boolean => {
    for (let element = (node.nodeType === 1 ? node : node.parentElement) as Element | null;
      element && element !== host; element = element.parentElement) {
      if (element.shadowRoot?.querySelector('[role="toolbar"]')) return true;
    }
    return false;
  };
  const change = (event: Event): void => {
    if (!foreign(event.target as Node)) bar._u?.();
  };
  const observer = new MutationObserver((records) => {
    if (records.some((record) => !foreign(record.target))) bar._u?.();
  });
  host.addEventListener("change", change);
  observer.observe(host, {
    attributes: true,
    subtree: true,
    childList: true,
    characterData: true,
    attributeFilter: "label aria-label aria-labelledby icon selected-icon icon-directional selected-icon-directional selected toggle".split(" "),
  });
  const stop = (): void => {
    bar._w = false;
    host.removeEventListener("change", change);
    observer.disconnect();
  };
  resources?.add(stop);
  bar._u?.();
  return stop;
};
