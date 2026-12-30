// src/elements/card.ts
/**
 * `<m-card>`: the card as a custom element. It holds arbitrary content, so
 * its regions are slots, placed by the factory's own builders:
 *
 * - `media`: at the top, clipped to the card's shape;
 * - `avatar`, `header-icon`, `headline`, `subhead` and `header-action`: the header, whose
 *   headline names the card (`headline` and `subhead` attributes are the
 *   fallback text; `heading-level` picks `h1`–`h6`, defaulting to `3`, and
 *   exposes `headingLevel` in frameworks);
 * - the default slot: supporting content with padding by default. Set
 *   `padding="false"` on `<m-card>` to remove that padding;
 * - `actions`: the row of actions at the bottom.
 *   `actions-align` takes `start`, `center`, `end` (default), or
 *   `space-between`, as the factory's `actionsConfig.align`. Start/end follow
 *   text direction; changes after upgrade rebuild the row without moving
 *   the light-DOM actions. The framework prop is `actionsAlign`.
 *
 * A region is built only when it has content, and the card is recreated when
 * a region appears or goes away; content changes inside a region are the
 * slot's. `clickable` makes the card a button (Enter and Space click it) and
 * its activation is the native `click`; its press is a ripple, and
 * `no-ripple` keeps the static pressed layer, and `ripple` explicitly enables
 * the wave in a compatibility zone. `promote-child-actions` opts a
 * clickable card that holds child actions into an article container.
 *
 * `href` gives the main region a native link. `target` and `rel` go on
 * that link. Actions and custom media keep their own activation.
 *
 * Parts: `card`, `content`, `link`.
 *
 * @module elements
 */

import { keepingSingleControl } from "./keep";
import createCard from "../components/card";
import { cardLink, setCardLinkDisabled, syncCardLinkFallback } from "../components/card/link";
import { syncCardHeadline } from "../components/card/api";
import { createCardActions, createCardContent, createCardHeader, createCardMedia, NESTED_ACTION_SELECTOR } from "../components/card/content";
import type { CardActionsConfig, CardComponent, CardConfig, CardHeaderConfig } from "../components/card/types";
import { PREFIX } from "../core/config";
import { defineElement, type Config, type DefineOptions, type ElementInstance, type ElementSpec } from "./define";

type Region = "media" | "avatar" | "header-icon" | "headline" | "subhead" | "header-action" | "content" | "actions";
const REGIONS: readonly Region[] = ["media", "avatar", "header-icon", "headline", "subhead", "header-action", "content", "actions"];

interface CardElementConfig extends CardConfig {
  regions?: Region[];
  padding?: boolean;
  headline?: string;
  subhead?: string;
  headingLevel?: CardHeaderConfig["headingLevel"];
  ariaLabel?: string;
  actionsAlign?: CardActionsConfig["align"];
  authoredHeading?: boolean;
}

/** The regions a card was built with, to tell when a child change needs another. */
const builtRegions = new WeakMap<CardComponent, string>();

const hasText = (node: Node): boolean => node.nodeType === 3 && (node.textContent ?? "").trim() !== "";

/** The regions the host's children and attributes fill. */
const regionsOf = (host: HTMLElement): Region[] =>
  REGIONS.filter((region) => {
    if (region === "content") {
      return Array.from(host.childNodes).some((node) => hasText(node) || (node.nodeType === 1 && !(node as Element).hasAttribute("slot")));
    }
    if ((region === "headline" || region === "subhead") && host.getAttribute(region)) return true;
    return Array.from(host.children).some((child) => child.getAttribute("slot") === region);
  });

const hasAuthoredHeading = (host: HTMLElement): boolean =>
  host.hasAttribute("href") && Array.from(host.children).some(child =>
    child.getAttribute("slot") === "headline" && /^h[1-6]$/.test(child.localName));

const layoutOf = (regions: Region[], authoredHeading: boolean): string => `${regions.join(" ")}|${authoredHeading}`;

const readCard = (host: HTMLElement): Config => ({
  regions: regionsOf(host),
  authoredHeading: hasAuthoredHeading(host),
  // The shorthand takes precedence when both attributes appear.
  ...(host.hasAttribute("no-ripple") ? { ripple: false } : {}),
}) satisfies CardElementConfig;

const slot = (name?: string, fallback?: string): HTMLSlotElement => {
  const element = document.createElement("slot");
  if (name) element.name = name;
  if (fallback) element.textContent = fallback;
  return element;
};

/**
 * The header builder takes text for the headline and subhead and renders
 * them in its own elements: the element builds it with placeholders and puts
 * a slot, with the attribute as its fallback, in their place.
 */
const header = (config: CardElementConfig, regions: Region[]): HTMLElement => {
  const has = (region: Region): boolean => regions.includes(region);
  const avatar = document.createElement("div");
  avatar.className = `${PREFIX}-card__header-avatar`;
  avatar.append(slot("avatar"));
  const action = document.createElement("div");
  action.className = `${PREFIX}-card__header-action`;
  action.append(slot("header-action"));
  const element = createCardHeader({
    title: has("headline") ? " " : undefined,
    headingLevel: config.headingLevel,
    subtitle: has("subhead") ? " " : undefined,
    avatar: has("avatar") ? avatar : undefined,
    icon: has("header-icon") ? slot("header-icon") : undefined,
    action: has("header-action") ? action : undefined,
  });
  const title = element.querySelector(`.${PREFIX}-card__header-title`);
  if (title && config.authoredHeading) {
    // The light-DOM heading supplies its own level. Keep the shadow label
    // target without creating a second heading around it.
    const label = document.createElement("div");
    label.className = title.className;
    label.id = title.id;
    label.append(slot("headline", config.headline));
    title.replaceWith(label);
  } else {
    title?.replaceChildren(slot("headline", config.headline));
  }
  element.querySelector(`.${PREFIX}-card__header-subtitle`)?.replaceChildren(slot("subhead", config.subhead));
  return element;
};

const create = (config: CardElementConfig): CardComponent => {
  const { regions = [], padding, headline, subhead, headingLevel, ariaLabel, actionsAlign = "end", authoredHeading = false, ...rest } = config;
  const card = createCard({ ...rest, aria: ariaLabel?.trim() ? { label: ariaLabel } : undefined });
  const has = (region: Region): boolean => regions.includes(region);
  if (has("media")) card.addMedia(createCardMedia({ element: slot("media") }));
  if (has("avatar") || has("header-icon") || has("headline") || has("subhead") || has("header-action")) {
    card.setHeader(header({ headline, subhead, headingLevel, authoredHeading }, regions));
  }
  if (has("content")) card.addContent(createCardContent({ children: [slot()], padding }));
  if (has("actions")) {
    // Given as `actions`, the slot would be named "Action 1" for having no text.
    const actions = createCardActions({ align: actionsAlign });
    actions.append(slot("actions"));
    card.setActions(actions);
  }
  builtRegions.set(card, layoutOf(regions, authoredHeading));
  return card;
};

const syncHeadline = (host: HTMLElement, component: CardComponent): void => {
  const title = component.element.querySelector(`.${component.getClass("card")}__header-title`);
  const slot = title?.querySelector("slot");
  if (component.config.href === undefined) {
    syncCardHeadline(component, title, slot?.assignedNodes({ flatten: true }).some(node => node.textContent?.trim()));
    return;
  }
  // The host also supplies the text when SSR has no assigned slot nodes.
  const headlines = Array.from(host.children).filter(child => child.getAttribute("slot") === "headline");
  const hasHeadline = headlines.length
    ? headlines.some(child => child.textContent?.trim())
    : Boolean(slot?.textContent?.trim());
  syncCardHeadline(component, title, hasHeadline);
  const body = Array.from(host.childNodes).filter(node => node.nodeType === 3 ||
    (node.nodeType === 1 && !(node as Element).hasAttribute("slot")));
  syncCardLinkFallback(component.element, body.map(node => node.textContent).join(" "), component.config.href);
};

/**
 * `promote-child-actions` looks for actions in the card, which holds only
 * slots here: the host's children are checked too, whatever slot they fill.
 */
const syncPromotion = (host: HTMLElement, { element, config }: CardComponent): void => {
  if (!config.clickable || !config.promoteChildActions || config.href !== undefined) return;
  const promoted = [host, element].some(root => root.querySelector(NESTED_ACTION_SELECTOR));
  element.setAttribute("role", promoted ? "article" : "button");
  if (promoted || element.getAttribute("aria-disabled") === "true") element.removeAttribute("tabindex");
  else element.setAttribute("tabindex", "0");
};

/** A change to the regions needs a rebuild. Changes within a headline can update its name in place. */
const updateCard = (host: HTMLElement, component: CardComponent): boolean => {
  if (layoutOf(regionsOf(host), hasAuthoredHeading(host)) !== builtRegions.get(component)) return false;
  syncHeadline(host, component);
  syncPromotion(host, component);
  return true;
};

/**
 * The card has no disabled state of its own, only the class its styles
 * dim: the element sets it, takes the card out of the tab order and says it
 * is disabled. `:host([disabled])` stops the pointer reaching the host.
 */
const setDisabled = (component: CardComponent, disabled: boolean): void => {
  const { element } = component;
  element.classList.toggle(`${component.getClass("card")}--state-disabled`, disabled);
  if (disabled) element.setAttribute("aria-disabled", "true");
  else element.removeAttribute("aria-disabled");
  const link = cardLink(element);
  if (link && component.config.href !== undefined) {
    setCardLinkDisabled(link, component.config.href, disabled);
  } else if (component.config.clickable || component.config.interactive) {
    if (disabled) element.removeAttribute("tabindex");
    else if (!(component.config.promoteChildActions && element.getAttribute("role") === "article")) {
      element.setAttribute("tabindex", "0");
    }
  }
};

/** An `aria-label` replaces the name the headline gives the card, and its removal gives it back. */
const setAriaLabel = (host: HTMLElement, component: CardComponent, label: string | null): void => {
  const element = cardLink(component.element) ?? component.element;
  if (label?.trim()) element.setAttribute("aria-label", label);
  else element.removeAttribute("aria-label");
  syncHeadline(host, component);
};

const cardSpec = {
  name: "card",
  keep: keepingSingleControl(() => `.${PREFIX}-card[role="button"], .${PREFIX}-card__link[href]`),
  slots: ["avatar", "header-action", "header-icon", "headline", "subhead", "media", "actions"] as const,
  create: (config) => create(config as CardElementConfig),
  styles: ["card"],
  hostStyles: ":host{display:block}:host([disabled]){pointer-events:none}",
  attributes: {
    variant: { type: "string", config: "variant" },
    clickable: { type: "boolean", config: "clickable" },
    href: { type: "string", config: "href" },
    target: { type: "string", config: "target" },
    rel: { type: "string", config: "rel" },
    padding: { type: "boolean-value", config: "padding", default: true },
    ripple: { type: "boolean-value", config: "ripple", default: true },
    "no-ripple": { type: "boolean" },
    "promote-child-actions": { type: "boolean", config: "promoteChildActions" },
    "full-width": {
      type: "boolean",
      config: "fullWidth",
      update: (c, v) => void c.element.classList.toggle(`${c.getClass("card")}--full-width`, !!v),
    },
    headline: { type: "string", config: "headline" },
    subhead: { type: "string", config: "subhead" },
    "heading-level": { type: "number", config: "headingLevel" },
    "actions-align": { type: "string", config: "actionsAlign" },
    disabled: { type: "boolean", update: (c, v) => setDisabled(c, !!v) },
    "aria-label": { type: "string", config: "ariaLabel", update: (c, v, host) => setAriaLabel(host, c, v === null ? null : String(v)) },
  },
  config: readCard,
  setup: (host, c) => {
    syncHeadline(host, c);
    syncPromotion(host, c);
    setDisabled(c, host.hasAttribute("disabled"));
  },
  observeChildren: updateCard,
} satisfies ElementSpec<CardComponent>;

export const cardElement = defineElement<CardComponent>(cardSpec);
export type CardSpec = typeof cardSpec;
/** `<m-card>` as a ref or a query returns it. */
export type CardElement = ElementInstance<CardSpec, CardComponent>;

/** Registers `<m-card>` (or `<prefix-card>`). */
export const defineCard = (options?: DefineOptions): string => cardElement.define(options);

declare global {
  /** `document.querySelector("m-…")` and `createElement` return the element's type (the default prefix). */
  interface HTMLElementTagNameMap {
    "m-card": CardElement;
  }
}
