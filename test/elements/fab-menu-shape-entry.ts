// Built for Node with --allow-natives-syntax. The unit runner is not V8, so
// the hidden-class read has to happen in this process, after the DOM exists.
import { defineFabMenu, type FabMenuElement } from "../../src/elements/fab-menu";
import { registerStyles } from "../../src/elements/styles";

export interface FabMenuShapeCount {
  fast: number;
  dictionary: number;
  count: number;
  controls: [boolean, boolean];
  opened: boolean;
}

/** 200 upgraded elements. `dictionary` is how many top-level components are not fast. */
export const countShapes = (): FabMenuShapeCount => {
  const hasFast = new Function("object", "return %HasFastProperties(object)") as (object: object) => boolean;
  const literal = { a: 1, b: 2, c: 3 };
  const dictionary = { a: 1, b: 2, c: 3, d: 4 };
  delete dictionary.b;
  registerStyles({ ripple: "", button: "", fab: "", menu: "", "fab-menu": "" });
  defineFabMenu();
  const count = 200;
  let fast = 0;
  const host = document.createElement("m-fab-menu") as FabMenuElement;
  host.setAttribute("aria-label", "Actions");
  const item = document.createElement("m-fab-menu-item");
  item.textContent = "Reply";
  host.append(item);
  document.body.append(host);
  const component = host.component;
  if (!component) throw new Error("unbuilt fab menu");
  if (hasFast(component)) fast += 1;
  component.show();
  let opened = component.isOpen() === true;
  component.hide();
  opened = opened && component.isOpen() === false;
  host.remove();

  for (let i = 1; i < count; i++) {
    const next = document.createElement("m-fab-menu") as FabMenuElement;
    next.setAttribute("aria-label", "Actions");
    const declared = document.createElement("m-fab-menu-item");
    declared.textContent = "Reply";
    next.append(declared);
    document.body.append(next);
    const menu = next.component;
    if (!menu) throw new Error("unbuilt fab menu");
    if (hasFast(menu)) fast += 1;
    next.remove();
  }

  return {
    fast,
    dictionary: count - fast,
    count,
    controls: [hasFast(literal), hasFast(dictionary)],
    opened,
  };
};
