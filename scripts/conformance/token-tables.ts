import type { Aspect, Probe, SpecReference } from "./matrix-types";

export type TokenState = "rest" | "hover" | "focus-visible" | "pressed" | "dragged" | "disabled";
export type TokenMatch = {
  group?: string;
  orientation?: "horizontal" | "vertical";
  scope?: "modal" | "full-width" | "no-label" | "short" | "on-scroll" | "with-subtitle" | "detached" | "with-icon" | "with-leading-icon" | "with-trailing-icon" | "with-avatar";
  emphasis?: "lowered";
  variant?: string;
  size?: string;
  state?: TokenState;
  toggle?: "selected" | "unselected";
};

export type ComponentTables = {
  /** Token parts name Case.parts entries. Qualify by group, orientation, scope and state or by variant and emphasis. */
  parts: Record<string, string>;
  /** Omitted state means rest. Toggle, orientation, scope and emphasis must match exactly. */
  cases: Array<{ match: TokenMatch; fixtureCase: string }>;
  /** Shared probe rules for properties implemented with a different CSS primitive. */
  propertyAliases?: Record<string, string>;
  /** Optional suffixes the component cannot map safely with the current fixtures. */
  manual?: Array<{ suffix: string; reason: string }>;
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

/** Rules for the property tail after group, variant, size, state and toggle are removed. */
export const PROPERTY_TABLE: Readonly<Record<string, PropertyRule>> = {
  color: containerColour,
  "container.color": containerColour,
  "container.shadow-color": {
    part: "container", aspect: "colour", probe: part => ({ part, style: "boxShadow", shadowColour: true }),
  },
  "label-text.color": labelColour,
  "title.color": style("title", "colour", "color"),
  "subtitle.color": style("subtitle", "colour", "color"),
  "icon.color": iconColour,
  "leading-icon.color": style("leading-icon", "colour", "color"),
  "trailing-icon.color": style("trailing-icon", "colour", "color"),
  "state-layer.color": style("state-layer", "colour", "backgroundColor"),
  "outline.color": style("container", "colour", "borderTopColor"),
  "outline.width": style("container", "size", "borderTopWidth"),
  "css-outline.color": style("container", "colour", "outlineColor"),
  "css-outline.width": style("container", "size", "outlineWidth"),
  "css-outline.opacity": opacity("container", "outlineColor"),
  "stroke.color": style("icon", "colour", "borderTopColor"),
  "stroke.opacity": opacity("icon", "borderTopColor"),
  "indicator.color": style("container", "focus", "outlineColor"),
  "indicator.thickness": style("container", "focus", "outlineWidth"),
  "indicator.outline.offset": style("container", "focus", "outlineOffset"),
  "container.opacity": opacity("container"),
  "label-text.opacity": opacity("label-text", "color"),
  "icon.opacity": opacity("icon", "color"),
  "state-layer.opacity": opacity("state-layer"),
  "state-layer.size": box("state-layer", "width"),
  "leading-icon.opacity": opacity("leading-icon", "color"),
  "trailing-icon.opacity": opacity("trailing-icon", "color"),
  "avatar.opacity": opacity("avatar", "color"),
  "avatar.size": box("avatar", "width"),
  "avatar.shape": { ...shape, part: "avatar" },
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
  height: box("container", "height"),
  width: box("container", "width"),
  size: box("container", "width"),
  "container.height": box("container", "height"),
  "container.width": box("container", "width"),
  "container.size": box("container", "width"),
  "icon.size": box("icon", "width"),
  "leading-icon.size": box("leading-icon", "width"),
  "trailing-icon.size": box("trailing-icon", "width"),
  "padding-left": leadingSpace,
  "padding-right": trailingSpace,
  "padding-top": style("container", "spacing", "paddingTop"),
  "padding-bottom": style("container", "spacing", "paddingBottom"),
  "leading-space": leadingSpace,
  "trailing-space": trailingSpace,
  "icon-label-space": gap,
  space: gap,
  gap,
  "between-space": {
    ...gap,
    probe: (part, { group }) => ({ part, style: group === "menu-item" ? "rowGap" : "columnGap" }),
  },
  "label-text": labelSize,
  "label-text.font": style("label-text", "typography", "fontFamily"),
  "title.font": style("title", "typography", "fontSize"),
  "subtitle.font": style("subtitle", "typography", "fontSize"),
  "label-text.size": labelSize,
  "label-text.weight": style("label-text", "typography", "fontWeight"),
  "label-text.line-height": style("label-text", "typography", "lineHeight"),
  "label-text.tracking": style("label-text", "typography", "letterSpacing"),
  elevation,
  "container.elevation": elevation,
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
