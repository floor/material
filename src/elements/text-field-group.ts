// src/elements/text-field-group.ts
/**
 * `<m-text-field-group>`: connected group of `<m-text-field>` elements.
 * They stack by default; `orientation="horizontal"` puts them side by side.
 *
 * Outer corners stay 16dp (`large`), inner connected corners tighten to 4dp
 * (`extra-small`) with a 2dp gap, and a field showing an error disconnects so
 * the corners on both sides of the break return to 16dp until the error clears.
 *
 * `rows="1,2"` lays the default-slot fields out on two axes from the group's
 * own shadow: one visible default slot, grid placement and corner properties
 * in one shadow style, with the caller's fields left untouched.
 *
 * Parts: `text-field-group`.
 *
 * @module elements
 */

import { createTextFieldGroup, parseRowsAttribute } from "../components/text-field/group";
import type {
  TextFieldGroupComponent,
  TextFieldGroupConfig,
  TextFieldGroupOrientation,
} from "../components/text-field/types";
import { PREFIX } from "../core/config";
import { RENDERED_HOST_ATTRIBUTE } from "./styles";
import { shadowHost } from "../core/dom/shadow-host";
import {
  defineElement,
  type DefineOptions,
  type ElementInstance,
  type ElementSpec,
} from "./define";

type Corner = "ss" | "se" | "es" | "ee";

const INNER_CORNER = (): string => `var(--${PREFIX}-sys-shape-corner-extra-small, 4px)`;
const ERROR_CLASS = (): string => `${PREFIX}-text-field--error`;
const FIELD_CLASS = (): string => `${PREFIX}-text-field`;
const GROUP_CLASS = (): string => `${PREFIX}-text-field-group`;
const ROWS_STYLE_ATTRIBUTE = "data-mtrl-rows";
const rowsStyleNonces = new WeakMap<HTMLElement, string>();

const cornerProp = (corner: Corner): string => `--${PREFIX}-text-field-corner-${corner}`;

const isFieldError = (el: HTMLElement): boolean => {
  const error = ERROR_CLASS();
  if (el.hasAttribute("error") || el.classList.contains(error)) return true;
  const inner = el.shadowRoot?.querySelector(`.${FIELD_CLASS()}`);
  return inner ? inner.classList.contains(error) : false;
};

const escapeTag = (tag: string): string => {
  const css = (globalThis as { CSS?: { escape?: (value: string) => string } }).CSS;
  if (typeof css?.escape === "function") return css.escape(tag);
  return tag.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
};

const groupTagSuffix = "-text-field-group";

/** The field tag carrying the same prefix as this group host. */
const fieldTagForHost = (host: HTMLElement): string => {
  const hostTag = host.localName.toLowerCase();
  const prefix = hostTag.endsWith(groupTagSuffix) ? hostTag.slice(0, -groupTagSuffix.length) : PREFIX;
  return `${prefix}-text-field`;
};

type RowsStyle = { rows: readonly number[]; errors: readonly boolean[] };

const rowsStyleText = (fieldTag: string, rows: readonly number[], errors: readonly boolean[]): string => {
  const tag = escapeTag(fieldTag);
  const group = GROUP_CLASS();
  const base = `.${group}[role="group"]`;
  const filter = `${tag}:is(:not([slot]),[slot=""]):not([hidden],[type="hidden" i])`;
  const inner = INNER_CORNER();
  const rules: string[] = [
    `${base}{display:grid;grid-template-columns:minmax(0, 1fr);row-gap:2px;align-items:start;align-content:start}`,
    `${base}>slot{display:contents}`,
    `${base}>slot::slotted(${tag}:is([hidden],[type="hidden" i])){display:none}`,
  ];
  const rowStarts: number[] = [];
  let start = 0;
  for (const count of rows) {
    rowStarts.push(start);
    start += count;
  }
  const joins = (r: number, c: number, dr: -1 | 1): boolean => {
    const other = r + dr;
    if (other < 0 || other >= rows.length) return false;
    const n = rows[r]!;
    const m = rows[other]!;
    const base = rowStarts[other]!;
    for (let j = 0; j < m; j++) {
      if (errors[base + j]) continue;
      if (c * m < (j + 1) * n && j * n < (c + 1) * m) return true;
    }
    return false;
  };
  let index = 0;
  for (let r = 0; r < rows.length; r++) {
    const count = rows[r]!;
    for (let c = 0; c < count; c++, index++) {
      const error = errors[index]!;
      const topClean = joins(r, c, -1);
      const bottomClean = joins(r, c, 1);
      const props = [
        "box-sizing:border-box",
        "min-inline-size:0",
        `grid-area:${r + 1}/1`,
        `inline-size:calc((100% + 2px) / ${count} - 2px)`,
        `margin-inline-start:calc(${c} * (100% + 2px) / ${count})`,
      ];
      if (!error) {
        const prevClean = c > 0 && !errors[index - 1];
        const nextClean = c < count - 1 && !errors[index + 1];
        if (topClean || prevClean) props.push(`${cornerProp("ss")}:${inner}`);
        if (topClean || nextClean) props.push(`${cornerProp("se")}:${inner}`);
        if (bottomClean || prevClean) props.push(`${cornerProp("es")}:${inner}`);
        if (bottomClean || nextClean) props.push(`${cornerProp("ee")}:${inner}`);
      }
      rules.push(`${base}>slot::slotted(:nth-child(${index + 1} of ${filter})){${props.join(";")}}`);
    }
  }
  return `@supports selector(:nth-child(1 of *)){${rules.join("")}}`;
};

interface OwnedCorner {
  prior: string;
  priority: string;
  last: string;
}

const syncHandlers = new WeakMap<HTMLElement, () => void>();
const nameObservers = new WeakMap<HTMLElement, MutationObserver[]>();

const labelRoot = (host: HTMLElement): Document | ShadowRoot => host.getRootNode() as Document | ShadowRoot;

const labelById = (host: HTMLElement, id: string): Element | null => {
  const root = labelRoot(host);
  if (typeof root.getElementById === "function") return root.getElementById(id);
  return host.ownerDocument?.getElementById(id) ?? null;
};

const disconnectNameObservers = (host: HTMLElement): void => {
  const observers = nameObservers.get(host);
  if (!observers) return;
  for (const observer of observers) observer.disconnect();
  nameObservers.delete(host);
};

const syncGroupName = (host: HTMLElement, el: HTMLElement): void => {
  disconnectNameObservers(host);
  el.removeAttribute("aria-labelledby");
  const labelledBy = host.getAttribute("aria-labelledby");
  if (labelledBy) {
    const ids = labelledBy.trim().split(/\s+/).filter(Boolean);
    const targets = ids.map((id) => labelById(host, id)).filter((node): node is Element => node !== null);
    const resolved = targets.map((target) => target.textContent?.trim() ?? "").filter(Boolean).join(" ");
    if (typeof MutationObserver === "function" && ids.length > 0) {
      const observers: MutationObserver[] = [];
      const watch = (node: Node, options: MutationObserverInit): void => {
        const observer = new MutationObserver(() => syncGroupName(host, el));
        observer.observe(node, options);
        observers.push(observer);
      };
      for (const target of targets) {
        watch(target, { characterData: true, childList: true, subtree: true, attributes: true, attributeFilter: ["id"] });
      }
      const root = labelRoot(host);
      const watchRoot = (root as Document).documentElement ?? root;
      if (watchRoot) watch(watchRoot, { childList: true, subtree: true, attributes: true, attributeFilter: ["id"] });
      nameObservers.set(host, observers);
    }
    if (resolved) {
      el.setAttribute("aria-label", resolved);
      return;
    }
  }
  const label = host.getAttribute("aria-label");
  if (label) el.setAttribute("aria-label", label);
  else el.removeAttribute("aria-label");
};

const directElementChildren = (host: HTMLElement): HTMLElement[] => {
  const children: HTMLElement[] = [];
  const nodes = host.childNodes;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    if (node.nodeType === 1) children.push(node as HTMLElement);
  }
  return children;
};

const isTypeHidden = (el: HTMLElement): boolean => (el.getAttribute("type") ?? "").toLowerCase() === "hidden";

const analyzeRows = (host: HTMLElement, fieldTag: string): RowsStyle | undefined => {
  const raw = host.getAttribute("rows");
  if (raw === null) return undefined;
  const participating: HTMLElement[] = [];
  const nodes = host.childNodes;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    if (node.nodeType === 3 || node.nodeType === 4) {
      if ((node.textContent ?? "").trim() !== "") return undefined;
      continue;
    }
    if (node.nodeType !== 1) continue;
    const el = node as HTMLElement;
    const slotAttr = el.getAttribute("slot");
    if (slotAttr !== null && slotAttr !== "") continue;
    if (el.localName.toLowerCase() === "slot") return undefined;
    const tag = el.localName.toLowerCase();
    if (tag === "input" && isTypeHidden(el)) continue;
    if (tag !== fieldTag) return undefined;
    if (el.hasAttribute("hidden") || isTypeHidden(el)) continue;
    participating.push(el);
  }
  const rows = parseRowsAttribute(raw, participating.length);
  if (!rows || !rows.length) return undefined;
  return { rows, errors: participating.map(isFieldError) };
};

const textFieldGroupSpec = {
  name: "text-field-group",
  create: (config) => createTextFieldGroup(config as TextFieldGroupConfig),
  styles: ["text-field"],
  hostStyles: ":host{display:block}",
  attributes: {
    orientation: {
      type: "string",
      config: "orientation",
      update: (c, v, host) => {
        const next: TextFieldGroupOrientation = v === "horizontal" ? "horizontal" : "vertical";
        const group = GROUP_CLASS();
        c.element.classList.toggle(`${group}--vertical`, next === "vertical");
        c.element.classList.toggle(`${group}--horizontal`, next === "horizontal");
        syncHandlers.get(host)?.();
      },
    },
    rows: {
      type: "string",
      update: (_c, _v, host) => {
        syncHandlers.get(host)?.();
      },
    },
    "aria-label": {
      type: "string",
      config: "ariaLabel",
      update: (c, _v, host) => syncGroupName(host, c.element),
    },
    "aria-labelledby": {
      type: "string",
      update: (c, _v, host) => syncGroupName(host, c.element),
    },
  },
  keep: {
    capture(root) {
      const host = shadowHost(root);
      const nonce = root.querySelector(`style[${ROWS_STYLE_ATTRIBUTE}]`)?.getAttribute("nonce");
      if (host && nonce) rowsStyleNonces.set(host as HTMLElement, nonce);
      return null;
    },
  },
  setup: (host, c) => {
    const slot = document.createElement("slot");
    c.element.appendChild(slot);

    let disposed = false;
    let rowsStyle: HTMLStyleElement | null = null;
    const owned = new Map<HTMLElement, Map<Corner, OwnedCorner>>();
    const adoptServerCorners = (): void => {
      if (!host.hasAttribute(RENDERED_HOST_ATTRIBUTE)) return;
      const fieldTag = fieldTagForHost(host);
      if (analyzeRows(host, fieldTag)) return;
      const inner = INNER_CORNER();
      for (const child of directElementChildren(host)) {
        if (child.localName.toLowerCase() !== fieldTag) continue;
        for (const corner of ["ss", "se", "es", "ee"] as const) {
          const prop = cornerProp(corner);
          const current = child.style.getPropertyValue(prop).trim();
          if (!current || current !== inner) continue;
          let map = owned.get(child);
          if (!map) {
            map = new Map();
            owned.set(child, map);
          }
          const priority = typeof child.style.getPropertyPriority === "function" ? child.style.getPropertyPriority(prop) : "";
          map.set(corner, { prior: "", priority, last: inner });
        }
      }
    };

    syncGroupName(host, c.element);
    if (host.hasAttribute("aria-labelledby") && !c.element.hasAttribute("aria-label") && typeof queueMicrotask === "function") {
      queueMicrotask(() => {
        if (!disposed) syncGroupName(host, c.element);
      });
    }

    const currentOrientation = (): TextFieldGroupOrientation =>
      host.getAttribute("orientation") === "horizontal" ? "horizontal" : "vertical";

    const cleanupStyleAttribute = (el: HTMLElement): void => {
      if (el.style.length === 0) {
        const attr = el.getAttribute("style");
        if (attr !== null && attr.trim() === "") el.removeAttribute("style");
      }
    };

    const releaseOwned = (el: HTMLElement): void => {
      const map = owned.get(el);
      if (!map) return;
      for (const [corner, record] of map) {
        const prop = cornerProp(corner);
        const current = el.style.getPropertyValue(prop).trim();
        if (current === record.last.trim()) {
          if (record.prior) el.style.setProperty(prop, record.prior, record.priority);
          else el.style.removeProperty(prop);
        }
      }
      owned.delete(el);
      cleanupStyleAttribute(el);
    };

    const releaseAllOwned = (): void => {
      for (const el of Array.from(owned.keys())) releaseOwned(el);
    };

    const setOwned = (el: HTMLElement, corner: Corner, active: boolean, inner: string): void => {
      const prop = cornerProp(corner);
      let map = owned.get(el);
      let record = map?.get(corner);
      const current = el.style.getPropertyValue(prop).trim();
      if (active) {
        if (record && map && current !== record.last.trim()) {
          map.delete(corner);
          record = undefined;
          if (map.size === 0) {
            owned.delete(el);
            map = undefined;
          }
        }
        if (current === inner) {
          if (record) record.last = inner;
          return;
        }
        if (!map) {
          map = new Map();
          owned.set(el, map);
        }
        if (!record) {
          const priority = typeof el.style.getPropertyPriority === "function" ? el.style.getPropertyPriority(prop) : "";
          map.set(corner, { prior: current, priority, last: inner });
        } else {
          record.last = inner;
        }
        el.style.setProperty(prop, inner);
      } else {
        if (!map || !record) return;
        if (current === record.last.trim()) {
          if (record.prior) el.style.setProperty(prop, record.prior, record.priority);
          else el.style.removeProperty(prop);
        }
        map.delete(corner);
        if (map.size === 0) {
          owned.delete(el);
          cleanupStyleAttribute(el);
        }
      }
    };

    const showRowsStyle = (css: string): void => {
      if (!rowsStyle) {
        rowsStyle = document.createElement("style");
        rowsStyle.setAttribute(ROWS_STYLE_ATTRIBUTE, "");
        const nonce = rowsStyleNonces.get(host);
        if (nonce) rowsStyle.setAttribute("nonce", nonce);
      }
      if (rowsStyle.textContent !== css) rowsStyle.textContent = css;
      if (!rowsStyle.parentNode) c.element.insertBefore(rowsStyle, slot);
    };

    const hideRowsStyle = (): void => {
      if (rowsStyle?.parentNode) rowsStyle.remove();
    };

    const defaultAssigned = (): Element[] =>
      directElementChildren(host).filter((child) => {
        const slotAttr = child.getAttribute("slot");
        return slotAttr === null || slotAttr === "";
      });

    const syncOrdinary = (): void => {
      let assigned: Element[];
      if (typeof slot.assignedElements === "function") {
        try {
          assigned = slot.assignedElements({ flatten: true });
        } catch {
          assigned = defaultAssigned();
        }
      } else {
        assigned = defaultAssigned();
      }
      const tracked = assigned.filter((node): node is HTMLElement => node.nodeType === 1);
      for (const el of Array.from(owned.keys())) {
        if (!tracked.includes(el)) releaseOwned(el);
      }
      const errors = tracked.map(isFieldError);
      const orientation = currentOrientation();
      const inner = INNER_CORNER();
      for (let i = 0; i < tracked.length; i++) {
        const el = tracked[i]!;
        if (errors[i]) {
          releaseOwned(el);
          continue;
        }
        const prevClean = i > 0 && !errors[i - 1];
        const nextClean = i < tracked.length - 1 && !errors[i + 1];
        if (orientation === "vertical") {
          setOwned(el, "ss", prevClean, inner);
          setOwned(el, "se", prevClean, inner);
          setOwned(el, "es", nextClean, inner);
          setOwned(el, "ee", nextClean, inner);
        } else {
          setOwned(el, "ss", prevClean, inner);
          setOwned(el, "es", prevClean, inner);
          setOwned(el, "se", nextClean, inner);
          setOwned(el, "ee", nextClean, inner);
        }
      }
    };

    const childObserver = typeof MutationObserver === "function" ? new MutationObserver(() => recompute()) : null;
    let observedChildren: HTMLElement[] = [];
    const syncChildObservation = (children: readonly HTMLElement[]): void => {
      if (!childObserver) return;
      const same = observedChildren.length === children.length && children.every((child, index) => child === observedChildren[index]);
      if (same) return;
      childObserver.disconnect();
      observedChildren = [...children];
      for (const child of children) {
        childObserver.observe(child, {
          attributes: true,
          attributeFilter: ["hidden", "type", "slot", "error", "class"],
        });
      }
    };

    const textObserver = typeof MutationObserver === "function" ? new MutationObserver(() => recompute()) : null;
    let observedTextNodes: Text[] = [];
    const syncTextObservation = (): void => {
      if (!textObserver) return;
      const nodes: Text[] = [];
      for (const node of Array.from(host.childNodes)) {
        if (node.nodeType === 3) nodes.push(node as Text);
      }
      const same = observedTextNodes.length === nodes.length && nodes.every((node, index) => node === observedTextNodes[index]);
      if (same) return;
      textObserver.disconnect();
      observedTextNodes = nodes;
      for (const node of nodes) textObserver.observe(node, { characterData: true });
    };

    const shadowObserver = typeof MutationObserver === "function" ? new MutationObserver(() => recompute()) : null;
    let observedRoots: ShadowRoot[] = [];
    const syncShadowObservation = (children: readonly HTMLElement[]): void => {
      if (!shadowObserver) return;
      const desired: ShadowRoot[] = [];
      for (const child of children) {
        if (child.shadowRoot) desired.push(child.shadowRoot);
      }
      const stale = observedRoots.some((root) => !desired.includes(root));
      if (stale) {
        shadowObserver.disconnect();
        observedRoots = [];
      }
      for (const root of desired) {
        if (observedRoots.includes(root)) continue;
        shadowObserver.observe(root, {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ["class"],
        });
        observedRoots.push(root);
      }
    };

    let awaitedFieldTag: string | null = null;
    const awaitFieldUpgrade = (children: readonly HTMLElement[], fieldTag: string): void => {
      if (typeof customElements === "undefined" || typeof customElements.whenDefined !== "function") return;
      if (awaitedFieldTag === fieldTag) return;
      if (!children.some((child) => child.localName.toLowerCase() === fieldTag && !child.shadowRoot)) return;
      awaitedFieldTag = fieldTag;
      void customElements.whenDefined(fieldTag).then(() => {
        if (!disposed) recompute();
      }, () => {});
    };

    function recompute(): void {
      if (disposed) return;
      const children = directElementChildren(host);
      syncChildObservation(children);
      syncTextObservation();
      syncShadowObservation(children);
      const fieldTag = fieldTagForHost(host);
      awaitFieldUpgrade(children, fieldTag);
      const analysis = analyzeRows(host, fieldTag);
      if (analysis) {
        releaseAllOwned();
        showRowsStyle(rowsStyleText(fieldTag, analysis.rows, analysis.errors));
      } else {
        hideRowsStyle();
        syncOrdinary();
      }
    }

    syncHandlers.set(host, recompute);
    slot.addEventListener("slotchange", recompute);
    const hostObserver = typeof MutationObserver === "function" ? new MutationObserver(() => recompute()) : undefined;
    if (hostObserver) hostObserver.observe(host, { childList: true });
    adoptServerCorners();
    recompute();

    return () => {
      disposed = true;
      syncHandlers.delete(host);
      disconnectNameObservers(host);
      slot.removeEventListener("slotchange", recompute);
      hostObserver?.disconnect();
      childObserver?.disconnect();
      textObserver?.disconnect();
      shadowObserver?.disconnect();
      observedChildren = [];
      observedTextNodes = [];
      observedRoots = [];
      hideRowsStyle();
      releaseAllOwned();
    };
  },
} satisfies ElementSpec<TextFieldGroupComponent>;

export const textFieldGroupElement = defineElement<TextFieldGroupComponent>(textFieldGroupSpec);
export type TextFieldGroupSpec = typeof textFieldGroupSpec;
/** `<m-text-field-group>` as a ref or a query returns it. */
export type TextFieldGroupElement = ElementInstance<TextFieldGroupSpec, TextFieldGroupComponent>;

/** Registers `<m-text-field-group>` (or `<prefix-text-field-group>`). */
export const defineTextFieldGroup = (options?: DefineOptions): string => textFieldGroupElement.define(options);

declare global {
  interface HTMLElementTagNameMap {
    "m-text-field-group": TextFieldGroupElement;
  }
}
