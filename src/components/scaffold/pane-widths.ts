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
  const area = scope + areaPart;
  const query = (width: number, rules: string): string => `@container(width>=${width}px){${rules}}`;
  if (widths.fixed === undefined) {
    // The stock fit queries still apply. Only the frame's eligibility moves.
    const flags = (width: 360 | 412, on: boolean): string =>
      `${P}-fixed-${width}:${on ? `${width}px` : "initial"};` +
      `${P}-two-${width}:${on ? "block" : "initial"};` +
      `${P}-fits-${width}:${on ? "1px" : "initial"};` +
      `${P}-still-${width}:${on ? "none" : "initial"}`;
    return query(min, `${area}{${flags(360, true)}}`) +
      query(Math.max(min, 1200), `${area}{${flags(360, false)};${flags(412, true)}}`);
  }

  const grid = `${area}>.${BLOCK}__panes>.${BLOCK}__grid`;
  const width = `${P}-width-override`;
  const two = `${P}-width-two`;
  const fit = `${P}-width-fit`;
  const still = `${P}-width-still`;
  const columns = `${P}-width-columns`;
  return `${area}{${width}:initial;${two}:initial;${fit}:initial;${still}:initial;${columns}:${COLUMN} var(${width})}` +
    `${scope}:is([data-layout="list-detail"],[data-supporting="leading"])${areaPart}{${columns}:var(${width}) ${COLUMN}}` +
    query(min, `${area}{${width}:${widths.fixed}px;${two}:block;${fit}:1px;${still}:none}`) +
    query(widths.fixed + 24 + 320,
      `${grid}{grid-template-columns:var(${columns},${COLUMN})}` +
      `${grid}>.${BLOCK}__pane{display:var(${two},var(${P}-one));${P}-width-motion:var(${still})}` +
      `${grid}>.${BLOCK}__state{${P}-fit:var(${fit},0);block-size:var(${P}-fit)}`);
};
