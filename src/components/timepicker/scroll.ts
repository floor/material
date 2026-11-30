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

// Compose's pager is endless. Here the values are a ring on one empty track of
// this many rows: each value is an element, and what the browser snaps to, and
// an element out of sight moves to the other end of the ring as the centre does.
// The track is never put back, so nothing on screen is ever drawn twice.
const TRACK = 12000;
/** The shortest ring: enough to fill a tall field and what is about to enter it. */
const RING = 12;
/** How long without a scroll event a field counts as at rest, in ms. */
const REST = 110;
/** Compose's animateScrollToPage: a spring without bounce, stiffness 400. */
const OMEGA = 0.02;

const mod = (value: number, by: number): number => ((value % by) + by) % by;

/**
 * One column of the scroll time picker: M3's scroll field, a spinbutton (the
 * web's rotor) whose values scroll and snap to its centre.
 *
 * Touch, wheel and trackpad are the browser's own scrolling with
 * `scroll-snap-type`. A mouse drags it too, which no browser does by itself:
 * the release keeps the hand's speed and decays into a value. A click on the
 * value above or below goes to it. Down and Up move to the next and previous
 * value (m3.material.io time pickers accessibility), PageDown and PageUp by
 * ten, Home and End to the ends, and digits go to the value they spell.
 */
export const createScrollField = (options: ScrollFieldOptions): ScrollField => {
  const { prefix, values, text, allowed, onSelect } = options;
  const cls = (name: string) => `${prefix}-time-picker__${name}`;
  const count = values.length;
  // One element per value; few values (a step of 30) repeat to make a ring.
  const size = count * Math.ceil(RING / count);
  const middle = Math.floor(TRACK / 2 / count) * count;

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
  const track = document.createElement("div");
  track.className = cls("scroll-track");
  track.style.setProperty(`--${prefix}-time-picker-rows`, String(TRACK));
  interface Row { element: HTMLElement; at: number }
  const ring: Row[] = Array.from({ length: size }, (_, i) => {
    const row = document.createElement("div");
    row.className = cls("scroll-item");
    const label = document.createElement("span");
    label.className = cls("scroll-label");
    label.textContent = padZero(values[i % count]);
    row.append(label);
    track.append(row);
    return { element: row, at: NaN };
  });
  scroller.append(track);
  element.append(scroller);

  const near = `--${prefix}-time-picker-near`;
  let current = Math.max(0, values.indexOf(options.value));
  /** The row of the track at the centre: its value's index, modulo the number of values. */
  let centre = middle + current;
  /** The row the ring is laid out around. */
  let around = NaN;
  let touching = false;
  /** Someone is scrolling, or what they threw has not come to rest. */
  let acting = false;
  let dragging = false;
  let frame = 0;
  let speed = 0;
  /** The row a movement of ours is going to. */
  let goal: number | null = null;
  let rest: ReturnType<typeof setTimeout> | undefined;

  const view = () => element.ownerDocument.defaultView;
  const valueAt = (row: number): number => values[mod(row, count)];
  /** One row, in the scroller's own pixels whatever the zoom. */
  const pitch = (): number => track.offsetHeight / TRACK;
  const inset = (row: number): number => (scroller.clientHeight - row) / 2;
  const topOf = (at: number, row = pitch()): number => at * row - inset(row);
  const rowAt = (top: number, row = pitch()): number =>
    Math.max(0, Math.min(TRACK - 1, Math.round((top + inset(row)) / row)));
  const rowOf = (at: number): Row => ring[mod(at, size)];

  /** Lays the ring around the centre. Only the elements furthest from it move. */
  const place = (): void => {
    around = centre;
    const from = centre - Math.floor(size / 2);
    for (let at = from; at < from + size; at++) {
      const row = rowOf(at);
      if (row.at === at) continue;
      row.at = at;
      row.element.style.top = `calc(${at} * var(--${prefix}-time-picker-pitch))`;
    }
  };

  /** Speaks the value at the centre. */
  const say = (): void => {
    current = mod(centre, count);
    element.setAttribute("aria-valuenow", String(values[current]));
    element.setAttribute("aria-valuetext", text(values[current]));
  };

  /** Sizes and colours the values around the centre, for a track position. */
  let drawn: Row[] = [];
  const draw = (top = scroller.scrollTop): void => {
    const row = pitch();
    const height = scroller.clientHeight;
    if (!row || !height) return;
    const exact = (top + inset(row)) / row;
    const next = Math.max(0, Math.min(TRACK - 1, Math.round(exact)));
    if (next !== centre || !drawn.length) {
      rowOf(centre).element.removeAttribute("data-selected");
      centre = next;
      rowOf(centre).element.setAttribute("data-selected", "");
      say();
    }
    if (Math.abs(centre - around) > size / 8) place();
    // 1 at the centre, 0 a whole row away: size and colour follow the hand.
    const now = [rowOf(centre - 1), rowOf(centre), rowOf(centre + 1)];
    for (const old of drawn) if (!now.includes(old)) old.element.style.removeProperty(near);
    now.forEach((item, i) => item.element.style.setProperty(near, Math.max(0, 1 - Math.abs(centre - 1 + i - exact)).toFixed(3)));
    drawn = now;
  };

  /** The values that cannot be reached, dimmed. */
  const dim = (): void => {
    ring.forEach((row, i) => row.element.toggleAttribute("data-disabled", !allowed(values[i % count])));
  };

  /** Puts the track at a position, between its pixels where the browser has only whole ones. */
  const put = (top: number): void => {
    scroller.scrollTop = top;
    const rest = scroller.scrollTop - top;
    track.style.transform = frame && Math.abs(rest) > 0.01 && Math.abs(rest) < 1 ? `translateY(${rest}px)` : "";
    draw(top);
  };

  const halt = (): void => {
    view()?.cancelAnimationFrame(frame);
    frame = 0;
    speed = 0;
    track.style.transform = "";
    scroller.style.scrollSnapType = "";
  };

  /** Shows a value at once. */
  const jump = (index: number): void => {
    halt();
    goal = null;
    acting = false;
    rowOf(centre).element.removeAttribute("data-selected");
    centre = middle + index;
    rowOf(centre).element.setAttribute("data-selected", "");
    say();
    place();
    if (scroller.clientHeight) put(topOf(centre));
  };

  /** The nearest row to `from` holding an allowed value, on the shortest way. */
  const nearest = (from: number): number => {
    for (let step = 0; step <= count; step++) {
      for (const target of [from + step, from - step]) {
        if (allowed(valueAt(target))) return target;
      }
    }
    return from;
  };

  const settle = (): void => {
    clearTimeout(rest);
    if (touching || dragging || frame || !scroller.clientHeight) return;
    goal = null;
    acting = false;
    const target = nearest(centre);
    if (target !== centre) {
      glide(target);
      return;
    }
    place();
    onSelect(values[current], true);
  };

  /**
   * Moves the track to a row. From rest, or interrupted, on Compose's spring,
   * keeping the speed it has. A throw (`decay`) keeps the hand's speed and dies
   * away from it. Snapping is off until it lands, or it would fight each frame.
   */
  const glide = (row: number, decay?: number): void => {
    const window = view();
    const carried = speed;
    halt();
    const target = Math.max(0, Math.min(TRACK - 1, row));
    const end = topOf(target);
    if (!window || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      put(end);
      settle();
      return;
    }
    scroller.style.scrollSnapType = "none";
    const from = scroller.scrollTop - end;
    const push = carried + OMEGA * from;
    let begin = 0;
    const tick = (now: number): void => {
      begin ||= now;
      const time = now - begin;
      const left = decay ? from * Math.exp(-time / decay) : (from + push * time) * Math.exp(-OMEGA * time);
      speed = decay ? -left / decay : (push - OMEGA * (from + push * time)) * Math.exp(-OMEGA * time);
      if (Math.abs(left) > 0.4 || Math.abs(speed) > 0.02) {
        put(end + left);
        frame = window.requestAnimationFrame(tick);
        return;
      }
      halt();
      put(end);
      settle();
    };
    frame = window.requestAnimationFrame(tick);
  };

  const move = (row: number): void => {
    if (!scroller.clientHeight) {
      jump(mod(row, count));
      onSelect(values[current], true);
      return;
    }
    goal = row;
    glide(row);
  };

  /** Moves by values, past those that cannot be picked. */
  const step = (by: number): void => {
    const way = Math.sign(by);
    // From where it is going, so quick presses add up.
    let target = (goal ?? centre) + by;
    for (let i = 0; i < count && !allowed(valueAt(target)); i++) target += way;
    if (allowed(valueAt(target))) move(target);
  };

  scroller.addEventListener("scroll", () => {
    // Our own movement draws itself.
    if (!scroller.clientHeight || frame) return;
    // The browser snaps by itself when the field is laid out, shown or moved in
    // the page: to the first element it finds, which is nobody's choice.
    if (!acting && !dragging) {
      if (Math.abs(scroller.scrollTop - topOf(centre)) > 1) put(topOf(centre));
      return;
    }
    const before = centre;
    draw();
    if (before !== centre && allowed(values[current])) onSelect(values[current], false);
    clearTimeout(rest);
    rest = setTimeout(settle, REST);
  }, { passive: true });

  // A finger resting on the field has not let go: wait for it.
  scroller.addEventListener("touchstart", () => { touching = acting = true; goal = null; halt(); }, { passive: true });
  const lift = (): void => {
    touching = false;
    clearTimeout(rest);
    rest = setTimeout(settle, REST);
  };
  scroller.addEventListener("touchend", lift, { passive: true });
  scroller.addEventListener("touchcancel", lift, { passive: true });
  scroller.addEventListener("wheel", () => {
    acting = true;
    goal = null;
    if (frame) halt();
    clearTimeout(rest);
    rest = setTimeout(settle, REST);
  }, { passive: true });

  // The mouse. The speed is that of the last 100 ms, so a pause before the
  // release does not throw.
  let swallow = false;
  /** The pointer's pixels are the viewport's; the scroller's are its own. */
  const zoomed = (): number => scroller.clientHeight ? scroller.getBoundingClientRect().height / scroller.clientHeight : 1;
  scroller.addEventListener("pointerdown", (down: PointerEvent) => {
    if (down.pointerType !== "mouse") return;
    // The middle button scrolls the browser's own way.
    if (down.button === 1) acting = true;
    if (down.button !== 0) return;
    // A press on a moving field stops it there, and is not a choice.
    const stopped = frame !== 0;
    halt();
    goal = null;
    swallow = stopped;
    const origin = scroller.scrollTop;
    const scale = zoomed();
    const trail: Array<[number, number]> = [[down.timeStamp, down.clientY]];
    const onMove = (event: PointerEvent): void => {
      const by = event.clientY - down.clientY;
      if (!dragging) {
        if (Math.abs(by) < 4) return;
        dragging = swallow = true;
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
      if (!dragging) {
        if (stopped) glide(nearest(rowAt(scroller.scrollTop)));
        return;
      }
      dragging = false;
      const recent = trail.filter(([at]) => event.timeStamp - at <= 100);
      const [start, last] = [recent[0], recent[recent.length - 1]];
      const hand = start && last && last[0] > start[0] ? (start[1] - last[1]) / (last[0] - start[0]) / scale : 0;
      const target = nearest(rowAt(scroller.scrollTop + hand * 150));
      const distance = topOf(target) - scroller.scrollTop;
      // The decay whose first speed is the hand's. Too short or too long a one
      // is not one movement: the spring then, from the hand's speed.
      const decay = hand ? distance / hand : 0;
      speed = hand;
      glide(target, decay > 60 && decay < 190 ? decay : undefined);
    };
    scroller.addEventListener("pointermove", onMove);
    scroller.addEventListener("pointerup", onUp);
    scroller.addEventListener("pointercancel", onUp);
  });

  scroller.addEventListener("click", (event) => {
    if (swallow) { swallow = false; return; }
    if (element.getAttribute("aria-disabled") === "true") return;
    const box = scroller.getBoundingClientRect();
    const offset = ((event.clientY - box.top) - box.height / 2) / zoomed();
    const target = rowAt(scroller.scrollTop + offset);
    if (target !== centre && allowed(valueAt(target))) move(target);
  });

  /** Goes to a value, the shortest way round. */
  const seek = (index: number): void => {
    const ahead = mod(index - mod(centre, count), count);
    move(centre + (ahead > count / 2 ? ahead - count : ahead));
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
    if (event.altKey || event.ctrlKey || event.metaKey || element.getAttribute("aria-disabled") === "true") return;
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
      const at = event.key === "Home" ? order[0] : order[order.length - 1];
      if (at !== undefined) move(centre - mod(centre, count) + at);
    }
  });

  // Nothing can be scrolled before the picker is shown and laid out, and a
  // field that changes height keeps its value at the centre.
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(() => {
      if (scroller.clientHeight && !dragging && !touching && !frame) jump(current);
    }).observe(scroller);
  }

  say();
  dim();
  place();
  rowOf(centre).element.setAttribute("data-selected", "");
  rowOf(centre).element.style.setProperty(near, "1");
  drawn = [rowOf(centre)];

  return {
    element,
    update(value) {
      dim();
      if (dragging || touching || frame) return;
      const next = values.indexOf(value);
      if (next >= 0 && next !== current) jump(next);
    },
  };
};
