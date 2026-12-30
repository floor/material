import { setHTML } from "../../../core/dom/html";
import { shadowHost } from "../../../core/dom/shadow-host";
import type { ListItem, ListRow, ListSlot } from "../types";

let nextLabel = 0;
const slotMarkup = new WeakMap<HTMLElement, string>();
export const itemLabel = (item: ListItem): string => String(item.headline ?? item.text ?? item.title ?? item.name ?? item.id ?? "");
export const isDataItem = (item: ListItem): boolean => !item.kind || item.kind === "item";
export const itemId = (item: ListItem, index: number): string => String(item.id ?? index);
/** Whether an action-mode row can be focused and activated: its item and its button are enabled. */
export const canUseRow = (row: ListRow, actionMode: boolean): boolean =>
  !row.item.disabled && (!actionMode || (row.action !== undefined && !row.action.disabled));

/** A checkable control: what a trailing slot hands the row's selection to. */
export const checkableControl = 'input[type=checkbox],input[type=radio],[role=switch],[role=checkbox],[role=radio]';

/** A slot's content: the passed node, or a component's own element. */
const slotContent = (value: ListSlot): string | HTMLElement => {
  const content = value.content;
  return typeof content === "string" ? content : "element" in content ? content.element : content;
};

/** A checkable element whose input lives in its own shadow root (m-checkbox, m-switch). */
export const checkableElementHost = (element: Element): boolean => /-(?:checkbox|switch)$/.test(element.localName);

/** The control a slot content holds: itself when checkable, else the first checkable inside it, including a checkable element's shadow input. */
export const controlIn = (element: HTMLElement, includeElements = true): HTMLElement | undefined => {
  const direct = element.matches(checkableControl) ? element : element.querySelector<HTMLElement>(checkableControl);
  if (direct) return includeElements || !checkableElementHost(direct) ? direct : undefined;
  if (!includeElements) return undefined;
  for (const host of [element, ...Array.from(element.querySelectorAll<HTMLElement>("*"))]) {
    if (!checkableElementHost(host)) continue;
    const control = host.shadowRoot?.querySelector<HTMLElement>(checkableControl);
    if (control) return control;
  }
  return undefined;
};

/** Whether the app already named the control, so the row's name must not replace it. */
const hasName = (control: HTMLElement): boolean =>
  control.hasAttribute("aria-label") || control.hasAttribute("aria-labelledby") ||
  control.hasAttribute("title") || !!(control as HTMLInputElement).labels?.length ||
  (control.textContent ?? "").trim() !== "";

/** Standard Compose ListItem anatomy; all interactive slots stay outside the action. */
export function renderAnatomy(item: ListItem, getClass: (name: string) => string, row: HTMLElement = document.createElement("div")): HTMLElement {
  if (item.kind === "divider") {
    row.classList.add(getClass("list__divider"));
    if (item.inset) row.classList.add(getClass("list__divider--inset"));
    return row;
  }
  if (item.kind === "subheader") {
    row.classList.add(getClass("list__subheader"));
    row.textContent = itemLabel(item);
    return row;
  }
  const doc = row.ownerDocument;
  const lines = item.lines ?? (item.overline && item.supportingText ? 3 : item.overline || item.supportingText ? 2 : 1);
  const lineClass = (count: number) => getClass(`list__item--${["one", "two", "three"][count - 1]}-line`);
  if (row.dataset.lines !== String(lines)) {
    if (row.dataset.lines) row.classList.remove(lineClass(Number(row.dataset.lines)));
    row.dataset.lines = String(lines);
    row.classList.add(lineClass(lines));
  }
  const part = (parent: HTMLElement, name: string) =>
    Array.from(parent.children).find(child => child.classList.contains(getClass(`list__${name}`))) as HTMLElement | undefined;
  const block = (name: string) => {
    const element = doc.createElement("div");
    element.className = getClass(`list__${name}`);
    return element;
  };
  const writeText = (element: HTMLElement, value: string) => {
    const first = element.firstChild;
    const matches = value
      ? element.childNodes.length === 1 && first?.nodeType === 3 && first.nodeValue === value
      : first === null;
    if (!matches) element.textContent = value;
  };
  const text = part(row, "text") ?? block("text");
  if (text.parentNode !== row) row.append(text);
  const headline = part(text, "headline") ?? block("headline");
  if (!headline.id) headline.id = `${getClass("list")}-${++nextLabel}-headline`;
  writeText(headline, itemLabel(item));
  if (headline.parentNode !== text) text.append(headline);

  const updateTextPart = (name: "overline" | "supporting", value: string | undefined) => {
    const previous = part(text, name);
    if (!value) {
      previous?.remove();
      return undefined;
    }
    const element = previous ?? block(name);
    writeText(element, value);
    if (!previous) text.insertBefore(element, name === "overline" ? headline : null);
    return element;
  };
  updateTextPart("overline", item.overline);
  const supporting = updateTextPart("supporting", item.supportingText);
  if (supporting && !supporting.id) supporting.id = headline.id.replace(/-headline$/, "-supporting");

  const slot = (position: "leading" | "trailing", value: ListSlot | undefined) => {
    const previous = part(row, position);
    if (!value) {
      previous?.remove();
      return;
    }
    const el = previous ?? block(position);
    el.className = `${getClass(`list__${position}`)} ${getClass(`list__${position}--${value.type}`)}`;
    const content = slotContent(value);
    if (value.type === "text") {
      writeText(el, typeof content === "string" ? content : content.textContent ?? "");
      slotMarkup.delete(el);
    } else if (typeof content === "string") {
      if (slotMarkup.get(el) !== content) setHTML(el, content);
      slotMarkup.set(el, content);
    } else {
      slotMarkup.delete(el);
      if (el.firstChild !== content || el.childNodes.length !== 1) el.replaceChildren(content);
    }
    el.toggleAttribute("data-list-control", value.type === "control" || value.type === "custom");
    if (value.type === "icon") {
      el.setAttribute("aria-hidden", "true");
      if (value.directional) el.classList.add(getClass("icon--directional"));
    } else el.removeAttribute("aria-hidden");
    if (value.type === "control") {
      // A control with no name of its own borrows the row's, as the row's own
      // action button does; a name the app gave always wins. A reused
      // control may still reference another row or removed supporting text.
      // The whole slot, as the selection path searches it: the slot accepts
      // markup, so a decorative sibling may come before the control.
      const control = controlIn(el);
      if (control) {
        const host = shadowHost(control.getRootNode());
        if (host && checkableElementHost(host)) {
          // The input is in the element's own shadow root, so the row's
          // headline id does not reach it by reference. Name it with the
          // headline text, unless the page already named the element.
          const pageName = (host.getAttribute("aria-label") ?? "").trim() ||
            (host.getAttribute("aria-labelledby") ?? "").trim() || (host.getAttribute("title") ?? "").trim() ||
            (host.getAttribute("label") ?? "").trim() || (host.textContent ?? "").trim();
          if (!pageName) control.setAttribute("aria-label", (headline.textContent ?? "").trim() || itemLabel(item));
        } else {
          // The row's ids are this component's namespace: a token in it is the
          // list's own reference from an earlier render. Re-point those tokens
          // at the rebuilt row, keep any the app added, and leave the order.
          // Only this list's own generated ids, `<list>-<n>-headline` or
          // `-supporting`, are its to rewrite: an app id that merely starts with
          // the class keeps its meaning.
          const block = getClass("list") + "-";
          const owned = (token: string) => token.startsWith(block) && /^\d+-(?:headline|supporting)$/.test(token.slice(block.length));
          // HTML's space-separated tokens: ASCII whitespace only. U+00A0 is legal
          // inside an id, so splitting on \s would break an app token in two.
          const reference = control.getAttribute("aria-labelledby");
          const tokens = reference === null ? [] : reference.split(/[ \t\n\f\r]+/);
          const own = tokens.map(token => (owned(token) ? headline.id : token));
          const ours = tokens.some(owned);
          // Only a label holding a list token is the list's to rewrite; app-only
          // tokens stay exactly as written, whitespace and all.
          const listName = ours || (reference === null && !hasName(control));
          if (listName) control.setAttribute("aria-labelledby", ours ? own.join(" ") : headline.id);
          // A description the app supplied is its own; the list writes one only
          // when it named the control, and re-points only its own stale tokens.
          const described = control.getAttribute("aria-describedby");
          if (described === null) {
            if (listName && supporting) control.setAttribute("aria-describedby", supporting.id);
          } else {
            const parts = described.split(/[ \t\n\f\r]+/);
            if (parts.some(owned)) {
              const next = parts.map(token => (owned(token) ? (supporting?.id ?? "") : token)).filter(Boolean).join(" ");
              if (next) control.setAttribute("aria-describedby", next);
              else control.removeAttribute("aria-describedby");
            }
          }
        }
      }
    }
    if (!previous) row.insertBefore(el, position === "leading" ? text : null);
  };
  slot("leading", item.leading);
  slot("trailing", item.trailing);
  return row;
}
