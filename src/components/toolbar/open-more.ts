// Private lazy leaf for an owned automatic overflow menu: loaded beside its
// stylesheet on the first More click. Construction, disposal and the
// keyboard-or-pointer open live here so the initial toolbar bundle stays lean.
import createMenu from "../menu/index";
import type { MenuComponent, MenuContent } from "../menu/types";
import type { CleanupScope } from "../../core/compose/cleanup";

export default (
  layer: "top" | undefined,
  opener: HTMLElement,
  items: MenuContent[],
  event: Event,
  bind: (menu: MenuComponent) => void,
  resources: CleanupScope,
): void => {
  const target = createMenu({ layer, opener, items });
  bind(target);
  resources.add(() => target.destroy());
  target.open(event, event instanceof MouseEvent && event.detail === 0 ? "keyboard" : "mouse");
};
