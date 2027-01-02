import { createEmitter } from "../../../state/emitter";
import { own } from "../config";
import { labelPane, paneLabel, paneOrder } from "../controller";
import { defaultHandleLabel } from "../drag-handle";
import { ORDINAL_ATTRIBUTE, PANE_NAME_ATTRIBUTE } from "../layout-rules";
import { extraWidthOption, paneWidth } from "../pane-widths";
import type { PanesFrame, PreparedLayout, ScaffoldBase } from "./frame";

export const withPanes = <Name extends string>(layout: PreparedLayout<Name>) =>
  (component: ScaffoldBase): PanesFrame<Name> => {
  const { options, geometry } = layout;
  const root: HTMLElement = component.element;
  const getClass: (name: string) => string = component.getClass;
  const cls = (part: string): string => getClass(`scaffold${part}`);
  const emitter = createEmitter();

  // The panes' area: the margins are its padding, and the query container for
  // the fit sits inside them (`__panes`), with the grid and the element the
  // queries style (`__state`) inside that.
  const make = (part: string): HTMLElement => {
    const node = document.createElement("div");
    node.className = cls(part);
    return node;
  };
  const area = make("__area");
  const panes = make("__panes");
  const grid = make("__grid");
  const state = make("__state");
  grid.append(state);
  panes.append(grid);
  area.append(panes);

  // The supporting pane at the leading side comes first in the tree, so the
  // order in the document is the order on screen.
  const cells = new Map<Name | "extra", HTMLElement>();
  const ordered = paneOrder(geometry, options.supportingPosition === "leading" ? "leading" : "trailing");
  const extra = !!geometry.preset && ordered.length === 2 && !!options.panes?.extra;
  const names: (Name | "extra")[] = extra ? [...ordered, "extra"] : ordered;
  const identifyPane = (node: HTMLElement, part: "pane" | "pane-bar", name: Name | "extra"): void => {
    if (geometry.preset) node.classList.add(cls(`__${part}--${name}`));
    else {
      node.setAttribute(ORDINAL_ATTRIBUTE, String(geometry.ordinals.get(name)));
      node.setAttribute(PANE_NAME_ATTRIBUTE, name);
    }
  };
  let handleNode: HTMLElement | null = null;
  for (const [i, name] of names.entries()) {
    const cell = make(`__pane`);
    identifyPane(cell, "pane", name);
    cell.tabIndex = -1;
    labelPane(cell, paneLabel(geometry, name, (geometry.ordinals.has(name) ? undefined : options.extraLabel) ?? own(options.labels, name)));
    const content = own(options.panes, name);
    if (content) cell.append(content);
    cells.set(name, cell);
    grid.append(cell);
    if (i === 0 && geometry.resize && options.resizable) {
      const controlled = geometry.controlledPane!;
      const controlledLabel = paneLabel(geometry, controlled, own(options.labels, controlled));
      handleNode = make("__handle");
      handleNode.setAttribute("role", "separator");
      handleNode.tabIndex = 0;
      handleNode.setAttribute("aria-orientation", "vertical");
      handleNode.setAttribute("aria-label", options.handleLabel?.trim() || defaultHandleLabel(geometry, controlledLabel));
      const pill = document.createElement("span");
      pill.className = cls("__handle-pill");
      pill.setAttribute("aria-hidden", "true");
      handleNode.append(pill);
      grid.append(handleNode);
    }
  }
  if (extra) {
    if (options.extraOpen) root.setAttribute("data-extra-open", "");
    const width = paneWidth(options.extraWidth);
    if (width !== undefined) root.style.setProperty(extraWidthOption(), `${width}px`);
  }

  return Object.assign(layout, {
    root, getClass, lifecycle: component.lifecycle, emitter, destroyed: false,
    cls, make, area, panes, grid, state, cells, handleNode, identifyPane,
  });
};
