import { identifyPane } from "./panes";
import { createPaneBannerRoles, PANE_BAR_EDGES } from "../pane-bars";
import type { ScaffoldPaneBarEdge } from "../types";
import type { BarsFrame, PanesFrame } from "./frame";

export function withPaneBars<Name extends string>(frame: PanesFrame<Name>): BarsFrame<Name> {
  const { options, geometry, make, area } = frame;
  const { cells, grid, root } = frame.parts;
  const declared = new Set<string>(options.paneBars);
  const paneBarBoxes = new Map<string, HTMLElement>();
  const paneBanners = createPaneBannerRoles();
  let paneBarObserver: MutationObserver | undefined;
  const observePaneBars = (): void => {
    paneBarObserver?.disconnect();
    if (!paneBarBoxes.size || typeof MutationObserver !== "function") return;
    paneBarObserver ??= new MutationObserver(syncPaneBars);
    for (const box of paneBarBoxes.values()) paneBarObserver.observe(box, { childList: true, subtree: true });
  };
  function syncPaneBars(): void {
    // A role change can move the last bar out during a nested sync. The outer
    // sync must still release its banner role after that change returns.
    const active = new Set<Element>();
    let removed = false;
    for (const [name, box] of paneBarBoxes) {
      for (const child of box.children) active.add(child);
      if (!box.firstChild && !declared.has(name)) {
        box.remove();
        paneBarBoxes.delete(name);
        removed = true;
      }
    }
    paneBanners.sync(active);
    if (removed) observePaneBars();
  }

  const placePaneBar = (pane: Name | "extra", edge: ScaffoldPaneBarEdge, element: HTMLElement | null): void => {
    const cell = cells.get(pane);
    if (!cell) return;
    const name = `${pane}-${edge}`;
    let box = paneBarBoxes.get(name);
    if (!box && (element || declared.has(name))) {
      box = make("__pane-bar");
      box.classList.add(frame.getClass(`scaffold__pane-bar--${edge}`));
      identifyPane(frame.geometry, frame.getClass, box, "pane-bar", pane);
      paneBarBoxes.set(name, box);
      grid.insertBefore(box, edge === "top" ? cell : cell.nextSibling);
      observePaneBars();
    }
    if (!box) return;
    box.replaceChildren(...(element ? [element] : []));
    syncPaneBars();
  };
  if (declared.size) {
    for (const pane of cells.keys()) {
      if (!geometry.ordinals.has(pane)) continue;
      for (const edge of PANE_BAR_EDGES) {
        if (declared.has(`${pane}-${edge}`)) placePaneBar(pane, edge, null);
      }
    }
  }
  if (options.alignPaneBars) root.setAttribute("data-align-pane-bars", "");
  root.append(area);

  const destroyBars = () => {
    paneBarObserver?.disconnect();
    paneBanners.clear();
  };
  return Object.assign(frame, { placePaneBar, syncPaneBars, destroyBars });
}
