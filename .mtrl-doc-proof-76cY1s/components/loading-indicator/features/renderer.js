import { createCanvasContext, updateCanvasDimensions } from "../../../core/canvas/utils.js";
import { trackElementTheme } from "../../../core/utils/theme.js";
import { shapeCircle, shapeCookie4Sided, shapeCookie9Sided, shapeOval, shapePentagon, shapePill, shapeSoftBurst, shapeSunny, sampleProfile, } from "../../../core/shapes/material.js";
const indicatorShapes = {
    circle: shapeCircle,
    oval: shapeOval,
    pentagon: shapePentagon,
    pill: shapePill,
    softBurst: shapeSoftBurst,
    sunny: shapeSunny,
    cookie4Sided: shapeCookie4Sided,
    cookie9Sided: shapeCookie9Sided,
};
import { LOADING_INDICATOR_CLASSES, LOADING_INDICATOR_DEFAULTS, LOADING_INDICATOR_DETERMINATE_SHAPES, LOADING_INDICATOR_SHAPES, } from "../constants.js";
import { indicatorOutline } from "./outline.js";
const firstFrameBuilder = () => globalThis[Symbol.for("mtrl.ssr")]?.firstFrame?.loading;
import { determinateFrame, indeterminateFrame } from "./motion.js";
import { clampValue } from "../config.js";
const profileCache = new Map();
const profileFor = (name) => {
    let profile = profileCache.get(name);
    if (!profile) {
        profile = sampleProfile((indicatorShapes[name] ?? shapeCircle)(), LOADING_INDICATOR_DEFAULTS.SAMPLES);
        profileCache.set(name, profile);
    }
    return profile;
};
export const withRenderer = (config) => (component) => {
    const prefix = config.prefix || 'mtrl';
    const canvas = document.createElement('canvas');
    canvas.className = `${prefix}-${LOADING_INDICATOR_CLASSES.CANVAS}`;
    canvas.setAttribute('aria-hidden', 'true');
    component.element.appendChild(canvas);
    let context = null;
    let color = '';
    let last = null;
    const ensureContext = (size) => {
        if (typeof canvas.getContext !== 'function')
            return null;
        if (!context) {
            if (!canvas.getContext('2d'))
                return null;
            context = createCanvasContext(canvas, size, size);
        }
        else if (context.width !== size) {
            updateCanvasDimensions(context, size, size);
        }
        return context;
    };
    const refreshColor = () => {
        const view = component.element.ownerDocument.defaultView;
        color = component.element.isConnected && typeof view?.getComputedStyle === 'function'
            ? view.getComputedStyle(component.element).color
            : '';
    };
    const draw = (shapes, frame) => {
        last = { shapes, frame };
        const size = context?.width ?? 0;
        const ctx = context?.ctx;
        if (!ctx || size <= 0 || shapes.length === 0)
            return;
        const points = indicatorOutline(shapes, frame, size);
        if (points.length === 0)
            return;
        ctx.clearRect(0, 0, size, size);
        if (!color)
            refreshColor();
        ctx.fillStyle = color || '#000';
        ctx.beginPath();
        for (let i = 0; i < points.length; i++) {
            const point = points[i];
            if (i === 0)
                ctx.moveTo(point.x, point.y);
            else
                ctx.lineTo(point.x, point.y);
        }
        ctx.closePath();
        ctx.fill();
    };
    const redraw = () => {
        if (last)
            draw(last.shapes, last.frame);
    };
    let staticFrame = null;
    const renderStatic = (size) => {
        const build = firstFrameBuilder();
        if (!build)
            return;
        const value = clampValue(config.value);
        const shapes = value === null ? LOADING_INDICATOR_SHAPES : LOADING_INDICATOR_DETERMINATE_SHAPES;
        const frame = value === null ? indeterminateFrame(0, shapes.length) : determinateFrame(value);
        const node = build(component.element.ownerDocument, size, shapes.map((name) => profileFor(name)), frame);
        staticFrame?.remove();
        staticFrame = node;
        component.element.appendChild(node);
    };
    const resize = (size) => {
        const ratio = component.element.ownerDocument.defaultView?.devicePixelRatio || 1;
        const bitmap = Math.round(size * ratio);
        canvas.style.width = `${size}px`;
        canvas.style.height = `${size}px`;
        if (canvas.width !== bitmap)
            canvas.width = bitmap;
        if (canvas.height !== bitmap)
            canvas.height = bitmap;
        const context = ensureContext(size);
        refreshColor();
        redraw();
        if (context)
            staticFrame?.remove();
        else
            renderStatic(size);
    };
    const theme = trackElementTheme(component.element, () => {
        refreshColor();
        redraw();
    });
    const observer = typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            theme.sync();
            refreshColor();
            redraw();
        })
        : null;
    observer?.observe(component.element);
    const originalDestroy = component.lifecycle?.destroy;
    if (component.lifecycle) {
        component.lifecycle.destroy = () => {
            observer?.disconnect();
            theme.destroy();
            originalDestroy?.call(component.lifecycle);
        };
    }
    const renderer = {
        draw,
        resize,
        refreshColor,
        redraw,
        profiles: (names) => names.map(profileFor),
    };
    return {
        ...component,
        canvas,
        renderer,
    };
};
