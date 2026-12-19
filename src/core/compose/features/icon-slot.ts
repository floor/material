// Slot name for a custom element's icon. The factory walk lives in
// icon-decorate.ts and is off until that module is loaded, and it cannot see
// light DOM before the slot is in a shadow root. This module is what the
// element calls after the slot is appended. The button factory does not import it.
// The icon is the direct child `withIcon` marked with a `__icon` class. A host
// class such as `mtrl-button--icon` is the control, not the graphic.

/** A class token ending in `__icon`, the modifier suffix not counted. */
const iconClass = /(?:^|[ \t\n\f\r])[^ \t\n\f\r]*__icon(?=[ \t\n\f\r]|$)/;

/**
 * The icon span `withIcon` placed on `host`.
 * A modifier that merely ends in `-icon` is not it.
 */
const factoryIcon = (host: HTMLElement): HTMLElement | null => {
  for (let child = host.firstElementChild; child; child = child.nextElementSibling) {
    // The attribute is the whole test: the token list it parses to is only
    // needed once a child has a matching class.
    const classes = child.getAttribute("class");
    if (classes && iconClass.test(classes)) return child as HTMLElement;
  }
  return null;
};

/**
 * The custom element whose light DOM a slot was built to show.
 * Server rendering mounts the same way: the name is already a child of the host.
 */
const slotHosts = new WeakMap<Node, HTMLElement>();

/** Remember which host's light DOM `slot` shows. The map does not write attributes. */
export const bindSlotHost = (slot: Node, host: HTMLElement): void => {
  slotHosts.set(slot, host);
};

/**
 * Light-DOM nodes a slot shows once it is in its host's shadow root.
 * Text and elements only: a comment is not a slottable. An element matches
 * the slot's name; a text node matches the default slot.
 */
const lightNodes = (host: HTMLElement, slot: HTMLElement): Node[] => {
  const name = slot.getAttribute("name") ?? "";
  const nodes: Node[] = [];
  for (let node = host.firstChild; node; node = node.nextSibling) {
    if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.TEXT_NODE) continue;
    const slotName = node.nodeType === Node.ELEMENT_NODE ? ((node as Element).getAttribute("slot") ?? "") : "";
    if (slotName === name) nodes.push(node);
  }
  return nodes;
};

/**
 * Nodes the slot is showing from its host.
 * `null` means nothing is assigned, so the slot shows its own fallback children.
 * An unassigned slot's `assignedNodes()` is an empty list in a browser. linkedom
 * instead returns those fallback children. A whitespace text node is assigned,
 * and then the fallback is not shown.
 */
const slottedNodes = (el: HTMLElement): Node[] | null => {
  const read = (el as { assignedNodes?: () => Node[] }).assignedNodes;
  if (typeof read !== "function") return null;
  const assigned = read.call(el);
  if (assigned.length === 0) return null;
  const fallback = el.childNodes;
  // An empty fallback cannot be the assigned list, so linkedom's shape needs
  // no element-by-element comparison.
  if (fallback.length === 0) return assigned;
  if (assigned.length === fallback.length) {
    let same = true;
    for (let index = 0; index < assigned.length; index++) {
      if (assigned[index] !== fallback[index]) {
        same = false;
        break;
      }
    }
    if (same) return null;
  }
  return assigned;
};

/** What the slot puts on screen: assigned nodes, else the host's light DOM, else its fallback. */
const shownBySlot = (el: HTMLElement): ArrayLike<Node> => {
  const assigned = slottedNodes(el);
  if (assigned) return assigned;
  const host = slotHosts.get(el);
  if (host) {
    const nodes = lightNodes(host, el);
    if (nodes.length) return nodes;
  }
  return el.childNodes;
};

/** True when `node` contributes text that is not inside `icon`. */
const hasText = (node: Node, icon: HTMLElement): boolean => {
  if (node === icon) return false;
  const type = node.nodeType;
  if (type === Node.TEXT_NODE) return !!(node.nodeValue ?? "").trim();
  if (type !== Node.ELEMENT_NODE) return false;
  const el = node as HTMLElement;
  if (el.getAttribute("aria-hidden") === "true") return false;
  if ((el.getAttribute("aria-label") ?? "").trim()) return true;
  if (el.localName === "img" && (el.getAttribute("alt") ?? "").trim()) return true;
  // A slot's name is the text it shows. `localName` avoids a constructor the
  // public SSR scope might not install. Fallback text and assigned light DOM
  // are different nodes; only the one on screen can name the control. A slot
  // bound to its host shows that host's matching light DOM directly, without
  // asking the browser for an assigned-nodes snapshot.
  if (el.localName === "slot") {
    const host = slotHosts.get(el);
    if (host) {
      const name = el.getAttribute("name") ?? "";
      let matched = false;
      for (let child = host.firstChild; child; child = child.nextSibling) {
        const childType = child.nodeType;
        if (childType === Node.TEXT_NODE) {
          if (name !== "") continue;
          matched = true;
          if (hasText(child, icon)) return true;
        } else if (childType === Node.ELEMENT_NODE) {
          if (((child as Element).getAttribute("slot") ?? "") !== name) continue;
          matched = true;
          if (hasText(child, icon)) return true;
        }
      }
      if (matched) return false;
      const fallback = el.childNodes;
      for (let i = 0; i < fallback.length; i++) {
        const child = fallback[i];
        if (child && hasText(child, icon)) return true;
      }
      return false;
    }
  }
  const nodes = el.localName === "slot" ? shownBySlot(el) : el.childNodes;
  for (let i = 0; i < nodes.length; i++) {
    const child = nodes[i];
    if (child && hasText(child, icon)) return true;
  }
  return false;
};

/** The control keeps a name that does not come from its icon. */
const keepsName = (host: HTMLElement, icon: HTMLElement): boolean => {
  if ((host.getAttribute("aria-label") ?? "").trim()) return true;
  const labelledBy = (host.getAttribute("aria-labelledby") ?? "").trim();
  if (labelledBy) {
    for (const id of labelledBy.split(/\s+/)) {
      const ref = host.ownerDocument.getElementById(id);
      if (ref && ref !== host && !icon.contains(ref) && hasText(ref, icon)) return true;
    }
  }
  for (let child = host.firstChild; child; child = child.nextSibling) if (hasText(child, icon)) return true;
  return false;
};

/**
 * Hides the icon when the slotted control still has a name without it.
 * Called after the slot is in the shadow root, and again when that slot's
 * light DOM or fallback changes.
 */
export const syncSlottedIcon = (host: HTMLElement): void => {
  const icon = factoryIcon(host);
  if (!icon) return;
  if (keepsName(host, icon)) icon.setAttribute("aria-hidden", "true");
  else icon.removeAttribute("aria-hidden");
};
