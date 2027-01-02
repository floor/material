import { marginsOf } from "../controller";
import type { ScaffoldRegion } from "../types";
import type { BarsFrame, RegionsFrame } from "./frame";

/** The regions in the order they are on screen, with the panes' area among them. */
const ORDER = ["leading", "top", "top-rail", "area", "trailing", "bottom-rail", "bottom"] as const;

export function withRegions<Name extends string>(frame: BarsFrame<Name>): RegionsFrame<Name> {
  const { options, root, make, area } = frame;
  // Regions exist in the tree only while they hold something.
  const regions = new Map<ScaffoldRegion, HTMLElement>();
  const place = (region: ScaffoldRegion, element: HTMLElement | null): void => {
    regions.get(region)?.remove();
    regions.delete(region);
    if (!element) {
      result.regionObserver?.(region, null);
      return;
    }
    const box = make(`__${region}`);
    box.append(element);
    frame.syncPaneBars();
    regions.set(region, box);
    // Before the first part that comes after it on screen and is in the tree.
    const after = ORDER.slice(ORDER.indexOf(region) + 1)
      .map((name) => (name === "area" ? area : regions.get(name as ScaffoldRegion)))
      .find((node) => node?.parentNode === root);
    root.insertBefore(box, after ?? null);
    result.regionObserver?.(region, box);
  };
  const result: RegionsFrame<Name> = Object.assign(frame, { regions, place, regionObserver: null });
  for (const [region, element] of [
    ["leading", options.leading],
    ["top", options.top],
    ["top-rail", options.topRail],
    ["trailing", options.trailing],
    ["bottom-rail", options.bottomRail],
    ["bottom", options.bottom],
  ] as const) {
    if (element) place(region, element);
  }
  const marginMode = marginsOf(options.margins);
  if (marginMode !== "standard") root.setAttribute("data-margins", marginMode);
  if (options.safeAreas) root.setAttribute("data-safe-areas", "");
  if (options.reflow) root.setAttribute("data-reflow", "");

  return result;
}
