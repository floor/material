import { PREFIX } from "../../core/config";
import { FIXED_FLEX_MIN, PANE_GAP, type LayoutGeometry } from "./geometry";
import { breakpointPx } from "./layouts";

export const LAYOUT_ATTRIBUTE = "data-scaffold-layout";
export const ORDINAL_ATTRIBUTE = "data-scaffold-ordinal";
export const SELECTED_ORDINAL_ATTRIBUTE = "data-scaffold-selected";
export const PANE_NAME_ATTRIBUTE = "data-scaffold-pane";

export interface LayoutRules {
  readonly key: string;
  readonly css: string;
}

/** Rules for a custom fixed-and-flexible pair. Only ordinal geometry reaches CSS. */
export function layoutRules(plan: LayoutGeometry): LayoutRules {
  const { resize, twoPaneMin } = plan;
  if (resize?.kind !== "fixed" || twoPaneMin === null) throw new TypeError("Custom scaffold geometry needs a fixed and a flexible pane");
  const fixed = resize.controlled;
  const width = plan.fixedWidths[fixed]!;
  const fit = plan.rows[0]![1]!.fit;
  const stacked = plan.rows.map(rows => rows[0]!.stacked[0]);
  const medium = breakpointPx("medium", 600);
  const expanded = breakpointPx("expanded", 840);
  const large = breakpointPx("large", 1200);
  const navigation = plan.navigationCutoff < expanded ? Math.max(medium, plan.navigationCutoff) : undefined;
  const bands = [
    ...(twoPaneMin < large ? [{ min: twoPaneMin, max: large, width: width.standard, fit: fit.standard, flexColumns: 4 }] : []),
    { min: Math.max(twoPaneMin, large), max: null, width: width.large, fit: fit.large, flexColumns: 8 },
  ];
  // These are the literal inputs to the emitted rules. Labels, pane names,
  // and dormant size bands cannot change the key.
  const key = [PREFIX, fixed, navigation ?? "none", ...stacked.map(stack => !stack ? "hide" : stack.requiresReflow ? "option" : "stack"),
    ...bands.map(band => `${band.min}-${band.width}-${band.fit}`)].join("_");
  const block = `${PREFIX}-scaffold`;
  const property = `--${PREFIX}-scaffold`;
  const scope = `.${block}[${LAYOUT_ATTRIBUTE}="${key}"]`;
  const gridPath = `>.${block}__area>.${block}__panes>.${block}__grid`;
  const grid = scope + gridPath;
  const resizable = `${scope}[data-resizable]${gridPath}`;
  const handle = `>.${block}__handle`;
  const part = (ordinal: number): string => `[${ORDINAL_ATTRIBUTE}="${ordinal}"]`;
  const frame = (query: string, rules: string): string => `@container ${block}-frame (${query}){${rules}}`;
  const column = "minmax(0,1fr)";
  const rows = "auto minmax(0,1fr) auto";
  const offset = `${property}-row-offset`;
  const layout = `${property}-layout`;
  const css = [
    `${grid}{${layout}-two:initial;${layout}-fit-rows:initial;${layout}-unstack:initial;${layout}-stack-rows:initial;${layout}-motion:initial;grid-template-columns:${column};grid-template-rows:var(${layout}-fit-rows,var(${layout}-stack-rows,${rows}))}`,
    // Let the factory observe a sheet dropping out after a same-size move to another root.
    `${grid}>.${block}__state{inline-size:calc(var(${property}-step) + 1px)}`,
    `${grid}>[${ORDINAL_ATTRIBUTE}]{${layout}-one:initial;${layout}-stack-offset:initial;display:var(${layout}-two,var(${layout}-one,none));grid-column:1;${offset}:var(${layout}-unstack,var(${layout}-stack-offset,0));transition:var(${layout}-motion,var(${property}-motion))}`,
    `${resizable}${handle}{display:none}`,
  ];
  for (const [selected, stack] of stacked.entries()) {
    const selection = `${scope}[${SELECTED_ORDINAL_ATTRIBUTE}="${selected}"]`;
    css.push(`${selection}${gridPath}>${part(selected)}{${layout}-one:block}`);
    if (stack) {
      const stacking = `${selection}${stack.requiresReflow ? "[data-reflow]" : ""}${gridPath}`;
      css.push(`${stacking}{${layout}-stack-rows:repeat(2,${rows})}`,
        `${stacking}>${part(stack.ordinal)}{${layout}-one:block}`,
        `${stacking}>${part(1)}{${layout}-stack-offset:3}`);
    }
    const cell = `>.${block}__pane${part(selected)}`;
    css.push(`${grid}:has(>.${block}__pane-bar--top${part(selected)})${cell}{grid-row-start:calc(2 + var(${offset},0))}`,
      `${grid}:has(>.${block}__pane-bar--bottom${part(selected)})${cell}{grid-row-end:calc(3 + var(${offset},0))}`);
  }
  for (const band of bands) {
    const fixedWidth = `${band.width}px`;
    const userWidth = `clamp(0px,var(${property}-user-width,${fixedWidth}),calc(100% - ${PANE_GAP + FIXED_FLEX_MIN}px))`;
    const columns = fixed === 0 ? `${fixedWidth} ${column}` : `${column} ${fixedWidth}`;
    const resizeColumns = fixed === 0 ? `${userWidth} ${PANE_GAP}px ${column}` : `${column} ${PANE_GAP}px ${userWidth}`;
    const collapsed = `${scope}[data-resizable][data-collapsed="true"]${gridPath}`;
    const hitSide = fixed === 0 ? "start" : "end";
    const paddingSide = fixed === 0 ? "end" : "start";
    const fitted = `${grid}{${layout}-two:block;${layout}-fit-rows:${rows};${layout}-unstack:0;${layout}-motion:none;grid-template-columns:${columns}}` +
      `${grid}>${part(1)}{grid-column:2}` +
      `${grid}>.${block}__pane${part(fixed)}{${property}-pane-columns:4}` +
      `${grid}>.${block}__pane${part(1 - fixed)}{${property}-pane-columns:${band.flexColumns}}` +
      `${grid}>.${block}__state{${property}-fit:1px;block-size:1px}` +
      `${resizable}{column-gap:0;grid-template-columns:${resizeColumns}}` +
      `${resizable}>${part(1)}{grid-column:3}` +
      `${resizable}${handle}{display:flex;grid-column:2;grid-row:2}` +
      `${collapsed}>${part(fixed)}{display:none}` +
      `${collapsed}${handle}{justify-self:${hitSide};margin-inline:0;box-sizing:border-box;padding-inline-${paddingSide}:${PANE_GAP}px}`;
    const eligibility = band.max === null ? `width>=${band.min}px` : `${band.min}px<=width<${band.max}px`;
    css.push(frame(eligibility, `@container ${block}-panes (width>=${band.fit}px){${fitted}}`));
  }
  if (navigation !== undefined) {
    const nav = `${scope}[data-navigation="auto"]`;
    css.push(frame(`${navigation}px<=width<${expanded}px`, `${nav}>.${block}__leading{display:none}${nav}>.${block}__bottom{display:block}`));
  }
  return { key, css: css.join("") };
}
