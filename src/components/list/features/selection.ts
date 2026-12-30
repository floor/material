import { LIST_EVENTS } from "../constants";
import { getCleanup } from "../../../core/compose/cleanup";
import { canUseRow, controlIn } from "./anatomy";
import type { ListConfig, ListFeatureHost, ListItem, ListSelection, ListRow } from "../types";

export const withSelection = (config: ListConfig<ListItem>) =>
  <C extends ListFeatureHost>(component: C): C & ListSelection => {
  const resources = getCleanup(component);
  const actionOnly = config.selection === "action";
  const selected = new Set<string>();
  const rows = () => component.list?.getRows() ?? [];
  const rowFor = (id: string | number) => rows().find(row => row.id === String(id));
  const className = component.getClass("list__item--selected");
  // Only multiple selection joins a checkable element to the row. Native
  // controls also join single selection. With tracking off the app owns both.
  const controlFor = (row: ListRow): HTMLElement | undefined => {
    if (!config.trackSelection) return undefined;
    const slot = row.element.querySelector<HTMLElement>(`.${component.getClass("list__trailing")}[data-list-control]`);
    return slot ? controlIn(slot, !!config.multiSelect) : undefined;
  };
  /** A control's on state: a native checked box, or an ARIA switch. */
  const isChecked = (control: HTMLElement): boolean =>
    control.matches(":checked") || control.getAttribute("aria-checked") === "true";
  const setRovingTab = (target?: ListRow) => {
    const enabled = rows().filter(row => row.action && canUseRow(row, actionOnly));
    const active = target && canUseRow(target, actionOnly) ? target : enabled[0];
    for (const row of rows()) if (row.action) row.action.tabIndex = row === active ? 0 : -1;
  };
  const apply = () => {
    if (actionOnly) {
      selected.clear();
      for (const row of rows()) row.element.classList.remove(className);
      if (!rows().some(row => row.action && canUseRow(row, actionOnly) && row.action.tabIndex === 0)) setRovingTab();
      return;
    }
    for (const id of selected) if (!rowFor(id)) selected.delete(id);
    for (const row of rows()) {
      const checked = selected.has(row.id);
      row.element.classList.toggle(className, checked);
      row.action?.setAttribute("aria-pressed", String(checked));
      // Clearing a selection reaches the row's control: it is the row's state.
      // The control's own change path runs, so its wrapper classes follow.
      const control = controlFor(row);
      if (control && isChecked(control) !== checked) {
        if ("checked" in control) {
          (control as HTMLInputElement).checked = checked;
          control.dispatchEvent(new Event("change", { bubbles: true }));
        } else control.setAttribute("aria-checked", String(checked));
      }
    }
  };
  const update = (id: string | number, value: boolean) => {
    if (!config.trackSelection || resources.destroyed || !rowFor(id)) return;
    if (value) selected.add(String(id)); else selected.delete(String(id));
    apply();
  };
  const ownedRow = (event: Event): ListRow | undefined => {
    if (!(event.target instanceof Element)) return;
    const nearest = event.target.closest(`.${component.getClass("list__item")}`);
    return rows().find(row => row.element === nearest);
  };
  /** M3: the selected state applies to the entire list item, so every row follows its control (a radio group unchecks its siblings). */
  const follow = () => {
    for (const row of rows()) {
      const control = controlFor(row);
      if (!control) continue;
      const checked = isChecked(control);
      if (checked === selected.has(row.id)) continue;
      if (checked && !config.multiSelect) selected.clear();
      if (checked) selected.add(row.id); else selected.delete(row.id);
    }
    apply();
  };
  if (config.trackSelection) {
    for (const id of config.initialSelection ?? []) if (rowFor(id)) selected.add(String(id));
    for (const row of rows()) if (row.item.selected) selected.add(row.id);
    // A trailing control created checked already says its row is selected.
    follow();
  }
  const activate = (event: MouseEvent) => {
    if ((!config.trackSelection && !actionOnly) || resources.destroyed || event.defaultPrevented) return;
    const row = ownedRow(event);
    if (!row || !canUseRow(row, actionOnly) || !(event.target instanceof Element)) return;
    const control = event.target.closest('button, input, select, textarea, a, [contenteditable="true"], [data-list-control]');
    if (control && control !== row.action) { if (config.trackSelection) follow(); return; }
    const payload = {
      // `value`: the row's id, as the <m-list> element's `activate` carries it.
      // `element` is the row itself; `action` is its primary button.
      item: row.item, value: row.id, element: row.element, action: row.action, originalEvent: event,
      component: component.eventTarget?.current ?? component,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
    };
    component.emit?.(LIST_EVENTS.SELECT, payload);
    if (actionOnly || payload.defaultPrevented || resources.destroyed) return;
    const trailing = controlFor(row);
    if (trailing) {
      // The control is the row's action: a click on the row's text reaches it.
      trailing.click();
      follow();
      return;
    }
    const wasSelected = selected.has(row.id);
    if (!config.multiSelect) selected.clear();
    if (wasSelected) selected.delete(row.id); else selected.add(row.id);
    apply();
  };
  const blockDisabled = (event: Event) => {
    if (event instanceof KeyboardEvent && event.key === "Tab") return;
    const row = ownedRow(event);
    if (row && !canUseRow(row, actionOnly)) { event.preventDefault(); event.stopPropagation(); }
  };
  const navigate = (event: KeyboardEvent) => {
    const keys = actionOnly ? ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"] : ["ArrowUp", "ArrowDown", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const row = ownedRow(event);
    if (!row?.action || event.target !== row.action) return;
    const enabled = rows().filter(value => value.action && canUseRow(value, actionOnly));
    if (!enabled.length) return;
    const current = enabled.indexOf(row);
    const next = event.key === "Home"
      ? 0
      : event.key === "End"
        ? enabled.length - 1
        : actionOnly
          ? (current + (event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1) + enabled.length) % enabled.length
          : Math.max(0, Math.min(enabled.length - 1, current + (event.key === "ArrowUp" ? -1 : 1)));
    const target = enabled[next];
    if (actionOnly && target) setRovingTab(target);
    event.preventDefault(); event.stopPropagation(); target?.action?.focus();
  };
  const onFocusIn = (event: FocusEvent) => {
    if (!actionOnly) return;
    const row = ownedRow(event);
    if (row?.action && event.target === row.action && canUseRow(row, actionOnly)) setRovingTab(row);
  };
  component.element.addEventListener("click", blockDisabled, true);
  component.element.addEventListener("click", activate);
  component.element.addEventListener("keydown", blockDisabled, true);
  component.element.addEventListener("keydown", navigate);
  if (actionOnly) component.element.addEventListener("focusin", onFocusIn);
  if (component.list) resources.add(component.list.onRender(() => {
    // A row whose control upgraded after it was built starts from the
    // control's state, as it would have at construction.
    if (config.trackSelection) follow(); else apply();
  }));
  resources.add(() => {
    component.element.removeEventListener("click", blockDisabled, true);
    component.element.removeEventListener("click", activate);
    component.element.removeEventListener("keydown", blockDisabled, true);
    component.element.removeEventListener("keydown", navigate);
    if (actionOnly) component.element.removeEventListener("focusin", onFocusIn);
    selected.clear();
  });
  apply();
  return {
    ...component,
    getSelectedItems: () => rows().filter(row => selected.has(row.id)).map(row => row.item),
    getSelectedItemIds: () => Array.from(selected),
    isItemSelected: id => selected.has(String(id)),
    selectItem(id) { update(id, true); return this; },
    deselectItem(id) { update(id, false); return this; },
    clearSelection() { selected.clear(); apply(); return this; },
    setSelection(ids) {
      selected.clear();
      if (config.trackSelection && !resources.destroyed) for (const id of ids) if (rowFor(id)) selected.add(String(id));
      apply(); return this;
    },
  };
};
export default withSelection;
