import { createComponentConfig } from "../../config/component";
import { PREFIX } from "../../config";
import { warnDev } from "../../utils/warn";
import { DEFAULT_BREAKPOINT_PROFILE, readBreakpointProfile, type BreakpointProfile } from "../breakpoints";
import { resolveLayout, type LayoutDefinition } from "./layouts";
import { planLayout } from "./geometry";
import { layoutRules } from "./layout-rules";
import { paneWidths } from "./pane-widths";
import type { ScaffoldConfig } from "./types";

export const readProfileFrom = (element: Element): BreakpointProfile => readBreakpointProfile(element, PREFIX).profile;

export function prepareScaffold<Name extends string>(config: ScaffoldConfig<Name>) {
  const options = createComponentConfig({} as ScaffoldConfig<Name>, config, "scaffold");
  // Read after the merge: an explicit undefined replaces a default there. A
  // layout that does not exist is taken as the default one.
  const def = resolveLayout(options.layout) as LayoutDefinition<Name>;
  const hasLegacyWidths = options.twoPaneMinWidth !== undefined || options.fixedPaneWidth !== undefined;
  const widths = hasLegacyWidths ? paneWidths(options.twoPaneMinWidth, options.fixedPaneWidth) : undefined;
  const initialProfileTarget = options.container?.isConnected ? options.container : document.documentElement;
  const breakpoints = initialProfileTarget ? readProfileFrom(initialProfileTarget) : DEFAULT_BREAKPOINT_PROFILE;
  const geometry = planLayout(def, widths, breakpoints);
  if (!geometry.preset && hasLegacyWidths) warnDev("Scaffold", "custom pane widths and thresholds come from defineLayout()");
  const rules = geometry.preset ? undefined : layoutRules(geometry);
  return { options, def, widths, breakpoints, geometry, rules };
}

export const own = <Name extends string, Value>(values: Partial<Record<Name | "extra", Value>> | undefined, pane: Name | "extra"): Value | undefined =>
  values && Object.hasOwn(values, pane) ? values[pane] : undefined;
