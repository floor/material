// src/elements/text-field-group.ts
/**
 * `<m-text-field-group>`: connected group of `<m-text-field>` elements.
 * They stack by default; `orientation="horizontal"` puts them side by side.
 *
 * Outer corners stay 16dp (`large`), inner connected corners tighten to 4dp
 * (`extra-small`) with a 2dp gap, and a field showing an error disconnects so
 * the corners on both sides of the break return to 16dp until the error clears.
 *
 * Parts: `text-field-group`.
 *
 * @module elements
 */

import { createTextFieldGroup, parseRows } from "../components/text-field/group";
import type {
  TextFieldGroupComponent,
  TextFieldGroupConfig,
  TextFieldGroupOrientation,
} from "../components/text-field/types";
import { PREFIX } from "../core/config";
import {
  defineElement,
  type DefineOptions,
  type ElementInstance,
  type ElementSpec,
} from "./define";

const CORNERS = ["ss", "se", "es", "ee"] as const;
type Corner = (typeof CORNERS)[number];

const INNER_CORNER = (): string => `var(--${PREFIX}-sys-shape-corner-extra-small, 4px)`;
const ERROR_CLASS = (): string => `${PREFIX}-text-field--error`;
const FIELD_CLASS = (): string => `${PREFIX}-text-field`;
const GROUP_CLASS = (): string => `${PREFIX}-text-field-group`;

const cornerProp = (corner: Corner): string => `--${PREFIX}-text-field-corner-${corner}`;

const isFieldError = (el: HTMLElement): boolean => {
  const error = ERROR_CLASS();
  if (el.hasAttribute("error") || el.classList.contains(error)) return true;
  const inner = el.shadowRoot?.querySelector(`.${FIELD_CLASS()}`);
  return inner ? inner.classList.contains(error) : false;
};

const clearCorners = (el: HTMLElement): void => {
  for (const corner of CORNERS) {
    const prop = cornerProp(corner);
    if (el.style.getPropertyValue(prop)) el.style.removeProperty(prop);
  }
};

const setCorner = (el: HTMLElement, corner: Corner, active: boolean): void => {
  const prop = cornerProp(corner);
  const current = el.style.getPropertyValue(prop).trim();
  if (active) {
    const inner = INNER_CORNER();
    if (current !== inner) el.style.setProperty(prop, inner);
  } else if (current) {
    el.style.removeProperty(prop);
  }
};

const syncCorners = (
  children: readonly HTMLElement[],
  orientation: TextFieldGroupOrientation,
  rows?: readonly number[],
): void => {
  const errors = children.map(isFieldError);
  if (!rows || rows.reduce((a, b) => a + b, 0) !== children.length) {
    for (let i = 0; i < children.length; i++) {
      const el = children[i]!;
      if (errors[i]) {
        clearCorners(el);
        continue;
      }
      const prevClean = i > 0 && !errors[i - 1];
      const nextClean = i < children.length - 1 && !errors[i + 1];
      if (orientation === "vertical") {
        setCorner(el, "ss", prevClean);
        setCorner(el, "se", prevClean);
        setCorner(el, "es", nextClean);
        setCorner(el, "ee", nextClean);
      } else {
        setCorner(el, "ss", prevClean);
        setCorner(el, "es", prevClean);
        setCorner(el, "se", nextClean);
        setCorner(el, "ee", nextClean);
      }
    }
    return;
  }
  // Two-axis rows layout (M3 card form): corners tighten where a clean field has
  // a clean neighbour above (previous row), below (next row), inline-start or
  // inline-end (same row).
  const rowOf: number[] = [];
  const colOf: number[] = [];
  let index = 0;
  rows.forEach((count, r) => {
    for (let c = 0; c < count; c++) {
      rowOf[index] = r;
      colOf[index] = c;
      index++;
    }
  });
  const cleanInRow = (r: number): boolean => {
    for (let i = 0; i < children.length; i++) {
      if (rowOf[i] === r && !errors[i]) return true;
    }
    return false;
  };
  for (let i = 0; i < children.length; i++) {
    const el = children[i]!;
    if (errors[i]) {
      clearCorners(el);
      continue;
    }
    const r = rowOf[i]!;
    const c = colOf[i]!;
    const topClean = r > 0 && cleanInRow(r - 1);
    const bottomClean = r < rows.length - 1 && cleanInRow(r + 1);
    const prevClean = c > 0 && !errors[i - 1];
    const nextClean = c < rows[r]! - 1 && !errors[i + 1];
    setCorner(el, "ss", topClean || prevClean);
    setCorner(el, "se", topClean || nextClean);
    setCorner(el, "es", bottomClean || prevClean);
    setCorner(el, "ee", bottomClean || nextClean);
  }
};

const syncHandlers = new WeakMap<HTMLElement, () => void>();
const rebindHandlers = new WeakMap<HTMLElement, () => void>();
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
        // Setting or clearing rows after mount rebuilds the row slots, not
        // just the corners.
        rebindHandlers.get(host)?.();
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
  setup: (host, c) => {
    const slot = document.createElement("slot");
    c.element.appendChild(slot);
    const rowSlots: HTMLSlotElement[] = [];
    const rowEls: HTMLElement[] = [];

    let disposed = false;
    let tracked: HTMLElement[] = [];
    const observers: MutationObserver[] = [];
    const observedShadows = new Set<ShadowRoot>();
    // Slot names this group assigned, with the child's prior slot value. A
    // child that leaves (or the layout falls back) gets its prior value back
    // only while the attribute still holds what we set — a later assignment
    // by the caller or another group is left alone.
    const ownedSlots = new Map<HTMLElement, { assigned: string; prior: string | null }>();
    const releaseSlot = (el: HTMLElement): void => {
      const owned = ownedSlots.get(el);
      if (!owned) return;
      ownedSlots.delete(el);
      if (el.getAttribute("slot") !== owned.assigned) return;
      if (owned.prior === null) el.removeAttribute("slot");
      else el.setAttribute("slot", owned.prior);
    };

    syncGroupName(host, c.element);
    if (host.hasAttribute("aria-labelledby") && !c.element.hasAttribute("aria-label") && typeof queueMicrotask === "function") {
      queueMicrotask(() => {
        if (!disposed) syncGroupName(host, c.element);
      });
    }

    const currentOrientation = (): TextFieldGroupOrientation =>
      host.getAttribute("orientation") === "horizontal" ? "horizontal" : "vertical";

    const currentRows = (): readonly number[] | undefined => {
      const raw = host.getAttribute("rows");
      if (!raw) return undefined;
      const counts = raw.split(/[,\s]+/).filter(Boolean).map(Number);
      try {
        return parseRows(counts, host.children.length);
      } catch {
        return undefined;
      }
    };

    const buildRowSlots = (rows: readonly number[] | undefined): void => {
      for (const rs of rowSlots) rs.remove();
      rowSlots.length = 0;
      for (const re of rowEls) re.remove();
      rowEls.length = 0;
      const group = GROUP_CLASS();
      c.element.classList.toggle(`${group}--rows`, Boolean(rows));
      slot.style.display = "";
      if (!rows) return;
      // Two-axis layout: row wrappers live in the shadow group, light children
      // are assigned to them by slot name (SSR serializes the same attributes).
      slot.style.display = "none";
      for (let r = 0; r < rows.length; r++) {
        const row = document.createElement("div");
        row.className = `${group}__row`;
        const rs = document.createElement("slot");
        rs.name = `row-${r}`;
        row.appendChild(rs);
        c.element.appendChild(row);
        rowSlots.push(rs);
        rowEls.push(row);
      }
    };

    const sync = (): void => {
      if (disposed) return;
      syncCorners(tracked, currentOrientation(), currentRows());
    };

    const observeShadow = (child: HTMLElement): void => {
      if (disposed || typeof MutationObserver !== "function") return;
      const root = child.shadowRoot;
      if (!root || observedShadows.has(root)) return;
      observedShadows.add(root);
      const shadowObserver = new MutationObserver(sync);
      shadowObserver.observe(root, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["class"],
      });
      observers.push(shadowObserver);
    };

    let lastRowsKey: string | undefined;

    const rebind = (): void => {
      for (const observer of observers) observer.disconnect();
      observers.length = 0;
      observedShadows.clear();

      const rows = currentRows();
      const activeRows = rows && rows.reduce((a, b) => a + b, 0) === host.children.length ? rows : undefined;
      // With rows active the default slot is hidden and children carry slot
      // names, so assignedElements on it would come back empty; the light
      // children in order are the source of truth in both layouts. Where slot
      // assignment is not implemented (test DOMs) they are the only source.
      const fromSlot = !activeRows && typeof slot.assignedElements === "function"
        ? slot.assignedElements({ flatten: true })
        : [];
      // The light children in order are the source of truth in both layouts:
      // falling back from rows leaves stale row slot names on them, and the
      // default slot then reports only the children without one.
      const light = Array.from(host.children).filter((el): el is HTMLElement => el instanceof HTMLElement);
      const next = light.length > 0 ? light : fromSlot.filter((el): el is HTMLElement => el instanceof HTMLElement);
      const rowsKey = activeRows ? activeRows.join(",") : "";
      // A slotchange fired by our own slot assignments finds the layout
      // already built and skips the rebuild instead of running it twice.
      const layoutUnchanged = lastRowsKey !== undefined
        && rowsKey === lastRowsKey
        && next.length === tracked.length
        && next.every((el, i) => el === tracked[i]);
      if (!layoutUnchanged) {
        buildRowSlots(activeRows);
        if (rowSlots.length && activeRows) {
          let index = 0;
          activeRows.forEach((count, r) => {
            for (let c = 0; c < count; c++) {
              const el = next[index++];
              const want = `row-${r}`;
              if (el) {
                const current = el.getAttribute("slot");
                const owned = ownedSlots.get(el);
                if (owned) owned.assigned = want;
                // A child arriving with the matching name (SSR serializes the
                // slot attributes) is adopted as group-owned with no prior
                // value, so releasing it later clears the attribute.
                else ownedSlots.set(el, { assigned: want, prior: current === want ? null : current });
                if (current !== want) el.setAttribute("slot", want);
              }
            }
          });
        } else {
          for (const el of next) releaseSlot(el);
        }

        for (const prev of tracked) {
          if (!next.includes(prev)) {
            clearCorners(prev);
            releaseSlot(prev);
          }
        }
        tracked = next;
        lastRowsKey = rowsKey;
      }

      if (typeof MutationObserver === "function") {
        for (const child of tracked) {
          const attrObserver = new MutationObserver(sync);
          attrObserver.observe(child, { attributes: true, attributeFilter: ["error", "class"] });
          observers.push(attrObserver);

          if (child.shadowRoot) {
            observeShadow(child);
          } else if (child.localName.includes("-") && typeof customElements !== "undefined" && typeof customElements.whenDefined === "function") {
            void customElements.whenDefined(child.localName).then(() => {
              if (!disposed && tracked.includes(child)) {
                observeShadow(child);
                sync();
              }
            });
          }
        }
      }
      sync();
    };

    syncHandlers.set(host, sync);
    rebindHandlers.set(host, rebind);
    slot.addEventListener("slotchange", rebind);
    // With rows active the children sit in the named row slots, so the
    // default slot's slotchange no longer fires on child changes; watching
    // the host's childList keeps remove/reorder/append reaching rebind().
    const hostObserver = typeof MutationObserver === "function"
      ? new MutationObserver(() => rebind())
      : undefined;
    if (hostObserver) hostObserver.observe(host, { childList: true });
    rebind();

    return () => {
      disposed = true;
      syncHandlers.delete(host);
      rebindHandlers.delete(host);
      disconnectNameObservers(host);
      slot.removeEventListener("slotchange", rebind);
      hostObserver?.disconnect();
      for (const observer of observers) observer.disconnect();
      observers.length = 0;
      for (const child of tracked) {
        clearCorners(child);
        releaseSlot(child);
      }
      tracked = [];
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
