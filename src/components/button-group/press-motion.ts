import { effectiveZoom } from "../../core/dom/zoom";
import { shadowHost } from "../../core/dom/shadow-host";
import { BUTTON_GROUP_COMPRESSION_LIMIT } from "./constants";

type Displacement = { width: number; left: number; right: number };
type Neutral = Displacement & { iconRoom: number };
const geometry = new Set(["width", "minWidth", "maxWidth", "inlineSize", "minInlineSize", "maxInlineSize",
  "padding", "paddingLeft", "paddingRight", "paddingInline", "paddingInlineStart", "paddingInlineEnd", "flex", "flexBasis"]);
type Motion = { from: Displacement[]; to: Displacement[]; animations: Animation[]; frame: number };

const zero = (): Displacement => ({ width: 0, left: 0, right: 0 });
const blend = (a: number, b: number, progress: number): number => a + (b - a) * progress;
const clamp = (value: number): number => Math.min(1, Math.max(0, value));
const boundedSpring = (easing: string): string => easing.replace(/(^linear\(\s*|,\s*)(-?\d*\.?\d+)/g,
  (_, separator: string, value: string) => separator + clamp(Number(value)));

const targets = (buttons: Neutral[], index: number | undefined, ratio: number, rtl: boolean): Displacement[] => {
  const values = buttons.map(zero);
  if (index === undefined) return values;
  const middle = index > 0 && index < buttons.length - 1;
  const share = ratio * buttons[index].width / (middle ? 2 : 1);
  const transfer = (neighbor: number, side: "left" | "right") => {
    const source = buttons[neighbor];
    if (!source) return;
    const padding = source[side];
    const amount = Math.min(share, BUTTON_GROUP_COMPRESSION_LIMIT, padding || source.iconRoom);
    values[neighbor].width -= amount;
    if (padding) values[neighbor][side] -= amount;
    values[index].width += amount;
  };
  transfer(index - 1, rtl ? "left" : "right");
  transfer(index + 1, rtl ? "right" : "left");
  return values;
};

const frame = (neutral: Neutral, delta: Displacement): Keyframe => {
  const width = `${Math.max(0, neutral.width + delta.width)}px`;
  return {
    width, minWidth: width, maxWidth: width,
    paddingLeft: `${Math.max(0, neutral.left + delta.left)}px`,
    paddingRight: `${Math.max(0, neutral.right + delta.right)}px`,
  };
};

/** Share each transfer between the two widths and the donating padding. */
export function createPressMotion(group: HTMLElement, buttons: HTMLElement[], prefix: string, ratio: number) {
  const document = group.ownerDocument;
  const view = document.defaultView;
  const pointers = new Map<number, number>();
  const pressing = `${prefix}-button-group--pressing`;
  let twin: HTMLElement | undefined;
  let neutral: Neutral[] = [];
  let motion: Motion | undefined;
  let resize: ResizeObserver | undefined;
  let mutation: MutationObserver | undefined;
  let constrained = false;
  let fillSlot = false;
  let constraint = 0;
  const slot = () => group.parentElement ?? shadowHost(group.getRootNode()) as HTMLElement | null;
  const measure = (nodes: HTMLElement[]): Neutral[] => nodes.map(button => {
    const style = view!.getComputedStyle(button);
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
    if (!motion) return;
    if (motion.frame) view!.cancelAnimationFrame(motion.frame);
    for (const animation of motion.animations) animation.cancel();
    motion = undefined;
  };
  const cancel = () => {
    stopMotion();
    pointers.clear();
    resize?.disconnect();
    resize = undefined;
    mutation?.disconnect();
    mutation = undefined;
    twin?.remove();
    twin = undefined;
    group.classList.remove(pressing);
    neutral = [];
    document.removeEventListener("pointerup", release);
    document.removeEventListener("pointercancel", release);
  };
  const shown = (): Displacement[] => {
    if (!motion) return buttons.map(zero);
    const progress = clamp(motion.animations[0]?.effect?.getComputedTiming().progress ?? 0);
    return motion.from.map(({ width, left, right }, i) => ({
      width: blend(width, motion!.to[i].width, progress),
      left: blend(left, motion!.to[i].left, progress),
      right: blend(right, motion!.to[i].right, progress),
    }));
  };
  const start = (from: Displacement[], pressed: number | undefined) => {
    const style = view!.getComputedStyle(group);
    const to = targets(neutral, pressed, ratio, style.direction === "rtl");
    const reduced = view!.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const phase = pressed === undefined ? "release" : "press";
    const durationValue = style.getPropertyValue(`--${prefix}-button-group-${phase}-duration`).trim();
    const duration = Math.max(0, (parseFloat(durationValue) || 0) * (durationValue.endsWith("ms") ? 1 : 1000));
    const easing = boundedSpring(style.getPropertyValue(`--${prefix}-button-group-${phase}-easing`).trim()) || "ease-out";
    stopMotion();
    if ((reduced || duration === 0) && pressed === undefined) { cancel(); return; }
    const animations = buttons.map((button, i) => {
      const animation = button.animate([frame(neutral[i], from[i]), frame(neutral[i], to[i])],
        { duration, easing, fill: "both" });
      animation.pause();
      animation.currentTime = reduced ? duration : 0;
      return animation;
    });
    const stage: Motion = { from, to, animations, frame: 0 };
    motion = stage;
    if (reduced || duration === 0) return;
    let started: number | undefined;
    const paint = (time: number) => {
      if (motion !== stage) return;
      stage.frame = 0;
      if (!group.isConnected) { cancel(); return; }
      started ??= time;
      // Some engines start separate effects on different frames. Give all
      // effects one elapsed time, beginning at the first rendering callback.
      const elapsed = Math.min(time - started, duration);
      for (const animation of animations) animation.currentTime = elapsed;
      if (elapsed < duration) stage.frame = view!.requestAnimationFrame(paint);
      else if (pressed === undefined) cancel();
    };
    stage.frame = view!.requestAnimationFrame(paint);
  };

  const target = () => [...pointers.values()].at(-1);
  function release(event: PointerEvent): void {
    const previous = target();
    if (!pointers.delete(event.pointerId)) return;
    const next = target();
    if (next !== previous) start(shown(), next);
  }

  const syncTwin = () => {
    if (!twin) return;
    for (const name of ["class", "dir", "disabled", "data-density", "data-variant"]) {
      const value = group.getAttribute(name);
      if (value === null) twin.removeAttribute(name);
      else twin.setAttribute(name, value);
    }
    twin.style.cssText = group.style.cssText;
    Object.assign(twin.style, {
      position: "absolute", visibility: "hidden", pointerEvents: "none", insetBlockStart: "0", insetInlineStart: "0",
    });
    if (constrained) twin.style.inlineSize = `${constraint}px`;
    if (resize) for (const child of twin.children) resize.unobserve(child);
    const children = buttons.map(button => button.cloneNode(true) as HTMLElement);
    for (const button of children) {
      button.removeAttribute("id");
      button.querySelectorAll("[id]").forEach(node => node.removeAttribute("id"));
    }
    twin.replaceChildren(...children);
    if (resize) for (const child of children) resize.observe(child);
  };
  const refresh = () => {
    if (!twin) return;
    if (!group.isConnected) { cancel(); return; }
    if (constrained) {
      const width = fillSlot ? slot()?.clientWidth ?? constraint : constraint;
      twin.style.inlineSize = `${width}px`;
    }
    const measured = measure([...twin.children] as HTMLElement[]);
    const unchanged = measured.every(({ width, left, right, iconRoom }, i) => {
      const previous = neutral[i];
      return Math.max(Math.abs(width - previous.width), Math.abs(left - previous.left),
        Math.abs(right - previous.right), Math.abs(iconRoom - previous.iconRoom)) < 0.01;
    });
    if (unchanged) return;
    const from = shown();
    // Keep the transfer zero-sum if the new padding or icon room is smaller.
    let scale = 1;
    from.forEach(({ width, left, right }, i) => {
      const box = measured[i];
      if (left < 0) scale = Math.min(scale, box.left / -left);
      if (right < 0) scale = Math.min(scale, box.right / -right);
      if (width < 0 && !left && !right) scale = Math.min(scale, box.iconRoom / -width);
    });
    neutral = measured;
    start(from.map(({ width, left, right }) => ({ width: width * scale, left: left * scale, right: right * scale })), target());
  };
  const refreshContent = () => {
    if (!twin) return;
    syncTwin();
    refresh();
    mutation?.takeRecords();
  };
  const begin = () => {
    neutral = measure(buttons);
    if (neutral.some(box => !box.width)) return false;
    group.classList.add(pressing);
    twin = group.cloneNode(false) as HTMLElement;
    twin.removeAttribute("id");
    twin.inert = true;
    constraint = group.getBoundingClientRect().width / effectiveZoom(group);
    const available = slot()?.clientWidth;
    fillSlot = available !== undefined && Math.abs(available - constraint) < 1;
    constrained = fillSlot || view!.getComputedStyle(group).display === "flex";
    if (typeof view!.ResizeObserver === "function") {
      resize = new view!.ResizeObserver(refresh);
      resize.observe(twin);
      resize.observe(group);
      const parent = slot();
      if (parent) resize.observe(parent);
    }
    syncTwin();
    group.parentNode!.insertBefore(twin, group.nextSibling);
    mutation = new view!.MutationObserver(refreshContent);
    mutation.observe(group, {
      attributes: true, attributeFilter: ["class", "style", "dir", "disabled", "data-density", "data-variant"],
      subtree: true, childList: true, characterData: true });
    document.addEventListener("pointerup", release);
    document.addEventListener("pointercancel", release);
    return true;
  };
  return {
    press(index: number, event: PointerEvent) {
      if (!view || event.button !== 0 || !group.isConnected || typeof buttons[index].animate !== "function") return;
      // A running app animation can already own these dimensions.
      const appOwnsGeometry = buttons.some(button => button.getAnimations().some(animation =>
        !motion?.animations.includes(animation) && (animation.pending || animation.playState === "running") &&
        (animation.effect as KeyframeEffect | null)?.getKeyframes().some(keyframe =>
          Object.keys(keyframe).some(property => geometry.has(property)))));
      if (appOwnsGeometry) { cancel(); return; }
      if (!twin && !begin()) return;
      pointers.delete(event.pointerId);
      pointers.set(event.pointerId, index);
      start(shown(), index);
    },
    cancel,
    refreshContent,
  };
}
