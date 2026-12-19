import { getComponentClass, PREFIX } from "../../core/config";
import { isDataItem, renderAnatomy } from "./features/anatomy";
import type { ListItem } from "./types";

/**
 * Paint a List item's text, slots and state classes directly on a reusable row.
 * Pass a divider or subheader to render a structural row. With no target this
 * creates a div. Reusing a target replaces its children, including any controls.
 *
 * The caller owns the row's role, ID, position, focus and selection behaviour.
 * This only renders the supplied state and installs no event handlers.
 * Dispose any previous control bindings before replacing their row.
 */
export function renderListRow(item: ListItem, target?: HTMLElement): HTMLElement {
  const itemClass = `${PREFIX}-list__item`;
  const dividerClass = `${PREFIX}-list__divider`;
  if (target) {
    target.replaceChildren();
    target.classList.remove(
      itemClass, `${itemClass}--one-line`, `${itemClass}--two-line`, `${itemClass}--three-line`,
      `${itemClass}--disabled`, `${itemClass}--selected`,
      dividerClass, `${dividerClass}--inset`, `${PREFIX}-list__subheader`,
    );
    target.removeAttribute("data-lines");
    target.removeAttribute("aria-disabled");
  }
  const row = renderAnatomy(item, getComponentClass, target);
  if (isDataItem(item)) {
    row.classList.add(itemClass);
    if (item.selected) row.classList.add(`${itemClass}--selected`);
    if (item.disabled) {
      row.classList.add(`${itemClass}--disabled`);
      row.setAttribute("aria-disabled", "true");
    }
  }
  return row;
}
