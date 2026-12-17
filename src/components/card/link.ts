import { getCleanup } from "../../core/compose/cleanup";
import { createRipple } from "../../core/compose/features/ripple";
import { isSafeUrl } from "../../core/utils/url";
import type { CardComponent } from "./types";

// The visible card content and any controls are siblings of the anchor.
const links = new WeakMap<HTMLElement, HTMLAnchorElement>();

export const cardLink = (element: HTMLElement): HTMLAnchorElement | undefined => links.get(element);

export const syncCardLinkFallback = (element: HTMLElement, text: string | null, href: string): void => {
  const fallback = cardLink(element)?.firstElementChild;
  if (fallback) fallback.textContent = text?.trim() || (isSafeUrl(href) ? href : "");
};

export const setCardLinkDisabled = (link: HTMLAnchorElement, href: string, disabled: boolean): void => {
  if (!disabled && isSafeUrl(href)) link.setAttribute("href", href);
  else link.removeAttribute("href");
};

export const createCardLink = (card: CardComponent): void => {
  const { element, config } = card;
  const { href, target, rel, aria } = config;
  if (href === undefined) return;

  const link = element.ownerDocument.createElement("a");
  link.className = `${card.getClass("card")}__link`;
  link.setAttribute("part", "link");
  setCardLinkDisabled(link, href, false);
  if (target !== undefined) link.setAttribute("target", target);
  if (rel !== undefined) link.setAttribute("rel", rel);
  for (const name of ["label", "labelledby", "describedby"]) {
    const value = aria?.[`aria-${name}`] ?? aria?.[name];
    if (value?.trim()) link.setAttribute(`aria-${name}`, value);
  }

  // A headline or explicit ARIA name takes precedence over this URL fallback.
  const fallback = element.ownerDocument.createElement("span");
  fallback.className = `${link.className}-fallback`;
  fallback.textContent = isSafeUrl(href) ? href : "";
  link.append(fallback);
  element.prepend(link);
  links.set(element, link);
  if (config.ripple !== false) {
    const ripple = createRipple();
    ripple.mount(link);
    getCleanup(card).add(() => ripple.unmount(link));
  }
};
