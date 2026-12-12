// src/components/scroll-field/scroll-field.ts
//
// Standalone M3 Expressive Scroll Field component.
// Motion (drag, throw/fling, critically damped settle, wheel/trackpad) runs on
// the shared src/core/scroll engine (motion, track, release, landing, input).

import { startDragSession, type DragSession } from "../../core/scroll/input";
import { nearestToEnd } from "../../core/scroll/landing";
import { createMotion, WHEEL_NOTCH } from "../../core/scroll/motion";
import { SETTLE_RATE, flingDistance, release } from "../../core/scroll/release";
import { endlessStops, finiteStops, modulo, type Stops } from "../../core/scroll/track";
import { SCROLL_FIELD_DEFAULTS, SCROLL_FIELD_NAME, SCROLL_FIELD_PREFIX } from "./constants";
import type {
  ScrollFieldChangeDetail,
  ScrollFieldComponent,
  ScrollFieldConfig,
  ScrollFieldItem,
  ScrollFieldMode,
  ScrollFieldPrimitive,
  ScrollFieldSize,
} from "./types";

interface NormalizedItem {
  value: ScrollFieldPrimitive;
  label: string;
  disabled: boolean;
}

const ROWS = 5;
const FALLBACK_PITCH = 64;
const WHEEL_SETTLE_MS = 110;
const TYPEAHEAD_MS = 700;
const DEFAULT_SLOP_MOUSE = 4;
const DEFAULT_SLOP_TOUCH = 8;
/** Row-scale friction for Compose's spline fling (1 = carousel pages). */
const ROW_FLING_FRICTION = 3.2;
/** Pitch-scaled minimum fling speed (rows/s): 300 px/s at 60px pitch, 410 px/s at 82px pitch. */
const ROW_FLING_ROWS_PER_SEC = 5;
/** Cap throw speed (px/s) so fast flicks stay consistent across browser event cadences. */
const MAX_FLING_SPEED = 2400;
let scrollFieldIds = 0;

const isObjectItem = (item: ScrollFieldItem): item is { value: ScrollFieldPrimitive; label?: string; disabled?: boolean } =>
  typeof item === "object" && item !== null && "value" in item;

const inferInputMode = (items: readonly NormalizedItem[]): "numeric" | "decimal" | "text" => {
  let hasNumber = false;
  let hasDecimal = false;
  for (const item of items) {
    if (typeof item.value === "number") {
      hasNumber = true;
      if (!Number.isInteger(item.value)) hasDecimal = true;
    } else if (/^-?\d+\.\d+$/.test(item.label.trim())) {
      hasNumber = true;
      hasDecimal = true;
    } else if (/^-?\d+$/.test(item.label.trim())) {
      hasNumber = true;
    } else {
      return "text";
    }
  }
  if (!hasNumber) return "text";
  return hasDecimal ? "decimal" : "numeric";
};

const inferSize = (items: readonly NormalizedItem[], explicit: ScrollFieldSize): "small" | "medium" | "large" => {
  if (explicit !== "auto") return explicit;
  let maxLen = 0;
  for (const item of items) maxLen = Math.max(maxLen, item.label.length);
  if (maxLen >= 4) return "large";
  if (maxLen === 3) return "medium";
  return "small";
};

/** @internal Composite-host plumbing used by Time Picker; not part of the public ScrollFieldConfig. */
export interface ScrollFieldInternalConfig extends ScrollFieldConfig {
  activateOnKey?: boolean;
  onTypedComplete?: () => void;
  classes?: {
    field?: string;
    list?: string;
    item?: string;
    label?: string;
    offsetVar?: string;
    pitchVar?: string;
  };
}

export const createInternalScrollField = (config: ScrollFieldInternalConfig = { values: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] }): ScrollFieldComponent => {
  const prefix = config.prefix ?? SCROLL_FIELD_PREFIX;
  const base = `${prefix}-${SCROLL_FIELD_NAME}`;
  const cls = (part?: string) => (part ? `${base}__${part}` : base);

  const format = config.format ?? ((v: ScrollFieldPrimitive) => String(v));
  const ariaValueText = config.ariaValueText ?? format;
  const isAllowed = config.isAllowed ?? (() => true);
  const activateOnKey = config.activateOnKey ?? true;
  const fieldClass = config.classes?.field ?? cls();
  const listClass = config.classes?.list ?? cls("list");
  const itemClass = config.classes?.item ?? cls("item");
  const labelClass = config.classes?.label ?? cls("label");
  const offsetVar = config.classes?.offsetVar ?? `--${prefix}-${SCROLL_FIELD_NAME}-offset`;
  const pitchVar = config.classes?.pitchVar ?? `--${prefix}-${SCROLL_FIELD_NAME}-pitch`;
  const loop = config.loop ?? SCROLL_FIELD_DEFAULTS.loop;
  const requestedSize = config.size ?? SCROLL_FIELD_DEFAULTS.size;
  const sizing = config.sizing ?? SCROLL_FIELD_DEFAULTS.sizing;

  const normalize = (raw: readonly ScrollFieldItem[]): NormalizedItem[] =>
    raw.map((entry) => {
      if (isObjectItem(entry)) {
        return {
          value: entry.value,
          label: entry.label ?? format(entry.value),
          disabled: Boolean(entry.disabled),
        };
      }
      return { value: entry, label: format(entry), disabled: false };
    });

  let items = normalize(config.values?.length ? config.values : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

  let disabled = Boolean(config.disabled ?? SCROLL_FIELD_DEFAULTS.disabled);
  let errorState: boolean | string = config.error ?? SCROLL_FIELD_DEFAULTS.error;
  let mode: ScrollFieldMode = config.mode ?? SCROLL_FIELD_DEFAULTS.mode;
  let current = 0;
  if (config.value !== undefined) {
    const found = items.findIndex((item) => item.value === config.value);
    if (found >= 0) current = found;
  }

  // Root wrapper: optional caption + interactive box + error text below.
  const root = document.createElement("div");
  root.className = config.class ? `${cls("root")} ${config.class}` : cls("root");
  root.setAttribute("data-sizing", sizing);

  let captionEl: HTMLLabelElement | null = null;
  const fieldId = `${base}-${++scrollFieldIds}`;
  if (config.label) {
    captionEl = document.createElement("label");
    captionEl.className = cls("caption");
    captionEl.htmlFor = `${fieldId}-input`;
    captionEl.textContent = config.label;
    root.append(captionEl);
  }

  // Interactive scroll field container (anatomy parts 1 & 4).
  const field = document.createElement("div");
  field.className = fieldClass;
  field.id = fieldId;
  field.setAttribute("role", "spinbutton");
  field.setAttribute("aria-label", config.ariaLabel ?? config.label ?? "Scroll field");
  field.tabIndex = disabled ? -1 : 0;
  root.append(field);

  // Cropped scrolling viewport (anatomy parts 2 & 3).
  const list = document.createElement("div");
  list.className = listClass;
  list.setAttribute("aria-hidden", "true");
  field.append(list);

  const pool = Array.from({ length: ROWS }, () => {
    const row = document.createElement("div");
    row.className = itemClass;
    const label = document.createElement("span");
    label.className = labelClass;
    row.append(label);
    list.append(row);
    return { element: row, label, row: NaN };
  });

  // Direct text input (anatomy parts 5 & 6: active value + cursor).
  const input = document.createElement("input");
  input.type = "text";
  input.id = `${fieldId}-input`;
  input.className = cls("input");
  input.setAttribute("autocomplete", "off");
  input.setAttribute("spellcheck", "false");
  input.setAttribute("aria-label", config.ariaLabel ?? config.label ?? "Scroll field");
  field.append(input);

  // Error message below the scroll field (guidelines/page.md:87).
  const errorEl = document.createElement("p");
  errorEl.className = cls("error");
  errorEl.id = `${fieldId}-error`;
  errorEl.setAttribute("role", "alert");
  errorEl.hidden = true;
  root.append(errorEl);

  const listeners: { input: Set<(d: ScrollFieldChangeDetail) => void>; change: Set<(d: ScrollFieldChangeDetail) => void> } = {
    input: new Set(config.onInput ? [config.onInput] : []),
    change: new Set(config.onChange ? [config.onChange] : []),
  };

  const view = (): Window => field.ownerDocument.defaultView ?? window;
  const reducedMotion = (): boolean =>
    Boolean(view().matchMedia?.("(prefers-reduced-motion: reduce)").matches);

  const itemAllowed = (index: number): boolean => {
    const item = items[index];
    return Boolean(item && !item.disabled && isAllowed(item.value));
  };

  const readPitch = (): number => {
    const win = view();
    const style = win.getComputedStyle?.(field);
    const declared = style ? Number.parseFloat(style.getPropertyValue(pitchVar)) : NaN;
    if (Number.isFinite(declared) && declared > 0) return declared;
    // Fallback: minimum positive vertical spacing between visible slots (order-independent across pool wraps).
    const tops: number[] = [];
    for (const slot of pool) {
      if (!slot.element.hidden && typeof slot.element.getBoundingClientRect === "function") {
        const top = slot.element.getBoundingClientRect().top;
        if (Number.isFinite(top)) tops.push(top);
      }
    }
    tops.sort((a, b) => a - b);
    let minGap = Infinity;
    for (let i = 1; i < tops.length; i++) {
      const gap = tops[i]! - tops[i - 1]!;
      if (gap > 1 && gap < minGap) minGap = gap;
    }
    return Number.isFinite(minGap) ? minGap : FALLBACK_PITCH;
  };

  let lastPitch = FALLBACK_PITCH;
  const pitch = (): number => {
    const p = readPitch();
    if (p !== lastPitch && lastPitch > 0) {
      const ratio = p / lastPitch;
      lastPitch = p;
      motion.rebase(motion.position() * ratio);
    }
    return p;
  };

  const buildStops = (): Stops => {
    const p = pitch();
    if (loop) return endlessStops(items.length, p);
    const snaps = items.map((_, i) => i * p);
    return finiteStops(snaps, Math.max(0, (items.length - 1) * p), p);
  };

  const nearestAllowedIndex = (fromIndex: number, direction = 0): number => {
    const count = items.length;
    const norm = (i: number) => (loop ? modulo(i, count) : Math.max(0, Math.min(count - 1, i)));
    const start = norm(fromIndex);
    if (itemAllowed(start)) return start;
    for (let step = 1; step < count; step++) {
      const dirs = direction < 0 ? [-step, step] : [step, -step];
      for (const delta of dirs) {
        const candidate = start + delta;
        if (!loop && (candidate < 0 || candidate >= count)) continue;
        const idx = norm(candidate);
        if (itemAllowed(idx)) return idx;
      }
    }
    return start;
  };

  const detail = (): ScrollFieldChangeDetail => {
    const item = items[current]!;
    return { value: item.value, index: current, label: item.label, mode };
  };

  const emit = (kind: "input" | "change"): void => {
    const d = detail();
    for (const fn of listeners[kind]) fn(d);
  };

  const syncAria = (): void => {
    const item = items[current]!;
    const numeric = items.every((entry) => typeof entry.value === "number");
    if (numeric) {
      const nums = items.filter((_, i) => itemAllowed(i)).map((e) => e.value as number);
      const range = nums.length ? nums : items.map((e) => e.value as number);
      field.setAttribute("aria-valuemin", String(Math.min(...range)));
      field.setAttribute("aria-valuemax", String(Math.max(...range)));
      field.setAttribute("aria-valuenow", String(item.value));
    } else {
      field.setAttribute("aria-valuemin", "0");
      field.setAttribute("aria-valuemax", String(items.length - 1));
      field.setAttribute("aria-valuenow", String(current));
    }
    field.setAttribute("aria-valuetext", ariaValueText(item.value));
  };

  const syncVisualAttrs = (): void => {
    const resolvedSize = inferSize(items, requestedSize);
    field.setAttribute("data-size", resolvedSize);
    field.setAttribute("data-mode", mode);
    field.toggleAttribute("data-active", mode === "input");
    field.toggleAttribute("data-disabled", disabled);
    field.setAttribute("aria-disabled", String(disabled));
    field.tabIndex = disabled || mode === "input" ? -1 : 0;
    input.disabled = disabled;
    input.tabIndex = disabled || mode !== "input" ? -1 : 0;
    input.setAttribute("inputmode", config.inputMode ?? inferInputMode(items));

    const hasError = Boolean(errorState);
    field.toggleAttribute("data-error", hasError);
    field.setAttribute("aria-invalid", hasError ? "true" : "false");
    input.setAttribute("aria-invalid", hasError ? "true" : "false");
    if (typeof errorState === "string" && errorState.trim()) {
      errorEl.textContent = errorState;
      errorEl.hidden = false;
      field.setAttribute("aria-describedby", errorEl.id);
      input.setAttribute("aria-describedby", errorEl.id);
    } else {
      errorEl.textContent = "";
      errorEl.hidden = true;
      field.removeAttribute("aria-describedby");
      input.removeAttribute("aria-describedby");
    }
  };

  let lastEmittedIndex = current;
  let lastSettledIndex = current;
  let settleEmitsChange = false;

  const draw = (): void => {
    const p = pitch();
    const at = motion.position() / p;
    const centre = Math.round(at);
    const count = items.length;
    for (let row = centre - 2; row <= centre + 2; row++) {
      const slot = pool[modulo(row, ROWS)]!;
      const outOfBounds = !loop && (row < 0 || row >= count);
      if (outOfBounds) {
        slot.row = NaN;
        slot.label.textContent = "";
        slot.element.hidden = true;
        slot.element.removeAttribute("data-selected");
        slot.element.removeAttribute("data-disabled");
        continue;
      }
      slot.element.hidden = false;
      const idx = loop ? modulo(row, count) : row;
      const item = items[idx]!;
      if (slot.row !== row) {
        slot.row = row;
        slot.label.textContent = item.label;
      }
      slot.element.toggleAttribute("data-disabled", !itemAllowed(idx));
      slot.element.toggleAttribute("data-selected", row === centre);
      slot.element.style.setProperty(offsetVar, String(Number((row - at).toFixed(4))));
    }
    const clampedIndex = loop ? modulo(centre, count) : Math.max(0, Math.min(count - 1, centre));
    if (itemAllowed(clampedIndex) && (clampedIndex !== current || !field.hasAttribute("aria-valuenow"))) {
      current = clampedIndex;
      syncAria();
      if (current !== lastEmittedIndex) {
        lastEmittedIndex = current;
        emit("input");
      }
    }
  };

  const motion = createMotion({
    bounds: () => (loop ? null : [0, Math.max(0, (items.length - 1) * readPitch())]),
    reducedMotion,
    connected: () => field.isConnected,
    view,
    minSpeedSpan: 4,
    onFrame: draw,
    onRest: () => {
      if (!field.isConnected) {
        dragSession?.end();
        field.removeAttribute("data-dragging");
        clearTimeout(wheelTimer);
        wheelTimer = undefined;
        wheelTarget = null;
        settleEmitsChange = false;
        current = lastSettledIndex;
        lastEmittedIndex = current;
        const p = readPitch();
        lastPitch = p;
        motion.rebase(current * p);
        syncAria();
        draw();
        return;
      }
      const p = pitch();
      const row = Math.round(motion.position() / p);
      const idx = loop ? modulo(row, items.length) : Math.max(0, Math.min(items.length - 1, row));
      if (!itemAllowed(idx)) {
        const allowedIdx = nearestAllowedIndex(idx, 0);
        const stops = buildStops();
        motion.moveTo(stops.of(allowedIdx, motion.position()), SETTLE_RATE);
        return;
      }
      if (loop && Math.abs(row) > items.length * 4) {
        motion.rebase(idx * p);
      }
      current = idx;
      lastSettledIndex = idx;
      syncAria();
      if (settleEmitsChange) {
        settleEmitsChange = false;
        emit("change");
      }
    },
  });

  const goToIndex = (targetIndex: number, animate = true, direction = 0, emitChange = true): void => {
    const allowedIdx = nearestAllowedIndex(targetIndex, direction);
    const stops = buildStops();
    const targetPos = stops.of(allowedIdx, motion.position());
    settleEmitsChange = emitChange;
    if (animate && !reducedMotion()) {
      motion.moveTo(targetPos, SETTLE_RATE);
    } else {
      motion.jump(targetPos);
    }
  };

  const stepBy = (delta: number, animate = true): void => {
    if (disabled || mode !== "scroll") return;
    const p = pitch();
    const count = items.length;
    const fromRow = Math.round(motion.destination() / p);
    const dir = Math.sign(delta) || 1;
    let targetRow = loop
      ? fromRow + delta
      : Math.max(0, Math.min(count - 1, fromRow + delta));
    let idx = loop ? modulo(targetRow, count) : targetRow;
    if (!itemAllowed(idx)) {
      // Continue in the requested direction past disallowed values (wrapping if loop).
      let found = -1;
      for (let step = 1; step < count; step++) {
        const candidate = targetRow + dir * step;
        if (!loop && (candidate < 0 || candidate >= count)) break;
        const cIdx = loop ? modulo(candidate, count) : candidate;
        if (itemAllowed(cIdx)) {
          targetRow = candidate;
          found = cIdx;
          break;
        }
      }
      if (found < 0) return;
      idx = found;
    }
    if (!loop && idx === current) return;
    settleEmitsChange = true;
    const stops = buildStops();
    const nextPos = loop ? targetRow * p : stops.of(idx, motion.destination());
    if (animate && !reducedMotion()) {
      motion.moveTo(nextPos, SETTLE_RATE);
    } else {
      motion.jump(nextPos);
    }
  };

  // Pointer drag + throw + tap on inactive neighbour above/below.
  let dragSession: DragSession | null = null;
  let activePointerType: string | null = null;
  let dragStartY = 0;
  let lastMoveY = 0;

  const onPointerDown = (down: PointerEvent): void => {
    if (disabled) return;
    field.setAttribute("data-pointer", "");
    if (mode !== "scroll" || !down.isPrimary || down.button !== 0) return;
    // One press at a time: ignore a different pointer kind while a press is held.
    if (dragSession && activePointerType !== null && down.pointerType !== activePointerType) return;
    const stopped = motion.moving() || wheelTimer !== undefined;
    clearTimeout(wheelTimer);
    wheelTimer = undefined;
    wheelTarget = null;
    pitch();
    dragSession?.end();
    activePointerType = down.pointerType;
    dragStartY = lastMoveY = down.clientY;
    const slop = down.pointerType === "mouse" ? DEFAULT_SLOP_MOUSE : DEFAULT_SLOP_TOUCH;
    motion.press(down.pointerId, down.clientY, down.clientX, down.timeStamp, down.pointerType === "touch", slop, true);

    const onMove = (ev: PointerEvent): void => {
      if (!field.isConnected) {
        dragSession?.end();
        motion.cancel();
        field.removeAttribute("data-dragging");
        return;
      }
      const coalesced = ev.getCoalescedEvents?.() ?? [];
      for (let i = 0; i < coalesced.length - 1; i++) {
        const sample = coalesced[i]!;
        motion.sample(ev.pointerId, sample.clientY, sample.timeStamp);
      }
      const tracking = motion.move(ev.pointerId, ev.clientY, ev.clientX, ev.timeStamp);
      lastMoveY = ev.clientY;
      if (tracking && !field.hasAttribute("data-dragging")) {
        field.setAttribute("data-dragging", "");
        try { list.setPointerCapture(down.pointerId); } catch { /* ignore */ }
      }
    };

    const finish = (ev: Event, cancelled: boolean): void => {
      dragSession?.end();
      const wasDragging = motion.tracking();
      const time = "timeStamp" in ev && typeof ev.timeStamp === "number" ? ev.timeStamp : view().performance.now();
      if (wasDragging && !cancelled && ev.type === "pointerup" && "clientY" in ev) {
        const up = ev as PointerEvent;
        if (up.clientY !== lastMoveY) motion.move(up.pointerId, up.clientY, up.clientX, time);
      }
      const speed = motion.lift(time);
      field.removeAttribute("data-dragging");

      if (!field.isConnected) {
        settleEmitsChange = false;
        current = lastSettledIndex;
        lastEmittedIndex = current;
        const p = readPitch();
        lastPitch = p;
        motion.jump(current * p);
        return;
      }

      if (cancelled) {
        goToIndex(current, true, 0, true);
        return;
      }

      if (!wasDragging) {
        if (stopped) {
          goToIndex(current, true, 0, true);
          return;
        }
        // Tap on inactive neighbour above or below (guidelines/page.md:67).
        const rect = field.getBoundingClientRect();
        const centreY = rect.top + rect.height / 2;
        const offsetY = dragStartY - centreY;
        const p = pitch();
        if (Math.abs(offsetY) >= p * 0.45) {
          stepBy(offsetY > 0 ? 1 : -1);
        } else {
          goToIndex(current, true, 0, false);
        }
        return;
      }

      const rawVelocity = speed ?? 0;
      const velocity = Math.sign(rawVelocity) * Math.min(Math.abs(rawVelocity), MAX_FLING_SPEED);
      const stops = buildStops();
      const pos = motion.position();
      const p = pitch();
      let landing = stops.nearest(pos);
      if (Math.abs(velocity) >= ROW_FLING_ROWS_PER_SEC * p) {
        const travel = Math.max(p * 0.75, flingDistance(velocity, ROW_FLING_FRICTION));
        landing = nearestToEnd(stops, pos, velocity, travel);
      }
      const landingIdx = loop ? modulo(Math.round(landing / p), items.length) : Math.max(0, Math.min(items.length - 1, Math.round(landing / p)));
      if (!itemAllowed(landingIdx)) {
        const allowedIdx = nearestAllowedIndex(landingIdx, Math.sign(velocity));
        landing = stops.of(allowedIdx, landing);
      }
      const bounds = stops.bounds;
      const rel = release({
        position: pos,
        velocity,
        landing,
        start: bounds ? bounds[0] : -Infinity,
        end: bounds ? bounds[1] : Infinity,
      });
      settleEmitsChange = true;
      motion.letGo(rel, landing);
    };

    dragSession = startDragSession({
      target: list,
      pointerId: down.pointerId,
      pointerType: down.pointerType,
      capture: false,
      allowTouchWithoutButtons: true,
      shouldFollowLeave: (ev) => ev.type === "pointermove" && motion.moves(ev.timeStamp, ev.clientY),
      view: view(),
      onMove,
      onLift: (ev) => finish(ev, false),
      onCancel: (ev) => finish(ev, true),
      onEnd: () => {
        dragSession = null;
        activePointerType = null;
      },
    });
  };

  // Mouse wheel notches and trackpad scrolling via core/scroll/motion.
  let wheelTimer: ReturnType<typeof setTimeout> | undefined;
  let wheelGestureTime: number | null = null;
  let wheelNotchSize = 0;
  let wheelTarget: number | null = null;
  const onWheel = (ev: WheelEvent): void => {
    if (disabled || mode !== "scroll" || ev.ctrlKey || !ev.deltaY) return;
    if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
    ev.preventDefault();
    clearTimeout(wheelTimer);
    wheelTimer = undefined;
    const p = pitch();

    // Line/page wheel modes are always discrete steps (no raw pixel jump).
    if (ev.deltaMode !== 0) {
      wheelGestureTime = ev.timeStamp;
      wheelNotchSize = 0;
      wheelTarget = null;
      const steps = ev.deltaMode === 2 ? 3 : Math.max(1, Math.round(Math.abs(ev.deltaY) / 3));
      stepBy(Math.sign(ev.deltaY) * steps);
      return;
    }

    // Non-integer pixel deltas (macOS mouse wheels report 1/10-line fractions) are discrete clicks.
    if (!Number.isInteger(ev.deltaY)) {
      wheelGestureTime = ev.timeStamp;
      wheelNotchSize = 0;
      wheelTarget = null;
      stepBy(Math.sign(ev.deltaY));
      return;
    }

    // Classify pixel-mode wheel: discrete notches (>= WHEEL_NOTCH and consistent
    // multiples) step smoothly on core/scroll's spring without a raw pixel jump.
    if (wheelGestureTime === null || ev.timeStamp - wheelGestureTime > 100) {
      wheelNotchSize = Math.abs(ev.deltaY) >= WHEEL_NOTCH ? Math.abs(ev.deltaY) : 0;
      wheelTarget = null;
    }
    wheelGestureTime = ev.timeStamp;
    if (wheelNotchSize > 0) {
      const notches = Math.abs(ev.deltaY) / wheelNotchSize;
      if (notches > 0.5 && Math.abs(notches - Math.round(notches)) <= 0.02) {
        wheelTarget = null;
        stepBy(Math.sign(ev.deltaY) * Math.max(1, Math.round(notches)));
        return;
      }
      wheelNotchSize = 0;
    }

    // Continuous trackpad pixel scrolling: accumulate target and follow smoothly
    // on core/scroll's critically damped spring (no raw chunk jumps), then settle.
    const nextRaw = (wheelTarget ?? motion.position()) + ev.deltaY;
    wheelTarget = loop ? nextRaw : Math.max(0, Math.min((items.length - 1) * p, nextRaw));
    settleEmitsChange = false;
    motion.moveTo(wheelTarget, SETTLE_RATE);
    wheelTimer = setTimeout(() => {
      wheelTimer = undefined;
      const goal = wheelTarget ?? motion.position();
      wheelTarget = null;
      const stops = buildStops();
      const target = stops.nearest(goal);
      const idx = loop ? modulo(Math.round(target / p), items.length) : Math.max(0, Math.min(items.length - 1, Math.round(target / p)));
      const allowedIdx = nearestAllowedIndex(idx, Math.sign(ev.deltaY));
      settleEmitsChange = true;
      motion.moveTo(stops.of(allowedIdx, goal), SETTLE_RATE);
    }, WHEEL_SETTLE_MS);
  };

  // Direct text input commit + initial-character autocomplete for string values.
  let autocompleteTimer: ReturnType<typeof setTimeout> | undefined;
  let typeahead = "";

  const matchTyped = (raw: string): number => {
    const q = raw.trim().toLowerCase();
    if (!q) return -1;
    // Exact value or label match first.
    const exact = items.findIndex((item, i) => itemAllowed(i) && (item.label.toLowerCase() === q || String(item.value).toLowerCase() === q));
    if (exact >= 0) return exact;
    // Numeric equivalence (e.g. "7" matches "07" or 7, "2.70" matches 2.7).
    const num = Number(q);
    if (!Number.isNaN(num)) {
      const numMatch = items.findIndex((item, i) => itemAllowed(i) && Number(item.value) === num);
      if (numMatch >= 0) return numMatch;
    }
    // Prefix autocomplete for string values (guidelines/page.md:85).
    return items.findIndex((item, i) => itemAllowed(i) && item.label.toLowerCase().startsWith(q));
  };

  const commitInputText = (keepInvalid = false): boolean => {
    const idx = matchTyped(input.value);
    if (idx >= 0) {
      if (errorState === true) setError(false);
      goToIndex(idx, false, 0, true);
      input.value = items[idx]!.label;
      return true;
    }
    if (!keepInvalid) {
      setError(`Invalid value "${input.value.trim()}"`);
    }
    return false;
  };

  const onInputTyping = (): void => {
    const q = input.value.trim().toLowerCase();
    if (!q) return;
    // String initial-character autocomplete (guidelines/page.md:85).
    if (inferInputMode(items) === "text") {
      const idx = items.findIndex((item, i) => itemAllowed(i) && item.label.toLowerCase().startsWith(q));
      if (idx >= 0) {
        const full = items[idx]!.label;
        if (full.length > input.value.length) {
          const typedLen = input.value.length;
          input.value = full;
          input.setSelectionRange(typedLen, full.length);
        }
      }
    }
  };

  const onInputKeyDown = (ev: KeyboardEvent): void => {
    field.removeAttribute("data-pointer");
    if (ev.key === "Enter") {
      ev.preventDefault();
      if (commitInputText()) setMode("scroll", { focus: true });
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      input.value = items[current]!.label;
      setMode("scroll", { focus: true });
    } else if (ev.key === "ArrowUp" || ev.key === "ArrowDown") {
      ev.preventDefault();
      const next = current + (ev.key === "ArrowDown" ? 1 : -1);
      const allowedIdx = nearestAllowedIndex(next, ev.key === "ArrowDown" ? 1 : -1);
      goToIndex(allowedIdx, false, 0, true);
      input.value = items[allowedIdx]!.label;
      input.select();
    }
  };

  const onInputBlur = (): void => {
    if (mode === "input") commitInputText(false);
  };

  // Keyboard navigation in scroll mode (accessibility/page.md:34-38).
  const onFieldKeyDown = (ev: KeyboardEvent): void => {
    field.removeAttribute("data-pointer");
    if (disabled || field.getAttribute("aria-disabled") === "true" || mode !== "scroll") return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      stepBy(1, false);
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      stepBy(-1, false);
    } else if (ev.key === "PageDown") {
      ev.preventDefault();
      stepBy(Math.min(10, Math.max(1, items.length - 1)), false);
    } else if (ev.key === "PageUp") {
      ev.preventDefault();
      stepBy(-Math.min(10, Math.max(1, items.length - 1)), false);
    } else if (ev.key === "Home") {
      ev.preventDefault();
      const first = items.findIndex((_, i) => itemAllowed(i));
      if (first >= 0) goToIndex(first, false, 1, true);
    } else if (ev.key === "End") {
      ev.preventDefault();
      let last = -1;
      for (let i = items.length - 1; i >= 0; i--) if (itemAllowed(i)) { last = i; break; }
      if (last >= 0) goToIndex(last, false, -1, true);
    } else if (activateOnKey && (ev.key === "Enter" || ev.key === " ")) {
      ev.preventDefault();
      setMode("input", { focus: true });
    } else if (ev.key.length === 1) {
      clearTimeout(autocompleteTimer);
      typeahead += ev.key;
      let idx = matchTyped(typeahead);
      if (idx < 0 && typeahead.length > 1) {
        typeahead = ev.key;
        idx = matchTyped(typeahead);
      }
      if (idx >= 0) {
        goToIndex(idx, false, 0, true);
        if (config.onTypedComplete && /^\d+$/.test(typeahead)) {
          const canExtend = items.some((item, i) => itemAllowed(i) && String(item.value).length > typeahead.length && String(item.value).startsWith(typeahead));
          if (!canExtend) {
            typeahead = "";
            config.onTypedComplete();
            return;
          }
        }
      }
      autocompleteTimer = setTimeout(() => { typeahead = ""; }, TYPEAHEAD_MS);
    }
  };

  const setMode = (next: ScrollFieldMode, options?: { focus?: boolean; pointer?: boolean }): void => {
    if (disabled && next === "input") return;
    mode = next;
    if (options?.pointer) field.setAttribute("data-pointer", "");
    else field.removeAttribute("data-pointer");
    syncVisualAttrs();
    if (mode === "input") {
      motion.cancel();
      input.value = items[current]!.label;
      if (options?.focus) {
        input.focus();
        input.select();
      }
    } else {
      draw();
      if (options?.focus) field.focus();
    }
  };

  const setDisabled = (next: boolean): void => {
    disabled = Boolean(next);
    if (disabled && mode === "input") mode = "scroll";
    if (disabled) {
      dragSession?.end();
      motion.cancel();
    }
    syncVisualAttrs();
    draw();
  };

  const setError = (next: boolean | string): void => {
    errorState = next;
    syncVisualAttrs();
  };

  const onFocusOut = (ev: FocusEvent): void => {
    const next = ev.relatedTarget as Node | null;
    if (!next || !field.contains(next)) field.removeAttribute("data-pointer");
  };

  field.addEventListener("pointerdown", onPointerDown);
  field.addEventListener("wheel", onWheel, { passive: false });
  field.addEventListener("keydown", onFieldKeyDown);
  field.addEventListener("focusout", onFocusOut);
  input.addEventListener("input", onInputTyping);
  input.addEventListener("keydown", onInputKeyDown);
  input.addEventListener("blur", onInputBlur);

  // Initial sync & position.
  syncVisualAttrs();
  input.value = items[current]!.label;
  lastPitch = readPitch();
  motion.jump(current * lastPitch);

  return {
    element: root,
    fieldElement: field,
    inputElement: input,
    getValue: () => items[current]!.value,
    getValues: () => items.map((item) => item.value),
    getIndex: () => current,
    setValue(value, options) {
      const idx = items.findIndex((item) => item.value === value);
      if (idx < 0) return;
      goToIndex(idx, options?.animate ?? false, 0, false);
      input.value = items[current]!.label;
    },
    setValues(nextValues) {
      const next = normalize(nextValues);
      if (next.length === 0) return;
      const prevVal = items[current]?.value;
      items = next;
      const kept = items.findIndex((item) => item.value === prevVal);
      current = kept >= 0 ? kept : 0;
      for (const slot of pool) slot.row = NaN;
      syncVisualAttrs();
      motion.jump(current * pitch());
      input.value = items[current]!.label;
    },
    getMode: () => mode,
    setMode,
    toggleMode(options) {
      const next: ScrollFieldMode = mode === "scroll" ? "input" : "scroll";
      setMode(next, options);
      return next;
    },
    isDisabled: () => disabled,
    setDisabled,
    getError: () => errorState,
    setError,
    moving: () => motion.moving() || motion.pressed() || wheelTimer !== undefined,
    stop(finish) {
      const wasMoving = motion.moving() || motion.pressed() || wheelTimer !== undefined;
      clearTimeout(wheelTimer);
      wheelTimer = undefined;
      wheelTarget = null;
      dragSession?.end();
      field.removeAttribute("data-dragging");
      if (!wasMoving) return;
      if (finish) {
        const p = pitch();
        const row = Math.round(motion.destination() / p);
        const idx = loop ? modulo(row, items.length) : Math.max(0, Math.min(items.length - 1, row));
        goToIndex(idx, false, 0, true);
      } else {
        goToIndex(lastSettledIndex, false, 0, false);
      }
    },
    refresh() {
      syncAria();
      draw();
    },
    on(event, handler) {
      listeners[event].add(handler);
      return () => { listeners[event].delete(handler); };
    },
    off(event, handler) {
      listeners[event].delete(handler);
    },
    focus() {
      if (disabled) return;
      if (mode === "input") input.focus();
      else field.focus();
    },
    destroy() {
      clearTimeout(wheelTimer);
      clearTimeout(autocompleteTimer);
      dragSession?.end();
      motion.cancel();
      field.removeEventListener("pointerdown", onPointerDown);
      field.removeEventListener("wheel", onWheel);
      field.removeEventListener("keydown", onFieldKeyDown);
      field.removeEventListener("focusout", onFocusOut);
      input.removeEventListener("input", onInputTyping);
      input.removeEventListener("keydown", onInputKeyDown);
      input.removeEventListener("blur", onInputBlur);
      root.remove();
    },
  };
};

export const createScrollField = (config: ScrollFieldConfig = { values: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] }): ScrollFieldComponent =>
  createInternalScrollField(config);

export default createScrollField;
