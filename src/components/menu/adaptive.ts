import { activeElementOf } from "../../core/dom/focus";
import { observeSize, type SizeObserver } from "../../core/layout/observe-size";
import createBottomSheet from "../bottom-sheet";
import createList from "../list";
import createRadios from "../radios";
import createMenu from "./menu";
import type { MenuInternalConfig } from "./on-demand";
import type { MenuEvent, MenuItem } from "./types";

export interface AdaptiveSelectionConfig {
  opener: HTMLElement;
  ariaLabel: string;
  items: readonly Pick<MenuItem, "id" | "text" | "disabled">[];
  value?: string;
  onSelect: (id: string) => void;
}

export interface AdaptiveSelection {
  open(): void;
  close(): void;
  getValue(): string | undefined;
  /** Updates the value silently. Unknown IDs are ignored. */
  setValue(id: string): void;
  destroy(): void;
}

type SurfaceKind = "menu" | "dialog";
interface Surface {
  kind: SurfaceKind;
  element: HTMLElement;
  open(id: string | undefined): void;
  activeId(): string | undefined;
  setValue(id: string): void;
  destroy(): void;
}

let selectionCount = 0;

/**
 * One single-choice trigger with a compact radio sheet and a wider menu.
 * Returns an inert handle without touching the opener on the server.
 * @see https://m3.material.io/components/menus/guidelines
 * @see https://m3.material.io/components/bottom-sheets/guidelines
 */
export function createAdaptiveSelection(config: AdaptiveSelectionConfig): AdaptiveSelection {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { open() {}, close() {}, getValue: () => undefined, setValue() {}, destroy() {} };
  }
  const { opener, ariaLabel, onSelect } = config;
  const items = config.items.map(({ id, text, disabled }) => ({ id, text, disabled }));
  const byId = new Map(items.map(item => [item.id, item]));
  const firstEnabled = items.find(item => !item.disabled)?.id;
  const id = `adaptive-selection-${++selectionCount}`;
  const triggerAttributes = ["aria-haspopup", "aria-expanded", "aria-controls"] as const;
  const original = triggerAttributes.map(name => opener.getAttribute(name));
  let value = config.value !== undefined && byId.has(config.value) ? config.value : undefined;
  let observer: SizeObserver | undefined;
  let surface: Surface | undefined;
  let requested = false;
  let destroyed = false;

  const kind = (): SurfaceKind => observer?.get() === "compact" ? "dialog" : "menu";
  const syncTrigger = (): void => {
    opener.setAttribute("aria-haspopup", kind());
    opener.setAttribute("aria-expanded", String(Boolean(surface)));
    if (surface) opener.setAttribute("aria-controls", id);
    else opener.removeAttribute("aria-controls");
  };

  const retire = (): void => {
    const previous = surface;
    surface = undefined;
    previous?.destroy();
  };

  const finish = (restoreFocus: boolean): void => {
    requested = false;
    retire();
    syncTrigger();
    if (restoreFocus && opener.isConnected) opener.focus({ preventScroll: true });
  };

  const choose = (origin: Surface, selected: string): void => {
    const item = byId.get(selected);
    if (surface !== origin || !item || item.disabled) return;
    value = selected;
    finish(true);
    onSelect(selected);
  };

  const menuSurface = (): Surface => {
    const settings: MenuInternalConfig = {
      opener, items, ariaLabel, manualOpen: true, closeOnSelect: false,
      layer: "top", selectedIndicator: "check", radioItems: true,
    };
    const menu = createMenu(settings);
    const menuItems = () => [...menu.element.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
    const mounted: Surface = {
      kind: "menu",
      element: menu.element,
      open(focusId) {
        menu.setSelected(value ?? null);
        const focusItem = (): void => {
          menu.off("positioned", focusItem);
          if (surface !== mounted) return;
          const item = menuItems().find(option => option.dataset.id === focusId);
          item?.focus({ preventScroll: true });
        };
        menu.on("positioned", focusItem);
        menu.open();
      },
      activeId: () => (activeElementOf(menu.element) as HTMLElement | null)?.dataset.id,
      setValue: next => { menu.setSelected(next); },
      destroy: () => { menu.destroy(); },
    };
    menu.on("select", event => choose(mounted, event.itemId));
    menu.on("close", event => {
      if (surface === mounted) finish((event as MenuEvent & { restoreFocus?: boolean }).restoreFocus === true);
    });
    return mounted;
  };

  const sheetSurface = (): Surface => {
    const radios = createRadios({
      name: id,
      options: items.map(item => ({ value: item.id, label: item.text, disabled: item.disabled })),
      value,
    });
    radios.element.setAttribute("aria-label", ariaLabel);
    const list = createList({
      padding: false,
      items,
      trackSelection: false,
      renderItem: (_item, index) => {
        const row = opener.ownerDocument.createElement("div");
        row.append(radios.radios[index]!.element);
        return row;
      },
    });
    radios.element.append(list.element);
    const sheet = createBottomSheet({
      variant: "modal", layer: "top", ariaLabel, content: radios.element,
      container: opener.ownerDocument.body,
    });
    const mounted: Surface = {
      kind: "dialog",
      element: sheet.element,
      open(focusId) {
        sheet.open();
        radios.radios.find(radio => radio.config.value === focusId)?.input.focus({ preventScroll: true });
      },
      activeId: () => radios.radios.find(radio => radio.input === activeElementOf(sheet.element))?.config.value,
      setValue: next => { radios.setValue(next); },
      destroy() {
        for (const { input } of radios.radios) input.removeEventListener("click", onCheckedClick);
        sheet.destroy();
        radios.destroy();
        list.destroy();
      },
    };
    radios.on("change", event => {
      if (event.option) choose(mounted, event.option.value);
    });
    // Clicking an already checked radio is a choice too, but emits no change.
    const onCheckedClick = (event: MouseEvent): void => {
      const item = radios.radios.find(radio => radio.input === event.currentTarget);
      if (item && item.config.value === value) choose(mounted, item.config.value);
    };
    for (const { input } of radios.radios) input.addEventListener("click", onCheckedClick);
    sheet.on("close", () => {
      if (surface === mounted) finish(true);
    });
    return mounted;
  };

  const present = (): void => {
    if (!requested || !observer?.get() || !opener.isConnected) return;
    if (surface?.kind === kind()) return;
    const active = surface?.activeId() ?? value;
    const focusId = active !== undefined && !byId.get(active)?.disabled ? active : firstEnabled;
    retire();
    const next = kind() === "dialog" ? sheetSurface() : menuSurface();
    surface = next;
    next.element.id = id;
    syncTrigger();
    next.open(focusId);
  };

  const observe = (): void => {
    const view = opener.ownerDocument.defaultView;
    if (observer || destroyed || !opener.isConnected || !view) return;
    observer = observeSize(view);
    observer.on("change", () => {
      present();
      syncTrigger();
    });
  };

  const open = (): void => {
    if (destroyed || opener.closest(":disabled,[aria-disabled=true],[hidden],[inert]")) return;
    requested = true;
    observe();
    present();
  };
  const click = (): void => {
    if (requested) finish(true);
    else open();
  };
  syncTrigger();
  observe();
  opener.addEventListener("click", click);

  return {
    open,
    close() {
      if (requested) finish(Boolean(surface));
    },
    getValue: () => value,
    setValue(next) {
      if (destroyed || !byId.has(next)) return;
      value = next;
      surface?.setValue(next);
    },
    destroy() {
      if (destroyed) return;
      const restore = surface?.element.contains(activeElementOf(surface.element));
      destroyed = true;
      observer?.destroy();
      opener.removeEventListener("click", click);
      retire();
      triggerAttributes.forEach((name, index) => {
        const previous = original[index];
        if (previous == null) opener.removeAttribute(name);
        else opener.setAttribute(name, previous);
      });
      if (restore && opener.isConnected) opener.focus({ preventScroll: true });
    },
  };
}
