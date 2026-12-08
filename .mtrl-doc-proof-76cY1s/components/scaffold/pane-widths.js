import { PREFIX } from "../../core/config.js";
import { warnDev } from "../../core/utils/warn.js";
export const WIDTHS_ATTRIBUTE = "data-scaffold-widths";
export const TWO_PANE_MIN_WIDTH = "two-pane-min-width";
export const FIXED_PANE_WIDTH = "fixed-pane-width";
export const EXTRA_WIDTH = "extra-width";
export const EXTRA_WIDTH_OPTION = `--${PREFIX}-scaffold-extra-width-option`;
export const paneWidth = (value) => {
    const width = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
    return typeof width === "number" && Number.isInteger(width) && width >= 1 && width <= 10000
        ? width
        : undefined;
};
export const warnPaneWidth = () => warnDev("Scaffold", "pane widths must be whole pixels from 1 to 10000");
export const paneWidths = (min, fixed, warn = warnPaneWidth) => {
    const widths = { min: paneWidth(min), fixed: paneWidth(fixed) };
    if ((min !== undefined && widths.min === undefined) || (fixed !== undefined && widths.fixed === undefined))
        warn();
    return widths.min === undefined && widths.fixed === undefined ? undefined : widths;
};
export const widthKey = ({ min, fixed }) => `${min ?? 0}-${fixed ?? 0}`;
export const parseWidthsAttr = (attr) => {
    if (!attr)
        return undefined;
    const [rawMin, rawFixed] = attr.split("-");
    const min = Number(rawMin);
    const fixed = Number(rawFixed);
    const widths = {
        ...(Number.isInteger(min) && min > 0 ? { min } : {}),
        ...(Number.isInteger(fixed) && fixed > 0 ? { fixed } : {}),
    };
    return widths.min === undefined && widths.fixed === undefined ? undefined : widths;
};
export const mediumTwoPaneThreshold = (layout, widths) => {
    if (layout === "feed" || layout === "single-pane")
        return Infinity;
    if (layout === "split-pane")
        return Math.max(widths?.min ?? 600, 488);
    const min = widths?.min ?? 840;
    const fixed = widths?.fixed ?? 360;
    return Math.max(min, fixed + 392);
};
export const frameLayoutWidth = (frame) => {
    const style = frame.ownerDocument.defaultView?.getComputedStyle(frame);
    if (!style)
        return frame.clientWidth;
    const width = Number.parseFloat(style.width);
    if (!Number.isFinite(width))
        return frame.clientWidth;
    if (style.boxSizing !== "border-box")
        return width;
    return width - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
        - Number.parseFloat(style.borderLeftWidth) - Number.parseFloat(style.borderRightWidth);
};
const BLOCK = `${PREFIX}-scaffold`;
const P = `--${PREFIX}-scaffold`;
const COLUMN = "minmax(0,1fr)";
export const paneWidthRules = (widths, navigation = true) => {
    const min = widths.min ?? 840;
    const scope = `.${BLOCK}[${WIDTHS_ATTRIBUTE}="${widthKey(widths)}"]`;
    const areaPart = `>.${BLOCK}__area`;
    const query = (width, rules) => `@container(width>=${width}px){${rules}}`;
    const splitMin = widths.min ?? 600;
    const splitArea = `${scope}[data-layout="split-pane"]${areaPart}`;
    const splitDecl = `${splitArea}{${P}-split-two:block;${P}-split-handle:flex;${P}-split-fits:1px;${P}-split-still:none;${P}-split-columns:subgrid;${P}-split-user-columns:var(${P}-user-width) 24px ${COLUMN};` +
        `${P}-pane-cols-split:4;${P}-col-second-split:var(${P}-col-second-two,2)}`;
    const splitLargeRule = query(Math.max(splitMin, 1200), `${splitArea}{${P}-pane-cols-split:6}`);
    const third = (area, cutoff) => query(Math.max(1600, cutoff), `${area}{${P}-third-animation:${BLOCK}-extra-fit}`);
    const extraFitRules = third(`${scope}[data-extra-open]:not([data-layout="split-pane"])${areaPart}`, min) +
        third(`${scope}[data-extra-open][data-layout="split-pane"]${areaPart}`, splitMin);
    const extraSplitRule = (splitMin === min ? "" : query(splitMin, splitDecl)) + splitLargeRule;
    const fixedNavMin = Math.max(min, (widths.fixed ?? 360) + 392);
    const splitNavMin = Math.max(splitMin, 488);
    const navNonSplit = `${scope}[data-navigation="auto"]:not([data-layout="split-pane"],[data-layout="feed"],[data-layout="single-pane"])`;
    const navSplit = `${scope}[data-navigation="auto"][data-layout="split-pane"]`;
    const navRules = !navigation ? "" :
        (fixedNavMin < 840
            ? `@container(${Math.max(600, fixedNavMin)}px<=width<840px){${navNonSplit}>.${BLOCK}__leading{display:none}${navNonSplit}>.${BLOCK}__bottom{display:block}}`
            : "") +
            (splitNavMin > 600
                ? `@container(600px<=width<${Math.min(840, splitNavMin)}px){${navSplit}>.${BLOCK}__bottom{display:none}${navSplit}>.${BLOCK}__leading{display:block}}`
                : "");
    if (widths.fixed === undefined) {
        const flags = (width, on) => `${P}-fixed-${width}:${on ? `${width}px` : "initial"};` +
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
        return query(min, `${fixedArea}{${flags(360, true)}}${splitMin === min ? splitDecl : ""}`) +
            query(Math.max(min, 1200), `${fixedArea}{${flags(360, false)};${flags(412, true)}}`) +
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
        query(min, `${fixedArea}{${width}:${widths.fixed}px;${two}:block;${handle}:flex;${fit}:1px;${still}:none;${colSecond}:var(${P}-col-second-two,2);${resized}:var(${P}-user-width,${widths.fixed}px);${collapsed}:none;${colsFixed}:4;${colsFlex}:4}${splitMin === min ? splitDecl : ""}`) +
        query(Math.max(min, 1200), `${fixedArea}{${colsFlex}:8}`) +
        query(widths.fixed + 24 + 320, `${grid}{grid-template-columns:var(${P}-third-grid,var(${columns},${COLUMN}));${P}-col-second:var(${colSecond},1)}` +
            `${grid}>:is(.${BLOCK}__pane:not(.${BLOCK}__pane--extra),.${BLOCK}__pane-bar){display:var(${P}-third-display,var(${two},var(${P}-one)));${P}-width-motion:var(${still})}` +
            `${grid}>.${BLOCK}__pane--list,${grid}>.${BLOCK}__pane--supporting{${P}-pane-columns:var(${P}-third-columns,var(${colsFixed},var(${P}-columns)))}` +
            `${grid}>.${BLOCK}__pane--detail,${grid}>.${BLOCK}__pane--main{${P}-pane-columns:var(${P}-third-columns,var(${colsFlex},var(${P}-columns)))}` +
            `${grid}>.${BLOCK}__state{${P}-fit:var(${fit},0);block-size:var(${P}-fit)}` +
            `${rGrid}{column-gap:0;grid-template-columns:var(${rcolumns},${COLUMN}) var(${P}-third-drag-tail,);${P}-collapsed-pane-display:var(${collapsed},var(${P}-one))}` +
            `${rGrid}>.${BLOCK}__handle{display:var(${handle},none);grid-column:2;grid-row:2}`) +
        extraSplitRule + extraFitRules + navRules;
};
