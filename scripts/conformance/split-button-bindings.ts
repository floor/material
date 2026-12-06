import { generate, type ComponentMap, type Rule } from "./m3-bindings";
import type { RowSpec } from "./matrix-types";

const sizes: Record<string, string> = { xsmall: "xs", small: "s", medium: "m", large: "l", xlarge: "xl" };
const sizeState = /^(?:trailing-button\.inner-corner\.selected|inner-corner\.(?:pressed|hovered))\.corner-size$/;
const borderState = /^(?:unselected\.)?(?:hovered|focused|pressed)\.outline\.color$/;
const selected = /^selected\.|^trailing-button\.inner-corner\.selected\./;

const splitRules: Rule[] = [
  { match: /^trailing-button\.inner-corner\.selected\.corner-size$/, aspect: "shape", state: true,
    probe: () => ({ part: "trailing", style: "borderTopLeftRadius", radiusAsHeightPercent: true }) },
  { match: /^inner-corner\.(pressed|hovered)\.corner-size$/, aspect: "shape", state: true,
    probe: () => ({ part: "leading", style: "borderTopRightRadius" }) },
  { match: borderState, aspect: "colour", state: true,
    probe: (_match, parts) => ({ part: parts.root, style: "borderTopColor" }) },
];

function context(suffix: string, set: string | null) {
  const sizeSet = set?.startsWith("md.comp.split-button.");
  const name = set?.split(".").at(-1) ?? "";
  const selection = selected.test(suffix) ? "selected" : "unselected";
  const variant = sizeSet ? "filled" : name;
  const size = sizeSet ? sizes[name]! : "m";
  const half = suffix.startsWith("trailing-button.") || (/^(selected|unselected)\./.test(suffix) && !suffix.includes("label-text."))
    ? "trailing" : "leading";
  const state = suffix.split(".").includes("pressed") ? "pressed"
    : suffix.split(".").includes("hovered") ? "hover"
    : suffix.split(".").includes("focused") ? "focus-visible"
    : "rest";
  return { variant, size, state, selection, half, sizeSet, name };
}

const map: ComponentMap = {
  fixture: "split-button",
  id: "split-button",
  rules: splitRules,
  keyFor: (_suffix, token) => `m3/${token.token.replaceAll(".", "/")}`,
  caseFor(suffix, set) {
    const { variant, size, state, selection, half } = context(suffix, set);
    return `${variant}/${size}/${state} (${selection} ${half})`;
  },
  parts(suffix, set) {
    const { half, state } = context(suffix, set);
    return {
      root: half,
      label: "leading label",
      icon: half === "leading" ? "leading icon" : "chevron",
      paint: state === "pressed" ? "ripple wave" : `${half} state layer`,
    };
  },
  sectionFor(suffix, token) {
    const { sizeSet, name } = context(suffix, token.set);
    const title = name[0]!.toUpperCase() + name.slice(1);
    return sizeSet ? `Tokens & specs · Split button - Size - ${title}` : `Tokens & specs · Button - Color - ${title}`;
  },
};

export function splitButtonStates() {
  const result = generate("split-button", map, {
    includeState: true,
    include: (suffix, set) => set?.startsWith("md.comp.split-button.")
      ? sizeState.test(suffix)
      : /^(?:selected|unselected|hovered|focused|pressed)\./.test(suffix) && !/disabled|elevation/.test(suffix),
  });
  const rows = result.rows.map(row => {
    const percent = row.key.endsWith("/inner-corner/selected/corner-size");
    return percent ? { ...row, property: "Selected trailing inner corner (% of height)" } : row;
  });
  return { ...result, rows };
}

export const splitButtonStateSpecs: RowSpec[] = splitButtonStates().rows.map(row =>
  [row.key.slice("split-button/".length), row.property, row.aspect, row.case, row.probe, row.token, undefined, row.spec]);
