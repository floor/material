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
import { createToolbarOverflow, type ToolbarOverflow, type ToolbarPageOpener } from "./overflow";
import type {
  ToolbarConfig,
  ToolbarComponent,
  ToolbarItem,
  ToolbarElementItem,
  ToolbarButtonItem,
} from "./types";
import type { IconButtonConfig } from "../icon-button/types";

/** What takes focus inside an item that is not itself a control */
const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex], [contenteditable="true"]';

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

  // The action strip inside the bar: the items, which scroll locally when
  // they cannot fit; the More button stays in the bar outside the scroller.
  const strip = document.createElement("div");
  strip.className = `${block}__strip`;
  bar.appendChild(strip);

  // Items the toolbar created, destroyed with it or when removed; canOverflow
  // marks a named button that can become a menu row.
  interface CreatedItem {
    destroy(): void;
    canOverflow: boolean;
  }
  const created = new Map<HTMLElement, CreatedItem>();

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
  let overflowController: ToolbarOverflow | null = null;

  const roving = createRoving({
    container: bar,
    vertical: () => vertical,
    targets: () =>
      [...stripItems(), ...(overflowButton ? [overflowButton] : [])]
        .filter((element) => !element.classList.contains(`${block}__item--parked`))
        .map(targetOf)
        .filter((target): target is HTMLElement => target !== null),
  });
  const onSlotChange = () => {
    roving.sync();
    overflowController?.schedule();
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
    const canOverflow =
      typeof buttonItem.text === "string"
        ? buttonItem.text.trim().length > 0
        : typeof (item as IconButtonConfig).ariaLabel === "string" &&
          ((item as IconButtonConfig).ariaLabel as string).trim().length > 0;
    created.set(made.element, { destroy: made.destroy, canOverflow });
    return made.element;
  };

  const isComposableMenu = (value: unknown): value is { getItems(): unknown; setItems(items: unknown[]): unknown } =>
    !!value &&
    typeof value === "object" &&
    typeof (value as { getItems?: unknown }).getItems === "function" &&
    typeof (value as { setItems?: unknown }).setItems === "function";

  let pageOverflowButton: HTMLElement | null = null;
  let autoOverflowButton: HTMLElement | null = null;
  let pageOpener: ToolbarPageOpener = { kind: "auto", button: null };

  if (settings.overflow) {
    const button = createIconButton({
      icon: settings.overflowIcon || OVERFLOW_ICON,
      ariaLabel: settings.overflowLabel || "More options",
      class: `${block}__overflow`,
    });
    // The button declares what it opens and whether it is open, as the split
    // button's trailing button does (split-button/features/buttons.ts). A
    // slotted menu's opener wiring is what would otherwise write the second,
    // and the server serializes this shadow before that menu is mounted.
    button.element.setAttribute("aria-haspopup", "menu");
    button.element.setAttribute("aria-expanded", "false");
    created.set(button.element, { destroy: button.destroy, canOverflow: false });
    pageOverflowButton = button.element;
    overflowButton = pageOverflowButton;
    bar.appendChild(pageOverflowButton);
    const menu = settings.overflow(pageOverflowButton) as
      | { destroy?: () => void; getItems?: () => unknown; setItems?: (items: unknown[]) => unknown }
      | null
      | undefined;
    if (typeof menu?.destroy === "function") resources.add(() => menu.destroy!());
    if (isComposableMenu(menu)) {
      let rows: unknown = [];
      try {
        rows = menu.getItems();
      } catch {
        rows = [];
      }
      pageOpener =
        Array.isArray(rows) && rows.length > 0
          ? { kind: "shared", button: pageOverflowButton }
          : { kind: "auto", button: pageOverflowButton };
    } else {
      // A callback returning nothing (or an opaque object) owns its opener:
      // the toolbar preserves it, does not move actions into it, and scrolls
      // the action strip when the row is crowded.
      pageOpener = { kind: "owned", button: pageOverflowButton };
    }
  }

  const ensureAutoButton = (): HTMLElement => {
    if (pageOpener.kind === "auto" && pageOpener.button) return pageOpener.button;
    if (!autoOverflowButton) {
      const button = createIconButton({
        icon: settings.overflowIcon || OVERFLOW_ICON,
        ariaLabel: settings.overflowLabel || "More options",
        class: `${block}__overflow`,
      });
      button.element.setAttribute("aria-haspopup", "menu");
      button.element.setAttribute("aria-expanded", "false");
      created.set(button.element, { destroy: button.destroy, canOverflow: false });
      autoOverflowButton = button.element;
      overflowButton = autoOverflowButton;
      bar.appendChild(autoOverflowButton);
    }
    return autoOverflowButton;
  };
  const autoButton = (): HTMLElement | null =>
    pageOpener.kind === "auto" ? (pageOpener.button ?? autoOverflowButton) : null;

  const add = (item: ToolbarItem): HTMLElement => {
    const element = build(item);
    strip.appendChild(element);
    roving.sync();
    overflowController?.schedule();
    return element;
  };
  (settings.items ?? []).forEach(add);

  let fabElement: HTMLElement | null = null;
  if (settings.fab) {
    const fab = document.createElement("div");
    fab.className = `${block}__fab`;
    fabElement = elementOf(settings.fab);
    fab.appendChild(fabElement);
    root.classList.add(`${block}--with-fab`);
    // The FAB's side along the layout; the DOM order keeps the focus order visual.
    if (settings.fabPosition === "start") {
      root.classList.add(`${block}--fab-start`);
      root.insertBefore(fab, bar);
    } else {
      root.appendChild(fab);
    }
  }

  overflowController = createToolbarOverflow({
    root,
    bar,
    strip,
    block,
    variant,
    arrangement: settings.arrangement,
    vertical,
    placement: settings.placement,
    autoOverflow: settings.autoOverflow,
    items: stripItems,
    fab: () => fabElement,
    targetOf,
    isMovable: (element) => created.get(element)?.canOverflow ?? false,
    pageOpener: () => pageOpener,
    autoButton,
    ensureAutoButton,
    rovingSync: () => roving.sync(),
  });
  overflowController.schedule();

  let visible = true;
  const setVisible = (next: boolean) => {
    if (next === visible) return;
    visible = next;
    root.classList.toggle(`${block}--hidden`, !visible);
    // Off screen, the toolbar and its FAB leave the focus order and the
    // accessibility tree (Compose makes the scrolled-off toolbar unfocusable).
    if (visible) root.removeAttribute("inert");
    else root.setAttribute("inert", "");
    if (visible) overflowController?.schedule();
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

  resources.add(() => overflowController?.destroy());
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
      const made = created.get(element);
      if (made) {
        created.delete(element);
        made.destroy();
      }
      element.remove();
      roving.sync();
      overflowController?.schedule();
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
