import type { Aspect, Probe, SpecReference } from "./matrix-types";

export type TokenState = "rest" | "hover" | "focus-visible" | "pressed" | "dragged" | "disabled";
export type TokenMatch = {
  group?: string;
  partGroup?: "active-indicator" | "badge" | "large-badge";
  orientation?: "horizontal" | "vertical";
  scope?: "modal" | "full-width" | "no-label" | "short" | "on-scroll" | "with-subtitle" | "detached" | "floating" | "docked" | "with-icon" | "with-leading-icon" | "with-trailing-icon" | "with-avatar" | "avatar" | "fullscreen"
    | "24h" | "error" | "popup" | "range-selection" | "year-selection" | "with-divider" | "populated"
    | "grouped" | "submenu" | "supporting" | "segmented" | "expand" | "reorder" | "reveal" | "one-line" | "two-line" | "three-line"
    | "image" | "segmented-image" | "video" | "segmented-video" | "metadata";
  emphasis?: "lowered";
  variant?: string;
  size?: string;
  state?: TokenState;
  toggle?: "selected" | "unselected";
};

export type ComponentTables = {
  /** Token parts name Case.parts entries. Qualify by group, orientation, scope and state or by FAB variant and emphasis. */
  parts: Record<string, string>;
  /** Omitted state means rest. Toggle, orientation, scope and emphasis match exactly.
   * A property list (properties or onlyProperties) confines a fixture to those
   * parsed token tails. FAB variant and size also match exactly, with a
   * default-color fallback for baseline rest geometry. */
  cases: Array<{
    match: TokenMatch; fixtureCase: string;
    properties?: readonly string[]; onlyProperties?: readonly string[];
  }>;
  /** Shared probe rules for properties implemented with a different CSS primitive. */
  propertyAliases?: Record<string, string>;
  /** Optional suffixes the component cannot map safely with the current fixtures. */
  manual?: Array<{ suffix: string; reason: string }>;
  /** Suffixes that stay in the denominator but are not a measurement: no paint, no magnitude, or a conflicting reference. */
  declared?: Array<{ suffix: string; reason: string }>;
  /** Explicit M3 token ids already covered by an approved public row id. */
  approved?: Record<string, string>;
};

export type GeneratedSpec = { m3Token: string; spec: SpecReference };

export type PropertyRule = {
  part: string;
  aspect: Aspect;
  probe: (part: string, match: TokenMatch) => Probe;
};

const style = (part: string, aspect: Aspect, property: string): PropertyRule => ({
  part, aspect, probe: element => ({ part: element, style: property }),
});
const box = (part: string, axis: "height" | "width"): PropertyRule => ({
  part, aspect: "size", probe: element => ({ part: element, box: axis }),
});
const opacity = (part: string, paint?: string): PropertyRule => ({
  part, aspect: "colour", probe: element => ({ part: element, read: "opacity", ...(paint && { paint }) }),
});
const elevation: PropertyRule = {
  part: "container", aspect: "elevation", probe: part => ({ part, read: "elevation" }),
};

const corners = ["borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius"] as const;
const shape: PropertyRule = {
  part: "container", aspect: "shape", probe: part => ({ part, style: corners[0], corners }),
};
const halfCorner = (edge: "inner" | "outer"): PropertyRule => ({
  part: "container", aspect: "shape", probe(part, { group }) {
    const right = (group === "leading-button") === (edge === "inner");
    const selected = right ? [corners[1], corners[2]] : [corners[0], corners[3]];
    return { part, style: selected[0]!, corners: selected };
  },
});

const containerColour = style("container", "colour", "backgroundColor");
const labelColour = style("label-text", "colour", "color");
const iconColour = style("icon", "colour", "color");
const leadingSpace = style("container", "spacing", "paddingLeft");
const trailingSpace = style("container", "spacing", "paddingRight");
const gap = style("container", "spacing", "columnGap");
const labelSize = style("label-text", "typography", "fontSize");
const axisGap: PropertyRule = {
  ...gap,
  probe: (part, { orientation }) => ({ part, style: orientation === "vertical" ? "rowGap" : "columnGap" }),
};
const pair = (part: string, a: string, b: string): PropertyRule => ({
  part, aspect: "spacing", probe: element => ({ part: element, styles: [a, b] }),
});
const textRules = (prefix: string, part = prefix): Record<string, PropertyRule> => ({
  [`${prefix}.color`]: style(part, "colour", "color"),
  [`${prefix}.type`]: style(part, "typography", "fontSize"),
  [`${prefix}.font`]: style(part, "typography", "fontFamily"),
  [`${prefix}.size`]: style(part, "typography", "fontSize"),
  [`${prefix}.weight`]: style(part, "typography", "fontWeight"),
  [`${prefix}.line-height`]: style(part, "typography", "lineHeight"),
  [`${prefix}.tracking`]: style(part, "typography", "letterSpacing"),
});
const badgeRules = (part: "badge" | "large-badge"): Record<string, PropertyRule> => ({
  [`${part}.color`]: style(part, "colour", "backgroundColor"),
  [`${part}.shape`]: { ...shape, part },
  [`${part}.size`]: box(part, "height"),
  [`${part}.width`]: box(part, "width"),
  [`${part}.height`]: box(part, "height"),
});

/** Rules for the property tail after group, variant, size, state and toggle are removed. */
export const PROPERTY_TABLE: Readonly<Record<string, PropertyRule>> = {
  color: containerColour,
  "container.color": containerColour,
  "container.surface-tint-layer.color": style("surface-tint-layer", "colour", "backgroundColor"),
  "surface-tint-layer.color": style("surface-tint-layer", "colour", "backgroundColor"),
  "button.container.color": style("button", "colour", "backgroundColor"),
  "button.color": style("button", "colour", "backgroundColor"),
  "button.text.color": style("button-label", "colour", "color"),
  "button.icon.color": style("button-icon", "colour", "color"),
  "container.shadow-color": {
    part: "container", aspect: "colour", probe: part => ({ part, style: "boxShadow", shadowColour: true }),
  },
  "label-text.color": labelColour,
  "title.color": style("title", "colour", "color"),
  "subtitle.color": style("subtitle", "colour", "color"),
  "icon.color": iconColour,
  "leading-icon.color": style("leading-icon", "colour", "color"),
  "leading-icon.icon.color": style("leading-icon", "colour", "color"),
  "trailing-icon.color": style("trailing-icon", "colour", "color"),
  "trailing-icon.icon.color": style("trailing-icon", "colour", "color"),
  "icon-button.icon.color": style("icon-button-icon", "colour", "color"),
  "icon-button.state-layer.color": style("icon-button-state-layer", "colour", "backgroundColor"),
  "icon-button.state-layer.opacity": opacity("icon-button-state-layer"),
  "state-layer.color": style("state-layer", "colour", "backgroundColor"),
  "outline.color": style("container", "colour", "borderTopColor"),
  "outline.width": style("container", "size", "borderTopWidth"),
  "outline.opacity": opacity("container", "borderTopColor"),
  "indicator.color": style("container", "focus", "outlineColor"),
  "indicator.thickness": style("container", "focus", "outlineWidth"),
  "indicator.outline.offset": style("container", "focus", "outlineOffset"),
  "container.opacity": opacity("container"),
  "label-text.opacity": opacity("label-text", "color"),
  "icon.opacity": opacity("icon", "color"),
  "state-layer.opacity": opacity("state-layer"),
  shape,
  "container.shape": shape,
  "container.shape.round": shape,
  "container.shape.square": shape,
  "corner-size": shape,
  "container.corner-size": shape,
  "inner-corner.corner-size": halfCorner("inner"),
  "outer-corner.corner-size": halfCorner("outer"),
  "active-indicator.color": style("active-indicator", "colour", "backgroundColor"),
  "active-indicator.shape": { ...shape, part: "active-indicator" },
  "active-indicator.height": box("active-indicator", "height"),
  "active-indicator.width": box("active-indicator", "width"),
  "active-indicator.leading-space": style("active-indicator", "spacing", "paddingLeft"),
  "active-indicator.trailing-space": style("active-indicator", "spacing", "paddingRight"),
  "active-indicator.icon-label-space": style("active-indicator", "spacing", "columnGap"),
  ...badgeRules("badge"),
  ...badgeRules("large-badge"),
  ...textRules("large-badge-label"),
  height: box("container", "height"),
  width: box("container", "width"),
  size: box("container", "width"),
  "container.height": box("container", "height"),
  "with-icon-and-label-text.container.height": box("container", "height"),
  "container.width": box("container", "width"),
  "container.size": box("container", "width"),
  "min-width": style("container", "size", "minWidth"),
  "min-height": style("container", "size", "minHeight"),
  "max-width": style("container", "size", "maxWidth"),
  "max-height": style("container", "size", "maxHeight"),
  "icon.size": box("icon", "width"),
  "padding-left": leadingSpace,
  "padding-right": trailingSpace,
  "padding-top": style("container", "spacing", "paddingTop"),
  "padding-bottom": style("container", "spacing", "paddingBottom"),
  "padding.horizontal": pair("container", "paddingLeft", "paddingRight"),
  "padding.vertical": pair("container", "paddingTop", "paddingBottom"),
  "leading-space": leadingSpace,
  "trailing-space": trailingSpace,
  "icon-label-space": gap,
  space: gap,
  gap,
  "between-space": {
    ...gap,
    probe: (part, { group, orientation }) => ({ part, style: (group === "menu-item" && orientation !== "horizontal") ||
      orientation === "vertical" ? "rowGap" : "columnGap" }),
  },
  "container.between-space": axisGap,
  "container.max-spacing": axisGap,
  "container.min-spacing": axisGap,
  "container.external-padding": pair("external-padding", "paddingLeft", "paddingRight"),
  "container.external-space": {
    part: "external-space", aspect: "spacing",
    probe: (part, { orientation }) => ({ part, relativeTo: "external-edge", gap: orientation === "vertical" ? "right" : "bottom" }),
  },
  "gap.trigger-tooltip": {
    part: "container", aspect: "spacing", probe: part => ({ part, relativeTo: "trigger", gap: "vertical" }),
  },
  "label-text": labelSize,
  "label-text.font": style("label-text", "typography", "fontFamily"),
  "title.font": style("title", "typography", "fontSize"),
  "subtitle.font": style("subtitle", "typography", "fontSize"),
  "label-text.size": labelSize,
  "label-text.weight": style("label-text", "typography", "fontWeight"),
  "label-text.line-height": style("label-text", "typography", "lineHeight"),
  "label-text.tracking": style("label-text", "typography", "letterSpacing"),
  "label-text.type": labelSize,
  ...textRules("supporting-text"),
  ...textRules("trailing-supporting-text"),
  ...textRules("subhead"),
  ...textRules("action.label-text", "action"),
  "action.state-layer.color": style("action.state-layer", "colour", "backgroundColor"),
  "action.state-layer.opacity": opacity("action.state-layer"),
  elevation,
  "container.elevation": elevation,
};

// Only structural prefixes supported by the component's fixture can compose
// with leaf rules. The qualified part still needs an explicit table entry.
const nestedParts: Readonly<Record<string, readonly string[]>> = {
  datepicker: ["date.today", "date.outside-month", "date.in-range", "menu.list-item", "date", "year", "weekdays", "weekday", "header", "navigation", "month", "selection"],
  timepicker: ["clock-dial.selector.center", "clock-dial.selector.handle", "clock-dial.selector.track",
    "clock-dial.number", "clock-dial", "scroll-field", "separator"],
  dialog: ["header.action", "header", "action-bar"],
};

const drawerHeadlineRules = textRules("headline");

const pickerAndDialogRules: Readonly<Record<string, PropertyRule>> = textRules("headline");
const dividerRules: Readonly<Record<string, PropertyRule>> = {
  "divider.color": style("divider", "colour", "backgroundColor"),
  "divider.height": box("divider", "height"),
};
const dateLayers: Readonly<Record<string, PropertyRule>> = {
  "state-layer.shape": { ...shape, part: "state-layer" },
  "state-layer.height": style("state-layer", "size", "height"),
  "state-layer.width": style("state-layer", "size", "width"),
};

const separatorRules = textRules("separator");
const fieldRules: Readonly<Record<string, PropertyRule>> = {
  ...textRules("input-text"),
  "input-text.opacity": opacity("input-text", "color"),
  "supporting-text.opacity": opacity("supporting-text", "color"),
  "caret.color": style("input-text", "colour", "caretColor"),
  "leading-icon.size": box("leading-icon", "width"),
  "trailing-icon.size": box("trailing-icon", "width"),
  "leading-icon.opacity": opacity("leading-icon", "color"),
  "trailing-icon.opacity": opacity("trailing-icon", "color"),
  "active-indicator.height": style("input-text", "size", "borderBottomWidth"),
  "active-indicator.color": style("input-text", "colour", "borderBottomColor"),
  "active-indicator.opacity": opacity("input-text", "borderBottomColor"),
};
const focusedFieldRules: Readonly<Record<string, PropertyRule>> = {
  "active-indicator.height": style("active-indicator", "size", "height"),
  "active-indicator.color": style("active-indicator", "colour", "backgroundColor"),
};
const disabledFieldRules: Readonly<Record<string, PropertyRule>> = {
  "input-text.color": style("input-text", "colour", "webkitTextFillColor"),
  "input-text.opacity": opacity("input-text", "webkitTextFillColor"),
  "supporting-text.opacity": {
    part: "supporting-text", aspect: "colour",
    probe: part => ({ part, read: "opacity", paint: "color", opacityAncestor: "support" }),
  },
};

const paintedParts = (part: string): Record<string, PropertyRule> => ({
  [`${part}.color`]: style(part, "colour", "backgroundColor"),
  [`${part}.opacity`]: opacity(part),
  [`${part}.width`]: box(part, "width"),
  [`${part}.height`]: box(part, "height"),
  [`${part}.size`]: box(part, "width"),
  [`${part}.shape`]: { ...shape, part },
});

const edgePadding = (part: string, side: "top" | "bottom") =>
  style(part, "spacing", side === "top" ? "paddingTop" : "paddingBottom");
const insetBetween = (part: string, relativeTo: string, inset: "left" | "right" | "bottom"): PropertyRule => ({
  part, aspect: "spacing", probe: element => ({ part: element, inset, relativeTo }),
});
const gapBetween = (part: string, relativeTo: string): PropertyRule => ({
  part, aspect: "spacing", probe: element => ({ part: element, gap: "bottom", relativeTo }),
});
const heightRatio = (part: string, relativeTo: string): PropertyRule => ({
  part, aspect: "size", probe: element => ({ part: element, ratio: "height", relativeTo }),
});
const accessoryRules = {
  "leading-icon.size": box("leading-icon", "width"),
  "trailing-icon.size": box("trailing-icon", "width"),
  "leading-icon.opacity": opacity("leading-icon", "color"),
  "trailing-icon.opacity": opacity("trailing-icon", "color"),
  "supporting-text.opacity": opacity("supporting-text", "color"),
  "trailing-supporting-text.opacity": opacity("trailing-supporting-text", "color"),
};
const navigationRailRules = {
  "label-text.letter-spacing": PROPERTY_TABLE["label-text.tracking"]!,
  "label-text.font-size": PROPERTY_TABLE["label-text.size"]!,
  "label-text.font-family": PROPERTY_TABLE["label-text.font"]!,
  "large-badge-label.font-family": PROPERTY_TABLE["large-badge-label.font"]!,
  "top-space": style("container", "spacing", "paddingBlockStart"),
  "between-item-space": gapBetween("item", "next-item"),
  "vertical-space": gapBetween("item", "next-item"),
  "container.vertical-space": insetBetween("label-text", "item", "bottom"),
  "header-space-minimum": gapBetween("header", "item"),
  // The content-width expanded indicator's trailing gap is the label's end edge to the pill's end edge.
  "active-indicator.trailing-space": insetBetween("label-text", "active-indicator", "right"),
};
const directionalRailInsets = {
  "leading-space": insetBetween("icon", "active-indicator", "left"),
  "trailing-space": insetBetween("icon", "active-indicator", "right"),
};
const horizontalRailTrailing = insetBetween("label-text", "active-indicator", "right");

const blockEdgeShape = (part: string, edge: "top" | "bottom"): PropertyRule => {
  const edgeCorners = edge === "top" ? [corners[0], corners[1]] : [corners[2], corners[3]];
  return { ...shape, part, probe: element => ({ part: element, style: edgeCorners[0]!, corners: edgeCorners }) };
};
const componentProbeRules: Readonly<Record<string, Readonly<Record<string, PropertyRule>>>> = {
  menu: {
    ...accessoryRules, ...dividerRules,
    "top-space": edgePadding("container", "top"),
    "bottom-space": edgePadding("container", "bottom"),
    "group.padding": pair("group", "paddingTop", "paddingBottom"),
    "group.shape": { ...shape, part: "group" },
    "first-child.shape": blockEdgeShape("first-child", "top"),
    "first-child.inner-corner.corner-size": blockEdgeShape("first-child", "bottom"),
    "last-child.shape": blockEdgeShape("last-child", "bottom"),
    "last-child.inner-corner.corner-size": blockEdgeShape("last-child", "top"),
    "cascading-menu-indicator.icon.color": style("chevron", "colour", "backgroundColor"),
    "cascading-menu-indicator.icon.size": style("chevron", "size", "width"),
  },
  list: {
    ...accessoryRules, ...dividerRules,
    ...textRules("overline"), ...textRules("leading-avatar-label"),
    ...paintedParts("leading-avatar"), ...paintedParts("leading-image"), ...paintedParts("leading-video"),
    "overline.opacity": opacity("overline", "color"),
    "top-space": edgePadding("container", "top"),
    "bottom-space": edgePadding("container", "bottom"),
    "divider.top-space": style("divider", "spacing", "marginBlockStart"),
    "divider.bottom-space": style("divider", "spacing", "marginBlockEnd"),
    "divider.leading-space": style("divider", "spacing", "marginInlineStart"),
    "divider.trailing-space": style("divider", "spacing", "marginInlineEnd"),
    "gap": { ...axisGap, probe: part => ({ part, style: "rowGap" }) },
  },
  "icon-button": {
    "leading-space": insetBetween("icon", "container", "left"),
    "trailing-space": insetBetween("icon", "container", "right"),
  },
  "navigation-rail": navigationRailRules,
  switch: {
    ...paintedParts("track"), ...paintedParts("handle"),
    "track.outline.color": style("track", "colour", "borderTopColor"),
    "track.outline.width": style("track", "size", "borderTopWidth"),
    "handle.elevation": { ...elevation, part: "handle" },
    "handle.shadow-color": { ...PROPERTY_TABLE["container.shadow-color"]!, part: "handle" },
    "indicator.offset": PROPERTY_TABLE["indicator.outline.offset"]!,
    "state-layer.shape": { ...shape, part: "state-layer" },
    "state-layer.size": style("state-layer", "size", "width"),
  },
  "bottom-sheet": paintedParts("drag-handle"),
  "side-sheet": pickerAndDialogRules,
};

const sheetCorner = (edge: "top" | "start" | "end"): PropertyRule => ({
  ...shape,
  probe: part => ({
    part,
    style: edge === "end" ? corners[1] : corners[0],
    corners: edge === "top" ? [corners[0], corners[1]]
      : edge === "end" ? [corners[1], corners[2]]
      : [corners[0], corners[3]],
  }),
});

const searchRules: Readonly<Record<string, PropertyRule>> = {
  ...textRules("input-text"),
  ...textRules("supporting-text"),
  "input-text.opacity": opacity("input-text", "color"),
  "supporting-text.opacity": opacity("supporting-text", "color"),
  "leading-icon.color": style("leading-icon", "colour", "color"),
  "leading-icon.size": box("leading-icon", "width"),
  "leading-icon.opacity": opacity("leading-icon", "color"),
  "trailing-icon.color": style("trailing-icon", "colour", "color"),
  "trailing-icon.size": box("trailing-icon", "width"),
  "trailing-icon.opacity": opacity("trailing-icon", "color"),
  "avatar.size": box("avatar", "width"),
  "avatar.shape": { ...shape, part: "avatar" },
  "avatar.opacity": opacity("avatar", "color"),
  "divider.color": style("divider", "colour", "backgroundColor"),
  "divider.height": box("divider", "height"),
  "background.color": style("surface", "colour", "backgroundColor"),
  "results.shape": { ...shape, part: "results" },
};

const tabRules: Readonly<Record<string, PropertyRule>> = {
  "divider.color": style("divider", "colour", "backgroundColor"),
  "divider.height": box("divider", "height"),
};

const headlineLabelRules: Readonly<Record<string, PropertyRule>> = textRules("headline", "label-text");

export function contextualPropertyFor(component: string, tail: string, match: TokenMatch): PropertyRule | undefined {
  if (component === "tabs") {
    const rule = tabRules[tail];
    if (rule) return rule;
  }
  if (component === "search") {
    const leaf = tail.replace(/^(?:contained|header)\./, "");
    const rule = searchRules[leaf] ?? searchRules[tail];
    if (rule) return rule;
  }
  if (component === "navigation-drawer" && Object.hasOwn(drawerHeadlineRules, tail)) {
    const rule = drawerHeadlineRules[tail];
    if (rule?.aspect === "typography") return rule;
  }
  if (component === "side-sheet" && tail === "divider.color") {
    return style("divider", "colour", "backgroundColor");
  }
  if (component === "side-sheet" && tail.startsWith("headline.")) {
    const rule = headlineLabelRules[tail];
    if (rule) return rule;
  }
  if ((component === "select" || component === "text-field") && match.scope !== "popup") {
    const stateRules = match.state === "focus-visible" ? focusedFieldRules
      : match.state === "disabled" ? disabledFieldRules : undefined;
    const rule = stateRules?.[tail] ?? fieldRules[tail];
    if (rule) return rule;
  }
  if (component === "navigation-rail" && match.group === "item") {
    if (match.orientation === "vertical") {
      const probe = directionalRailInsets[tail as keyof typeof directionalRailInsets];
      if (probe) return probe;
    }
    if (match.orientation === "horizontal" && match.scope === "full-width") {
      if (tail === "trailing-space") return horizontalRailTrailing;
      if (tail === "leading-space") return directionalRailInsets[tail];
    }
  }
  if (component === "switch" && !match.toggle && !match.group && (!match.state || match.state === "rest")) {
    // State-free dimensions describe a 20dp handle. Record both actual rest sizes.
    if (tail === "handle.width") return { part: "handle", aspect: "size", probe: part => ({ part, widthPair: "selected/rest" }) };
    if (tail === "handle.height") return { part: "handle", aspect: "size", probe: part => ({ part, heightPair: "selected/rest" }) };
  }
  if (component === "navigation-drawer" && tail === "container.height") return heightRatio("container", "root");
  if (component === "side-sheet" && tail === "container.height") return heightRatio("container", "viewport");
  if (tail === "container.shape") {
    if (component === "bottom-sheet") return sheetCorner("top");
    if (component === "side-sheet" && match.variant === "modal") return sheetCorner("start");
    // Start, LTR: the end edge is the right side. The standard sheet zeros it.
    if (component === "navigation-drawer") return sheetCorner("end");
  }
  const componentRule = componentProbeRules[component]?.[tail];
  if (componentRule) return componentRule;
  const subjects = nestedParts[component];
  if (!subjects) return;
  const direct = (component === "dialog" ? dividerRules[tail] : undefined) ?? pickerAndDialogRules[tail];
  if (direct) return direct;
  for (const subject of subjects) {
    if (!tail.startsWith(subject + ".")) continue;
    const leaf = tail.slice(subject.length + 1).replace(/^container\.outline\./, "outline.");
    const rule = (subject === "separator" ? separatorRules[tail] : undefined)
      ?? (component === "datepicker" ? dateLayers[leaf] : undefined)
      ?? pickerAndDialogRules[leaf] ?? PROPERTY_TABLE[leaf];
    if (rule) return { ...rule, part: rule.part === "container" || rule.part === "separator" ? subject : `${subject}.${rule.part}` };
  }
}

// These probes describe the paint and fixture geometry for their named components.
export const CHIP_PROPERTY_TABLE: Readonly<Record<string, PropertyRule>> = {
  "css-outline.color": style("container", "colour", "outlineColor"),
  "css-outline.width": style("container", "size", "outlineWidth"),
  "css-outline.opacity": opacity("container", "outlineColor"),
  "leading-icon.opacity": opacity("leading-icon", "color"),
  "trailing-icon.opacity": opacity("trailing-icon", "color"),
  "avatar.opacity": opacity("avatar", "color"),
  "avatar.size": box("avatar", "width"),
  "avatar.shape": { ...shape, part: "avatar" },
  "gap.horizontal": { part: "set", aspect: "spacing", probe: part => ({ part, style: "columnGap" }) },
  "leading-icon.size": box("leading-icon", "width"),
  "trailing-icon.size": box("trailing-icon", "width"),
};

export const RADIO_PROPERTY_TABLE: Readonly<Record<string, PropertyRule>> = {
  "stroke.color": style("icon", "colour", "borderTopColor"),
  "stroke.opacity": opacity("icon", "borderTopColor"),
  "state-layer.size": box("state-layer", "width"),
};

/** The published value as the matrix cites it: a colour keeps its role name in display form. */
export const displayValue = (value: string | null): string | null => {
  if (!value || !value.startsWith("md.sys.color.")) return value;
  return value.slice("md.sys.color.".length).split(/[-_]/).filter(Boolean)
    .map(part => part[0]!.toUpperCase() + part.slice(1)).join("");
};

/** A display label derived from the token id, never copied from an M3 page. */
export const propertyOf = (suffix: string): string => {
  const words = suffix.split(/[.-]/).filter(Boolean);
  return words.map((word, index) => (index === 0 ? word[0]!.toUpperCase() + word.slice(1) : word)).join(" ");
};
