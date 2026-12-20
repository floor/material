import { PREFIX } from "../core/config";
import { shadowHost } from "../core/dom/shadow-host";
import { keepingControl } from "./keep";

type Declarations = "tabs" | "list";
const focusKeyAttribute = "data-mtrl-focus-key";

const rules = {
  tabs: { get selector() { return `.${PREFIX}-tab[role="tab"]`; }, label: "label" },
  list: { get selector() { return `.${PREFIX}-list__item > button.${PREFIX}-list__action`; }, label: "headline" },
} as const;

const focusKey = (node: Element, kind: Declarations): string | null => {
  if (!node.matches(rules[kind].selector) || node.closest(`.${PREFIX}-${kind}`)?.parentNode !== node.getRootNode()) return null;
  return kind === "tabs" ? node.getAttribute("data-value") : node.parentElement?.getAttribute("data-id") ?? null;
};

// An implicit label can collide with an explicit value. Count both before
// the list renderer has an opportunity to drop a duplicate.
const explicitKeys = (host: Element, kind: Declarations): Map<string, boolean> => {
  // The element family defines the declaration tag, with the host’s prefix.
  const tag = kind === "tabs" ? host.localName.slice(0, -1) : `${host.localName}-item`;
  const keys = new Map<string, boolean>();
  for (const child of host.children) {
    if (child.localName !== tag) continue;
    const itemKind = child.getAttribute("kind");
    if (kind === "list" && (itemKind === "divider" || itemKind === "subheader")) continue;
    const explicit = child.getAttribute("value");
    const key = explicit ?? child.getAttribute(rules[kind].label) ?? (child.textContent ?? "").trim();
    keys.set(key, explicit !== null && !keys.has(key));
  }
  return keys;
};

export const keepingDeclaredControl = (kind: Declarations) =>
  keepingControl(node => focusKey(node, kind), (root, node, key, before) => {
    const host = shadowHost(root);
    return !!host && (!before || node.getAttribute(focusKeyAttribute) === key) && explicitKeys(host, kind).get(key) === true;
  });

/** The shadow key can come from a label. Record which keys the server can prove. */
export const stampDeclaredFocus = (host: Element, name: string): void => {
  if (name !== "tabs" && name !== "list") return;
  const keys = explicitKeys(host, name);
  for (const node of host.shadowRoot!.querySelectorAll(rules[name].selector)) {
    const key = focusKey(node, name);
    if (key !== null && keys.get(key)) node.setAttribute(focusKeyAttribute, key);
  }
};
