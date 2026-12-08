import { indicatorOutline } from "./outline.js";
export const loadingFirstFrame = (doc, size, shapes, frame) => {
    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("data-mtrl-first-frame", "");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
    svg.setAttribute("style", "position:absolute;inset-block-start:0;inset-inline-start:0;pointer-events:none");
    const points = indicatorOutline(shapes, frame, size);
    if (points.length === 0)
        return svg;
    const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(3)} ${point.y.toFixed(3)}`).join("") + "Z");
    path.setAttribute("fill", "currentColor");
    svg.appendChild(path);
    return svg;
};
