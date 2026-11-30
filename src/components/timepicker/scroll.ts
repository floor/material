// src/components/timepicker/scroll.ts

import { padZero } from "./utils";
import type { DialSelector } from "./dial";

export interface ScrollFieldOptions {
  prefix: string;
  unit: DialSelector;
  /** Accessible name: "Hour", "Minute" or "Second". */
  label: string;
  /** The values in order; the field wraps from the last to the first. */
  values: number[];
  value: number;
  /** The spoken value. */
  text: (value: number) => string;
  /** Whether a value can be picked (minTime and maxTime). */
  allowed: (value: number) => boolean;
  /** The value at the centre. `final` once the field has come to rest. */
  onSelect: (value: number, final: boolean) => void;
}

export interface ScrollField {
  element: HTMLElement;
  /** Shows a value. A field the person is moving is left alone. */
  update: (value: number) => void;
}

// Compose's pager is endless. Here the values repeat: enough of them that a
// fling does not reach an end, and the field goes back to the middle copy,
// which looks the same, each time it comes to rest.
const ROWS = 240;
/** How long without a scroll event a field counts as at rest, in ms. */
const REST = 110;

/**
 * One column of the scroll time picker: M3's scroll field, a spinbutton (the
 * web's rotor) whose values scroll and snap to its centre.
 *
 * Touch, wheel and trackpad are the browser's own scrolling with
 * `scroll-snap-type`. A mouse drags it too, which no browser does by itself:
 * the release keeps the hand's speed and decays into a value. A click on the
 * value above or below goes to it. Down and Up move to the next and previous
 * value (m3.material.io time pickers accessibility), PageDown and PageUp by
 * ten, Home and End to the ends.
 */
export const createScrollField = (options: ScrollFieldOptions): ScrollField => {
  const { prefix, values, text, allowed, onSelect } = options;
  const cls = (name: string) => `${prefix}-time-picker__${name}`;
  const count = values.length;
  const copies = Math.max(3, Math.ceil(ROWS / count)) | 1;
  const middle = ((copies - 1) / 2) * count;

  const element = document.createElement("div");
  element.className = `${cls("scroll-field")} ${cls(options.unit === "hour" ? "hours" : `${options.unit}s`)}`;
  element.setAttribute("role", "spinbutton");
  element.setAttribute("aria-label", options.label);
  element.setAttribute("aria-valuemin", String(Math.min(...values)));
  element.setAttribute("aria-valuemax", String(Math.max(...values)));
  element.setAttribute("data-type", options.unit);
  element.tabIndex = 0;

  // The scroller is inside, so the field's focus ring and state layer do not
  // scroll. It is out of the tab order: Firefox and Chromium make a scroller a
  // stop of its own.
  const scroller = document.createElement("div");
  scroller.className = cls("scroll-list");
  scroller.tabIndex = -1;
  scroller.setAttribute("aria-hidden", "true");
  const items: HTMLElement[] = [];
  for (let row = 0; row < copies * count; row++) {
    const item = document.createElement("div");
    item.className = cls("scroll-item");
    item.textContent = padZero(values[row % count]);
    items.push(item);
    scroller.append(item);
  }
  element.append(scroller);

  let current = Math.max(0, values.indexOf(options.value));
  let row = -1;
  let touching = false;
  let dragging = false;
  let frame = 0;
  let rest: ReturnType<typeof setTimeout> | undefined;

  const view = () => element.ownerDocument.defaultView;
  /** One row, in the scroller's own pixels whatever the zoom. */
  const pitch = (): number => (items[count].offsetTop - items[0].offsetTop) / count;
  const inset = (): number => (scroller.clientHeight - pitch()) / 2;
  const topOf = (target: number): number => target * pitch() - inset();
  const rowAt = (top: number): number =>
    Math.max(0, Math.min(items.length - 1, Math.round((top + inset()) / pitch())));

  /** Marks the row at the centre, and speaks its value. */
  const mark = (next: number): void => {
    if (row !== next) {
      items[row]?.removeAttribute("data-selected");
      items[next].setAttribute("data-selected", "");
      row = next;
    }
    current = next % count;
    const value = values[current];
    element.setAttribute("aria-valuenow", String(value));
    element.setAttribute("aria-valuetext", text(value));
  };

  /** The values that cannot be reached, dimmed. */
  const dim = (): void => {
    for (let i = 0; i < count; i++) {
      const off = !allowed(values[i]);
      for (let c = 0; c < copies; c++) items[c * count + i].toggleAttribute("data-disabled", off);
    }
  };

  const halt = (): void => {
    view()?.cancelAnimationFrame(frame);
    frame = 0;
    scroller.style.scrollSnapType = "";
  };

  /** Puts a row at the centre without moving through the others. */
  const jump = (target: number): void => {
    halt();
    mark(target);
    if (!scroller.clientHeight) return;
    scroller.scrollTop = topOf(target);
  };

  /** The nearest row to `from` holding an allowed value, on the shortest way. */
  const nearest = (from: number): number => {
    for (let step = 0; step <= count; step++) {
      for (const target of [from + step, from - step]) {
        if (items[target] && allowed(values[target % count])) return target;
      }
    }
    return from;
  };

  const settle = (): void => {
    clearTimeout(rest);
    if (touching || dragging || frame || !scroller.clientHeight) return;
    const at = rowAt(scroller.scrollTop);
    const target = nearest(at);
    if (target !== at) {
      glide(target);
      return;
    }
    // Home: the same value in the middle copy.
    jump(middle + (at % count));
    onSelect(values[current], true);
  };

  /**
   * Moves to a row with an exponential approach: the speed it starts with is
   * the distance over `time`, so a release keeps the hand's. Snapping is off
   * until it lands, or it would fight each frame.
   */
  const glide = (target: number, time = 90): void => {
    halt();
    const goal = topOf(Math.max(0, Math.min(items.length - 1, target)));
    const still = view()?.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (still || !view()) {
      scroller.scrollTop = goal;
      settle();
      return;
    }
    scroller.style.scrollSnapType = "none";
    const start = scroller.scrollTop;
    let begin = 0;
    const tick = (now: number): void => {
      begin ||= now;
      const left = (goal - start) * Math.exp(-(now - begin) / time);
      scroller.scrollTop = goal - left;
      if (Math.abs(left) > 0.5) {
        frame = view()!.requestAnimationFrame(tick);
        return;
      }
      scroller.scrollTop = goal;
      halt();
      settle();
    };
    frame = view()!.requestAnimationFrame(tick);
  };

  /** Moves by values, past those that cannot be picked. */
  const step = (by: number): void => {
    const way = Math.sign(by);
    // From where it is going, so quick presses add up.
    let target = (goalRow ?? row) + by;
    for (let i = 0; i < count && items[target] && !allowed(values[target % count]); i++) target += way;
    if (!items[target] || !allowed(values[target % count])) return;
    move(target);
  };
  let goalRow: number | null = null;
  const move = (target: number): void => {
    goalRow = target;
    if (!scroller.clientHeight) {
      jump(middle + (target % count));
      goalRow = null;
      onSelect(values[current], true);
      return;
    }
    glide(target);
  };

  scroller.addEventListener("scroll", () => {
    if (!scroller.clientHeight) return;
    const next = rowAt(scroller.scrollTop);
    if (next !== row) {
      mark(next);
      if (allowed(values[current])) onSelect(values[current], false);
    }
    clearTimeout(rest);
    if (!frame) rest = setTimeout(() => { goalRow = null; settle(); }, REST);
    else if (goalRow !== null && next === goalRow) goalRow = null;
  }, { passive: true });

  // A finger resting on the field has not let go: wait for it.
  scroller.addEventListener("touchstart", () => { touching = true; goalRow = null; halt(); }, { passive: true });
  const lift = (): void => {
    touching = false;
    clearTimeout(rest);
    rest = setTimeout(settle, REST);
  };
  scroller.addEventListener("touchend", lift, { passive: true });
  scroller.addEventListener("touchcancel", lift, { passive: true });
  scroller.addEventListener("wheel", () => { goalRow = null; if (frame) halt(); }, { passive: true });

  // The mouse. The speed is that of the last 100 ms, so a pause before the
  // release does not throw.
  let moved = false;
  scroller.addEventListener("pointerdown", (down: PointerEvent) => {
    if (down.pointerType !== "mouse" || down.button !== 0) return;
    halt();
    goalRow = null;
    moved = false;
    const origin = scroller.scrollTop;
    // The pointer's pixels are the viewport's; the scroller's are its own.
    const scale = scroller.clientHeight ? scroller.getBoundingClientRect().height / scroller.clientHeight : 1;
    const trail: Array<[number, number]> = [[down.timeStamp, down.clientY]];
    const onMove = (event: PointerEvent): void => {
      const by = event.clientY - down.clientY;
      if (!dragging) {
        if (Math.abs(by) < 4) return;
        dragging = moved = true;
        scroller.setPointerCapture?.(down.pointerId);
        scroller.style.scrollSnapType = "none";
        element.setAttribute("data-dragging", "");
      }
      trail.push([event.timeStamp, event.clientY]);
      scroller.scrollTop = origin - by / scale;
    };
    const onUp = (event: PointerEvent): void => {
      scroller.removeEventListener("pointermove", onMove);
      scroller.removeEventListener("pointerup", onUp);
      scroller.removeEventListener("pointercancel", onUp);
      element.removeAttribute("data-dragging");
      if (!dragging) return;
      dragging = false;
      const recent = trail.filter(([at]) => event.timeStamp - at <= 100);
      const [first, last] = [recent[0], recent[recent.length - 1]];
      const speed = first && last && last[0] > first[0] ? (first[1] - last[1]) / (last[0] - first[0]) / scale : 0;
      const travel = speed * 180;
      const target = nearest(rowAt(scroller.scrollTop + travel));
      const distance = topOf(target) - scroller.scrollTop;
      // The time that makes the first frame's speed the hand's, kept to what
      // reads as one movement.
      const time = speed && distance / speed > 0 ? Math.max(70, Math.min(130, distance / speed)) : 90;
      glide(target, time);
    };
    scroller.addEventListener("pointermove", onMove);
    scroller.addEventListener("pointerup", onUp);
    scroller.addEventListener("pointercancel", onUp);
  });

  scroller.addEventListener("click", (event) => {
    if (moved) { moved = false; return; }
    const item = (event.target as HTMLElement).closest<HTMLElement>(`.${cls("scroll-item")}`);
    const target = item ? items.indexOf(item) : -1;
    if (target < 0 || target === row || !allowed(values[target % count])) return;
    move(target);
  });

  element.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[event.key];
    if (by !== undefined) {
      event.preventDefault();
      // Ten of a short list is less than one turn of it.
      step(Math.abs(by) === 1 ? by : Math.sign(by) * Math.min(Math.abs(by), count - 1));
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const order = values.map((_, i) => i).filter(i => allowed(values[i]));
      const at = event.key === "Home" ? order[0] : order[order.length - 1];
      if (at !== undefined) move(row - (row % count) + at);
    }
  });

  // Nothing can be scrolled before the picker is shown and laid out, and a
  // field that changes height keeps its value at the centre.
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(() => {
      if (scroller.clientHeight && !dragging && !touching && !frame) jump(middle + current);
    }).observe(scroller);
  }

  mark(middle + current);
  dim();

  return {
    element,
    update(value) {
      dim();
      if (dragging || touching || frame) return;
      const next = values.indexOf(value);
      if (next < 0 || next === current) return;
      jump(middle + next);
    },
  };
};
