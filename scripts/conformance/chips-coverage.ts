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
  const parts = [flags.kind];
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
  section: string,
  value: string,
  resolved?: Cite["resolved"],
): void {
  const variant = flags.kind;
  rows.push([key, property, aspect, ensureChipCase(flags), probe, token, variant]);
  chipSpecCitations[`chips/${key}`] = {
    value, url, section: `Tokens & specs · ${section}`, read, ...(resolved ? { resolved } : {}),
  };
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
  const outlineRole = kind === "assist" ? "Outline" : "OutlineVariant";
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
      state === "disabled" ? "OnSurface" : "OnSurfaceVariant");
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
    "ChipsTokens.UnselectedLeadingIconColor", "Chip - Suggestion · leading icon color", "OnSurfaceVariant");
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
    const layerRole = kind === "assist" ? "OnSurface" : "OnSurfaceVariant";
    if (state !== "pressed") {
      add(`state-layer-colour/${kind}/${state}`, "State layer colour", "colour", { kind, state }, colour("chip ::after"),
        undefined, `${set} · ${state} state layer color`, layerRole);
    }
  }
}

for (const kind of ["assist", "filter", "input", "suggestion"] as const) bindFlat(kind);
for (const kind of ["assist", "filter", "suggestion"] as const) bindElevated(kind);
for (const kind of ["filter", "input"] as const) bindSelectable(kind);
bindFilterElevations();
bindShared();
for (const kind of ["assist", "filter", "input", "suggestion"] as const) bindStateLayers(kind);

const heights = ["assist", "filter", "input", "suggestion"] as const;
for (const kind of heights) {
  chipSpecCitations[`chips/container-height/${kind}`] = {
    value: "32dp", url, section: `Tokens & specs · ${setName[kind]} · container height`, read,
  };
  chipSpecCitations[`chips/container-corner/${kind}`] = {
    value: "CornerSmall", url, section: `Tokens & specs · ${setName[kind]} · container shape`, read, resolved: small,
  };
}
for (const kind of ["assist", "filter", "suggestion"] as const) {
  chipSpecCitations[`chips/leading-padding/${kind}`] = {
    value: "16dp", url, section: `Tokens & specs · ${setName[kind]} · left and right padding`, read,
  };
  chipSpecCitations[`chips/leading-padding-with-icon/${kind}`] = {
    value: "8dp", url, section: `Tokens & specs · ${setName[kind]} · left and right padding with icon`, read,
  };
}
chipSpecCitations["chips/element-gap/assist"] = { value: "8dp", url, section: "Tokens & specs · Chip - Assist · padding between elements", read };
chipSpecCitations["chips/element-gap/filter-with-icons"] = { value: "8dp", url, section: "Tokens & specs · Chip - Filter · padding between elements", read };
chipSpecCitations["chips/element-gap/suggestion"] = { value: "8dp", url, section: "Tokens & specs · Chip - Suggestion · padding between elements", read };
chipSpecCitations["chips/leading-padding-avatar/input"] = { value: "4dp", url, section: "Tokens & specs · Chip - Input · left padding for avatar", read };
chipSpecCitations["chips/icon-size/assist"] = { value: "18dp", url, section: "Tokens & specs · Chip - Assist · icon size", read };
chipSpecCitations["chips/leading-icon-glyph-size/assist"] = { value: "18dp", url, section: "Tokens & specs · Chip - Assist · icon size", read };
chipSpecCitations["chips/icon-size/filter"] = { value: "18dp", url, section: "Tokens & specs · Chip - Filter · icon size", read };
chipSpecCitations["chips/icon-size/input"] = { value: "18dp", url, section: "Tokens & specs · Chip - Input · icon size", read };
chipSpecCitations["chips/icon-size/suggestion"] = { value: "18dp", url, section: "Tokens & specs · Chip - Suggestion · icon size", read };
chipSpecCitations["chips/avatar-size/input"] = { value: "24dp", url, section: "Tokens & specs · Chip - Input · avatar size", read };
chipSpecCitations["chips/avatar-corner/input"] = {
  value: "CornerFull", url, section: "Tokens & specs · Chip - Input · avatar shape", read, resolved: full,
};
chipSpecCitations["chips/trailing-icon-size/input"] = { value: "18dp", url, section: "Tokens & specs · Chip - Input · icon size", read };
chipSpecCitations["chips/selected-corner/filter/selected"] = {
  value: "CornerFull", url, section: "Tokens & specs · Chip - Filter · selected container shape", read, resolved: full,
};
chipSpecCitations["chips/selected-corner/input/selected"] = {
  value: "CornerFull", url, section: "Tokens & specs · Chip - Input · selected container shape", read, resolved: full,
};

export const chipCoverageSpecs: RowSpec[] = rows;
export const chipExtraCases: ChipExtra[] = extras;
