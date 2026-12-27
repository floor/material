// src/components/scroll-field/scroll-field.ts
/**
 * Standalone Material 3 Scroll Field component (`createScrollField`).
 * Spec: https://m3.material.io/components/scroll-fields
 *
 * Uses the shared `core/scroll` engine (no duplicate motion code).
 */
import { SCROLL_FIELD_DEFAULTS, SCROLL_FIELD_EVENTS } from "./constants";
import { attachScrollInput, createScrollEngine, type ScrollEngine, type Track } from "../../core/scroll/engine";
import { createWindow, uniformRange, type WindowPlan } from "../../core/scroll/window";
import { markPrefixUsed } from "../../core/config";
import { isServerDocument } from "../../core/dom/server-document";
import type {
  ScrollFieldComponent,
  ScrollFieldConfig,
  ScrollFieldEvent,
  ScrollFieldEventType,
  ScrollFieldInputMode,
  ScrollFieldItem,
  ScrollFieldLabelAlign,
  ScrollFieldLabelPosition,
  ScrollFieldMode,
  ScrollFieldOption,
  ScrollFieldSize,
  ScrollFieldValue,
} from "./types";

const mod = (value: number, by: number): number => ((value % by) + by) % by;
let nextFieldId = 0;

const normalizeItem = (item: ScrollFieldItem): ScrollFieldOption =>
  typeof item === "string" || typeof item === "number" ? { value: item } : item;

type InputModality = "keyboard" | "pointer" | null;
const documentModality = new WeakMap<Document, { last: InputModality }>();

/**
 * Shared per-document input modality (SSR-safe), read in the capture phase so
 * an opener's pointer or key event is seen before the focus it moves. No
 * modality until an input arrives; until then the field follows
 * `:focus-visible`.
 */
const modalityOfDocument = (doc: Document): { last: InputModality } => {
  let state = documentModality.get(doc);
  if (!state) {
    state = { last: null };
    documentModality.set(doc, state);
    doc.addEventListener("pointerdown", () => { state!.last = "pointer"; }, true);
    doc.addEventListener("mousedown", () => { state!.last = "pointer"; }, true);
    doc.addEventListener("keydown", () => { state!.last = "keyboard"; }, true);
  }
  return state;
};

// Installed when the module loads, so a first click that creates and opens a
// picker in its handler is seen before the focus that handler moves.
if (typeof document !== "undefined") modalityOfDocument(document);

const inputModalityOf = (node: Node): { last: InputModality } => {
  const doc = node.ownerDocument;
  return doc ? modalityOfDocument(doc) : { last: null };
};

const matchesSelector = (element: Element, selector: string): boolean => {
  try {
    return element.matches(selector);
  } catch {
    return false;
  }
};

const NUMERIC_RE = /^-?\d+(\.\d+)?$/;

const inferInputMode = (items: readonly ScrollFieldOption[]): ScrollFieldInputMode => {
  if (items.length === 0) return "text";
  let hasDecimal = false;
  for (const item of items) {
    if (typeof item.value === "number") {
      if (!Number.isInteger(item.value)) hasDecimal = true;
    } else if (NUMERIC_RE.test(item.value.trim())) {
      if (item.value.includes(".")) hasDecimal = true;
    } else {
      return "text";
    }
  }
  return hasDecimal ? "decimal" : "numeric";
};

const inferSize = (labels: readonly string[]): Exclude<ScrollFieldSize, "auto"> => {
  let maxLen = 0;
  for (const s of labels) {
    if (s.length > maxLen) maxLen = s.length;
  }
  if (maxLen <= 2) return "small";
  if (maxLen === 3) return "medium";
  return "large";
};

export const createScrollField = (config: ScrollFieldConfig): ScrollFieldComponent => {
  markPrefixUsed();
  const prefix = config.prefix ?? SCROLL_FIELD_DEFAULTS.PREFIX;
  const cls = (part?: string) => (part ? `${prefix}-scroll-field__${part}` : `${prefix}-scroll-field`);
  const modCls = (modifier: string) => `${prefix}-scroll-field--${modifier}`;

  let items: ScrollFieldOption[] = config.values.map(normalizeItem);
  const loop = config.loop ?? SCROLL_FIELD_DEFAULTS.LOOP;
  const allowTextInput = config.textInput ?? true;
  let mode: ScrollFieldMode = allowTextInput ? (config.mode ?? SCROLL_FIELD_DEFAULTS.MODE) : "scroll";
  let disabled = Boolean(config.disabled);
  let errorState: boolean | string = config.error ?? false;
  let labelPosition: ScrollFieldLabelPosition = config.labelPosition === "bottom" ? "bottom" : "top";
  let labelAlign: ScrollFieldLabelAlign = config.labelAlign === "center" ? "center" : config.labelAlign === "end" ? "end" : "start";
  // The element layer dispatches the events itself through the element spec;
  // the factory root keeps dispatching them for direct factory users.
  const elementLayer = (config as ScrollFieldConfig & { __elementLayer?: boolean }).__elementLayer === true;

  const formatValue = (item: ScrollFieldOption): string => {
    if (item.label !== undefined) return item.label;
    if (config.format) return config.format(item.value);
    return String(item.value);
  };

  const spokenValue = (item: ScrollFieldOption): string => {
    const fn = config.valueText ?? config.text;
    if (fn) return fn(item.value);
    return formatValue(item);
  };

  const allowPredicate = config.isAllowed ?? config.allowed;
  const isIndexAllowed = (index: number): boolean => {
    const item = items[index];
    if (!item || item.disabled) return false;
    return allowPredicate ? allowPredicate(item.value) : true;
  };
  const hasAllowedItem = (): boolean => items.some((_, idx) => isIndexAllowed(idx));

  const clampOrWrapIndex = (rawIndex: number): number => {
    const count = items.length;
    if (count === 0) return 0;
    return loop ? mod(rawIndex, count) : Math.max(0, Math.min(count - 1, rawIndex));
  };

  const nearestAllowedIndex = (rawIndex: number, direction = 0): number => {
    const count = items.length;
    if (count === 0) return 0;
    const base = clampOrWrapIndex(rawIndex);
    if (isIndexAllowed(base)) return base;
    const stepDir = direction < 0 ? -1 : 1;
    for (let dist = 1; dist < count; dist++) {
      const a = base + dist * stepDir;
      if (loop || (a >= 0 && a < count)) {
        const idx = clampOrWrapIndex(a);
        if (isIndexAllowed(idx)) return idx;
      }
      const b = base - dist * stepDir;
      if (loop || (b >= 0 && b < count)) {
        const idx = clampOrWrapIndex(b);
        if (isIndexAllowed(idx)) return idx;
      }
    }
    return base;
  };

  const resolveInitialIndex = (): number => {
    if (items.length === 0) return 0;
    if (config.value !== undefined) {
      const found = items.findIndex((item) => item.value === config.value);
      if (found >= 0) return nearestAllowedIndex(found);
    }
    return nearestAllowedIndex(0);
  };

  let currentIndex = resolveInitialIndex();
  let lastReportedIndex = currentIndex;
  let preEditValue: ScrollFieldValue | undefined = items[currentIndex]?.value;
  let suppressRestChange = false;
  let caughtOnPress = false;
  let lastWheelStamp = -Infinity;
  let typeBuffer = "";
  let typeTimer: ReturnType<typeof setTimeout> | undefined;

  const listeners: Record<ScrollFieldEventType, Set<(detail: ScrollFieldEvent) => void>> = {
    input: new Set(),
    change: new Set(),
    mode: new Set(),
  };

  const emit = (type: ScrollFieldEventType, final: boolean): void => {
    const item = items[currentIndex];
    if (!item) return;
    const detail: ScrollFieldEvent = {
      value: item.value,
      index: currentIndex,
      mode,
      final,
    };
    if (type === SCROLL_FIELD_EVENTS.INPUT) {
      config.onInput?.(detail);
      config.onSelect?.(item.value, false);
    }
    if (type === SCROLL_FIELD_EVENTS.CHANGE) {
      config.onChange?.(detail);
      config.onSelect?.(item.value, true);
    }
    for (const handler of listeners[type]) handler(detail);
    if (!elementLayer) element.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  };

  // --- DOM structure ---
  const element = document.createElement("div");
  const resolvedSize = (): Exclude<ScrollFieldSize, "auto"> =>
    config.size && config.size !== "auto" ? config.size : inferSize(items.map(formatValue));

  const syncRootClasses = (): void => {
    const size = resolvedSize();
    const digits = size === "small" ? "2" : size === "medium" ? "3" : "4";
    element.dataset.digits = digits;
    const sizing = config.sizing ?? SCROLL_FIELD_DEFAULTS.SIZING;
    const extra = config.class ? ` ${config.class}` : "";
    const placement = `${labelPosition === "bottom" ? ` ${modCls("label-bottom")}` : ""}${labelAlign !== "start" ? ` ${modCls(`label-${labelAlign}`)}` : ""}`;
    element.className = `${cls()} ${modCls(size)} ${modCls(sizing)}${mode === "input" ? ` ${modCls("active")}` : ""}${disabled ? ` ${modCls("disabled")}` : ""}${errorState ? ` ${modCls("error")}` : ""}${placement}${extra}`;
  };

  const fieldUid = ++nextFieldId;
  const labelId = `${prefix}-scroll-field-label-${fieldUid}`;
  const inputId = `${prefix}-scroll-field-input-${fieldUid}`;

  let labelEl: HTMLLabelElement | null = null;
  if (config.label) {
    labelEl = document.createElement("label");
    labelEl.className = cls("field-label");
    labelEl.id = labelId;
    labelEl.htmlFor = inputId;
    labelEl.textContent = config.label;
  }

  const container = document.createElement("div");
  container.className = cls("container");
  container.setAttribute("role", "spinbutton");
  if (config.ariaLabel) {
    container.setAttribute("aria-label", config.ariaLabel);
  } else if (labelEl) {
    container.setAttribute("aria-labelledby", labelId);
  } else {
    container.setAttribute("aria-label", "Scroll field");
  }
  container.tabIndex = disabled ? -1 : 0;
  const inputModality = inputModalityOf(container);

  // Hidden width sizers: the value sizer holds every formatted value on its own
  // line so the container's max-content width is the widest value; the input
  // sizer mirrors the live input text in input mode so typed text is not cut.
  const valueSizer = document.createElement("span");
  valueSizer.className = cls("sizer");
  valueSizer.setAttribute("aria-hidden", "true");
  const inputSizer = document.createElement("span");
  inputSizer.className = `${cls("sizer")} ${cls("sizer--input")}`;
  inputSizer.setAttribute("aria-hidden", "true");
  container.append(valueSizer, inputSizer);

  const list = document.createElement("div");
  list.className = cls("list");
  list.setAttribute("aria-hidden", "true");
  container.append(list);

  type RowNode = { element: HTMLDivElement; label: HTMLSpanElement };
  let windowRevision = 0;

  const rowWindow = createWindow<string, RowNode>({
    keep: SCROLL_FIELD_DEFAULTS.VISIBLE_ROWS + 3,
    mount: (slot, reusable) => {
      const node: RowNode = reusable ?? (() => {
        const row = document.createElement("div");
        row.className = cls("item");
        const textSpan = document.createElement("span");
        textSpan.className = cls("label");
        row.append(textSpan);
        return { element: row, label: textSpan };
      })();
      const item = items[slot.index]!;
      node.element.dataset.index = String(slot.index);
      node.element.dataset.occurrence = String(slot.occurrence);
      node.element.setAttribute("role", "option");
      const isDisabledRow = !isIndexAllowed(slot.index);
      node.element.toggleAttribute("data-disabled", isDisabledRow);
      node.element.setAttribute("aria-disabled", isDisabledRow ? "true" : "false");
      node.element.removeAttribute("data-selected");
      node.element.setAttribute("aria-selected", "false");
      const text = formatValue(item);
      if (node.label.textContent !== text) node.label.textContent = text;
      return node;
    },
    order: (nodes, fixed) => {
      const desired = nodes.map((n) => n.element);
      const anchor = fixed?.element.parentNode === list ? fixed.element : null;
      if (!anchor) {
        for (const el of desired) list.append(el);
        return;
      }
      const anchorIdx = desired.indexOf(anchor);
      for (let i = anchorIdx - 1; i >= 0; i--) {
        const el = desired[i]!;
        const next = desired[i + 1]!;
        if (el.nextSibling !== next) list.insertBefore(el, next);
      }
      for (let i = anchorIdx + 1; i < desired.length; i++) {
        const el = desired[i]!;
        const prev = desired[i - 1]!;
        if (prev.nextSibling !== el) list.insertBefore(el, prev.nextSibling);
      }
    },
    unmount: (node) => {
      node.element.remove();
      node.element.removeAttribute("data-selected");
      node.element.removeAttribute("data-disabled");
      node.element.removeAttribute("aria-selected");
      node.element.removeAttribute("aria-disabled");
      delete node.element.dataset.index;
      delete node.element.dataset.occurrence;
    },
    dispose: (node) => {
      node.element.remove();
    },
  });

  const input = document.createElement("input");
  input.className = cls("input");
  input.id = inputId;
  input.type = "text";
  input.size = 1;
  input.setAttribute("size", "1");
  input.autocomplete = "off";
  input.setAttribute("autocomplete", "off");
  input.spellcheck = false;
  input.setAttribute("spellcheck", "false");
  if (config.ariaLabel) {
    input.setAttribute("aria-label", config.ariaLabel);
  } else if (labelEl) {
    input.setAttribute("aria-labelledby", labelId);
  } else {
    input.setAttribute("aria-label", "Scroll field");
  }
  container.append(input);

  const syncValueSizer = (): void => {
    valueSizer.textContent = Array.from(new Set(items.map(formatValue))).join("\n");
  };
  const syncInputSizer = (): void => {
    inputSizer.textContent = input.value;
  };

  const errorEl = document.createElement("div");
  errorEl.className = cls("error-text");
  errorEl.setAttribute("role", "alert");

  // Label placement: top (default) puts the label first, bottom after the
  // field; the error text stays last under both.
  const arrange = (): void => {
    if (labelPosition === "bottom") {
      element.append(container);
      if (labelEl) element.append(labelEl);
    } else {
      if (labelEl) element.append(labelEl);
      element.append(container);
    }
    element.append(errorEl);
  };
  arrange();

  const trackOf = (p: number): Track =>
    loop
      ? { kind: "loop", period: Math.max(1, items.length) * p }
      : { kind: "finite", bounds: [0, Math.max(0, items.length - 1) * p] };

  let lastPitch: number = SCROLL_FIELD_DEFAULTS.DEFAULT_PITCH;
  const pitch = (): number => {
    const win = element.ownerDocument.defaultView;
    const cssPitch = element.isConnected && win
      ? parseFloat(win.getComputedStyle(element).getPropertyValue(`--${prefix}-scroll-field-pitch`))
      : 0;
    // Transforms already scale row translations. Measuring a transformed
    // rectangle here would apply the ancestor's scale to the pitch twice.
    const row = rowWindow.entries[0]?.node.element;
    const h = cssPitch > 0 ? cssPitch : row && win ? parseFloat(win.getComputedStyle(row).height) : 0;
    const measured = h > 0 ? h : lastPitch;
    if (measured !== lastPitch) {
      const prev = lastPitch;
      lastPitch = measured;
      if (!(engine.moving() || engine.pressed() || engine.wheeling())) {
        engine.rebase(trackOf(measured), currentIndex * measured);
      } else if (prev > 0) {
        engine.rebase(trackOf(measured), (engine.position() / prev) * measured);
      }
    }
    return lastPitch;
  };

  const reducedMotion = (): boolean => {
    const win = element.ownerDocument.defaultView;
    return typeof win?.matchMedia === "function" && win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  };

  const syncAria = (): void => {
    const item = items[currentIndex];
    if (item) {
      const numeric = typeof item.value === "number" ? item.value : currentIndex + 1;
      container.setAttribute("aria-valuenow", String(numeric));
      container.setAttribute("aria-valuetext", spokenValue(item));
    } else {
      container.removeAttribute("aria-valuenow");
      container.removeAttribute("aria-valuetext");
    }
    container.setAttribute("aria-disabled", disabled ? "true" : "false");
    container.setAttribute("aria-invalid", errorState ? "true" : "false");
    container.tabIndex = disabled || mode === "input" ? -1 : 0;
    input.disabled = disabled;
    input.inputMode = config.inputMode ?? inferInputMode(items);
    input.setAttribute("inputmode", input.inputMode);
    input.setAttribute("aria-invalid", errorState ? "true" : "false");
  };

  const syncBounds = (): void => {
    if (items.length === 0) {
      container.removeAttribute("aria-valuemin");
      container.removeAttribute("aria-valuemax");
      return;
    }
    let hasReachable = false;
    let reachAllNumbers = true;
    let reachMin = Infinity;
    let reachMax = -Infinity;
    let allNumbers = true;
    let allMin = Infinity;
    let allMax = -Infinity;
    for (let i = 0; i < items.length; i++) {
      const val = items[i]!.value;
      const isNum = typeof val === "number";
      if (!isNum) {
        allNumbers = false;
      } else {
        if (val < allMin) allMin = val;
        if (val > allMax) allMax = val;
      }
      if (isIndexAllowed(i)) {
        hasReachable = true;
        if (!isNum) {
          reachAllNumbers = false;
        } else {
          if (val < reachMin) reachMin = val;
          if (val > reachMax) reachMax = val;
        }
      }
    }
    const useNumbers = hasReachable ? reachAllNumbers : allNumbers;
    if (useNumbers) {
      container.setAttribute("aria-valuemin", String(hasReachable ? reachMin : allMin));
      container.setAttribute("aria-valuemax", String(hasReachable ? reachMax : allMax));
    } else {
      container.setAttribute("aria-valuemin", "1");
      container.setAttribute("aria-valuemax", String(items.length));
    }
  };

  const syncError = (): void => {
    if (typeof errorState === "string" && errorState.length > 0) {
      errorEl.textContent = errorState;
      errorEl.hidden = false;
    } else {
      errorEl.textContent = "";
      errorEl.hidden = true;
    }
    syncRootClasses();
    syncAria();
  };

  const renderAt = (_positionPx: number): void => {
    const p = pitch();
    const owner = element.ownerDocument;
    // A row's own height is the pitch fallback. Resolve it in CSS until the
    // field has a live document, including fields adopted after creation.
    const serverPitch = isServerDocument(owner) || !owner.defaultView
      ? `var(--${prefix}-scroll-field-pitch, 100%)`
      : undefined;
    const actualPx = engine.position();
    const rowFloat = actualPx / p;
    const centreRow = Math.round(rowFloat);
    const count = items.length;
    const visibleExtent = 3 * p;
    const windowPx = actualPx - p;
    const plan: WindowPlan<string> = {
      count,
      revision: windowRevision,
      loop,
      identity: "occurrence",
      key: (index) => `${windowRevision}:${index}`,
      range: uniformRange(p, 1),
    };

    rowWindow.update(plan, windowPx, visibleExtent, [], (node, slot) => {
      const offset = slot.occurrence - rowFloat;
      node.element.style.transform = serverPitch
        ? `translate3d(0, calc(${serverPitch} * ${offset}), 0)`
        : `translate3d(0, ${(offset * p).toFixed(2)}px, 0)`;
      const isSelected = slot.occurrence === centreRow;
      node.element.toggleAttribute("data-selected", isSelected);
      node.element.setAttribute("aria-selected", isSelected ? "true" : "false");
      const isDisabledRow = !isIndexAllowed(slot.index);
      node.element.toggleAttribute("data-disabled", isDisabledRow);
      node.element.setAttribute("aria-disabled", isDisabledRow ? "true" : "false");
    });

    if (count > 0 && !suppressRestChange) {
      const nextIndex = clampOrWrapIndex(centreRow);
      if (nextIndex !== currentIndex && isIndexAllowed(nextIndex)) {
        currentIndex = nextIndex;
        syncAria();
        if (lastReportedIndex !== currentIndex) {
          lastReportedIndex = currentIndex;
          emit("input", false);
        }
      }
    }
  };

  const mapWheelStep = (event: WheelEvent, p: number | undefined): { delta: number; notched?: boolean } | null => {
    const size = p ?? pitch();
    if (!size || !event.deltaY) return null;
    const gap = event.timeStamp - lastWheelStamp;
    lastWheelStamp = event.timeStamp;
    const way = Math.sign(event.deltaY);
    const { wheelDeltaY = 0 } = event as WheelEvent & { wheelDeltaY?: number };
    let clicks = 0;
    if (event.deltaMode === 1) {
      clicks = way * Math.max(1, Math.round(Math.abs(event.deltaY) / 3));
    } else if (wheelDeltaY && wheelDeltaY % 120 === 0 && Math.abs(wheelDeltaY + 3 * event.deltaY) > 1) {
      clicks = way * Math.max(Math.abs(wheelDeltaY) / 120, Math.round(Math.abs(event.deltaY) / 120));
    }
    if (clicks !== 0) {
      return { delta: clicks * size, notched: true };
    }
    if (!Number.isInteger(event.deltaY) && gap > 110) {
      return { delta: way * size, notched: true };
    }
    return { delta: event.deltaY, notched: false };
  };

  const snapToAllowedRow = (projectedPx: number, velocity: number, direction: -1 | 0 | 1): number => {
    const p = pitch();
    if (items.length === 0) return 0;
    const rawRow = Math.round(projectedPx / p);
    const dir = direction !== 0 ? direction : velocity;
    const allowedIdx = nearestAllowedIndex(rawRow, dir);
    if (!loop) return allowedIdx * p;
    const count = items.length;
    const cycle = Math.floor(rawRow / count);
    let bestRow = cycle * count + allowedIdx;
    for (const delta of [-count, count]) {
      const cand = bestRow + delta;
      if (Math.abs(cand - rawRow) < Math.abs(bestRow - rawRow)) bestRow = cand;
    }
    return bestRow * p;
  };

  const engine: ScrollEngine = createScrollEngine({
    axis: "y",
    track: trackOf(lastPitch),
    snap: (_px, speed, intent) => snapToAllowedRow(intent.projected, speed, intent.direction),
    project: (px, speed) => (Math.abs(speed) < 180 ? px : px + speed * 0.15),
    // A row is a value. Continuous turns reach the nearest row by distance,
    // while counted clicks accumulate from the spring destination.
    wheel: {
      quietMs: 110, pitch, step: mapWheelStep,
      turn: { threshold: 3, carryMs: 0 },
    },
    reducedMotion,
    connected: () => element.isConnected,
    onFrame: (pos) => renderAt(pos),
    onRest: (pos) => {
      if (!element.isConnected) {
        config.onLost?.();
        return;
      }
      if (!hasAllowedItem()) return;
      const p = pitch();
      const settledRow = Math.round(pos / p);
      const settledIdx = nearestAllowedIndex(settledRow);
      const skipChange = suppressRestChange && settledIdx === currentIndex;
      suppressRestChange = false;
      currentIndex = settledIdx;
      lastReportedIndex = settledIdx;
      // Re-normalise position to [0, count) * pitch at rest without re-triggering onRest.
      engine.rebase(trackOf(p), settledIdx * p);
      syncAria();
      if (!skipChange) emit("change", true);
    },
  });

  const isEngineMoving = (): boolean =>
    engine.moving() || engine.pressed() || engine.wheeling();

  const detachEngine = attachScrollInput(engine, container, {
    capture: false,
    followCaptureLoss: false,
    allowTouchWithoutButtons: true,
    enabled: () => !disabled && mode !== "input" && hasAllowedItem(),
    onPress: () => {
      pitch();
      caughtOnPress = false;
    },
    onCatch: () => {
      caughtOnPress = true;
    },
    onDrag: (dragging) => {
      element.toggleAttribute("data-dragging", dragging);
    },
    onTap: (ev, retarget) => {
      if (caughtOnPress && !retarget) {
        caughtOnPress = false;
        const p = pitch();
        const curRow = Math.round(engine.position() / p);
        const nearest = nearestAllowedIndex(curRow);
        const targetRow = loop ? curRow + ((nearest - clampOrWrapIndex(curRow) + items.length + Math.floor(items.length / 2)) % items.length - Math.floor(items.length / 2)) : nearest;
        engine.scrollTo(targetRow * p, "animate");
        return;
      }
      caughtOnPress = false;
      if (disabled || mode === "input") return false;
      if (!ev.composedPath().includes(container)) return false;
      const hit = (ev.target as HTMLElement | null)?.closest<HTMLElement>(`.${cls("item")}`);
      if (!hit || hit.dataset.index === undefined) {
        if (retarget) return "resume";
        const rect = container.getBoundingClientRect();
        if (rect.height > 0) {
          stepBy(ev.clientY < rect.top + rect.height / 2 ? -1 : 1);
          return;
        }
        return false;
      }
      const hitIdx = Number(hit.dataset.index);
      if (!retarget && hitIdx === currentIndex) {
        if (allowTextInput) setMode("input");
        return;
      }
      if (!isIndexAllowed(hitIdx)) return false;
      const p = pitch();
      if (hit.dataset.occurrence !== undefined) {
        engine.scrollTo(Number(hit.dataset.occurrence) * p, "tap");
        return;
      }
      const curRow = Math.round(engine.position() / p);
      let delta = hitIdx - clampOrWrapIndex(curRow);
      if (loop && items.length > 0) {
        if (delta > items.length / 2) delta -= items.length;
        if (delta < -items.length / 2) delta += items.length;
      }
      engine.scrollTo((curRow + delta) * p, "tap");
    },
    onLost: () => config.onLost?.(),
  });

  const resizeObserver = typeof ResizeObserver === "function"
    ? new ResizeObserver(() => {
        if (element.isConnected && mode !== "input") {
          renderAt(engine.position());
        }
      })
    : null;
  resizeObserver?.observe(container);

  // --- Input modality tracking (keyboard-only focus ring) ---
  // data-pointer suppresses a browser's :focus-visible match on pointer focus
  // (WebKit matches it for every focus inside a modal dialog); keyboard focus
  // sets data-keyboard-focus and clears the pointer mark.
  const pointerFocus = (): void => {
    container.removeAttribute("data-keyboard-focus");
    container.setAttribute("data-pointer", "");
  };
  const keyboardFocus = (): void => {
    container.removeAttribute("data-pointer");
    container.setAttribute("data-keyboard-focus", "");
  };
  const onPointerDownModality = (): void => {
    inputModality.last = "pointer";
    pointerFocus();
  };
  const onKeyDownModality = (): void => {
    inputModality.last = "keyboard";
    if (matchesSelector(container, ":focus")) keyboardFocus();
  };
  const onContainerFocus = (): void => {
    const keyboard = inputModality.last === "keyboard"
      || (inputModality.last === null && matchesSelector(container, ":focus-visible"));
    if (keyboard) keyboardFocus();
    else if (inputModality.last === "pointer") pointerFocus();
    else {
      container.removeAttribute("data-keyboard-focus");
      container.removeAttribute("data-pointer");
    }
  };
  const onContainerBlur = (): void => {
    container.removeAttribute("data-keyboard-focus");
    container.removeAttribute("data-pointer");
  };
  container.addEventListener("pointerdown", onPointerDownModality);
  container.addEventListener("keydown", onKeyDownModality);
  container.addEventListener("focus", onContainerFocus);
  container.addEventListener("blur", onContainerBlur);

  // --- Value matching for typing & autocomplete ---
  const findTypedMatch = (raw: string): number => {
    const query = raw.trim().toLowerCase();
    if (!query) return -1;
    // 1. Exact formatted label or value match.
    for (let i = 0; i < items.length; i++) {
      if (!isIndexAllowed(i)) continue;
      const item = items[i]!;
      const label = formatValue(item).toLowerCase();
      if (label === query || String(item.value).toLowerCase() === query) return i;
    }
    // 2. Numeric match (e.g. "7" -> 7 or "2.7" -> 2.7).
    const num = Number(query);
    if (!Number.isNaN(num)) {
      for (let i = 0; i < items.length; i++) {
        if (!isIndexAllowed(i)) continue;
        if (items[i]!.value === num) return i;
      }
    }
    // 3. String prefix autocomplete (M3 scroll-fields guidelines).
    for (let i = 0; i < items.length; i++) {
      if (!isIndexAllowed(i)) continue;
      const label = formatValue(items[i]!).toLowerCase();
      if (label.startsWith(query)) return i;
    }
    return -1;
  };

  const findNextAllowed = (fromIndex: number, dir: 1 | -1): number => {
    const count = items.length;
    for (let dist = 1; dist < count; dist++) {
      const cand = fromIndex + dist * dir;
      if (!loop && (cand < 0 || cand >= count)) break;
      const idx = clampOrWrapIndex(cand);
      if (isIndexAllowed(idx)) return idx;
    }
    return fromIndex;
  };

  const commitKeyboardIndex = (targetIdx: number, visualDir: -1 | 0 | 1 = 0): void => {
    if (items.length === 0 || !isIndexAllowed(targetIdx)) return;
    const p = pitch();
    const curRow = Math.round(engine.position() / p);
    const curMod = clampOrWrapIndex(curRow);
    let stepRow = targetIdx;
    if (loop) {
      const count = items.length;
      let d = targetIdx - curMod;
      if (visualDir > 0 && d <= 0) d += count;
      else if (visualDir < 0 && d >= 0) d -= count;
      else if (visualDir === 0) {
        if (d > count / 2) d -= count;
        if (d < -count / 2) d += count;
      }
      stepRow = curRow + d;
    }
    const changed = targetIdx !== currentIndex;
    currentIndex = targetIdx;
    lastReportedIndex = targetIdx;
    syncAria();
    if (reducedMotion()) {
      suppressRestChange = false;
      engine.rebase(trackOf(p), targetIdx * p);
    } else {
      suppressRestChange = true;
      engine.scrollTo(stepRow * p, "animate");
    }
    if (changed) emit("change", true);
  };

  const stepBy = (delta: number): void => {
    if (disabled || items.length === 0 || delta === 0) return;
    const count = items.length;
    const dir: 1 | -1 = delta > 0 ? 1 : -1;
    const steps = Math.min(Math.abs(delta), Math.max(1, count - 1));
    let targetIdx = currentIndex;
    if (steps === 1) {
      targetIdx = findNextAllowed(currentIndex, dir);
    } else {
      const raw = loop
        ? mod(currentIndex + dir * steps, count)
        : Math.max(0, Math.min(count - 1, currentIndex + dir * steps));
      if (isIndexAllowed(raw)) {
        targetIdx = raw;
      } else {
        // Scan outward in dir first, then back toward currentIndex if finite end is disallowed.
        let found = -1;
        for (let dist = 1; dist < count; dist++) {
          const cand = raw + dist * dir;
          if (!loop && (cand < 0 || cand >= count)) break;
          const idx = clampOrWrapIndex(cand);
          if (isIndexAllowed(idx)) { found = idx; break; }
        }
        if (found < 0 && !loop) {
          for (let dist = 1; dist < count; dist++) {
            const cand = raw - dist * dir;
            if (cand < 0 || cand >= count) break;
            if (isIndexAllowed(cand)) { found = cand; break; }
          }
        }
        if (found >= 0) targetIdx = found;
      }
    }
    if (targetIdx !== currentIndex) {
      commitKeyboardIndex(targetIdx, dir);
    }
  };

  const canExtendTypedBuffer = (query: string, matchedIdx: number): boolean => {
    const q = query.trim().toLowerCase();
    if (!q) return false;
    for (let i = 0; i < items.length; i++) {
      if (i === matchedIdx || !isIndexAllowed(i)) continue;
      const item = items[i]!;
      const lbl = formatValue(item).toLowerCase();
      const raw = String(item.value).toLowerCase();
      if ((lbl.startsWith(q) && lbl.length > q.length) || (raw.startsWith(q) && raw.length > q.length)) {
        return true;
      }
    }
    return false;
  };

  const onContainerKeyDown = (e: KeyboardEvent): void => {
    if (
      disabled ||
      mode === "input" ||
      e.target === input ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      container.getAttribute("aria-disabled") === "true"
    ) {
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      stepBy(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      stepBy(-1);
    } else if (e.key === "PageDown") {
      e.preventDefault();
      stepBy(10);
    } else if (e.key === "PageUp") {
      e.preventDefault();
      stepBy(-10);
    } else if (e.key === "Home") {
      e.preventDefault();
      let first = -1;
      for (let i = 0; i < items.length; i++) {
        if (isIndexAllowed(i)) { first = i; break; }
      }
      if (first >= 0) commitKeyboardIndex(first, 0);
    } else if (e.key === "End") {
      e.preventDefault();
      let last = -1;
      for (let i = items.length - 1; i >= 0; i--) {
        if (isIndexAllowed(i)) { last = i; break; }
      }
      if (last >= 0) commitKeyboardIndex(last, 0);
    } else if ((e.key === "Enter" || e.key === " ") && allowTextInput) {
      e.preventDefault();
      setMode("input");
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      typeBuffer += e.key;
      if (typeTimer) clearTimeout(typeTimer);
      typeTimer = setTimeout(() => { typeBuffer = ""; }, 700);
      const match = findTypedMatch(typeBuffer);
      if (match >= 0) {
        commitKeyboardIndex(match, 0);
        if (!canExtendTypedBuffer(typeBuffer, match)) {
          typeBuffer = "";
          config.onTyped?.();
        }
      }
    }
  };
  container.addEventListener("keydown", onContainerKeyDown);

  // --- Direct text-input mode ---
  const commitInput = (exitMode: boolean, restoreFocus = exitMode): void => {
    const match = findTypedMatch(input.value);
    if (match >= 0) {
      currentIndex = match;
      lastReportedIndex = match;
      const p = pitch();
      engine.rebase(trackOf(p), match * p);
      input.value = formatValue(items[match]!);
      syncInputSizer();
      syncAria();
      if (exitMode) {
        setMode("scroll");
        if (restoreFocus) container.focus();
      }
      emit("change", true);
      config.onTyped?.();
    } else {
      // Restore valid display text when exiting without a valid match.
      if (exitMode) {
        const cur = items[currentIndex];
        input.value = cur ? formatValue(cur) : "";
        syncInputSizer();
        setMode("scroll");
        if (restoreFocus) container.focus();
      }
    }
  };

  const onInputEvent = (e: Event): void => {
    e.stopPropagation();
    syncInputSizer();
    if (disabled) return;
    const match = findTypedMatch(input.value);
    if (match >= 0 && match !== currentIndex) {
      currentIndex = match;
      lastReportedIndex = match;
      const p = pitch();
      engine.rebase(trackOf(p), match * p);
      syncAria();
      emit("input", false);
    }
  };
  const onInputNativeChange = (e: Event): void => {
    e.stopPropagation();
  };

  const onInputKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      commitInput(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      const matchPre = preEditValue !== undefined
        ? items.findIndex((item, idx) => item.value === preEditValue && isIndexAllowed(idx))
        : -1;
      const restored = matchPre >= 0
        ? matchPre
        : isIndexAllowed(currentIndex)
          ? currentIndex
          : nearestAllowedIndex(currentIndex);
      currentIndex = restored;
      lastReportedIndex = restored;
      const p = pitch();
      engine.rebase(trackOf(p), restored * p);
      const cur = items[restored];
      input.value = cur ? formatValue(cur) : "";
      syncInputSizer();
      syncAria();
      setMode("scroll");
      container.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      stepBy(1);
      const cur = items[currentIndex];
      if (cur) {
        input.value = formatValue(cur);
        syncInputSizer();
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      stepBy(-1);
      const cur = items[currentIndex];
      if (cur) {
        input.value = formatValue(cur);
        syncInputSizer();
      }
    }
  };

  const onInputBlur = (): void => {
    if (mode === "input") commitInput(true, false);
  };

  input.addEventListener("input", onInputEvent);
  input.addEventListener("change", onInputNativeChange);
  input.addEventListener("keydown", onInputKeyDown);
  input.addEventListener("blur", onInputBlur);

  const setMode = (nextMode: ScrollFieldMode): ScrollFieldComponent => {
    if (!allowTextInput && nextMode === "input") return api;
    if (nextMode === mode) return api;
    pitch();
    mode = nextMode;
    if (isEngineMoving()) engine.stop("finish");
    if (mode === "input") {
      preEditValue = items[currentIndex]?.value;
      const cur = items[currentIndex];
      input.value = cur ? formatValue(cur) : "";
      syncInputSizer();
      syncRootClasses();
      syncAria();
      input.focus();
      input.select();
    } else {
      syncRootClasses();
      syncAria();
    }
    emit("mode", true);
    return api;
  };

  // Initial paint
  syncRootClasses();
  syncBounds();
  syncError();
  const initialPitch = pitch();
  engine.rebase(trackOf(initialPitch), currentIndex * initialPitch);
  syncAria();
  syncValueSizer();
  if (items[currentIndex]) input.value = formatValue(items[currentIndex]!);
  syncInputSizer();

  const api: ScrollFieldComponent = {
    element,
    getValue: () => items[currentIndex]?.value,
    setValue: (value, opts) => {
      if (isEngineMoving() && !opts?.force) return api;
      const idx = items.findIndex((item) => item.value === value);
      if (idx < 0) return api;
      return api.setIndex(idx, opts);
    },
    update: (value) => api.setValue(value),
    getIndex: () => currentIndex,
    setIndex: (index, opts) => {
      if (isEngineMoving() && !opts?.force) return api;
      if (items.length === 0) return api;
      const target = nearestAllowedIndex(index);
      // A forced value replaces the pending step. Rebasing a running spring
      // would carry its remaining distance into the new selection.
      if (opts?.force) {
        suppressRestChange = false;
        engine.stop("cancel");
      }
      currentIndex = target;
      lastReportedIndex = target;
      const p = pitch();
      if (opts?.animate) {
        engine.scrollTo(target * p, "animate");
      } else {
        engine.rebase(trackOf(p), target * p);
        syncAria();
        if (mode === "input" && items[target]) {
          input.value = formatValue(items[target]!);
          syncInputSizer();
        }
      }
      return api;
    },
    getValues: () => items,
    setValues: (nextValues) => {
      suppressRestChange = false;
      engine.stop("cancel");
      const prevVal = items[currentIndex]?.value;
      items = nextValues.map(normalizeItem);
      windowRevision++;
      const found = prevVal !== undefined ? items.findIndex((it) => it.value === prevVal) : -1;
      currentIndex = found >= 0 ? nearestAllowedIndex(found) : nearestAllowedIndex(0);
      lastReportedIndex = currentIndex;
      syncRootClasses();
      syncValueSizer();
      syncBounds();
      const p = pitch();
      engine.rebase(trackOf(p), currentIndex * p);
      syncAria();
      input.value = items[currentIndex] ? formatValue(items[currentIndex]!) : "";
      syncInputSizer();
      return api;
    },
    getMode: () => mode,
    setMode,
    toggleMode: () => setMode(mode === "scroll" ? "input" : "scroll"),
    isDisabled: () => disabled,
    setDisabled: (next) => {
      disabled = Boolean(next);
      if (disabled) engine.stop("cancel");
      syncRootClasses();
      syncAria();
      return api;
    },
    setError: (next) => {
      errorState = next;
      syncError();
      return api;
    },
    setLabelPosition: (next) => {
      const resolved: ScrollFieldLabelPosition = next === "bottom" ? "bottom" : "top";
      if (resolved === labelPosition) return api;
      labelPosition = resolved;
      arrange();
      syncRootClasses();
      return api;
    },
    setLabelAlign: (next) => {
      const resolved: ScrollFieldLabelAlign = next === "center" ? "center" : next === "end" ? "end" : "start";
      if (resolved === labelAlign) return api;
      labelAlign = resolved;
      syncRootClasses();
      return api;
    },
    isMoving: () => !suppressRestChange && isEngineMoving(),
    stop: (finish = false) => {
      pitch();
      if (finish && !isEngineMoving()) return api;
      engine.stop(finish ? "finish" : "cancel");
      return api;
    },
    syncBounds: () => {
      windowRevision++;
      syncBounds();
      const p = pitch();
      if (items.length > 0 && !isIndexAllowed(currentIndex)) {
        const next = nearestAllowedIndex(currentIndex);
        currentIndex = next;
        lastReportedIndex = next;
        engine.rebase(trackOf(p), next * p);
        if (items[next]) {
          input.value = formatValue(items[next]!);
          syncInputSizer();
        }
      } else {
        renderAt(engine.position());
      }
      syncAria();
      return api;
    },
    focus: () => {
      if (mode === "input") input.focus();
      else container.focus();
      return api;
    },
    on: (event, handler) => {
      listeners[event].add(handler);
      return api;
    },
    off: (event, handler) => {
      listeners[event].delete(handler);
      return api;
    },
    destroy: () => {
      if (typeTimer) clearTimeout(typeTimer);
      resizeObserver?.disconnect();
      detachEngine();
      engine.destroy();
      rowWindow.destroy();
      element.removeAttribute("data-dragging");
      container.removeEventListener("pointerdown", onPointerDownModality);
      container.removeEventListener("keydown", onKeyDownModality);
      container.removeEventListener("focus", onContainerFocus);
      container.removeEventListener("blur", onContainerBlur);
      container.removeEventListener("keydown", onContainerKeyDown);
      input.removeEventListener("input", onInputEvent);
      input.removeEventListener("change", onInputNativeChange);
      input.removeEventListener("keydown", onInputKeyDown);
      input.removeEventListener("blur", onInputBlur);
      listeners.input.clear();
      listeners.change.clear();
      listeners.mode.clear();
      element.remove();
    },
  };

  return api;
};

export default createScrollField;
