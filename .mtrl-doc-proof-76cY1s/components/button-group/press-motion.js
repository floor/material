import { effectiveZoom } from "../../core/dom/zoom.js";
import { shadowHost } from "../../core/dom/shadow-host.js";
import { BUTTON_GROUP_COMPRESSION_LIMIT } from "./constants.js";
const geometry = /^(?:width$|inlineSize$|(?:min|max)(?:Width|InlineSize)$|padding|flex)/;
const zero = () => ({ width: 0, left: 0, right: 0 });
const blend = (a, b, progress) => a + (b - a) * progress;
const clamp = (value) => Math.min(1, Math.max(0, value));
const boundedSpring = (easing) => easing.replace(/(^linear\(\s*|,\s*)(-?\d*\.?\d+)/g, (_, separator, value) => separator + clamp(Number(value)));
const targets = (buttons, index, ratio, rtl) => {
    const values = buttons.map(zero);
    if (index === undefined)
        return values;
    const middle = index > 0 && index < buttons.length - 1;
    const share = ratio * buttons[index].width / (middle ? 2 : 1);
    const transfer = (neighbor, side) => {
        const source = buttons[neighbor];
        if (!source)
            return;
        const padding = source[side];
        const amount = Math.min(share, BUTTON_GROUP_COMPRESSION_LIMIT, padding || source.iconRoom);
        values[neighbor].width -= amount;
        if (padding)
            values[neighbor][side] -= amount;
        values[index].width += amount;
    };
    transfer(index - 1, rtl ? "left" : "right");
    transfer(index + 1, rtl ? "right" : "left");
    return values;
};
const frame = (neutral, delta) => {
    const width = `${Math.max(0, neutral.width + delta.width)}px`;
    return {
        width, minWidth: width, maxWidth: width,
        paddingLeft: `${Math.max(0, neutral.left + delta.left)}px`,
        paddingRight: `${Math.max(0, neutral.right + delta.right)}px`,
    };
};
export function createPressMotion(group, buttons, prefix, ratio) {
    const document = group.ownerDocument;
    const view = document.defaultView;
    const pointers = new Map();
    const pressing = `${prefix}-button-group--pressing`;
    let neutral = [];
    let motion;
    let resize;
    let mutation;
    const measure = () => buttons.map(button => {
        const style = view.getComputedStyle(button);
        const zoom = effectiveZoom(button);
        const width = button.getBoundingClientRect().width / zoom;
        const icon = button.classList.contains(`${prefix}-icon-button`) ? button.querySelector("svg") : null;
        const borders = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
        return {
            width, left: parseFloat(style.paddingLeft), right: parseFloat(style.paddingRight),
            iconRoom: icon ? Math.max(0, width - icon.getBoundingClientRect().width / zoom - borders) : 0,
        };
    });
    const stopMotion = () => {
        if (!motion)
            return;
        if (motion.frame)
            view.cancelAnimationFrame(motion.frame);
        for (const animation of motion.animations)
            animation.cancel();
        motion = undefined;
    };
    const cancel = () => {
        stopMotion();
        pointers.clear();
        resize?.disconnect();
        resize = undefined;
        mutation?.disconnect();
        mutation = undefined;
        document.fonts?.removeEventListener("loading", cancel);
        document.fonts?.removeEventListener("loadingdone", cancel);
        group.classList.remove(pressing);
        neutral = [];
        document.removeEventListener("pointerup", release);
        document.removeEventListener("pointercancel", release);
    };
    const shown = () => {
        if (!motion)
            return buttons.map(zero);
        const progress = clamp(motion.animations[0]?.effect?.getComputedTiming().progress ?? 0);
        return motion.from.map(({ width, left, right }, i) => ({
            width: blend(width, motion.to[i].width, progress),
            left: blend(left, motion.to[i].left, progress),
            right: blend(right, motion.to[i].right, progress),
        }));
    };
    const appOwnsGeometry = () => buttons.some(button => button.getAnimations().some(animation => !motion?.animations.includes(animation) && (animation.pending || animation.playState === "running") &&
        animation.effect?.getKeyframes().some(keyframe => Object.keys(keyframe).some(property => geometry.test(property)))));
    const start = (from, pressed) => {
        const style = view.getComputedStyle(group);
        const to = targets(neutral, pressed, ratio, style.direction === "rtl");
        const reduced = view.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        const phase = pressed === undefined ? "release" : "press";
        const durationValue = style.getPropertyValue(`--${prefix}-button-group-${phase}-duration`).trim();
        const duration = Math.max(0, (parseFloat(durationValue) || 0) * (durationValue.endsWith("ms") ? 1 : 1000));
        const easing = boundedSpring(style.getPropertyValue(`--${prefix}-button-group-${phase}-easing`).trim()) || "ease-out";
        stopMotion();
        if ((reduced || duration === 0) && pressed === undefined) {
            cancel();
            return;
        }
        const animations = buttons.map((button, i) => {
            const animation = button.animate([frame(neutral[i], from[i]), frame(neutral[i], to[i])], { duration, easing, fill: "both" });
            animation.pause();
            animation.currentTime = reduced ? duration : 0;
            return animation;
        });
        const stage = { from, to, animations, frame: 0 };
        motion = stage;
        if (reduced || duration === 0)
            return;
        let started;
        const paint = (time) => {
            if (motion !== stage)
                return;
            stage.frame = 0;
            if (!group.isConnected || appOwnsGeometry()) {
                cancel();
                return;
            }
            started ??= time;
            const elapsed = Math.min(time - started, duration);
            for (const animation of animations)
                animation.currentTime = elapsed;
            if (elapsed < duration)
                stage.frame = view.requestAnimationFrame(paint);
            else if (pressed === undefined)
                cancel();
        };
        stage.frame = view.requestAnimationFrame(paint);
    };
    const target = () => [...pointers.values()].at(-1);
    function release(event) {
        const previous = target();
        if (!pointers.delete(event.pointerId))
            return;
        const next = target();
        if (next !== previous)
            start(shown(), next);
    }
    const begin = () => {
        neutral = measure();
        if (neutral.some(box => !box.width))
            return false;
        if (typeof view.ResizeObserver === "function") {
            const parent = group.parentElement ?? shadowHost(group.getRootNode());
            const boxes = new Map([[group, group.getBoundingClientRect().width]]);
            if (parent)
                boxes.set(parent, parent.getBoundingClientRect().width);
            resize = new view.ResizeObserver(entries => {
                if (entries.some(({ target }) => Math.abs(target.getBoundingClientRect().width - boxes.get(target)) > 0.5))
                    cancel();
            });
            for (const box of boxes.keys())
                resize.observe(box);
        }
        group.classList.add(pressing);
        const content = `.${prefix}-button__text, .${prefix}-button__icon, .${prefix}-icon-button__icon`;
        const touchesContent = ({ target, type, attributeName, addedNodes, removedNodes }) => {
            if (target === group)
                return true;
            if (attributeName === "class")
                return false;
            if (type === "attributes" && buttons.includes(target))
                return true;
            const element = target.nodeType === 1 ? target : target.parentElement;
            return !!element?.closest(content) || [...addedNodes, ...removedNodes].some(node => node.nodeType === 1 && node.matches(content));
        };
        mutation = new view.MutationObserver(records => {
            if (records.some(touchesContent))
                cancel();
        });
        mutation.observe(group, {
            subtree: true, childList: true, characterData: true,
            attributes: true, attributeFilter: ["class", "style", "dir", "disabled", "data-density", "data-variant"],
        });
        document.fonts?.addEventListener("loading", cancel);
        document.fonts?.addEventListener("loadingdone", cancel);
        document.addEventListener("pointerup", release);
        document.addEventListener("pointercancel", release);
        return true;
    };
    return {
        press(index, event) {
            if (!view || event.button !== 0 || !group.isConnected || typeof buttons[index].animate !== "function")
                return;
            if (appOwnsGeometry()) {
                cancel();
                return;
            }
            if (!motion && !begin())
                return;
            pointers.delete(event.pointerId);
            pointers.set(event.pointerId, index);
            start(shown(), index);
        },
        cancel,
    };
}
