// src/components/toolbar/toolbar.ts
import { processClassNames } from "../../core/config/component";

import { pipe } from "../../core/compose/pipe";
import { createBase, withElement } from "../../core/compose/component";
import { withEvents } from "../../core/compose/features/events";
import { withLifecycle } from "../../core/compose/features/lifecycle";
import { getCleanup } from "../../core/compose/cleanup";
import { PREFIX } from "../../core/config";
import { createRoving } from "../../core/dom/roving";
import { isServerDocument } from "../../core/dom/server-document";
import createIconButton from "../icon-button/icon-button";
import createButton from "../button";
import { createConfig, resolveColor, OVERFLOW_ICON } from "./config";
import { TOOLBAR_EVENTS, TOOLBAR_PLACEMENTS, TOOLBAR_VARIANTS, type ToolbarColor } from "./constants";
import type {
  ToolbarConfig,
  ToolbarComponent,
  ToolbarItem,
  ToolbarElementItem,
  ToolbarButtonItem,
} from "./types";
import type { IconButtonConfig } from "../icon-button/types";
import type { MenuComponent, MenuContent, MenuItem } from "../menu/types";

/** What takes focus inside an item that is not itself a control */
const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex], [contenteditable="true"]';

// One development hint per page when automatic overflow is blocked by a
// missing menu stylesheet; a production build folds this branch away.
let menuHinted = false;

const elementOf = (item: ToolbarElementItem): HTMLElement =>
  item instanceof HTMLElement ? item : item.element;

const isElementItem = (item: ToolbarItem): item is ToolbarElementItem =>
  item instanceof HTMLElement || (item as { element?: unknown }).element instanceof HTMLElement;

/**
 * Creates a toolbar: M3 Expressive's docked and floating toolbars.
 *
 * The element with the `toolbar` role holds the items and is one tab stop,
 * walked with the arrow keys, Home and End. A paired FAB sits beside it,
 * outside that tab stop.
 *
 * @param config - Toolbar configuration
 * @returns A toolbar component
 * @category Components
 * @see https://m3.material.io/components/toolbars/overview
 *
 * @example
 * ```ts
 * const toolbar = createToolbar({
 *   variant: 'floating',
 *   placement: 'bottom',
 *   items: [
 *     { icon: boldIcon, ariaLabel: 'Bold', toggle: true },
 *     { icon: italicIcon, ariaLabel: 'Italic', toggle: true },
 *   ],
 *   overflow: (opener) => createMenu({ opener, items: moreItems }),
 * });
 * ```
 */
const createToolbar = (config: ToolbarConfig = {}): ToolbarComponent => {
  const settings = createConfig(config);
  const { variant, orientation, placement } = settings;
  const block = `${PREFIX}-toolbar`;
  const vertical = orientation === "vertical";
  let color: ToolbarColor = settings.color;

  const component = pipe(
    createBase,
    withEvents(),
    withElement({
      tag: "div",
      componentName: "toolbar",
      className: [
        `${block}--${variant}`,
        `${block}--${color}`,
        vertical ? `${block}--vertical` : "",
        placement !== TOOLBAR_PLACEMENTS.NONE ? `${block}--${placement}` : "",
        variant === TOOLBAR_VARIANTS.DOCKED ? `${block}--${settings.arrangement}` : "",
        settings.elevated ? `${block}--elevated` : "",
        processClassNames(settings.className || ""),
      ].filter(Boolean),
    }),
    withLifecycle()
  )(settings);
  const resources = getCleanup(component);
  const root = component.element;

  const bar = document.createElement("div");
  bar.className = `${block}__bar`;
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", settings.ariaLabel || "Toolbar");
  if (vertical) bar.setAttribute("aria-orientation", "vertical");
  root.appendChild(bar);

  // The action strip scrolls locally inside the bar: one max-content grid
  // track per item, minmax(48px, max-content). The More button stays in the
  // bar outside the scroller, and the FAB outside the bar.
  const strip = document.createElement("div");
  strip.className = `${block}__strip`;
  bar.appendChild(strip);

  const created = new Map<HTMLElement, { destroy(): void }>();
  // Named toolbar-created buttons that can become menu rows, with their config.
  const data = new Map<HTMLElement, ToolbarItem>();
  const parked = `${block}__item--parked`;

  // The focus target of an item: a control, a web component's host (it
  // delegates focus to its control), or the first control inside it.
  const targetOf = (element: HTMLElement): HTMLElement | null =>
    element.matches(FOCUSABLE) || element.localName.includes("-")
      ? element
      : element.querySelector<HTMLElement>(FOCUSABLE);

  // The items in source order: a slot stands for what is assigned to it.
  const stripItems = (): HTMLElement[] =>
    Array.from(strip.children as HTMLCollectionOf<HTMLElement>).flatMap((child) =>
      child.localName === "slot"
        ? ((child as HTMLSlotElement).assignedElements({ flatten: true }) as HTMLElement[])
        : [child]
    );

  let overflowButton: HTMLElement | null = null;
  let connect: () => void = () => {};
  let remembered: HTMLElement | null = null;
  let moved: HTMLElement[] = [];
  let live: MenuComponent | null = null;
  let page: MenuContent[] = [];
  let projected: MenuContent[] | null = null;
  const prefix = "__mtrl-toolbar-";
  let loading: (() => void) | null = null;
  let menuAlive = true;
  let stateObserver: MutationObserver | null = null;

  const roving = createRoving({
    container: bar,
    vertical: () => vertical,
    targets: () =>
      [...stripItems(), ...(overflowButton ? [overflowButton] : [])]
        .filter((element) => !element.classList.contains(parked))
        .map(targetOf)
        .filter((target): target is HTMLElement => target !== null),
  });
  const onSlotChange = () => {
    roving.sync();
    connect();
  };
  bar.addEventListener("slotchange", onSlotChange);
  resources.add(() => {
    roving.destroy();
    bar.removeEventListener("slotchange", onSlotChange);
  });

  const build = (item: ToolbarItem): HTMLElement => {
    if (isElementItem(item)) return elementOf(item);
    const buttonItem = item as ToolbarButtonItem;
    const made =
      typeof buttonItem.text === "string" ? createButton(buttonItem) : createIconButton(item as IconButtonConfig);
    created.set(made.element, made);
    if (((item as IconButtonConfig).ariaLabel || buttonItem.text || "").trim().length > 0) {
      data.set(made.element, item);
    }
    return made.element;
  };

  const opener = (): HTMLElement => {
    if (!overflowButton) {
      const button = createIconButton({
        icon: settings.overflowIcon || OVERFLOW_ICON,
        ariaLabel: settings.overflowLabel || "More options",
        class: `${block}__overflow`,
      });
      overflowButton = button.element;
      // The button declares what it opens and whether it is open, as the split
      // button's trailing button does (split-button/features/buttons.ts).
      overflowButton.setAttribute("aria-haspopup", "menu");
      overflowButton.setAttribute("aria-expanded", "false");
      created.set(overflowButton, button);
      bar.append(overflowButton);
      if (!settings.overflow) overflowButton.addEventListener("click", start);
    }
    return overflowButton;
  };
  const menu = settings.overflow?.(opener()) as (MenuComponent & { destroy?: () => void }) | null | undefined;
  const opaque = !!settings.overflow && !menu?.setItems;
  if (typeof menu?.destroy === "function") resources.add(() => menu.destroy!());
  if (!opaque && menu?.setItems) live = menu;

  const rowId = (element: HTMLElement): string => prefix + [...data.keys()].indexOf(element);
  const rows = (): MenuContent[] => {
    const auto: MenuItem[] = moved.map((element) => {
      const item = data.get(element) as Partial<IconButtonConfig> & { text?: string };
      const pressed = element.getAttribute("aria-pressed") === "true";
      const toggle = item.toggle || element.hasAttribute("aria-pressed");
      const icon = (pressed && item.selectedIcon) || item.icon;
      const directional = pressed && item.selectedIcon
        ? item.selectedIconDirectional ?? item.iconDirectional
        : item.iconDirectional;
      return {
        id: rowId(element),
        text: item.ariaLabel || item.text || "",
        icon,
        iconDirectional: directional,
        disabled: element.matches(":disabled,[disabled],[aria-disabled=true]"),
        role: toggle ? "menuitemcheckbox" : "menuitem",
        checked: pressed,
        action: () => { moved.includes(element) && !element.matches(":disabled,[disabled],[aria-disabled=true]") && element.click(); },
      };
    });
    return page.length && auto.length
      ? [...page, { type: "divider" as const, id: `${prefix}divider` }, ...auto]
      : auto.length ? auto : page;
  };
  const sync = (): void => {
    if (!menu || !live) return;
    const current = live.getItems();
    if (current !== projected) page = current;
  };
  const activeId = (): string | null =>
    live?.element.querySelector<HTMLElement>("[data-id]:focus-within")?.getAttribute("data-id") ?? null;
  const lookup = (id: string): HTMLElement | null => live!.element.querySelector<HTMLElement>(`[data-id="${id}"]`);
  const watch = (): void => {
    stateObserver?.disconnect();
    stateObserver ??= new MutationObserver(update);
    for (const element of moved) {
      stateObserver.observe(element, { attributes: true, attributeFilter: ["disabled", "aria-disabled", "aria-pressed"] });
    }
  };
  const update = (): void => {
    if (!live) return;
    sync();
    const id = activeId();
    projected = rows();
    live.setItems(projected);
    if (id) lookup(id)?.focus();
    if (live.isOpen()) watch();
  };
  const reveal = (): void => {
    const row = remembered && lookup(rowId(remembered));
    if (row) (row.tabIndex = 0, row.focus());
  };
  const bind = (target: MenuComponent): void => {
    live = target;
    target.on("positioned", () => reveal());
    target.on("open", () => update());
    target.on("close", () => {
      stateObserver?.disconnect();
      stateObserver = null;
    });
  };
  function start(event: Event): void {
    if (live || loading) return;
    const doc = root.ownerDocument;
    const types = ["pointerdown", "keydown"];
    const end = () => {
      for (const type of types) doc.removeEventListener(type, on, true);
      loading = null;
    };
    const on = (e: Event) => {
      if (e.type === "pointerdown" ? !overflowButton!.contains(e.target as Node) : (e as KeyboardEvent).key === "Escape") end();
    };
    loading = end;
    for (const type of types) doc.addEventListener(type, on, true);
    import("../menu/index").then((module) => {
      if (loading !== end) return;
      end();
      if (!menuAlive || !moved.length || !root.isConnected || root.classList.contains(`${block}--hidden`)) return;
      const target = module.default({ opener: overflowButton!, items: rows() });
      bind(target);
      resources.add(() => target.destroy());
      target.open(event, event instanceof MouseEvent && event.detail === 0 ? "keyboard" : "mouse");
    }).catch(() => {
      if (loading !== end) return;
      end();
      if (!menuAlive) return;
      settings.autoOverflow = false;
      connect();
    });
  }
  resources.add(() => {
    menuAlive = false;
    loading?.();
    stateObserver?.disconnect();
    stateObserver = null;
  });
  if (live) bind(live);

  const add = (item: ToolbarItem): HTMLElement => {
    const element = build(item);
    strip.appendChild(element);
    roving.sync();
    connect();
    return element;
  };
  (settings.items ?? []).forEach(add);

  if (settings.fab) {
    const fab = document.createElement("div");
    fab.className = `${block}__fab`;
    fab.appendChild(elementOf(settings.fab));
    root.classList.add(`${block}--with-fab`);
    // The FAB's side along the layout; the DOM order keeps the focus order visual.
    if (settings.fabPosition === "start") {
      root.classList.add(`${block}--fab-start`);
      root.insertBefore(fab, bar);
    } else {
      root.appendChild(fab);
    }
  }

  // Overflow runtime: measure the strip in one stretched read batch, park
  // trailing movable actions, and manage focus. The ResizeObserver watches a
  // zero-cross-size ruler in the unpainted frame (or the parent of an unplaced
  // floating frame) and the intrinsic items/FAB, never the pill or strip.
  let release: (element: HTMLElement) => void = () => {};
  const ownerView = root.ownerDocument.defaultView as (Window & { ResizeObserver?: typeof ResizeObserver }) | null;
  const Resize = ownerView?.ResizeObserver;
  if (!isServerDocument(root.ownerDocument) && Resize) {
    const gauge = document.createElement("i");
    gauge.className = `${block}__gauge`;
    gauge.setAttribute("aria-hidden", "true");
    root.append(gauge);
    const ownedInert = new WeakSet<HTMLElement>();
    const park = (element: HTMLElement, hide: boolean): void => {
      if (element.classList.contains(parked) === hide) return;
      element.classList.toggle(parked, hide);
      if (hide) {
        if (!element.hasAttribute("inert")) {
          element.setAttribute("inert", "");
          ownedInert.add(element);
        }
        const target = targetOf(element) ?? element;
        if (typeof target.tabIndex === "number") target.tabIndex = -1;
      } else if (ownedInert.has(element)) {
        element.removeAttribute("inert");
        ownedInert.delete(element);
      }
    };
    release = (element) => park(element, false);
    const size = (element: Element): number => {
      const box = element.getBoundingClientRect();
      return vertical ? box.height : box.width;
    };
    const fit = (): void => {
      if (root.classList.contains(`${block}--hidden`)) return;
      sync();
      const list = stripItems();
      bar.setAttribute("data-measure", "");
      const space = size(strip);
      const items = list.map((element) => ({ size: size(element), movable: data.has(element) }));
      bar.removeAttribute("data-measure");
      if (!space) return;
      const manual = opaque || page.length > 0;
      const slots = items.map((item) => Math.max(48, item.size));
      const sizes = slots.map((slot) => slot + 4);
      let total = sizes.reduce((a, b) => a + b, 0) + (manual ? 52 : 0);
      let keep = items.length;
      let more = manual;
      if (settings.autoOverflow && !opaque && (vertical ? gauge.offsetWidth : gauge.offsetHeight)) {
        for (let i = keep; total > space + 4 && i--; ) {
          if (!items[i]!.movable) continue;
          if (!more) total += 52;
          more = true;
          keep = i;
          total -= sizes[i]!;
        }
      } else if (/*#__PURE__*/ (() => { try { return process.env.NODE_ENV !== "production"; } catch { return false; } })() && process.env.NODE_ENV !== "production" && settings.autoOverflow && !opaque && !(vertical ? gauge.offsetWidth : gauge.offsetHeight) && total > space + 4 && !menuHinted) {
        menuHinted = true;
        console.warn("[mtrl] Toolbar: automatic overflow needs the Menu stylesheet (material/styles/menu)");
      }
      const nextMoved: HTMLElement[] = [];
      for (let i = keep; i < items.length; i++) if (items[i]!.movable) nextMoved.push(list[i]!);
      const slotCount = items.length - nextMoved.length + (more ? 1 : 0);
      const focus = (element: HTMLElement): boolean => element.matches(":focus-within");
      if (more) {
        park(opener(), false);
        const focused = nextMoved.find(focus);
        if (focused) {
          remembered = focused;
          overflowButton?.focus();
        }
      }
      const focusedId = activeId() ?? "";
      const focusedOriginal = focusedId.startsWith(prefix) ? [...data.keys()][Number(focusedId.slice(prefix.length))] ?? null : null;
      const returning = focusedOriginal && list.includes(focusedOriginal) && !nextMoved.includes(focusedOriginal)
        ? focusedOriginal
        : null;
      const old = moved;
      for (const element of old) park(element, false);
      for (const element of nextMoved) park(element, true);
      if (overflowButton && !more) {
        loading?.();
        if (focus(overflowButton)) {
          const enabled = (element: HTMLElement | null | undefined): element is HTMLElement =>
            !!element && list.includes(element) && !element.matches(":disabled,[disabled],[aria-disabled=true]");
          const pick = (enabled(remembered) && remembered) || old.find(enabled) || list.find(enabled) || bar;
          (targetOf(pick) ?? pick).focus();
        }
        remembered = null;
        park(overflowButton, true);
      }
      if (returning) {
        live?.close(undefined, false);
        (targetOf(returning) ?? returning).focus();
      }
      const scroll = total > space + 4;
      const axis = vertical ? "gridTemplateRows" : "gridTemplateColumns";
      const parkedSet = new Set(nextMoved);
      strip.style[axis] = scroll
        ? items
            .map((_, index) => (parkedSet.has(list[index]!) ? "" : `${slots[index]}px`))
            .filter(Boolean)
            .join(" ")
        : "";
      if (variant === TOOLBAR_VARIANTS.DOCKED) {
        const gap = slotCount > 1
          ? Math.min(
              settings.arrangement === "center" ? 32 : Infinity,
              Math.max(4, 4 + (space + 4 - total) / (slotCount - 1))
            )
          : 0;
        bar.style.gap = `${gap}px`;
      } else {
        bar.style.gap = more && slotCount === 1 ? "0px" : "";
      }
      moved = nextMoved;
      update();
      roving.sync();
    };
    const observer = new Resize(() => fit());
    connect = () => {
      observer.disconnect();
      observer.observe(gauge);
      for (const element of [...stripItems(), ...root.querySelectorAll(`.${block}__fab`)]) {
        observer.observe(element, { box: "border-box" });
      }
    };
    connect();
    resources.add(() => {
      observer.disconnect();
      release = () => {};
      for (const element of [...moved, ...(overflowButton ? [overflowButton] : [])]) park(element, false);
      moved = [];
    });
  }

  let visible = true;
  const setVisible = (next: boolean) => {
    if (next === visible) return;
    visible = next;
    root.classList.toggle(`${block}--hidden`, !visible);
    // Off screen, the toolbar and its FAB leave the focus order and the
    // accessibility tree (Compose makes the scrolled-off toolbar unfocusable).
    if (visible) root.removeAttribute("inert");
    else root.setAttribute("inert", "");
    if (visible) connect();
    else loading?.();
    component.emit(visible ? TOOLBAR_EVENTS.SHOW : TOOLBAR_EVENTS.HIDE);
  };

  // Collapsed is not hidden: the toolbar keeps its focus order, its items and
  // their names, and only gives up height and visible labels (the sheet).
  let collapsed = false;
  const setCollapsed = (next: boolean) => {
    if (next === collapsed) return;
    collapsed = next;
    root.classList.toggle(`${block}--collapsed`, collapsed);
    component.emit(collapsed ? TOOLBAR_EVENTS.COLLAPSE : TOOLBAR_EVENTS.EXPAND);
  };

  // One listener drives whichever scroll behaviour the config settled on;
  // "exit" and "collapse" are exclusive, both being the one scrollBehavior.
  if (settings.exit || settings.collapse) {
    const target = settings.scrollTarget ?? window;
    const position = () =>
      target === window ? window.scrollY : (target as HTMLElement).scrollTop;
    const threshold = settings.scrollThreshold;
    // Where the scroll last turned: the toolbar changes state once the
    // content has moved the threshold away from it. It is read on the first
    // frame, not at creation: an element upgrading while connected would force
    // a layout per toolbar. Until that frame, or a scroll event, it is the top.
    let anchor: number | null = null;
    const owner = root.ownerDocument;
    const view = owner.defaultView;
    const schedule = !isServerDocument(owner) && view
      && typeof view.requestAnimationFrame === "function"
      && typeof view.cancelAnimationFrame === "function"
      ? view
      : null;
    if (schedule) {
      const frame = schedule.requestAnimationFrame(() => {
        anchor ??= position();
      });
      resources.add(() => schedule.cancelAnimationFrame(frame));
    } else {
      anchor = position();
    }
    const onScroll = () => {
      const y = position();
      if (anchor === null) {
        anchor = y;
        if (y > 0) return;
      }
      const open = settings.exit ? visible : !collapsed;
      if (y <= 0) {
        if (settings.exit) setVisible(true);
        else setCollapsed(false);
        anchor = 0;
      } else if (open ? y - anchor >= threshold : anchor - y >= threshold) {
        if (settings.exit) setVisible(!visible);
        else setCollapsed(!collapsed);
        anchor = y;
      } else if (open ? y < anchor : y > anchor) {
        anchor = y;
      }
    };
    target.addEventListener("scroll", onScroll, { passive: true });
    resources.add(() => target.removeEventListener("scroll", onScroll));
  }

  resources.add(() => {
    created.forEach((item) => item.destroy());
    created.clear();
  });

  const toolbar: ToolbarComponent = {
    ...component,
    bar,
    get overflowButton() {
      return overflowButton;
    },

    addClass(...classes: string[]) {
      component.addClass(...classes);
      return this;
    },

    add,

    remove(item: ToolbarElementItem) {
      const element = elementOf(item);
      if (element.parentNode !== strip || element === overflowButton) return this;
      release(element);
      moved = moved.filter((el) => el !== element);
      data.delete(element);
      const made = created.get(element);
      if (made) {
        created.delete(element);
        made.destroy();
      }
      element.remove();
      roving.sync();
      connect();
      return this;
    },

    getItems() {
      return stripItems();
    },

    show() {
      setVisible(true);
      return this;
    },

    hide() {
      setVisible(false);
      return this;
    },

    isVisible() {
      return visible;
    },

    setColor(next: ToolbarColor | string) {
      const resolved = resolveColor(next);
      root.classList.replace(`${block}--${color}`, `${block}--${resolved}`);
      color = resolved;
      return this;
    },

    getColor() {
      return color;
    },

    on(event, handler) {
      component.on(event, handler);
      return this;
    },

    off(event, handler) {
      component.off(event, handler);
      return this;
    },

    destroy() {
      component.lifecycle.destroy();
    },
  };

  return toolbar;
};

export default createToolbar;
export { createToolbar };
