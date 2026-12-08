import { LOADING_INDICATOR_DEFAULTS } from "../constants.js";
export const indicatorOutline = (shapes, frame, size) => {
    if (shapes.length === 0 || size <= 0)
        return [];
    const from = shapes[frame.index % shapes.length];
    const to = shapes[(frame.index + 1) % shapes.length];
    const samples = from.radii.length;
    let maxRadius = 0;
    for (const shape of shapes)
        maxRadius = Math.max(maxRadius, shape.maxRadius);
    const scale = (size * (LOADING_INDICATOR_DEFAULTS.INDICATOR_SIZE / LOADING_INDICATOR_DEFAULTS.SIZE)) / 2 / maxRadius;
    const center = size / 2;
    const rotation = (frame.rotation * Math.PI) / 180;
    const t = frame.progress;
    const points = [];
    for (let i = 0; i < samples; i++) {
        const r = (from.radii[i] + (to.radii[i] - from.radii[i]) * t) * scale;
        const a = (i / samples) * Math.PI * 2 + rotation;
        points.push({ x: center + Math.cos(a) * r, y: center + Math.sin(a) * r });
    }
    return points;
};
