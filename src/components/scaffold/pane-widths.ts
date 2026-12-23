import { PREFIX } from "../../core/config";
import { DEFAULT_BREAKPOINT_PROFILE, profileKey, type BreakpointProfile } from "../../core/layout/breakpoints";
import { warnDev } from "../../core/utils/warn";
import { planLayout } from "./geometry";
import { listDetail, resolveLayout, splitPane } from "./layouts";

export const WIDTHS_ATTRIBUTE = "data-scaffold-widths";
export const INITIAL_WIDTHS_ATTRIBUTE = "data-scaffold-initial-widths";
export const TWO_PANE_MIN_WIDTH = "two-pane-min-width";
export const FIXED_PANE_WIDTH = "fixed-pane-width";
export const EXTRA_WIDTH = "extra-width";
export const extraWidthOption = (): string => `--${PREFIX}-scaffold-extra-width-option`;

export interface PaneWidths {
  min?: number;
  fixed?: number;
}

/** Only bounded whole pixels reach the literal CSS queries. */
export const paneWidth = (value: unknown): number | undefined => {
  const width = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return typeof width === "number" && Number.isInteger(width) && width >= 1 && width <= 10_000
    ? width
    : undefined;
};

export const warnPaneWidth = (): void => warnDev("Scaffold", "pane widths must be whole pixels from 1 to 10000");

export const paneWidths = (min: unknown, fixed: unknown, warn = warnPaneWidth): PaneWidths | undefined => {
  const widths = { min: paneWidth(min), fixed: paneWidth(fixed) };
  if ((min !== undefined && widths.min === undefined) || (fixed !== undefined && widths.fixed === undefined)) warn();
  return widths.min === undefined && widths.fixed === undefined ? undefined : widths;
};

/** The width rules may share a style root with scaffolds using other profiles. */
export const widthKey = ({ min, fixed }: PaneWidths, breakpoints: BreakpointProfile): string =>
  `${min ?? 0}-${fixed ?? 0}:${profileKey(breakpoints)}`;

/** Parses a `data-scaffold-widths` attribute with or without the profile suffix back into `PaneWidths`. */
export const parseWidthsAttr = (attr: string | null): PaneWidths | undefined => {
  if (!attr) return undefined;
  const [rawMin, rawFixed] = attr.split(":", 1)[0]!.split("-");
  const min = Number(rawMin);
  const fixed = Number(rawFixed);
  const widths: PaneWidths = {
    ...(Number.isInteger(min) && min > 0 ? { min } : {}),
    ...(Number.isInteger(fixed) && fixed > 0 ? { fixed } : {}),
  };
  return widths.min === undefined && widths.fixed === undefined ? undefined : widths;
};

/**
 * Minimum frame width at which two panes first fit without a leading rail.
 * Used by adaptive navigation in the medium window size class: when the frame
 * reaches this width, a bottom bar lets two panes fit side by side; below it,
 * a single pane uses the collapsed rail. Depends only on static layout/config
 * (never on live `__panes` width) so toggling the rail cannot oscillate.
 */
export const mediumTwoPaneThreshold = (
  layout: string,
  widths?: PaneWidths,
  breakpoints: BreakpointProfile = DEFAULT_BREAKPOINT_PROFILE,
): number => planLayout(resolveLayout(layout), widths, breakpoints).navigationCutoff;

/** The untransformed content width tested by the scaffold's container queries. */
export const frameLayoutWidth = (frame: HTMLElement): number => {
  const style = frame.ownerDocument.defaultView?.getComputedStyle(frame);
  if (!style) return frame.clientWidth;
  const width = Number.parseFloat(style.width);
  if (!Number.isFinite(width)) return frame.clientWidth;
  if (style.boxSizing !== "border-box") return width;
  return width - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
    - Number.parseFloat(style.borderLeftWidth) - Number.parseFloat(style.borderRightWidth);
};

const COLUMN = "minmax(0,1fr)";

/** The same scoped rules for a constructed sheet and the served shadow root. */
export const paneWidthRules = (
  widths: PaneWidths,
  navigation = true,
  breakpoints: BreakpointProfile = DEFAULT_BREAKPOINT_PROFILE,
): string => {
  const BLOCK = `${PREFIX}-scaffold`;
  const P = `--${PREFIX}-scaffold`;
  const min = widths.min ?? breakpoints.expanded;
  const scope = `.${BLOCK}[${WIDTHS_ATTRIBUTE}="${widthKey(widths, breakpoints)}"]`;
  const areaPart = `>.${BLOCK}__area`;
  const frameQuery = (width: number, rules: string): string => `@container ${BLOCK}-frame (width>=${width}px){${rules}}`;
  const panesQuery = (width: number, rules: string): string => `@container ${BLOCK}-panes (width>=${width}px){${rules}}`;
  const splitMin = widths.min ?? breakpoints.medium;
  const splitArea = `${scope}[data-layout="split-pane"]${areaPart}`;
  const splitDecl = `${splitArea}{${P}-split-two:block;${P}-split-handle:flex;${P}-split-fits:1px;${P}-split-still:none;${P}-split-columns:subgrid;${P}-split-user-columns:var(${P}-user-width) 24px ${COLUMN};` +
    `${P}-pane-cols-split:4;${P}-col-second-split:var(${P}-col-second-two,2)}`;
  const splitLargeRule = frameQuery(Math.max(splitMin, breakpoints.large), `${splitArea}{${P}-pane-cols-split:6}`);
  const third = (area: string, cutoff: number): string =>
    frameQuery(Math.max(breakpoints["extra-large"], cutoff), `${area}{${P}-third-animation:${BLOCK}-extra-fit}`);
  const extraFitRules = third(`${scope}[data-extra-open]:not([data-layout="split-pane"])${areaPart}`, min) +
    third(`${scope}[data-extra-open][data-layout="split-pane"]${areaPart}`, splitMin);
  const extraSplitRule = (splitMin === min ? "" : frameQuery(splitMin, splitDecl)) + splitLargeRule;
  // Adaptive navigation in the medium window size class follows the exact frame
  // width at which two panes first fit without the rail, matching factory and element.
  const fixedNavMin = planLayout(listDetail, widths, breakpoints).navigationCutoff;
  const splitNavMin = planLayout(splitPane, widths, breakpoints).navigationCutoff;
  const navNonSplit = `${scope}[data-navigation="auto"]:not([data-layout="split-pane"],[data-layout="feed"],[data-layout="single-pane"])`;
  const navSplit = `${scope}[data-navigation="auto"][data-layout="split-pane"]`;
  const navRules = !navigation ? "" :
    (fixedNavMin < breakpoints.expanded
      ? `@container ${BLOCK}-frame (${Math.max(breakpoints.medium, fixedNavMin)}px<=width<${breakpoints.expanded}px){${navNonSplit}>.${BLOCK}__leading{display:none}${navNonSplit}>.${BLOCK}__bottom{display:block}}`
      : "") +
    (splitNavMin > breakpoints.medium
      ? `@container ${BLOCK}-frame (${breakpoints.medium}px<=width<${Math.min(breakpoints.expanded, splitNavMin)}px){${navSplit}>.${BLOCK}__bottom{display:none}${navSplit}>.${BLOCK}__leading{display:block}}`
      : "");
  if (widths.fixed === undefined) {
    // The stock fit queries still apply. Only the frame's eligibility moves.
    const flags = (width: 360 | 412, on: boolean): string =>
      `${P}-fixed-${width}:${on ? `${width}px` : "initial"};` +
      `${P}-resized-${width}:${on ? `var(${P}-user-width,${width}px)` : "initial"};` +
      `${P}-collapsed-${width}:${on ? "none" : "initial"};` +
      `${P}-two-${width}:${on ? "block" : "initial"};` +
      `${P}-handle-${width}:${on ? "flex" : "initial"};` +
      `${P}-fits-${width}:${on ? "1px" : "initial"};` +
      `${P}-still-${width}:${on ? "none" : "initial"};` +
      `${P}-col-second-${width}:${on ? `var(${P}-col-second-two,2)` : "initial"};` +
      `${P}-pane-cols-${width}-fixed:${on ? "4" : "initial"};` +
      `${P}-pane-cols-${width}-flex:${on ? (width === 412 ? "8" : "4") : "initial"}`;
    const fixedArea = `${scope}:not([data-layout="split-pane"])${areaPart}`;
    return frameQuery(min, `${fixedArea}{${flags(360, true)}}${splitMin === min ? splitDecl : ""}`) +
      frameQuery(Math.max(min, breakpoints.large), `${fixedArea}{${flags(360, false)};${flags(412, true)}}`) +
      extraSplitRule + extraFitRules + navRules;
  }

  const fixedScope = `${scope}:not([data-layout="split-pane"])`;
  const fixedArea = fixedScope + areaPart;
  const grid = `${fixedArea}>.${BLOCK}__panes>.${BLOCK}__grid`;
  const rGrid = `${fixedScope}[data-resizable]${areaPart}>.${BLOCK}__panes>.${BLOCK}__grid`;
  const width = `${P}-width-override`;
  const two = `${P}-width-two`;
  const handle = `${P}-width-handle`;
  const fit = `${P}-width-fit`;
  const still = `${P}-width-still`;
  const columns = `${P}-width-columns`;
  const rcolumns = `${P}-width-rcolumns`;
  const resized = `${P}-width-resized`;
  const collapsed = `${P}-width-collapsed`;
  const colSecond = `${P}-width-col-second`;
  const colsFixed = `${P}-width-cols-fixed`;
  const colsFlex = `${P}-width-cols-flex`;
  return `${fixedArea}{${width}:initial;${two}:initial;${handle}:initial;${fit}:initial;${still}:initial;${colSecond}:initial;${resized}:initial;${collapsed}:initial;${colsFixed}:initial;${colsFlex}:initial;${columns}:${COLUMN} var(${width});${rcolumns}:${COLUMN} 24px var(${resized})}` +
    `${scope}:is([data-layout="list-detail"],[data-supporting="leading"])${areaPart}{${columns}:var(${width}) ${COLUMN};${rcolumns}:var(${resized}) 24px ${COLUMN}}` +
    frameQuery(min, `${fixedArea}{${width}:${widths.fixed}px;${two}:block;${handle}:flex;${fit}:1px;${still}:none;${colSecond}:var(${P}-col-second-two,2);${resized}:var(${P}-user-width,${widths.fixed}px);${collapsed}:none;${colsFixed}:4;${colsFlex}:4}${splitMin === min ? splitDecl : ""}`) +
    frameQuery(Math.max(min, breakpoints.large), `${fixedArea}{${colsFlex}:8}`) +
    panesQuery(widths.fixed + 24 + 320,
      `${grid}{grid-template-columns:var(${P}-third-grid,var(${columns},${COLUMN}));${P}-col-second:var(${colSecond},1)}` +
      `${grid}>:is(.${BLOCK}__pane:not(.${BLOCK}__pane--extra),.${BLOCK}__pane-bar){display:var(${P}-third-display,var(${two},var(${P}-one)));${P}-width-motion:var(${still})}` +
      `${grid}>.${BLOCK}__pane--list,${grid}>.${BLOCK}__pane--supporting{${P}-pane-columns:var(${P}-third-columns,var(${colsFixed},var(${P}-columns)))}` +
      `${grid}>.${BLOCK}__pane--detail,${grid}>.${BLOCK}__pane--main{${P}-pane-columns:var(${P}-third-columns,var(${colsFlex},var(${P}-columns)))}` +
      `${grid}>.${BLOCK}__state{${P}-fit:var(${fit},0);block-size:var(${P}-fit)}` +
      `${rGrid}{column-gap:0;grid-template-columns:var(${rcolumns},${COLUMN}) var(${P}-third-drag-tail,);${P}-collapsed-pane-display:var(${collapsed},var(${P}-one))}` +
      `${rGrid}>.${BLOCK}__handle{display:var(${handle},none);grid-column:2;grid-row:2}`) +
    extraSplitRule + extraFitRules + navRules;
};
