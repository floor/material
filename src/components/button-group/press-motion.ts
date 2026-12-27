import { effectiveZoom } from "../../core/dom/zoom";
import { shadowHost } from "../../core/dom/shadow-host";
import { readReduction, untilReduced } from "../../core/motion/preference";
import { BUTTON_GROUP_COMPRESSION_LIMIT } from "./constants";

type Displacement = { width: number; left: number; right: number };
type Neutral = Displacement & { iconRoom: number };
const geometry = /^(?:width$|inlineSize$|(?:min|max)(?:Width|InlineSize)$|padding|flex)/;
type Motion = { from: Displacement[]; to: Displacement[]; animations: Animation[]; frame?: number; dispose?: () => void };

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
  let neutral: Neutral[] = [];
  let motion: Motion | undefined;
  let resize: ResizeObserver | undefined;
  let mutation: MutationObserver | undefined;

  const measure = (): Neutral[] => buttons.map(button => {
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
    if (motion.frame !== undefined) view!.cancelAnimationFrame(motion.frame);
    motion.dispose?.();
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
    document.fonts?.removeEventListener("loading", cancel);
    document.fonts?.removeEventListener("loadingdone", cancel);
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
  const appOwnsGeometry = () => buttons.some(button => button.getAnimations().some(animation =>
    !motion?.animations.includes(animation) && (animation.pending || animation.playState === "running") &&
    (animation.effect as KeyframeEffect | null)?.getKeyframes().some(keyframe =>
      Object.keys(keyframe).some(property => geometry.test(property)))));
  const start = (from: Displacement[], pressed: number | undefined) => {
    const style = view!.getComputedStyle(group);
    const to = targets(neutral, pressed, ratio, style.direction === "rtl");
    const reduced = readReduction(view!);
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
    const stage: Motion = { from, to, animations };
    motion = stage;
    if (reduced || duration === 0) return;
    let started: number | undefined;
    const paint = (time: number) => {
      if (motion !== stage) return;
      stage.frame = undefined;
      if (!group.isConnected || appOwnsGeometry()) { cancel(); return; }
      started ??= time;
      // Some engines start separate effects on different frames. Give all
      // effects one elapsed time, beginning at the first rendering callback.
      const elapsed = Math.min(time - started, duration);
      for (const animation of animations) animation.currentTime = elapsed;
      if (elapsed < duration) stage.frame = view!.requestAnimationFrame(paint);
      else if (pressed === undefined) cancel();
      else stage.dispose?.();
    };
    stage.frame = view!.requestAnimationFrame(paint);
    stage.dispose = untilReduced(view!, () => {
      if (motion !== stage) return;
      if (pressed === undefined || !group.isConnected || appOwnsGeometry()) { cancel(); return; }
      // A held press keeps its target width until the pointer lifts.
      if (stage.frame !== undefined) view!.cancelAnimationFrame(stage.frame);
      stage.frame = undefined;
      for (const animation of animations) animation.currentTime = duration;
    });
  };

  const target = () => [...pointers.values()].at(-1);
  function release(event: PointerEvent): void {
    const previous = target();
    if (!pointers.delete(event.pointerId)) return;
    const next = target();
    if (next !== previous) start(shown(), next);
  }

  // Geometry is measured only at the start of a gesture. A change to the
  // content or its layout ends the gesture's transfer and lets CSS lay it out.
  const begin = () => {
    neutral = measure();
    if (neutral.some(box => !box.width)) return false;
    // Record the resting group and parent widths before adding the pressing
    // class: an equal-width group switches from inline-grid to inline-flex
    // while pressing, and its animated widths are not attached until start().
    if (typeof view!.ResizeObserver === "function") {
      const parent = group.parentElement ?? shadowHost(group.getRootNode());
      const boxes = new Map<Element, number>([[group, group.getBoundingClientRect().width]]);
      if (parent) boxes.set(parent, parent.getBoundingClientRect().width);
      resize = new view!.ResizeObserver(entries => {
        if (entries.some(({ target }) => Math.abs(target.getBoundingClientRect().width - boxes.get(target)!) > 0.5)) cancel();
      });
      for (const box of boxes.keys()) resize.observe(box);
    }
    group.classList.add(pressing);
    const content = `.${prefix}-button__text, .${prefix}-button__icon, .${prefix}-icon-button__icon`;
    const touchesContent = ({ target, type, attributeName, addedNodes, removedNodes }: MutationRecord) => {
      if (target === group) return true;
      if (attributeName === "class") return false;
      if (type === "attributes" && buttons.includes(target as HTMLElement)) return true;
      const element = target.nodeType === 1 ? target as Element : target.parentElement;
      return !!element?.closest(content) || [...addedNodes, ...removedNodes].some(node =>
        node.nodeType === 1 && (node as Element).matches(content));
    };
    mutation = new view!.MutationObserver(records => {
      if (records.some(touchesContent)) cancel();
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
    press(index: number, event: PointerEvent) {
      if (!view || event.button !== 0 || !group.isConnected || typeof buttons[index].animate !== "function") return;
      if (appOwnsGeometry()) { cancel(); return; }
      if (!motion && !begin()) return;
      pointers.delete(event.pointerId);
      pointers.set(event.pointerId, index);
      start(shown(), index);
    },
    cancel,
  };
}
