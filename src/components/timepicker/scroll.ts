// src/components/timepicker/scroll.ts

import { startDragSession } from "../../core/scroll/input";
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
  /** The field left the page during a movement, which is over. */
  onLost?: () => void;
}

export interface ScrollField {
  element: HTMLElement;
  /** Shows a value. A field the person is moving is left alone. */
  update: (value: number) => void;
  /** Whether it is being moved, or has not come to rest. */
  moving: () => boolean;
  /** Ends a movement: `finish` lands on its value and reports it, otherwise nothing more is reported. */
  stop: (finish: boolean) => void;
}

// Compose's pager is endless. Here the field keeps its own position, counted in
// rows without end, and draws it with a few elements that take the values coming
// into sight. Nothing scrolls natively: the browser would do that ahead of this
// code and show a field with no values on it.
/** Elements of a field: the centre and two rows on each side of it, for a height of up to four rows. */
const ROWS = 5;
/** How long after the last wheel event a field counts as let go, in ms. */
const REST = 110;
/** The same for a wheel that turns in clicks. */
const CLICK_REST = 160;
/** Compose's animateScrollToPage: a spring without bounce, stiffness 400. */
const OMEGA = 0.02;
/** How far a throw goes: the time it would take at the hand's speed, in ms. */
const THROW = 150;
/** A coalesced burst can have timestamps much closer than a mouse sample. */
const MIN_THROW_SPAN = 4;
/** Bound the hand speed in px/ms before converting to rows/ms. */
const MAX_THROW_SPEED = 8;
/** How closely a fast trackpad is followed, in ms. */
const FOLLOW = 40;

const mod = (value: number, by: number): number => ((value % by) + by) % by;

/**
 * The values a mouse wheel's clicks are worth, or 0 when they are not counted:
 * a trackpad's, or a wheel's the browser reports by its distance alone. Clicks
 * come in 120ths of `wheelDelta`, which is otherwise the distance times three.
 */
const clicks = (event: WheelEvent): number => {
  const { wheelDeltaY = 0 } = event as WheelEvent & { wheelDeltaY?: number };
  const way = Math.sign(event.deltaY);
  if (event.deltaMode === 1) return way * Math.max(1, Math.round(Math.abs(event.deltaY) / 3));
  if (wheelDeltaY && wheelDeltaY % 120 === 0 && Math.abs(wheelDeltaY + 3 * event.deltaY) > 1) {
    // The system's acceleration may be in the distance alone.
    return way * Math.max(Math.abs(wheelDeltaY) / 120, Math.round(Math.abs(event.deltaY) / 120));
  }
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
/** The pitch a row box implies: its declared pitch, else its span with the gap. */
export const pitchFrom = (declared: string, boxHeight: number, gap: string): number => {
  const pitch = Number.parseFloat(declared);
  if (Number.isFinite(pitch) && pitch > 0) return pitch;
  const spacing = Number.parseFloat(gap);
  return boxHeight + (Number.isFinite(spacing) && spacing > 0 ? spacing : 0);
};

export const createScrollField = (options: ScrollFieldOptions): ScrollField => {
  const { prefix, values, text, allowed, onSelect } = options;
  const cls = (name: string) => `${prefix}-time-picker__${name}`;
  const count = values.length;

  const element = document.createElement("div");
  element.className = `${cls("scroll-field")} ${cls(options.unit === "hour" ? "hours" : `${options.unit}s`)}`;
  element.setAttribute("role", "spinbutton");
  element.setAttribute("aria-label", options.label);
  element.setAttribute("data-type", options.unit);
  // md.comp.scroll-field.container-{3,4}-digits.min-width: the widest value
  // the field can show sets the container's minimum.
  element.setAttribute("data-digits", String(String(Math.max(...values)).length));
  element.tabIndex = 0;

  /** Syncs aria-valuemin/valuemax to the values currently reachable under minTime/maxTime. */
  const syncBounds = (): void => {
    const reachable = values.filter(allowed);
    const range = reachable.length ? reachable : values;
    element.setAttribute("aria-valuemin", String(Math.min(...range)));
    element.setAttribute("aria-valuemax", String(Math.max(...range)));
  };
  syncBounds();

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
  let kind = "";
  let dragging = false;
  let frame = 0;
  /** In rows a millisecond. */
  let speed = 0;
  /** When the field was last drawn by a movement of ours; 0 when there is none. */
  let clock = 0;
  /** The row a movement of ours is going to. */
  let goal: number | null = null;
  /** Where the wheel has turned to, the row it turned from, and whether it turns in clicks. */
  let wheel: number | null = null;
  let turned = 0;
  let coarse = false;
  let rest: ReturnType<typeof setTimeout> | undefined;
  /** Takes the listeners of a press off. */
  let release: (() => void) | undefined;

  const view = () => element.ownerDocument.defaultView;
  const disabled = () => element.getAttribute("aria-disabled") === "true";
  const valueAt = (row: number): number => values[mod(row, count)];
  /**
   * One row in the pointer's pixels, zoom and transforms included; 0 before it
   * is laid out. md.comp.scroll-field.items.gap shortens the row box inside
   * the pitch, so the pitch is the sheet's custom property; a box with no
   * declared pitch still spans its gap, so the box plus the gap is the pitch.
   */
  const pitch = (): number => {
    const style = getComputedStyle(pool[0].element);
    return pitchFrom(
      style.getPropertyValue(`--${prefix}-time-picker-pitch`),
      pool[0].element.getBoundingClientRect().height,
      style.getPropertyValue(`--${prefix}-time-picker-item-gap`),
    );
  };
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
    clock = 0;
    goal = null;
    wheel = null;
    coarse = false;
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

  /** Whether a movement goes on: not for a field that has left the page. */
  const here = (): boolean => {
    if (element.isConnected) return true;
    stop(false);
    options.onLost?.();
    return false;
  };

  const stop = (finish: boolean): void => {
    if (!moving()) return;
    const row = goal ?? nearest(Math.round(wheel ?? at));
    release?.();
    halt();
    pressed = dragging = false;
    if (finish) settle(row);
  };

  const settle = (row: number): void => {
    halt();
    at = row;
    draw();
    onSelect(values[current], true);
  };

  /** The time since the field was last drawn. A movement that takes over from another loses none. */
  const elapsed = (now: number): number => {
    const time = Math.max(0, Math.min(64, now - clock));
    clock = Math.max(clock, now);
    return time;
  };

  /** One step of Compose's spring, without bounce, with the speed the field has. */
  const spring = (to: number, time: number): void => {
    const left = at - to;
    const push = speed + OMEGA * left;
    const fade = Math.exp(-OMEGA * time);
    at = to + (left + push * time) * fade;
    speed = (push - OMEGA * (left + push * time)) * fade;
  };

  /** Stops what is moving and keeps its speed, for the next movement. */
  const take = (): void => {
    const [carried, time] = [speed, clock];
    halt();
    speed = carried;
    clock = time || (view()?.performance.now() ?? 0);
  };

  /**
   * Goes to a row: on Compose's spring, with the speed it has, or with `decay`
   * as a throw, which keeps the hand's speed and dies away from it.
   */
  const glide = (row: number, decay?: number): void => {
    const window = view();
    take();
    if (!window || !pitch() || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      settle(row);
      return;
    }
    goal = row;
    const tick = (now: number): void => {
      if (!here()) return;
      const time = elapsed(now);
      // The end of a decay is slow: the spring takes over, at the same speed.
      if (decay && Math.abs(at - row) > 0.3) {
        at = row + (at - row) * Math.exp(-time / decay);
        speed = (row - at) / decay;
      } else {
        spring(row, time);
      }
      if (Math.abs(at - row) < 0.006 && Math.abs(speed) < 0.0004) {
        settle(row);
        return;
      }
      draw();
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
  // through, in order, over the next frames. Clicks come apart and uneven: the
  // spring makes one movement of them, a click only moving where it ends.
  const follow = (): void => {
    const window = view();
    if (!window || frame) return;
    let last = 0;
    const tick = (now: number): void => {
      frame = 0;
      if (wheel === null || !here()) return;
      if (coarse) {
        const before = at;
        spring(wheel, elapsed(now));
        track(Math.abs(wheel - at) < 0.003 && Math.abs(speed) < 0.0004 ? wheel : at);
        if (at !== wheel || before !== at) frame = window.requestAnimationFrame(tick);
        else clock = speed = 0;
        return;
      }
      const gap = wheel - at;
      const near = Math.abs(gap) < 0.5 && !last;
      const part = near ? 1 : 1 - Math.exp(-Math.min(50, last ? now - last : 16) / FOLLOW);
      last = now;
      track(Math.abs(gap) < 0.02 ? wheel : at + gap * part);
      if (at !== wheel) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
  };

  element.addEventListener("wheel", (event) => {
    // Ctrl and wheel zooms the page; a wheel already moving the page is the page's.
    if (disabled() || event.ctrlKey || !event.cancelable || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.preventDefault();
    const size = pitch();
    if (dragging || !size || !event.deltaY) return;
    const notches = clicks(event);
    // A Mac's wheel has distances in 1/10 of a line, never whole pixels.
    const counted = notches !== 0 || !Number.isInteger(event.deltaY);
    if (wheel === null) {
      const from = counted && goal !== null ? goal : at;
      take();
      wheel = from;
      turned = Math.round(from);
    }
    coarse ||= counted;
    if (coarse && !frame) clock = view()?.performance.now() ?? 0;
    wheel += notches || event.deltaY / size;
    follow();
    clearTimeout(rest);
    rest = setTimeout(() => {
      if (!here()) return;
      const way = Math.sign((wheel ?? at) - turned);
      let end = Math.round(wheel ?? at);
      // One click of a wheel is a value, however short.
      if (coarse && end === turned) end += way;
      if (!coarse) speed = 0;
      glide(nearest(end));
    }, coarse ? CLICK_REST : REST);
  }, { passive: false });

  // Estimate speed from recent samples. A pause before release should settle
  // on the nearest value. `touch-action` leaves vertical movement to this code.
  let swallow = false;
  element.addEventListener("pointerdown", (down: PointerEvent) => {
    // One press at a time: each kind of pointer has a primary of its own.
    if ((pressed && down.pointerType !== kind) || !down.isPrimary || down.button !== 0 || disabled()) return;
    // A press on a moving field stops it there, and is not a choice. A second
    // primary of one kind means the system took the first without a word.
    const stopped = moving();
    release?.();
    halt();
    pressed = true;
    dragging = false;
    kind = down.pointerType;
    swallow = stopped;
    const origin = at;
    const size = pitch() || 1;
    const slop = down.pointerType === "mouse" ? 4 : 8;
    let from = down.clientY;
    const trail: Array<[number, number]> = [[down.timeStamp, down.clientY]];
    // When the pointer last moved: a stop held longer than the base window's
    // 100 ms settles instead of throwing once the hand lets go.
    let movedAt = down.timeStamp;
    const pushSample = (when: number, y: number): void => {
      const last = trail[trail.length - 1];
      if (last[0] === when && last[1] === y) return;
      if (last[1] !== y) movedAt = when;
      trail.push([when, y]);
    };
    const onMove = (event: PointerEvent): void => {
      if (!here()) return;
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
      for (const sample of event.getCoalescedEvents?.() ?? []) {
        pushSample(sample.timeStamp, sample.clientY);
      }
      pushSample(event.timeStamp, event.clientY);
      track(origin - (event.clientY - from) / size);
    };
    const onEnd = (event: Event, throwable: boolean): void => {
      if (!here()) return;
      release?.();
      const dragged = dragging;
      pressed = dragging = false;
      if (!dragged) {
        if (stopped) glide(nearest(Math.round(at)));
        return;
      }
      let hand = 0;
      if (throwable) {
        const { timeStamp } = event;
        // An up at the last move's position ends the gesture without slowing
        // down that move: it is not a sample, and the last move stays the
        // endpoint. A moved up adds its own position and time. A capture loss,
        // blur or visibility change releases from the last held sample.
        if (event.type === "pointerup") {
          const { clientY } = event as PointerEvent;
          if (clientY !== trail[trail.length - 1][1]) pushSample(timeStamp, clientY);
        }
        const [lastTime, lastY] = trail[trail.length - 1];
        // A stop held past the base window never throws: the hand had already
        // come to rest, and only its release arrives late.
        if (timeStamp - movedAt > 100) {
          hand = 0;
        } else {
          const recent = trail.filter(([when]) => timeStamp - when <= 100);
          let start: (typeof trail)[number] | undefined = recent[0];
          // Look farther back when a move arrived alone or timestamps tied.
          if (recent.length < 2 || start[0] >= lastTime) {
            start = undefined;
            for (let i = trail.length - 2; i >= 0; i--) {
              const sample = trail[i];
              if (timeStamp - sample[0] > 150) break;
              if (sample[0] < lastTime && sample[1] !== lastY) {
                start = sample;
                break;
              }
            }
          }
          if (start) {
            const velocity = (start[1] - lastY) / Math.max(MIN_THROW_SPAN, lastTime - start[0]);
            hand = Math.max(-MAX_THROW_SPEED, Math.min(MAX_THROW_SPEED, velocity)) / size;
          }
        }
      }
      const target = nearest(Math.round(at + hand * THROW));
      // The decay whose first speed is the hand's. Too short or too long a one
      // is not one movement: the spring then, from the hand's speed.
      const decay = hand ? (target - at) / hand : 0;
      speed = hand;
      glide(target, decay > 60 && decay < 190 ? decay : undefined);
    };
    const session = startDragSession({
      target: list,
      pointerId: down.pointerId,
      pointerType: down.pointerType,
      capture: false,
      allowTouchWithoutButtons: true,
      view: element.ownerDocument.defaultView ?? window,
      onMove,
      // A buttons=0 move before the release is real hand motion and is
      // followed. A lost capture carries the pointer's latest coordinates,
      // which can be off the hand (an off-track x, a planted tail); it
      // releases from the last held sample instead.
      shouldFollowLeave: (event) =>
        event.type === "pointermove" && dragging && event.timeStamp - movedAt <= 100 && event.clientY !== trail[trail.length - 1][1],
      onLift: (event) => onEnd(event, true),
      onCancel: (event) => onEnd(event, false),
    });
    release = () => {
      release = undefined;
      session.end();
      element.removeAttribute("data-dragging");
    };
  });

  element.addEventListener("click", (event) => {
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
      syncBounds();
      if (moving()) return;
      const next = values.indexOf(value);
      if (next >= 0 && (next !== current || at !== Math.round(at))) jump(next);
    },
    moving,
    stop,
  };
};
