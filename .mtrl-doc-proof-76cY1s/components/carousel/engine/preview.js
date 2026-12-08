import { CAROUSEL_VARIANTS } from "../constants.js";
import { isServerMount } from "../../../elements/lifecycle.js";
import { PREVIEW_STYLE } from "./slides.js";
const transformOf = (start, sign, vertical) => vertical ? `translate3d(0, ${start}px, 0)` : `translate3d(${start * sign}px, 0, 0)`;
const insetOf = (inset, vertical) => vertical ? `${inset}px 0` : `0 ${inset}px`;
const clipOf = (inset, vertical, corner) => inset > 0 ? `inset(${insetOf(inset, vertical)} round ${corner})` : "";
const previewItem = (index) => `[part="layer"] > [part="item"][data-index="${index}"]`;
const inlinePlacement = (start) => `inset-inline:auto!important;inset-inline-start:${start}px!important;transform:none!important`;
export const openingPreview = (alternate, records, index, vertical, configuredPrefix, authoredSize) => {
    const rules = [];
    if (!vertical) {
        for (const record of records) {
            const start = record.told?.[0];
            if (record.element?.parentNode && start !== undefined && Number.isFinite(start)) {
                rules.push(`${previewItem(record.index)}{${inlinePlacement(start)}}`);
            }
        }
    }
    if (alternate) {
        const prefix = configuredPrefix && /^[\w-]+$/.test(configuredPrefix) ? configuredPrefix : "mtrl";
        const position = alternate.stops.of(index, 0);
        const [first, last] = alternate.range(position);
        const place = alternate.place(position);
        const placement = { start: 0, inset: 0, fade: 1, offscreen: false };
        rules.push("@media (prefers-reduced-motion: reduce){");
        for (const record of records) {
            if (!record.element?.parentNode)
                continue;
            const occurrence = alternate.stops.bounds ? record.index
                : record.index + records.length * Math.round(((first + last) / 2 - record.index) / records.length);
            place(occurrence, placement);
            const { start, inset, fade, offscreen } = placement;
            const visible = occurrence >= first && occurrence <= last && !offscreen;
            const selector = previewItem(record.index);
            rules.push(`${selector}{`
                + `${vertical ? "height" : "width"}:${alternate.itemSize}px!important;`
                + `visibility:${visible ? "visible" : "hidden"}!important;`
                + `${vertical ? `transform:${transformOf(start, 1, true)}!important;` : `${inlinePlacement(start)};`}`
                + `clip-path:${clipOf(inset, vertical, `var(--${prefix}-carousel-corner)`) || "none"}!important;`
                + `--${prefix}-carousel-inset:${insetOf(inset, vertical)}!important;`
                + `--${prefix}-carousel-fade:${fade.toFixed(3)}!important}`);
        }
        rules.push("}");
    }
    if (!rules.length)
        return null;
    const style = document.createElement("style");
    style.setAttribute(PREVIEW_STYLE, authoredSize === undefined ? "" : String(authoredSize));
    style.textContent = rules.join("");
    return style;
};
export const serverCarouselSize = (host) => {
    if (!isServerMount(host))
        return undefined;
    const vertical = host.getAttribute("variant") === CAROUSEL_VARIANTS.FULL_SCREEN;
    const dimension = vertical ? host.style.height : host.style.width;
    const pixels = dimension?.match(/^(\d+(?:\.\d+)?)px$/)?.[1];
    if (pixels === undefined)
        return { size: vertical ? innerHeight : innerWidth };
    const authoredSize = Math.max(1, Math.round(Number(pixels)));
    return { size: authoredSize, authoredSize };
};
