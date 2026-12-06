import { generate, type ComponentMap } from "./m3-bindings";
import type { RowSpec } from "./matrix-types";

function context(suffix: string) {
  const terms = suffix.split(".");
  const selection = terms[0] === "unselected" ? "unselected" : "selected";
  const state = terms.includes("pressed") ? "pressed"
    : terms.includes("hover") ? "hover"
    : terms.includes("focus") ? "focus"
    : terms.includes("disabled") ? "disabled"
    : "rest";
  return { selection, state };
}

const map: ComponentMap = {
  fixture: "segmented-button",
  id: "segmented-button",
  keyFor: (_suffix, token) => `m3/${token.token.replaceAll(".", "/")}`,
  caseFor(suffix) {
    const { selection, state } = context(suffix);
    return `single/${state} (${selection})`;
  },
  parts(suffix) {
    return { root: "segment", label: "label", icon: "icon",
      paint: context(suffix).state === "pressed" ? "ripple wave" : "state layer" };
  },
  sectionFor: () => "Tokens & specs · Segmented button - Outlined",
  rules: [
    { match: /^focus\.indicator\.color$/, aspect: "colour", state: true,
      probe: (_match, parts) => ({ part: parts.root, style: "outlineColor" }) },
    { match: /^disabled\.(label-text|icon)\.opacity$/, aspect: "colour",
      probe: (match, parts) => ({ part: match[1] === "icon" ? parts.icon : parts.label, read: "opacity", paint: "color" }) },
    { match: /^disabled\.outline\.opacity$/, aspect: "colour",
      probe: () => ({ part: "paint", read: "opacity", paint: "borderTopColor" }) },
    { match: /^disabled\.outline\.color$/, aspect: "colour",
      probe: () => ({ part: "paint", style: "borderTopColor" }) },
  ],
};

export function segmentedButtonStates() {
  return generate("segmented-button", map, {
    includeState: true,
    include: suffix => /(?:^|\.)(focus|hover|pressed)\.|\bwith-icon\.icon\.color$/.test(suffix),
  });
}

export const segmentedButtonStateSpecs: RowSpec[] = segmentedButtonStates().rows.map(row =>
  [row.key.slice("segmented-button/".length), row.property, row.aspect, row.case, row.probe, row.token, undefined, row.spec]);

export function segmentedButtonDisabled() {
  return generate("segmented-button", map, {
    includeState: true,
    include: suffix => suffix.startsWith("disabled."),
  });
}

export const segmentedButtonDisabledSpecs: RowSpec[] = segmentedButtonDisabled().rows.map(row =>
  [row.key.slice("segmented-button/".length), row.property, row.aspect, row.case, row.probe, row.token, undefined, row.spec]);
