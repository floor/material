// Chip rows the fixture can read. Spec citations are the chips token table
// and the measurements on https://m3.material.io/components/chips/specs, read 2026-12-06.
import type { Probe, RowSpec } from "./matrix-types";

const url = "https://m3.material.io/components/chips/specs";
const read = "2026-12-06";

type Kind = "assist" | "filter" | "input" | "suggestion";
type Interaction = "rest" | "hover" | "focus" | "pressed" | "disabled" | "dragged";
type Flags = {
  kind: Kind;
  state?: Interaction;
  selected?: boolean;
  elevated?: boolean;
  icon?: boolean;
  trailing?: boolean;
  avatar?: boolean;
};
type Cite = {
  value: string;
  url: string;
  section: string;
  read: string;
  resolved?: { radius: string } | { elevation: string } | { size: string; weight: string; lineHeight: string; tracking: string };
};
export type ChipExtra = {
  id: string;
  state?: "hover" | "focus" | "pressed" | "disabled";
  config: {
    kind: Kind;
    selected?: boolean;
    disabled?: boolean;
    icon?: boolean;
    trailing?: boolean;
    avatar?: boolean;
    elevated?: boolean;
    dragged?: boolean;
  };
};

const css = (part: string, style: string): Probe => ({ part, style });
const height = (part: string): Probe => ({ part, box: "height" });
const width = (part: string): Probe => ({ part, box: "width" });
const colour = (part: string): Probe => css(part, "backgroundColor");
const corner = (part: string): Probe => css(part, "borderTopLeftRadius");
const elevation = (part: string): Probe => ({ part, read: "elevation" });
const paintOpacity = (part: string, paint: string): Probe => ({ part, read: "opacity", paint });

const labelType: Cite["resolved"] = { size: "14pt", weight: "500", lineHeight: "20pt", tracking: "0.1pt" };
const small: Cite["resolved"] = { radius: "8dp" };
const full: Cite["resolved"] = { radius: "circle (CornerFull)" };
const level = (n: number): Cite["resolved"] => ({ elevation: `${n}dp` });

/** Case id. Matches the fixture's existing ids, including filter/selected/focus. */
export const chipCaseId = (flags: Flags): string => {
  const state = flags.state ?? "rest";
  const parts: string[] = [flags.kind];
  if (flags.elevated) parts.push("elevated");
  if (flags.avatar) parts.push("avatar");
  else if (flags.icon && flags.trailing) parts.push("icons");
  else if (flags.trailing) parts.push("trailing");
  else if (flags.icon) parts.push("icon");
  if (flags.selected) parts.push("selected");
  parts.push(state === "rest" ? "rest" : state);
  return parts.join("/");
};

const present = new Set([
  "assist/rest", "assist/hover", "assist/focus", "assist/pressed", "assist/disabled",
  "filter/rest", "filter/hover", "filter/focus", "filter/pressed", "filter/disabled",
  "input/rest", "input/hover", "input/focus", "input/pressed", "input/disabled",
  "suggestion/rest", "suggestion/hover", "suggestion/focus", "suggestion/pressed", "suggestion/disabled",
  "filter/selected/rest", "filter/selected/disabled", "filter/selected/focus",
  "input/selected/rest", "input/selected/disabled",
  "assist/icon/rest", "filter/icon/rest", "filter/icon/selected/rest", "filter/icons/rest",
  "input/icon/rest", "input/avatar/rest", "input/trailing/rest", "suggestion/icon/rest",
]);

const extras: ChipExtra[] = [];
const seen = new Set(present);

export function ensureChipCase(flags: Flags): string {
  const id = chipCaseId(flags);
  if (seen.has(id)) return id;
  seen.add(id);
  const state = flags.state ?? "rest";
  extras.push({
    id,
    ...(state === "hover" || state === "focus" || state === "pressed" || state === "disabled" ? { state } : {}),
    config: {
      kind: flags.kind,
      ...(flags.selected ? { selected: true } : {}),
      ...(state === "disabled" ? { disabled: true } : {}),
      ...(flags.icon ? { icon: true } : {}),
      ...(flags.trailing ? { trailing: true } : {}),
      ...(flags.avatar ? { avatar: true } : {}),
      ...(flags.elevated ? { elevated: true } : {}),
      ...(state === "dragged" ? { dragged: true } : {}),
    },
  });
  return id;
}

const rows: RowSpec[] = [];
export const chipSpecCitations: Record<string, Cite> = {};

function add(
  key: string,
  property: string,
  aspect: RowSpec[2],
  flags: Flags,
  probe: Probe,
  token: string | undefined,
  _section: string,
  value: string,
  resolved?: Cite["resolved"],
): void {
  const variant = flags.kind;
  const named = m3Token(key);
  rows.push([key, named ? `${property} · ${named}` : property, aspect, ensureChipCase(flags), probe, token, variant]);
  const page = flags.kind === "assist" ? "Assist chip measurements"
    : flags.kind === "filter" ? "Filter chip measurements"
    : flags.kind === "input" ? "Input chip measurements"
    : flags.kind === "suggestion" ? "Suggestion chip measurements"
    : "Measurements";
  chipSpecCitations[`chips/${key}`] = {
    value, url, section: page, read, ...(resolved ? { resolved } : {}),
  };
}

/** The M3 chips token this row measures. Names are the catalog tokenName, read 2026-12-06. */
function m3Token(key: string): string | undefined {
  const shared: Record<string, string> = {
    "shared-height": "md.comp.assist-chip.container.height",
    "shared-label": "md.comp.assist-chip.label-text.type",
    "shared-elevation": "md.comp.assist-chip.flat.container.elevation",
    "shared-pressed-shape": "md.comp.assist-chip.container.shape",
    "shared-unselected-shape": "md.comp.suggestion-chip.container.shape",
    "shared-selected-colour": "md.comp.filter-chip.flat.selected.container.color",
    "shared-selected-label": "md.comp.filter-chip.selected.label-text.color",
    "shared-selected-icon": "md.comp.filter-chip.with-leading-icon.selected.leading-icon.color",
    "shared-selected-trailing": "md.comp.filter-chip.with-trailing-icon.selected.trailing-icon.color",
    "shared-selected-outline": "md.comp.filter-chip.flat.selected.outline.width",
    "shared-selected-disabled-colour": "md.comp.filter-chip.flat.disabled.selected.container.color",
    "shared-selected-disabled-opacity": "md.comp.filter-chip.flat.disabled.selected.container.opacity",
    "shared-unselected-label": "md.comp.suggestion-chip.label-text.color",
    "shared-unselected-icon": "md.comp.suggestion-chip.with-leading-icon.leading-icon.color",
    "shared-unselected-trailing": "md.comp.input-chip.with-trailing-icon.unselected.trailing-icon.color",
    "shared-unselected-outline": "md.comp.suggestion-chip.flat.outline.color",
    "shared-unselected-outline-width": "md.comp.suggestion-chip.flat.outline.width",
    "shared-disabled-label": "md.comp.suggestion-chip.disabled.label-text.color",
    "shared-disabled-icon": "md.comp.suggestion-chip.with-leading-icon.disabled.leading-icon.color",
    "shared-disabled-trailing": "md.comp.input-chip.with-trailing-icon.disabled.trailing-icon.color",
    "shared-disabled-outline": "md.comp.suggestion-chip.flat.disabled.outline.color",
    "shared-disabled-outline-opacity": "md.comp.suggestion-chip.flat.disabled.outline.opacity",
    "shared-dragged-elevation": "md.comp.assist-chip.dragged.container.elevation",
    "shared-focus-indicator": "md.comp.assist-chip.focus.indicator.color",
    "shared-avatar-size": "md.comp.input-chip.with-avatar.avatar.size",
    "shared-avatar-shape": "md.comp.input-chip.with-avatar.avatar.shape",
    "selected-hover-elevation/filter": "md.comp.filter-chip.flat.selected.hover.container.elevation",
    "selected-focus-elevation/filter": "md.comp.filter-chip.flat.selected.focus.container.elevation",
    "selected-pressed-elevation/filter": "md.comp.filter-chip.flat.selected.pressed.container.elevation",
    "flat-focus-elevation/filter": "md.comp.filter-chip.flat.unselected.focus.container.elevation",
    "flat-hover-elevation/filter": "md.comp.filter-chip.flat.unselected.hover.container.elevation",
    "flat-pressed-elevation/filter": "md.comp.filter-chip.flat.unselected.pressed.container.elevation",
    "elevated-selected-colour/filter": "md.comp.filter-chip.elevated.selected.container.color",
    "avatar-opacity/input/disabled": "md.comp.input-chip.with-avatar.disabled.avatar.opacity",
    "trailing-icon-box/input": "md.comp.input-chip.with-trailing-icon.trailing-icon.size",
    "icon-box/filter": "md.comp.filter-chip.with-icon.icon.size",
    "icon-box/input": "md.comp.input-chip.with-leading-icon.leading-icon.size",
    "icon-box/suggestion": "md.comp.suggestion-chip.with-leading-icon.leading-icon.size",
    "focus-outline/assist": "md.comp.assist-chip.flat.focus.outline.color",
    "focus-outline/filter": "md.comp.filter-chip.flat.unselected.focus.outline.color",
    "focus-outline/input": "md.comp.input-chip.unselected.focus.outline.color",
    "focus-outline/suggestion": "md.comp.suggestion-chip.flat.focus.outline.color",
    "focus-indicator/assist": "md.comp.assist-chip.focus.indicator.color",
    "focus-indicator/filter": "md.comp.filter-chip.focus.indicator.color",
    "focus-indicator/input": "md.comp.input-chip.focus.indicator.color",
    "focus-indicator/suggestion": "md.comp.suggestion-chip.focus.indicator.color",
    "dragged-elevation/assist": "md.comp.assist-chip.dragged.container.elevation",
    "dragged-elevation/filter": "md.comp.filter-chip.dragged.container.elevation",
    "dragged-elevation/input": "md.comp.input-chip.dragged.container.elevation",
    "dragged-elevation/suggestion": "md.comp.suggestion-chip.dragged.container.elevation",
    "selected-container/input": "md.comp.input-chip.selected.container.color",
  };
  if (shared[key]) return shared[key];
  const parts = key.split("/");
  const kind = parts[1];
  if (!kind || kind === "input" && parts[0] === "close-target") return undefined;
  if (!["assist", "filter", "input", "suggestion"].includes(kind)) return undefined;
  const comp = `md.comp.${kind}-chip`;
  const state = parts[2];
  const selectable = kind === "filter" || kind === "input";
  const head = parts[0]!;
  if (head === "label-colour") {
    if (state === "rest") return selectable ? `${comp}.unselected.label-text.color` : `${comp}.label-text.color`;
    if (state === "disabled") return `${comp}.disabled.label-text.color`;
    return selectable ? `${comp}.unselected.${state}.label-text.color` : `${comp}.${state}.label-text.color`;
  }
  if (head === "label-opacity" && state === "disabled") return `${comp}.disabled.label-text.opacity`;
  if (head === "label-font") return `${comp}.label-text.type`;
  if (head === "outline-colour" || head === "outline-opacity" || head === "outline-width") {
    const leaf = head === "outline-width" ? "width" : head === "outline-opacity" ? "opacity" : "color";
    if (kind === "input") {
      if (state === "rest") return `${comp}.unselected.outline.${leaf}`;
      if (state === "disabled") return `${comp}.disabled.unselected.outline.${leaf}`;
    }
    if (kind === "filter") {
      if (state === "rest") return `${comp}.flat.unselected.outline.${leaf}`;
      if (state === "disabled") return `${comp}.flat.disabled.unselected.outline.${leaf}`;
    }
    if (state === "rest") return `${comp}.flat.outline.${leaf}`;
    if (state === "disabled") return `${comp}.flat.disabled.outline.${leaf}`;
  }
  if (head === "flat-elevation") return kind === "input" ? `${comp}.container.elevation` : `${comp}.flat.container.elevation`;
  if (head === "icon-colour" || head === "icon-opacity") {
    const leaf = head === "icon-opacity" ? "opacity" : "color";
    if (kind === "assist") {
      if (state === "rest") return `${comp}.with-icon.icon.${leaf}`;
      if (state === "disabled") return `${comp}.with-icon.disabled.icon.${leaf}`;
      return `${comp}.with-icon.${state}.icon.${leaf}`;
    }
    if (state === "rest") return `${comp}.with-leading-icon.${selectable ? "unselected." : ""}leading-icon.${leaf}`;
    if (state === "disabled") return `${comp}.with-leading-icon.disabled.leading-icon.${leaf}`;
    return `${comp}.with-leading-icon.${selectable ? "unselected." : ""}${state}.leading-icon.${leaf}`;
  }
  if (head === "elevated-colour" || head === "elevated-opacity" || head === "elevated-elevation") {
    const leaf = head === "elevated-elevation" ? "elevation" : head === "elevated-opacity" ? "opacity" : "color";
    if (kind === "filter" && state === "rest" && leaf === "color") return `${comp}.elevated.unselected.container.color`;
    if (state === "rest") return `${comp}.elevated.container.${leaf}`;
    if (state === "disabled") return `${comp}.elevated.disabled.container.${leaf}`;
    return `${comp}.elevated.${state}.container.${leaf}`;
  }
  if (head === "selected-label") {
    if (!state) return `${comp}.selected.label-text.color`;
    return `${comp}.selected.${state}.label-text.color`;
  }
  if (head === "selected-outline-width") return kind === "filter" ? `${comp}.flat.selected.outline.width` : `${comp}.selected.outline.width`;
  if (head === "selected-disabled-colour") return kind === "filter" ? `${comp}.flat.disabled.selected.container.color` : `${comp}.disabled.selected.container.color`;
  if (head === "selected-disabled-opacity") return kind === "filter" ? `${comp}.flat.disabled.selected.container.opacity` : `${comp}.disabled.selected.container.opacity`;
  if (head === "selected-icon") {
    const where = state && state !== "rest" ? `${state}.` : "";
    return `${comp}.with-leading-icon.selected.${where}leading-icon.color`;
  }
  if (head === "selected-trailing") {
    const where = state && state !== "rest" ? `${state}.` : "";
    return `${comp}.with-trailing-icon.selected.${where}trailing-icon.color`;
  }
  if (head === "trailing-colour" || head === "trailing-opacity") {
    const leaf = head === "trailing-opacity" ? "opacity" : "color";
    if (state === "disabled") return `${comp}.with-trailing-icon.disabled.trailing-icon.${leaf}`;
    if (!state || state === "rest") return `${comp}.with-trailing-icon.unselected.trailing-icon.${leaf}`;
    return `${comp}.with-trailing-icon.unselected.${state}.trailing-icon.${leaf}`;
  }
  if (head === "state-layer-opacity" || head === "state-layer-colour") {
    const leaf = head === "state-layer-opacity" ? "opacity" : "color";
    const selected = parts[2] === "selected";
    const layerState = selected ? parts[3] : state;
    if (selected) return `${comp}.selected.${layerState}.state-layer.${leaf}`;
    if (selectable) return `${comp}.unselected.${layerState}.state-layer.${leaf}`;
    return `${comp}.${layerState}.state-layer.${leaf}`;
  }
  return undefined;
}

const setName: Record<Kind, string> = {
  assist: "Chip - Assist",
  filter: "Chip - Filter",
  input: "Chip - Input",
  suggestion: "Chip - Suggestion",
};
const fileName: Record<Kind, string> = {
  assist: "AssistChipTokens",
  filter: "FilterChipTokens",
  input: "InputChipTokens",
  suggestion: "SuggestionChipTokens",
};

function bindFlat(kind: Kind): void {
  const file = fileName[kind];
  const set = setName[kind];
  const labelRole = kind === "assist" ? "OnSurface" : "OnSurfaceVariant";
  const iconRole = kind === "input" ? "OnSurfaceVariant" : "Primary";
  const iconToken = kind === "assist" ? "Icon" : "LeadingIcon";
  const labelRest = kind === "filter" || kind === "input" ? "UnselectedLabelTextColor" : "LabelTextColor";
  const outlineRest = kind === "filter" ? "FlatUnselectedOutlineColor" : kind === "input" ? "UnselectedOutlineColor" : "FlatOutlineColor";
  const outlineWidth = kind === "filter" ? "FlatUnselectedOutlineWidth" : kind === "input" ? "UnselectedOutlineWidth" : "FlatOutlineWidth";
  const outlineRole = "OutlineVariant";
  add(`label-colour/${kind}/rest`, "Label colour", "colour", { kind }, css("label", "color"),
    `${file}.${labelRest}`, `${set} · label text color`, labelRole);
  add(`label-font/${kind}/rest`, "Label type", "typography", { kind }, css("label", "fontSize"),
    `${file}.LabelTextFont`, `${set} · label text font`, "LabelLarge", labelType);
  add(`outline-colour/${kind}/rest`, "Outline colour", "colour", { kind }, css("chip", "outlineColor"),
    `${file}.${outlineRest}`, `${set} · container outline color`, outlineRole);
  add(`outline-width/${kind}/rest`, "Outline width", "size", { kind }, css("chip", "outlineWidth"),
    `${file}.${outlineWidth}`, `${set} · container outline width`, "1dp");
  add(`flat-elevation/${kind}/rest`, "Flat container elevation", "elevation", { kind }, elevation("chip"),
    kind === "input" ? "InputChipTokens.ContainerElevation" : `${file}.FlatContainerElevation`,
    `${set} · container elevation`, "Level0", level(0));
  for (const state of ["hover", "focus", "pressed", "dragged"] as const) {
    const labelToken = state === "hover" ? "HoverLabelTextColor"
      : state === "focus" ? "FocusLabelTextColor"
      : state === "pressed" ? "PressedLabelTextColor"
      : "DraggedLabelTextColor";
    if (kind === "filter" || kind === "input") {
      const prefix = state === "hover" ? "UnselectedHover" : state === "focus" ? "UnselectedFocus"
        : state === "pressed" ? "UnselectedPressed" : "UnselectedDragged";
      add(`label-colour/${kind}/${state}`, "Label colour", "colour", { kind, state }, css("label", "color"),
        `${file}.${prefix}LabelTextColor`, `${set} · ${state} label text color`, labelRole);
    } else if (file === "AssistChipTokens" || file === "SuggestionChipTokens") {
      add(`label-colour/${kind}/${state}`, "Label colour", "colour", { kind, state }, css("label", "color"),
        `${file}.${labelToken}`, `${set} · ${state} label text color`, labelRole);
    }
    const iconState = state === "hover" ? "Hover" : state === "focus" ? "Focus" : state === "pressed" ? "Pressed" : "Dragged";
    const iconSymbol = kind === "filter" || kind === "input"
      ? `Unselected${iconState}LeadingIconColor`
      : `${iconState}${iconToken}Color`;
    const stateIconRole = kind === "input" && state !== "dragged" ? "Primary" : iconRole;
    add(`icon-colour/${kind}/${state}`, "Leading icon colour", "colour", { kind, state, icon: true }, css("leading icon", "color"),
      `${file}.${iconSymbol}`, `${set} · ${state} leading icon color`, stateIconRole);
  }
  add(`label-colour/${kind}/disabled`, "Disabled label colour", "colour", { kind, state: "disabled" }, css("label", "color"),
    `${file}.DisabledLabelTextColor`, `${set} · disabled label text color`, "OnSurface");
  add(`label-opacity/${kind}/disabled`, "Disabled label opacity", "colour", { kind, state: "disabled" }, paintOpacity("label", "color"),
    `${file}.DisabledLabelTextOpacity`, `${set} · disabled label text opacity`, "0.38");
  add(`icon-colour/${kind}/disabled`, "Disabled leading icon colour", "colour",
    { kind, state: "disabled", icon: true }, css("leading icon", "color"),
    `${file}.Disabled${iconToken}Color`, `${set} · disabled leading icon color`, "OnSurface");
  add(`icon-opacity/${kind}/disabled`, "Disabled leading icon opacity", "colour",
    { kind, state: "disabled", icon: true }, paintOpacity("leading icon", "color"),
    `${file}.Disabled${iconToken}Opacity`, `${set} · disabled leading icon opacity`, "0.38");
  if (kind === "assist" || kind === "suggestion") {
    add(`outline-colour/${kind}/disabled`, "Disabled outline colour", "colour", { kind, state: "disabled" }, css("chip", "outlineColor"),
      `${file}.FlatDisabledOutlineColor`, `${set} · disabled outline color`, "OnSurface");
    add(`outline-opacity/${kind}/disabled`, "Disabled outline opacity", "colour", { kind, state: "disabled" }, paintOpacity("chip", "outlineColor"),
      `${file}.FlatDisabledOutlineOpacity`, `${set} · disabled outline opacity`, "0.12");
    add(`focus-outline/${kind}`, "Focus outline colour", "colour", { kind, state: "focus" }, css("chip", "outlineColor"),
      `${file}.FlatFocusOutlineColor`, `${set} · focus outline color`, kind === "assist" ? "OnSurface" : "OnSurfaceVariant");
  } else if (kind === "filter") {
    add(`outline-colour/${kind}/disabled`, "Disabled outline colour", "colour", { kind, state: "disabled" }, css("chip", "outlineColor"),
      "FilterChipTokens.FlatDisabledUnselectedOutlineColor", `${set} · disabled outline color`, "OnSurface");
    add(`outline-opacity/${kind}/disabled`, "Disabled outline opacity", "colour", { kind, state: "disabled" }, paintOpacity("chip", "outlineColor"),
      "FilterChipTokens.FlatDisabledUnselectedOutlineOpacity", `${set} · disabled outline opacity`, "0.12");
    add(`focus-outline/${kind}`, "Focus outline colour", "colour", { kind, state: "focus" }, css("chip", "outlineColor"),
      "FilterChipTokens.FlatUnselectedFocusOutlineColor", `${set} · focus outline color`, "OnSurfaceVariant");
  } else {
    add(`outline-colour/input/disabled`, "Disabled outline colour", "colour", { kind, state: "disabled" }, css("chip", "outlineColor"),
      "InputChipTokens.DisabledUnselectedOutlineColor", `${set} · disabled outline color`, "OnSurface");
    add(`outline-opacity/input/disabled`, "Disabled outline opacity", "colour", { kind, state: "disabled" }, paintOpacity("chip", "outlineColor"),
      "InputChipTokens.DisabledUnselectedOutlineOpacity", `${set} · disabled outline opacity`, "0.12");
    add(`focus-outline/input`, "Focus outline colour", "colour", { kind, state: "focus" }, css("chip", "outlineColor"),
      "InputChipTokens.UnselectedFocusOutlineColor", `${set} · focus outline color`, "OnSurfaceVariant");
  }
  add(`focus-indicator/${kind}`, "Focus indicator colour", "colour", { kind, state: "focus" }, css("action", "outlineColor"),
    `${file}.FocusIndicatorColor`, `${set} · focus indicator color`, "Secondary");
  add(`dragged-elevation/${kind}`, "Dragged elevation", "elevation", { kind, state: "dragged" }, elevation("chip"),
    `${file}.DraggedContainerElevation`, `${set} · dragged container elevation`, "Level4", level(4));
  add(`icon-colour/${kind}/rest`, "Leading icon colour", "colour", { kind, icon: true }, css("leading icon", "color"),
    kind === "assist" ? "AssistChipTokens.IconColor"
      : kind === "filter" ? "FilterChipTokens.UnselectedLeadingIconColor"
      : kind === "input" ? "InputChipTokens.UnselectedLeadingIconColor"
      : "SuggestionChipTokens.LeadingIconColor",
    `${set} · leading icon color`, iconRole);
  if (kind === "filter" || kind === "suggestion" || kind === "input") {
    add(`icon-box/${kind}`, "Leading icon size", "size", { kind, icon: true }, width("leading glyph"),
      kind === "filter" ? "FilterChipTokens.IconSize" : `${file}.${kind === "input" ? "LeadingIconSize" : "LeadingIconSize"}`,
      `${set} · icon size`, "18dp");
  }
}

function bindElevated(kind: Exclude<Kind, "input">): void {
  const file = fileName[kind];
  const set = setName[kind];
  add(`elevated-colour/${kind}/rest`, "Elevated container colour", "colour", { kind, elevated: true }, colour("chip"),
    kind === "filter" ? "FilterChipTokens.ElevatedUnselectedContainerColor" : `${file}.ElevatedContainerColor`,
    `${set} · elevated container color`, "SurfaceContainerLow");
  add(`elevated-elevation/${kind}/rest`, "Elevated container elevation", "elevation", { kind, elevated: true }, elevation("chip"),
    `${file}.ElevatedContainerElevation`, `${set} · elevated container elevation`, "Level1", level(1));
  add(`elevated-elevation/${kind}/hover`, "Elevated hover elevation", "elevation", { kind, elevated: true, state: "hover" }, elevation("chip"),
    `${file}.ElevatedHoverContainerElevation`, `${set} · elevated hover elevation`, "Level2", level(2));
  add(`elevated-elevation/${kind}/focus`, "Elevated focus elevation", "elevation", { kind, elevated: true, state: "focus" }, elevation("chip"),
    `${file}.ElevatedFocusContainerElevation`, `${set} · elevated focus elevation`, "Level1", level(1));
  add(`elevated-elevation/${kind}/pressed`, "Elevated pressed elevation", "elevation", { kind, elevated: true, state: "pressed" }, elevation("chip"),
    `${file}.ElevatedPressedContainerElevation`, `${set} · elevated pressed elevation`, "Level1", level(1));
  add(`elevated-colour/${kind}/disabled`, "Elevated disabled container colour", "colour",
    { kind, elevated: true, state: "disabled" }, colour("chip"),
    `${file}.ElevatedDisabledContainerColor`, `${set} · elevated disabled container color`, "OnSurface");
  add(`elevated-opacity/${kind}/disabled`, "Elevated disabled container opacity", "colour",
    { kind, elevated: true, state: "disabled" }, paintOpacity("chip", "backgroundColor"),
    `${file}.ElevatedDisabledContainerOpacity`, `${set} · elevated disabled container opacity`, "0.12");
  add(`elevated-elevation/${kind}/disabled`, "Elevated disabled elevation", "elevation",
    { kind, elevated: true, state: "disabled" }, elevation("chip"),
    `${file}.ElevatedDisabledContainerElevation`, `${set} · elevated disabled elevation`, "Level0", level(0));
}

function bindSelectable(kind: "filter" | "input"): void {
  const file = fileName[kind];
  const set = setName[kind];
  if (kind === "input") {
    add(`selected-container/${kind}`, "Selected container colour", "colour", { kind, selected: true }, colour("chip"),
      "InputChipTokens.SelectedContainerColor", `${set} · selected container color`, "SecondaryContainer");
  }
  add(`selected-label/${kind}`, "Selected label colour", "colour", { kind, selected: true }, css("label", "color"),
    `${file}.SelectedLabelTextColor`, `${set} · selected label text color`, "OnSecondaryContainer");
  add(`selected-outline-width/${kind}`, "Selected outline width", "size", { kind, selected: true }, css("chip", "outlineWidth"),
    kind === "filter" ? "FilterChipTokens.FlatSelectedOutlineWidth" : "InputChipTokens.SelectedOutlineWidth",
    `${set} · selected outline width`, "0dp");
  add(`selected-disabled-colour/${kind}`, "Selected disabled container colour", "colour",
    { kind, selected: true, state: "disabled" }, colour("chip"),
    kind === "filter" ? "FilterChipTokens.FlatDisabledSelectedContainerColor" : "InputChipTokens.DisabledSelectedContainerColor",
    `${set} · selected disabled container color`, "OnSurface");
  add(`selected-disabled-opacity/${kind}`, "Selected disabled container opacity", "colour",
    { kind, selected: true, state: "disabled" }, paintOpacity("chip", "backgroundColor"),
    kind === "filter" ? "FilterChipTokens.FlatDisabledSelectedContainerOpacity" : "InputChipTokens.DisabledSelectedContainerOpacity",
    `${set} · selected disabled container opacity`, "0.12");
  for (const state of ["hover", "focus", "pressed", "dragged"] as const) {
    const prefix = state === "hover" ? "SelectedHover" : state === "focus" ? "SelectedFocus"
      : state === "pressed" ? "SelectedPressed" : "SelectedDragged";
    add(`selected-label/${kind}/${state}`, "Selected label colour", "colour", { kind, selected: true, state }, css("label", "color"),
      `${file}.${prefix}LabelTextColor`, `${set} · selected ${state} label text color`, "OnSecondaryContainer");
    const leading = kind === "filter" ? "OnSecondaryContainer" : state === "dragged" ? "OnSecondaryContainer" : "Primary";
    // Filter selected leading is OnSecondaryContainer. Input selected leading is Primary except dragged, which is OnSecondaryContainer.
    const inputLeading = state === "dragged" ? "OnSecondaryContainer" : "Primary";
    add(`selected-icon/${kind}/${state}`, "Selected leading icon colour", "colour",
      { kind, selected: true, state, icon: true }, css("leading icon", "color"),
      `${file}.${prefix}LeadingIconColor`, `${set} · selected ${state} leading icon color`,
      kind === "filter" ? leading : inputLeading);
  }
  add(`selected-icon/${kind}/rest`, "Selected leading icon colour", "colour",
    { kind, selected: true, icon: true }, css("leading icon", "color"),
    `${file}.SelectedLeadingIconColor`, `${set} · selected leading icon color`,
    kind === "filter" ? "OnSecondaryContainer" : "Primary");
  for (const state of ["rest", "hover", "focus", "pressed", "dragged"] as const) {
    const prefix = state === "rest" ? "Selected" : state === "hover" ? "SelectedHover" : state === "focus" ? "SelectedFocus"
      : state === "pressed" ? "SelectedPressed" : "SelectedDragged";
    const symbol = state === "rest" ? "SelectedTrailingIconColor" : `${prefix}TrailingIconColor`;
    const role = kind === "input" && state === "dragged" ? "Primary" : "OnSecondaryContainer";
    add(`selected-trailing/${kind}/${state}`, "Selected trailing icon colour", "colour",
      { kind, selected: true, state, ...(kind === "filter" ? { icon: true, trailing: true } : { trailing: true }) },
      css("trailing icon", "color"), `${file}.${symbol}`, `${set} · selected ${state} trailing icon color`, role);
  }
  add(`trailing-colour/${kind}/rest`, "Trailing icon colour", "colour",
    { kind, ...(kind === "filter" ? { icon: true, trailing: true } : { trailing: true }) },
    css("trailing icon", "color"), `${file}.UnselectedTrailingIconColor`, `${set} · trailing icon color`, "OnSurfaceVariant");
  for (const state of ["hover", "focus", "pressed", "dragged", "disabled"] as const) {
    const prefix = state === "hover" ? "UnselectedHover" : state === "focus" ? "UnselectedFocus"
      : state === "pressed" ? "UnselectedPressed" : state === "dragged" ? "UnselectedDragged" : "Disabled";
    add(`trailing-colour/${kind}/${state}`, "Trailing icon colour", "colour",
      { kind, state, ...(kind === "filter" ? { icon: true, trailing: true } : { trailing: true }) },
      css("trailing icon", "color"), `${file}.${prefix}TrailingIconColor`, `${set} · ${state} trailing icon color`,
      state === "disabled" ? "OnSurface" : kind === "input" && state === "dragged" ? "Primary" : "OnSurfaceVariant");
    if (state === "disabled") {
      add(`trailing-opacity/${kind}/disabled`, "Disabled trailing icon opacity", "colour",
        { kind, state, ...(kind === "filter" ? { icon: true, trailing: true } : { trailing: true }) },
        paintOpacity("trailing icon", "color"), `${file}.DisabledTrailingIconOpacity`,
        `${set} · disabled trailing icon opacity`, "0.38");
    }
  }
}

function bindFilterElevations(): void {
  add("selected-hover-elevation/filter", "Selected hover elevation", "elevation",
    { kind: "filter", selected: true, state: "hover" }, elevation("chip"),
    "FilterChipTokens.FlatSelectedHoverContainerElevation", "Chip - Filter · selected hover elevation", "Level1", level(1));
  add("selected-focus-elevation/filter", "Selected focus elevation", "elevation",
    { kind: "filter", selected: true, state: "focus" }, elevation("chip"),
    "FilterChipTokens.FlatSelectedFocusContainerElevation", "Chip - Filter · selected focus elevation", "Level0", level(0));
  add("selected-pressed-elevation/filter", "Selected pressed elevation", "elevation",
    { kind: "filter", selected: true, state: "pressed" }, elevation("chip"),
    "FilterChipTokens.FlatSelectedPressedContainerElevation", "Chip - Filter · selected pressed elevation", "Level0", level(0));
  add("flat-focus-elevation/filter", "Unselected focus elevation", "elevation",
    { kind: "filter", state: "focus" }, elevation("chip"),
    "FilterChipTokens.FlatUnselectedFocusContainerElevation", "Chip - Filter · unselected focus elevation", "Level0", level(0));
  add("flat-hover-elevation/filter", "Unselected hover elevation", "elevation",
    { kind: "filter", state: "hover" }, elevation("chip"),
    "FilterChipTokens.FlatUnselectedHoverContainerElevation", "Chip - Filter · unselected hover elevation", "Level0", level(0));
  add("flat-pressed-elevation/filter", "Unselected pressed elevation", "elevation",
    { kind: "filter", state: "pressed" }, elevation("chip"),
    "FilterChipTokens.FlatUnselectedPressedContainerElevation", "Chip - Filter · unselected pressed elevation", "Level0", level(0));
  add("elevated-selected-colour/filter", "Elevated selected container colour", "colour",
    { kind: "filter", elevated: true, selected: true }, colour("chip"),
    "FilterChipTokens.ElevatedSelectedContainerColor", "Chip - Filter · elevated selected container color", "SecondaryContainer");
}

function bindShared(): void {
  add("shared-height", "Shared container height", "size", { kind: "assist" }, height("chip"),
    "ChipsTokens.Height", "Chip - Assist · Assist chip container height", "32dp");
  add("shared-label", "Shared label type", "typography", { kind: "assist" }, css("label", "fontSize"),
    "ChipsTokens.LabelText", "Chip - Assist · label text font", "LabelLarge", labelType);
  add("shared-elevation", "Shared container elevation", "elevation", { kind: "assist" }, elevation("chip"),
    "ChipsTokens.ContainerElevation", "Chip - Assist · container elevation", "Level0", level(0));
  add("shared-pressed-shape", "Pressed shape", "shape", { kind: "assist", state: "pressed" }, corner("chip"),
    "ChipsTokens.PressedShape", "Chip - Assist · container shape", "CornerSmall", small);
  add("shared-unselected-shape", "Unselected shape", "shape", { kind: "suggestion" }, corner("chip"),
    "ChipsTokens.UnselectedShape", "Chip - Suggestion · container shape", "CornerSmall", small);
  add("shared-selected-shape", "Selected shape", "shape", { kind: "filter", selected: true }, corner("chip"),
    "ChipsTokens.SelectedShape", "Chip - Filter · selected container shape", "CornerFull", full);
  add("shared-selected-colour", "Selected container colour", "colour", { kind: "filter", selected: true }, colour("chip"),
    "ChipsTokens.SelectedContainerColor", "Chip - Filter · selected container color", "SecondaryContainer");
  add("shared-selected-label", "Selected label colour", "colour", { kind: "filter", selected: true }, css("label", "color"),
    "ChipsTokens.SelectedLabelTextColor", "Chip - Filter · selected label text color", "OnSecondaryContainer");
  add("shared-selected-icon", "Selected leading icon colour", "colour", { kind: "filter", selected: true, icon: true }, css("leading icon", "color"),
    "ChipsTokens.SelectedLeadingIconColor", "Chip - Filter · selected leading icon color", "OnSecondaryContainer");
  add("shared-selected-trailing", "Selected trailing icon colour", "colour",
    { kind: "filter", selected: true, icon: true, trailing: true }, css("trailing icon", "color"),
    "ChipsTokens.SelectedTrailingIconColor", "Chip - Filter · selected trailing icon color", "OnSecondaryContainer");
  add("shared-selected-outline", "Selected outline width", "size", { kind: "filter", selected: true }, css("chip", "outlineWidth"),
    "ChipsTokens.SelectedOutlineWidth", "Chip - Filter · selected outline width", "0dp");
  add("shared-selected-disabled-colour", "Selected disabled container colour", "colour",
    { kind: "filter", selected: true, state: "disabled" }, colour("chip"),
    "ChipsTokens.SelectedDisabledContainerColor", "Chip - Filter · selected disabled container color", "OnSurface");
  add("shared-selected-disabled-opacity", "Selected disabled container opacity", "colour",
    { kind: "filter", selected: true, state: "disabled" }, paintOpacity("chip", "backgroundColor"),
    "ChipsTokens.SelectedDisabledContainerOpacity", "Chip - Filter · selected disabled container opacity", "0.12");
  add("shared-unselected-label", "Unselected label colour", "colour", { kind: "suggestion" }, css("label", "color"),
    "ChipsTokens.UnselectedLabelTextColor", "Chip - Suggestion · label text color", "OnSurfaceVariant");
  add("shared-unselected-icon", "Unselected leading icon colour", "colour", { kind: "suggestion", icon: true }, css("leading icon", "color"),
    "ChipsTokens.UnselectedLeadingIconColor", "Chip - Suggestion · leading icon color", "Primary");
  add("shared-unselected-trailing", "Unselected trailing icon colour", "colour", { kind: "input", trailing: true }, css("trailing icon", "color"),
    "ChipsTokens.UnselectedTrailingIconColor", "Chip - Input · trailing icon color", "OnSurfaceVariant");
  add("shared-unselected-outline", "Unselected outline colour", "colour", { kind: "suggestion" }, css("chip", "outlineColor"),
    "ChipsTokens.UnselectedOutlineColor", "Chip - Suggestion · container outline color", "OutlineVariant");
  add("shared-unselected-outline-width", "Unselected outline width", "size", { kind: "suggestion" }, css("chip", "outlineWidth"),
    "ChipsTokens.UnselectedOutlineWidth", "Chip - Suggestion · container outline width", "1dp");
  add("shared-disabled-label", "Disabled label colour", "colour", { kind: "suggestion", state: "disabled" }, css("label", "color"),
    "ChipsTokens.DisabledLabelTextColor", "Chip - Suggestion · disabled label text color", "OnSurface");
  add("shared-disabled-icon", "Disabled leading icon colour", "colour", { kind: "suggestion", state: "disabled", icon: true }, css("leading icon", "color"),
    "ChipsTokens.DisabledLeadingIconColor", "Chip - Suggestion · disabled leading icon color", "OnSurface");
  add("shared-disabled-trailing", "Disabled trailing icon colour", "colour",
    { kind: "input", state: "disabled", trailing: true }, css("trailing icon", "color"),
    "ChipsTokens.DisabledTrailingIconColor", "Chip - Input · disabled trailing icon color", "OnSurface");
  add("shared-disabled-outline", "Disabled outline colour", "colour", { kind: "suggestion", state: "disabled" }, css("chip", "outlineColor"),
    "ChipsTokens.UnselectedDisabledOutlineColor", "Chip - Suggestion · disabled outline color", "OnSurface");
  add("shared-disabled-outline-opacity", "Disabled outline opacity", "colour", { kind: "suggestion", state: "disabled" }, paintOpacity("chip", "outlineColor"),
    "ChipsTokens.UnselectedDisabledOutlineOpacity", "Chip - Suggestion · disabled outline opacity", "0.12");
  add("shared-dragged-elevation", "Dragged elevation", "elevation", { kind: "assist", state: "dragged" }, elevation("chip"),
    "ChipsTokens.DraggedContainerElevation", "Chip - Assist · dragged container elevation", "Level4", level(4));
  add("shared-focus-indicator", "Focus indicator colour", "colour", { kind: "assist", state: "focus" }, css("action", "outlineColor"),
    "ChipsTokens.FocusedIndicatorColor", "Chip - Assist · focus indicator color", "Secondary");
  add("shared-avatar-size", "Avatar size", "size", { kind: "input", avatar: true }, width("avatar"),
    "ChipsTokens.AvatarSize", "Chip - Input · avatar size", "24dp");
  add("shared-avatar-shape", "Avatar shape", "shape", { kind: "input", avatar: true },
    { part: "avatar", style: "borderTopLeftRadius", resolveRadiusPercent: true },
    "ChipsTokens.AvatarShape", "Chip - Input · avatar shape", "CornerFull", full);
  add("avatar-opacity/input/disabled", "Disabled avatar opacity", "colour",
    { kind: "input", avatar: true, state: "disabled" }, paintOpacity("avatar", "color"),
    "InputChipTokens.DisabledAvatarOpacity", "Chip - Input · disabled avatar opacity", "0.38");
  add("trailing-icon-box/input", "Trailing icon size", "size", { kind: "input", trailing: true }, width("trailing icon"),
    "InputChipTokens.TrailingIconSize", "Chip - Input · trailing icon size", "18dp");
  add("close-target/input", "Close icon target height", "size", { kind: "input", trailing: true }, css("trailing target", "centredHitHeight"),
    undefined, "Chip - Input · Input chip padding and size measurements · Target size for close icon", "48dp minimum");
}

function bindStateLayers(kind: Kind): void {
  const set = setName[kind];
  const opacity = { hover: ["0.08", "HoverStateLayerOpacity"], focus: ["0.1", "FocusStateLayerOpacity"], pressed: ["0.1", "PressedStateLayerOpacity"], dragged: ["0.16", "DraggedStateLayerOpacity"] } as const;
  for (const state of ["hover", "focus", "pressed", "dragged"] as const) {
    const probe = state === "pressed" ? paintOpacity("ripple", "backgroundColor") : paintOpacity("chip ::after", "backgroundColor");
    add(`state-layer-opacity/${kind}/${state}`, "State layer opacity", "colour", { kind, state }, probe,
      `StateTokens.${opacity[state][1]}`, `${set} · ${state} state layer opacity`, opacity[state][0]);
    const layerRole = kind === "assist" ? "OnSurface"
      : kind === "filter" && state === "pressed" ? "OnSecondaryContainer"
      : "OnSurfaceVariant";
    const colourProbe = state === "pressed" ? colour("ripple") : colour("chip ::after");
    add(`state-layer-colour/${kind}/${state}`, "State layer colour", "colour", { kind, state }, colourProbe,
      undefined, `${set} · ${state} state layer color`, layerRole);
  }
  if (kind === "filter" || kind === "input") {
    for (const state of ["hover", "focus", "pressed", "dragged"] as const) {
      const probe = state === "pressed" ? paintOpacity("ripple", "backgroundColor") : paintOpacity("chip ::after", "backgroundColor");
      add(`state-layer-opacity/${kind}/selected/${state}`, "Selected state layer opacity", "colour",
        { kind, selected: true, state }, probe, `StateTokens.${opacity[state][1]}`, `${set} · selected ${state} state layer opacity`, opacity[state][0]);
      const colourProbe = state === "pressed" ? colour("ripple") : colour("chip ::after");
      add(`state-layer-colour/${kind}/selected/${state}`, "Selected state layer colour", "colour",
        { kind, selected: true, state }, colourProbe, undefined, `${set} · selected ${state} state layer color`,
        kind === "filter" && state === "pressed" ? "OnSurfaceVariant" : "OnSecondaryContainer");
    }
  }
}

for (const kind of ["assist", "filter", "input", "suggestion"] as const) bindFlat(kind);
for (const kind of ["assist", "filter", "suggestion"] as const) bindElevated(kind);
for (const kind of ["filter", "input"] as const) bindSelectable(kind);
bindFilterElevations();
bindShared();
for (const kind of ["assist", "filter", "input", "suggestion"] as const) bindStateLayers(kind);

// Painted tokens that were fixture-gap because no entered case carried their
// probe context. The citation is the generator's token spec, not a page section.
// The two rest state-layer colours are declared gaps and have no row.
function bindProbeContext(key: string, property: string, aspect: RowSpec[2], fixtureCase: string, probe: Probe, token: string, variant: string): void {
  rows.push([key, `${property} · ${token}`, aspect, fixtureCase, probe, undefined, variant, token]);
}
const labelSize = css("label", "fontSize");
const labelFont = css("label", "fontFamily");
const labelColour = css("label", "color");
const avatarShape: Probe = { part: "avatar", style: "borderTopLeftRadius", resolveRadiusPercent: true };
bindProbeContext("probe/chips/label-type", "Label type", "typography", "probe/chips/rest", labelSize, "md.comp.chips.label-text.type", "assist");
bindProbeContext("probe/chips/label", "Label type", "typography", "probe/chips/rest", labelSize, "md.comp.chips.label-text", "assist");
bindProbeContext("probe/chips/disabled-trailing-icon", "Disabled trailing icon colour", "colour", "probe/chips/trailing/disabled", css("trailing icon", "color"), "md.comp.chips.disabled.trailing-icon.color", "input");
bindProbeContext("probe/chips/avatar-shape", "Avatar shape", "shape", "probe/chips/avatar/rest", avatarShape, "md.comp.chips.avatar.shape", "input");
bindProbeContext("probe/filter/disabled-icon", "Disabled icon colour", "colour", "probe/filter/icon/disabled", css("leading icon", "color"), "md.comp.filter-chip.with-icon.disabled.icon.color", "filter");
bindProbeContext("probe/input/dragged-trailing-icon", "Dragged trailing icon colour", "colour", "probe/input/trailing/dragged", css("trailing icon", "color"), "md.comp.input-chip.with-trailing-icon.dragged.trailing-icon.color", "input");
bindProbeContext("probe/input/dragged-label", "Dragged label colour", "colour", "probe/input/dragged", labelColour, "md.comp.input-chip.dragged.label-text.color", "input");
bindProbeContext("probe/input/pressed-leading-icon", "Pressed leading icon colour", "colour", "probe/input/icon/pressed", css("leading icon", "color"), "md.comp.input-chip.with-leading-icon.pressed.leading-icon.color", "input");
bindProbeContext("probe/input/pressed-label", "Pressed label colour", "colour", "probe/input/pressed", labelColour, "md.comp.input-chip.pressed.label-text.color", "input");
bindProbeContext("probe/input/focus-leading-icon", "Focus leading icon colour", "colour", "probe/input/icon/focus", css("leading icon", "color"), "md.comp.input-chip.with-leading-icon.focus.leading-icon.color", "input");
bindProbeContext("probe/input/focus-label", "Focus label colour", "colour", "probe/input/focus", labelColour, "md.comp.input-chip.focus.label-text.color", "input");
bindProbeContext("probe/input/focus-outline", "Focus outline colour", "colour", "probe/input/focus", css("chip", "outlineColor"), "md.comp.input-chip.focus.outline.color", "input");
bindProbeContext("probe/input/hover-leading-icon", "Hover leading icon colour", "colour", "probe/input/icon/hover", css("leading icon", "color"), "md.comp.input-chip.with-leading-icon.hover.leading-icon.color", "input");
bindProbeContext("probe/input/hover-label", "Hover label colour", "colour", "probe/input/hover", labelColour, "md.comp.input-chip.hover.label-text.color", "input");
bindProbeContext("probe/input/label", "Label colour", "colour", "probe/input/rest", labelColour, "md.comp.input-chip.label-text.color", "input");
bindProbeContext("probe/input/outline", "Outline colour", "colour", "probe/input/rest", css("chip", "outlineColor"), "md.comp.input-chip.outline.color", "input");
bindProbeContext("probe/input/disabled-outline", "Disabled outline colour", "colour", "probe/input/disabled", css("chip", "outlineColor"), "md.comp.input-chip.disabled.outline.color", "input");
bindProbeContext("probe/filter/focus-indicator-offset", "Focus indicator offset", "size", "probe/filter/focus", css("action", "outlineOffset"), "md.comp.filter-chip.focus.indicator.outline.offset", "filter");
bindProbeContext("probe/filter/focus-indicator-thickness", "Focus indicator thickness", "size", "probe/filter/focus", css("action", "outlineWidth"), "md.comp.filter-chip.focus.indicator.thickness", "filter");
bindProbeContext("probe/input/focus-indicator-offset", "Focus indicator offset", "size", "probe/input/focus", css("action", "outlineOffset"), "md.comp.input-chip.focus.indicator.outline.offset", "input");
bindProbeContext("probe/input/focus-indicator-thickness", "Focus indicator thickness", "size", "probe/input/focus", css("action", "outlineWidth"), "md.comp.input-chip.focus.indicator.thickness", "input");
bindProbeContext("probe/input/label-font", "Label font", "typography", "probe/input/rest", labelFont, "md.comp.input-chip.label-text.font", "input");
bindProbeContext("probe/suggestion/label-font", "Label font", "typography", "probe/suggestion/rest", labelFont, "md.comp.suggestion-chip.label-text.font", "suggestion");
bindProbeContext("probe/filter/label-font", "Label font", "typography", "probe/filter/rest", labelFont, "md.comp.filter-chip.label-text.font", "filter");
bindProbeContext("probe/assist/label-font", "Label font", "typography", "probe/assist/rest", labelFont, "md.comp.assist-chip.label-text.font", "assist");

export const chipCoverageSpecs: RowSpec[] = rows;
export const chipExtraCases: ChipExtra[] = extras;
