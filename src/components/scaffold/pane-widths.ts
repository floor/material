import { PREFIX } from "../../core/config";
import { warnDev } from "../../core/utils/warn";

export const WIDTHS_ATTRIBUTE = "data-scaffold-widths";
export const TWO_PANE_MIN_WIDTH = "two-pane-min-width";
export const FIXED_PANE_WIDTH = "fixed-pane-width";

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

export const widthKey = ({ min, fixed }: PaneWidths): string => `${min ?? 0}-${fixed ?? 0}`;

const BLOCK = `${PREFIX}-scaffold`;
const P = `--${PREFIX}-scaffold`;
const COLUMN = "minmax(0,1fr)";

/** The same scoped rules for a constructed sheet and the served shadow root. */
export const paneWidthRules = (widths: PaneWidths): string => {
  const min = widths.min ?? 840;
  const scope = `.${BLOCK}[${WIDTHS_ATTRIBUTE}="${widthKey(widths)}"]`;
  const areaPart = `>.${BLOCK}__area`;
  const query = (width: number, rules: string): string => `@container(width>=${width}px){${rules}}`;
  const splitMin = widths.min ?? 600;
  const splitArea = `${scope}[data-layout="split-pane"]${areaPart}`;
  const splitDecl = `${splitArea}{${P}-split-two:block;${P}-split-handle:flex;${P}-split-fits:1px;${P}-split-still:none;${P}-split-columns:subgrid;${P}-split-user-columns:var(${P}-user-width) 24px ${COLUMN};${P}-pane-cols-split:4}`;
  const splitLargeRule = query(Math.max(splitMin, 1200), `${splitArea}{${P}-pane-cols-split:6}`);
  const extraSplitRule = (splitMin === min ? "" : query(splitMin, splitDecl)) + splitLargeRule;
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
      `${P}-pane-cols-${width}-fixed:${on ? "4" : "initial"};` +
      `${P}-pane-cols-${width}-flex:${on ? (width === 412 ? "8" : "4") : "initial"}`;
    const fixedArea = `${scope}:not([data-layout="split-pane"])${areaPart}`;
    return query(min, `${fixedArea}{${flags(360, true)}}${splitMin === min ? splitDecl : ""}`) +
      query(Math.max(min, 1200), `${fixedArea}{${flags(360, false)};${flags(412, true)}}`) +
      extraSplitRule;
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
  const colsFixed = `${P}-width-cols-fixed`;
  const colsFlex = `${P}-width-cols-flex`;
  return `${fixedArea}{${width}:initial;${two}:initial;${handle}:initial;${fit}:initial;${still}:initial;${resized}:initial;${collapsed}:initial;${colsFixed}:initial;${colsFlex}:initial;${columns}:${COLUMN} var(${width});${rcolumns}:${COLUMN} 24px var(${resized})}` +
    `${scope}:is([data-layout="list-detail"],[data-supporting="leading"])${areaPart}{${columns}:var(${width}) ${COLUMN};${rcolumns}:var(${resized}) 24px ${COLUMN}}` +
    query(min, `${fixedArea}{${width}:${widths.fixed}px;${two}:block;${handle}:flex;${fit}:1px;${still}:none;${resized}:var(${P}-user-width,${widths.fixed}px);${collapsed}:none;${colsFixed}:4;${colsFlex}:4}${splitMin === min ? splitDecl : ""}`) +
    query(Math.max(min, 1200), `${fixedArea}{${colsFlex}:8}`) +
    query(widths.fixed + 24 + 320,
      `${grid}{grid-template-columns:var(${columns},${COLUMN})}` +
      `${grid}>.${BLOCK}__pane{display:var(${two},var(${P}-one));${P}-width-motion:var(${still})}` +
      `${grid}>.${BLOCK}__pane--list,${grid}>.${BLOCK}__pane--supporting{${P}-pane-columns:var(${colsFixed},var(${P}-columns))}` +
      `${grid}>.${BLOCK}__pane--detail,${grid}>.${BLOCK}__pane--main{${P}-pane-columns:var(${colsFlex},var(${P}-columns))}` +
      `${grid}>.${BLOCK}__state{${P}-fit:var(${fit},0);block-size:var(${P}-fit)}` +
      `${rGrid}{column-gap:0;grid-template-columns:var(${rcolumns},${COLUMN});${P}-collapsed-pane-display:var(${collapsed},var(${P}-one))}` +
      `${rGrid}>.${BLOCK}__handle{display:var(${handle},none);grid-column:2;grid-row:1}`) +
    extraSplitRule;
};
