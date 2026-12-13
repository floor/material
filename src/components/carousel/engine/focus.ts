// src/components/carousel/engine/focus.ts
//
// Leaving the carousel: the tab stop before or after it in the page around.

import { tabStops } from "../../../core/dom/focus";
import { shadowHost } from "../../../core/dom/shadow-host";

/**
 * The nearest tab stop before or after a container, in the page's tab order,
 * that can take focus: the way out of a component that lets a key leave it.
 * The page sees a shadow tree through its host, so the order is the page's;
 * stops inside the container count as its own, so a composite that is several
 * tab stops wide still leaves as a whole. A stop that would refuse the focus
 * — hidden, disabled, inert, out of the tab order — is walked past.
 *
 * @param container - The element the focus leaves from
 * @param direction - -1 for the stop before it, 1 for the stop after it
 * @returns The stop, or null when there is none on that side
 */
export const tabNeighbor = (container: Element, direction: -1 | 1): HTMLElement | null => {
  // Up the hosts to the page, which the tab order runs through.
  let root: Node = container.getRootNode();
  for (let host = shadowHost(root); host; host = shadowHost(root)) root = host.getRootNode();
  // 9 is Document: checked by shape. A detached tree has no page.
  const page = root.nodeType === 9 ? root as unknown as Document : null;
  const tree = page ? page.body ?? page.documentElement : null;
  if (!tree) return null;
  // The stops already refuse the disabled, inert, aria-hidden and negative
  // tabindex ones; a hidden one keeps its layout and does not.
  const stops = tabStops(tree).filter(usable);
  const within = (node: Node): boolean => {
    let current: Node | null = node;
    while (current) {
      if (current === container) return true;
      current = current.parentNode ?? shadowHost(current);
    }
    return false;
  };
  const own = stops.flatMap((stop, index) => within(stop) ? [index] : []);
  if (!own.length) return null;
  return direction === -1
    ? stops[own[0]! - 1] ?? null
    : stops[own[own.length - 1]! + 1] ?? null;
};

/** A stop the focus can really take: laid out and not hidden. */
const usable = (stop: HTMLElement): boolean => {
  const view = stop.ownerDocument.defaultView;
  if (view?.getComputedStyle(stop).visibility !== "visible") return false;
  return stop.offsetWidth > 0 || stop.getClientRects().length > 0;
};

/**
 * Whether a control that takes no text still uses the arrows, Home and End
 * itself: a select, a range or a radio button changes its value with them,
 * and a media player with controls seeks.
 */
export const keepsArrows = (element: Element | null): boolean => {
  const name = element?.localName;
  if (name === "select") return true;
  if (name === "input") {
    const type = (element as HTMLInputElement).type;
    return type === "range" || type === "radio";
  }
  return (name === "video" || name === "audio") && (element as Element).hasAttribute("controls");
};
