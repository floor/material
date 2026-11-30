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
  /** A whole value has been typed on the field. */
  onTyped?: () => void;
}

export interface ScrollField {
  element: HTMLElement;
  /** Shows a value. A field the person is moving is left alone. */
  update: (value: number) => void;
}

// Compose's pager is endless. Here the field keeps its own position, counted in
// rows without end, and draws it with a few elements that take the values coming
// into sight. Nothing scrolls natively: the browser would do that ahead of this
// code and show a field with no values on it.
/** Elements of a field: the centre and two rows on each side of it, for a height of up to four rows. */
const ROWS = 5;
/** How long after the last wheel event a field counts as let go, in ms. */
const REST = 110;
/** Compose's animateScrollToPage: a spring without bounce, stiffness 400. */
const OMEGA = 0.02;
/** How far a throw goes: the time it would take at the hand's speed, in ms. */
const THROW = 150;
/** How closely a fast wheel is followed, in ms. */
const FOLLOW = 40;

const mod = (value: number, by: number): number => ((value % by) + by) % by;

/**
 * The clicks of a mouse wheel in an event, or 0 when it is a trackpad's, whose
 * distance is the hand's. Only a wheel counts its clicks in 120ths; a trackpad's
 * `wheelDelta` is its distance times three.
 */
const clicks = (event: WheelEvent): number => {
  const { wheelDeltaY = 0 } = event as WheelEvent & { wheelDeltaY?: number };
  if (event.deltaMode === 1) return Math.sign(event.deltaY) * Math.max(1, Math.round(Math.abs(event.deltaY) / 3));
  if (wheelDeltaY && wheelDeltaY % 120 === 0 && Math.abs(wheelDeltaY + 3 * event.deltaY) > 1) return -wheelDeltaY / 120;
  return 0;
};

/**
 * One column of the scroll time picker: M3's scroll field, a spinbutton (the
 * web's rotor) whose values scroll and come to rest at its centre.
 *
 * Touch, mouse, pen, wheel and trackpad all move one position. A release keeps
 * the hand's speed and decays into a value; a click of a mouse wheel is a
 * value. A click on the value above or below goes to it. Down and Up move to
 * the next and previous value (m3.material.io time pickers accessibility),
 * PageDown and PageUp by ten, Home and End to the ends, and digits go to the
 * value they spell.
 */
export const createScrollField = (options: ScrollFieldOptions): ScrollField => {
  const { prefix, values, text, allowed, onSelect } = options;
  const cls = (name: string) => `${prefix}-time-picker__${name}`;
  const count = values.length;

  const element = document.createElement("div");
  element.className = `${cls("scroll-field")} ${cls(options.unit === "hour" ? "hours" : `${options.unit}s`)}`;
  element.setAttribute("role", "spinbutton");
  element.setAttribute("aria-label", options.label);
  element.setAttribute("aria-valuemin", String(Math.min(...values)));
  element.setAttribute("aria-valuemax", String(Math.max(...values)));
  element.setAttribute("data-type", options.unit);
  element.tabIndex = 0;

  const list = document.createElement("div");
  list.className = cls("scroll-list");
  list.setAttribute("aria-hidden", "true");
  element.append(list);
  const pool = Array.from({ length: ROWS }, () => {
    const row = document.createElement("div");
    row.className = cls("scroll-item");
    const label = document.createElement("span");
    label.className = cls("scroll-label");
    row.append(label);
    list.append(row);
    return { element: row, label, row: NaN };
  });

  let current = Math.max(0, values.indexOf(options.value));
  /** Where the field is: the row at its centre is `Math.round(at)`, its value's index modulo the number of values. */
  let at = current;
  let centre = current;
  /** A press, and whether it has become a drag. */
  let pressed = false;
  let dragging = false;
  let frame = 0;
  /** In rows a millisecond. */
  let speed = 0;
  /** The row a movement of ours is going to. */
  let goal: number | null = null;
  /** Where the wheel has turned to. */
  let wheel: number | null = null;
  let rest: ReturnType<typeof setTimeout> | undefined;

  const view = () => element.ownerDocument.defaultView;
  const disabled = () => element.getAttribute("aria-disabled") === "true";
  const valueAt = (row: number): number => values[mod(row, count)];
  /** One row in the pointer's pixels, zoom and transforms included; 0 before it is laid out. */
  const pitch = (): number => pool[0].element.getBoundingClientRect().height;
  const moving = (): boolean => pressed || frame !== 0 || wheel !== null;

  /** Draws the field. An element keeps its value for as long as it is in sight. */
  const draw = (): void => {
    centre = Math.round(at);
    for (let row = centre - 2; row <= centre + 2; row++) {
      const item = pool[mod(row, ROWS)];
      if (item.row !== row) {
        item.row = row;
        item.label.textContent = padZero(valueAt(row));
        item.element.toggleAttribute("data-disabled", !allowed(valueAt(row)));
      }
      item.element.toggleAttribute("data-selected", row === centre);
      // Position, size and colour all come from this one number.
      item.element.style.setProperty(`--${prefix}-time-picker-offset`, String(Number((row - at).toFixed(4))));
    }
    const index = mod(centre, count);
    if (index === current && element.hasAttribute("aria-valuenow")) return;
    current = index;
    element.setAttribute("aria-valuenow", String(values[index]));
    element.setAttribute("aria-valuetext", text(values[index]));
  };

  const halt = (): void => {
    view()?.cancelAnimationFrame(frame);
    clearTimeout(rest);
    frame = 0;
    speed = 0;
    goal = null;
    wheel = null;
  };

  /** Shows a value at once. */
  const jump = (index: number): void => {
    halt();
    at = index;
    draw();
  };

  /** Moves with the hand: the value at the centre is the time meanwhile. */
  const track = (to: number): void => {
    const before = current;
    at = to;
    draw();
    if (before !== current && allowed(values[current])) onSelect(values[current], false);
  };

  /** The nearest row to `from` holding an allowed value. */
  const nearest = (from: number): number => {
    for (let step = 0; step <= count; step++) {
      for (const target of [from + step, from - step]) {
        if (allowed(valueAt(target))) return target;
      }
    }
    return from;
  };

  const settle = (row: number): void => {
    halt();
    at = row;
    draw();
    onSelect(values[current], true);
  };

  /**
   * Goes to a row: on Compose's spring, with the speed it has, or with `decay`
   * as a throw, which keeps the hand's speed and dies away from it.
   */
  const glide = (row: number, decay?: number): void => {
    const window = view();
    const carried = speed;
    halt();
    if (!window || !pitch() || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      settle(row);
      return;
    }
    goal = row;
    const from = at - row;
    const push = carried + OMEGA * from;
    let begin = 0;
    const tick = (now: number): void => {
      begin ||= now;
      const time = now - begin;
      const left = decay ? from * Math.exp(-time / decay) : (from + push * time) * Math.exp(-OMEGA * time);
      speed = decay ? -left / decay : (push - OMEGA * (from + push * time)) * Math.exp(-OMEGA * time);
      if (Math.abs(left) < 0.006 && Math.abs(speed) < 0.0004) {
        settle(row);
        return;
      }
      at = row + left;
      draw();
      // The end of a decay is slow: the spring takes over, at the same speed.
      if (decay && Math.abs(left) < 0.3) {
        glide(row);
        return;
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
  };

  /** Moves by values, past those that cannot be picked. */
  const step = (by: number): void => {
    const way = Math.sign(by);
    // From where it is going, so quick presses add up.
    let target = (goal ?? centre) + by;
    for (let i = 0; i < count && !allowed(valueAt(target)); i++) target += way;
    if (allowed(valueAt(target))) glide(target);
  };

  // A trackpad is followed exactly; a jump of more than half a row is run
  // through, in order, over the next frames.
  const follow = (): void => {
    const window = view();
    if (!window || frame) return;
    let last = 0;
    const tick = (now: number): void => {
      frame = 0;
      if (wheel === null) return;
      const gap = wheel - at;
      const near = Math.abs(gap) < 0.5 && !last;
      const part = near ? 1 : 1 - Math.exp(-Math.min(50, last ? now - last : 16) / FOLLOW);
      last = now;
      track(Math.abs(gap) < 0.02 ? wheel : at + gap * part);
      if (at !== wheel) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
  };

  list.addEventListener("wheel", (event) => {
    // Ctrl and wheel zooms the page; a wheel already moving the page is the page's.
    if (disabled() || event.ctrlKey || !event.cancelable || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.preventDefault();
    const size = pitch();
    if (dragging || !size || !event.deltaY) return;
    const notches = clicks(event);
    if (notches) {
      step(notches);
      return;
    }
    if (wheel === null) {
      halt();
      wheel = at;
    }
    wheel += event.deltaY / size;
    follow();
    clearTimeout(rest);
    rest = setTimeout(() => {
      const end = wheel ?? at;
      speed = 0;
      glide(nearest(Math.round(end)));
    }, REST);
  }, { passive: false });

  // The speed is that of the last 100 ms, so a pause before the release does
  // not throw. `touch-action` leaves vertical movement to this code.
  let swallow = false;
  list.addEventListener("pointerdown", (down: PointerEvent) => {
    if (!down.isPrimary || down.button !== 0 || disabled()) return;
    // A press on a moving field stops it there, and is not a choice.
    const stopped = moving();
    halt();
    pressed = true;
    swallow = stopped;
    const origin = at;
    const size = pitch() || 1;
    const slop = down.pointerType === "mouse" ? 4 : 8;
    let from = down.clientY;
    const trail: Array<[number, number]> = [[down.timeStamp, down.clientY]];
    const onMove = (event: PointerEvent): void => {
      if (event.pointerId !== down.pointerId) return;
      if (!dragging) {
        const by = event.clientY - down.clientY;
        if (Math.abs(by) < slop) return;
        dragging = swallow = true;
        // From where it became a drag, or the field would leap by the slop.
        from += Math.sign(by) * slop;
        // It throws for a pointer that is gone.
        try { list.setPointerCapture?.(down.pointerId); } catch { /* the drag goes on without it */ }
        element.setAttribute("data-dragging", "");
      }
      trail.push([event.timeStamp, event.clientY]);
      track(origin - (event.clientY - from) / size);
    };
    const onUp = (event: PointerEvent): void => {
      if (event.pointerId !== down.pointerId) return;
      list.removeEventListener("pointermove", onMove);
      list.removeEventListener("pointerup", onUp);
      list.removeEventListener("pointercancel", onUp);
      list.removeEventListener("lostpointercapture", onUp);
      list.removeEventListener("pointerleave", onLeave);
      element.removeAttribute("data-dragging");
      const dragged = dragging;
      pressed = dragging = false;
      if (!dragged) {
        if (stopped) glide(nearest(Math.round(at)));
        return;
      }
      const recent = trail.filter(([when]) => event.timeStamp - when <= 100);
      const [start, last] = [recent[0], recent[recent.length - 1]];
      const hand = event.type === "pointerup" && start && last[0] > start[0]
        ? (start[1] - last[1]) / (last[0] - start[0]) / size : 0;
      const target = nearest(Math.round(at + hand * THROW));
      // The decay whose first speed is the hand's. Too short or too long a one
      // is not one movement: the spring then, from the hand's speed.
      const decay = hand ? (target - at) / hand : 0;
      speed = hand;
      glide(target, decay > 60 && decay < 190 ? decay : undefined);
    };
    // A press that leaves before it is a drag is over; its release is elsewhere.
    const onLeave = (event: PointerEvent): void => { if (!dragging) onUp(event); };
    list.addEventListener("pointermove", onMove);
    list.addEventListener("pointerup", onUp);
    list.addEventListener("pointercancel", onUp);
    list.addEventListener("lostpointercapture", onUp);
    list.addEventListener("pointerleave", onLeave);
  });

  list.addEventListener("click", (event) => {
    if (swallow) { swallow = false; return; }
    const size = pitch();
    if (disabled() || !size) return;
    const box = list.getBoundingClientRect();
    const target = Math.round(at + (event.clientY - box.top - box.height / 2) / size);
    if (target !== centre && allowed(valueAt(target))) glide(target);
  });

  /** Goes to a value, the shortest way round. */
  const seek = (index: number): void => {
    const ahead = mod(index - mod(centre, count), count);
    glide(centre + (ahead > count / 2 ? ahead - count : ahead));
  };

  // Typed digits, as in the browser's own time field: a second one within a
  // second makes a two-digit value, and a value no digit can follow is done.
  let typed = "";
  let typing: ReturnType<typeof setTimeout> | undefined;
  const type = (digit: string): void => {
    clearTimeout(typing);
    const find = (spelled: string): number => values.findIndex(value => value === Number(spelled) && allowed(value));
    typed = find(typed + digit) >= 0 || (typed + digit).length < 2 ? typed + digit : digit;
    const index = find(typed);
    if (index >= 0) seek(index);
    const more = typed.length < 2 && values.some(value => value >= 10 && String(value).startsWith(typed));
    if (index >= 0 && !more) {
      typed = "";
      options.onTyped?.();
    } else {
      typing = setTimeout(() => { typed = ""; }, 1000);
    }
  };

  element.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || disabled()) return;
    if (/^\d$/.test(event.key)) {
      event.preventDefault();
      type(event.key);
      return;
    }
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[event.key];
    if (by !== undefined) {
      event.preventDefault();
      // Ten of a short list is less than one turn of it.
      step(Math.abs(by) === 1 ? by : Math.sign(by) * Math.min(Math.abs(by), count - 1));
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const order = values.map((_, i) => i).filter(i => allowed(values[i]));
      const to = event.key === "Home" ? order[0] : order[order.length - 1];
      if (to !== undefined) glide(centre - mod(centre, count) + to);
    }
  });

  draw();

  return {
    element,
    update(value) {
      for (const item of pool) item.element.toggleAttribute("data-disabled", !allowed(valueAt(item.row)));
      if (moving()) return;
      const next = values.indexOf(value);
      if (next >= 0 && next !== current) jump(next);
    },
  };
};
