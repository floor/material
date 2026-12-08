import type { Probe } from "./matrix-types";
import { cssProperty, type BindingTarget } from "./probe-bindings";
import { catalogueEntry, resolveCatalogue, type Resolution } from "./reference-resolver";
import { parseTokenGrammar, tokenComponentFor, tokenPropertyFor } from "./token-generator";

type Bypass = {
  component: string;
  resolution: Resolution;
  path: "excluded" | "literal";
  reason: string;
};

const supportedState = new Set(["rest", "hover", "focus-visible", "pressed", "dragged", "disabled"]);

// Preserve explicit token axes and use the default light fixture within an equivalent paint family.
const canonicalPaintCases: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  button: {
    "md.comp.button.icon.color": "filled/s/icon rest",
  },
  "icon-button": {
    "md.comp.icon-button.focus.indicator.color": "filled/m/focus",
    "md.comp.icon-button.filled.container.color": "filled/m/rest",
    "md.comp.icon-button.filled.selected.container.color": "filled/m/toggle selected",
    "md.comp.icon-button.disabled.container.color": "filled/m/disabled",
    "md.comp.icon-button.tonal.container.color": "tonal/m/rest",
    "md.comp.icon-button.standard.icon.color": "standard/m/rest",
    "md.comp.icon-button.outlined.icon.color": "outlined/m/rest",
    "md.comp.icon-button.outlined.outline.color": "outlined/m/rest",
  },
  switch: {
    "md.comp.switch.track.shape": "unselected/rest",
  },
  tabs: {
    "md.comp.primary-navigation-tab.focus.indicator.color": "primary-stacked/light/ltr/unselected/focus/0",
    "md.comp.secondary-navigation-tab.focus.indicator.color": "secondary-stacked/light/ltr/unselected/focus/0",
  },
};

export function probePaintProperty(probe: Probe): string | undefined {
  if ("style" in probe && !probe.shadowColour) return cssProperty(probe.style);
  if ("read" in probe && probe.read === "elevation") return "box-shadow";
  if ("read" in probe && probe.read === "opacity" && !probe.opacityAncestor) {
    return cssProperty(probe.paint ?? "backgroundColor");
  }
}

/** Generic Button toggle paint belongs to the Button fixture. The Split Button
 * catalogue republishes these IDs alongside its own half-specific tokens. */
export function resolveProbeCatalogue(): Resolution[] {
  const genericTogglePaint = /^md\.comp\.button\.(?:elevated|filled|outlined|tonal)\.(?:selected|unselected)\..+\.color$/;
  return resolveCatalogue().filter(row => row.cataloguePage !== "split-button" || !genericTogglePaint.test(row.token));
}

/** Use pinned reference roles and the matrix grammar without consulting case tables. */
export function resolveProbeTargets(components: ReadonlySet<string>, runtimeState = false) {
  const targets: BindingTarget[] = [];
  const bypass: Bypass[] = [];
  for (const resolution of resolveProbeCatalogue()) {
    const { token, cataloguePage, state, reference, reasonCode } = resolution;
    if (!cataloguePage) continue;
    const component = tokenComponentFor(cataloguePage, token);
    if (!components.has(component)) continue;
    if (state !== "measured" && state !== "not-yet-measured") {
      bypass.push({ component, resolution, path: "excluded", reason: reasonCode ?? state });
      continue;
    }
    const literal = (reason: string) => bypass.push({ component, resolution, path: "literal", reason });
    if (!reference) {
      literal("No canonical system role");
      continue;
    }
    if (reference.startsWith("md.sys.measurement.")) {
      literal("Measurement has no probe helper");
      continue;
    }
    if (/^md\.sys\.elevation\.level[0-5]$/.test(reference)) {
      literal("Elevation level uses the stock shadow reading");
      continue;
    }
    const stateLayerOpacity = /^md\.sys\.state\.[a-z-]+\.state-layer-opacity$/.test(reference);
    if (stateLayerOpacity && !runtimeState) {
      literal("State-layer opacity uses the declared paint channel");
      continue;
    }
    const entry = catalogueEntry(token, cataloguePage);
    const grammar = entry && parseTokenGrammar({ ...entry, set: entry.set ?? null });
    if (!grammar) {
      literal("Unrecognised or ambiguous token grammar");
      continue;
    }
    const { state: interaction = "rest", partGroup: _, ...coordinates } = grammar.match;
    if (!supportedState.has(interaction)) {
      literal("No supported interaction state");
      continue;
    }
    const rule = tokenPropertyFor(component, grammar.tail, grammar.match);
    const probe = rule?.probe(rule.part, grammar.match);
    const property = probe && probePaintProperty(probe);
    if (!rule || !property) {
      literal("No single paint property in the token grammar");
      continue;
    }
    const context = Object.fromEntries(Object.entries(coordinates).filter(([, value]) => value !== undefined));
    if (component === "fab" && grammar.tail === "container.shape" && !context.size && !context.variant) {
      // The unqualified baseline shape has its own default-size fixture.
      context.size = "default";
    }
    const fixtureCase = canonicalPaintCases[component]?.[token];
    targets.push({ component, token, role: reference, part: rule.part, property, state: interaction, context,
      ...(fixtureCase && { fixtureCase }),
      ...(stateLayerOpacity && property === "background-color" && { alternateProperty: "opacity" }),
    });
  }
  return { targets, bypass };
}
