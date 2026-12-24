// src/components/scaffold/drag-handle.ts
//
// Interactive drag handle controller for two-pane scaffolds (#987).
//
// Library constants (not Material 3 spec values):
//   - SPLIT_MIN_PANE (100px): minimum width of either flexible pane in split-pane
//   - FIXED_FLEX_MIN (320px): WCAG 1.4.10 minimum width of the flexible pane in fixed-and-flexible layouts
//   - COLLAPSE_THRESHOLD (180px): dragging a fixed pane below this snaps it to collapsed (0px)
//   - KEY_STEP (24px) / KEY_STEP_LARGE (48px): ArrowLeft/ArrowRight and Shift+Arrow keyboard steps
//   - DRAG_THRESHOLD (4px), LONG_PRESS_MS (500ms), DOUBLE_TAP_MS (350ms): gesture disambiguation
import { PREFIX } from "../../core/config";
import type { BreakpointProfile } from "../../core/layout/breakpoints";
import { paneOrder, readExtra, readFit } from "./controller";
import { FIXED_FLEX_MIN, PANE_GAP, planLayout, type LayoutGeometry } from "./geometry";
import { resolveLayout } from "./layouts";
import { frameLayoutWidth } from "./pane-widths";
import type {
  ScaffoldLayout,
  ScaffoldPane,
  ScaffoldPaneResizeDetail,
  ScaffoldResizeMode,
  ScaffoldResizeToggle,
  ScaffoldSnapAnchor,
} from "./types";

export const defaultHandleLabel = (geometry: LayoutGeometry, controlledPaneLabel?: string | null): string => {
  const pane = geometry.controlledPane;
  const name = controlledPaneLabel?.trim() || (pane ? pane[0]!.toUpperCase() + pane.slice(1) : "");
  return name ? `Resize ${name} pane` : "Resize panes";
};
export const DEFAULT_SNAP_ANCHORS: readonly ScaffoldSnapAnchor[] = [360, 412, "center"];

// Library constants (not M3 values).
const SPLIT_MIN_PANE = 100;
const COLLAPSE_THRESHOLD = 180;
const KEY_STEP = 24;
const KEY_STEP_LARGE = 48;
const DRAG_THRESHOLD = 4;
const LONG_PRESS_MS = 500;
const DOUBLE_TAP_MS = 350;

const userWidthProp = (): string => `--${PREFIX}-scaffold-user-width`;

export interface DragHandleOptions {
  resizable?: boolean;
  resizeMode?: ScaffoldResizeMode;
  paneWidth?: number | null;
  snapAnchors?: boolean | readonly ScaffoldSnapAnchor[];
  resizeToggle?: ScaffoldResizeToggle;
  handleLabel?: string | null;
  controlledPaneLabel?: string | null;
  /** The resolved breakpoint profile (the large band picks the stock fixed width). */
  breakpoints?: () => BreakpointProfile;
}

export interface DragHandleController {
  getPaneWidth: () => number | null;
  setPaneWidth: (width: number | null) => void;
  update: (options: DragHandleOptions) => void;
  syncLayout: () => void;
  destroy: () => void;
}

export const parseResizeMode = (value: string | null | undefined): ScaffoldResizeMode =>
  value === "temporary" ? "temporary" : "persistent";

export const parseResizeToggle = (value: string | null | undefined): ScaffoldResizeToggle =>
  value === "double-tap" || value === "long-press" ? value : "tap";

export const parsePaneWidth = (value: unknown): number | undefined => {
  if (value === null || value === undefined || value === "") return undefined;
  const n = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : value;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 10_000 ? n : undefined;
};

export const parseSnapAnchors = (value: boolean | string | readonly ScaffoldSnapAnchor[] | null | undefined): readonly ScaffoldSnapAnchor[] | null => {
  if (value === true || value === "" || value === "true") return DEFAULT_SNAP_ANCHORS;
  if (value === false || value === null || value === undefined || value === "false") return null;
  if (Array.isArray(value)) {
    const out: ScaffoldSnapAnchor[] = [];
    for (const item of value) {
      if (item === "center") out.push("center");
      else if (typeof item === "number" && Number.isInteger(item) && item > 0 && item <= 10_000) out.push(item);
    }
    return out.length > 0 ? out : null;
  }
  if (typeof value === "string") {
    const out: ScaffoldSnapAnchor[] = [];
    for (const part of value.split(",")) {
      const token = part.trim().toLowerCase();
      if (token === "center") out.push("center");
      else if (/^\d+$/.test(token)) {
        const n = Number(token);
        if (n > 0 && n <= 10_000) out.push(n);
      }
    }
    return out.length > 0 ? out : null;
  }
  return null;
};

export const controlledPaneOf = (layout: ScaffoldLayout): ScaffoldPane | null =>
  planLayout(resolveLayout(layout)).controlledPane;

let handleIdCounter = 0;

export const createDragHandle = <Name extends string>(
  tree: { root: HTMLElement; panes: HTMLElement; grid: HTMLElement; state: HTMLElement; cells: ReadonlyMap<Name | "extra", HTMLElement>; handle: HTMLElement },
  geometry: LayoutGeometry<Name>,
  initial: DragHandleOptions,
  onResize: (detail: ScaffoldPaneResizeDetail) => void,
): DragHandleController => {
  const { root, panes, grid, state, cells, handle } = tree;
  const controlled = geometry.controlledPane;
  const isSplit = geometry.resize?.kind === "split";

  let enabled = !!initial.resizable && controlled !== null;
  let mode: ScaffoldResizeMode = parseResizeMode(initial.resizeMode);
  let toggleMode: ScaffoldResizeToggle = parseResizeToggle(initial.resizeToggle);
  let anchors: readonly ScaffoldSnapAnchor[] | null = parseSnapAnchors(initial.snapAnchors);
  let paneDisplayName: string | null = initial.controlledPaneLabel ?? null;
  let customLabel: string | null = initial.handleLabel?.trim() || null;
  let getBreakpoints: () => BreakpointProfile = initial.breakpoints ?? (() => geometry.breakpoints);
  const resolvedLabel = (): string => customLabel || defaultHandleLabel(geometry, paneDisplayName);

  // preferredWidth tracks the user's requested width independently of temporary
  // clamping at narrower breakpoints (e.g. 1200 -> 900 -> 500 -> 1200 restores 808).
  let preferredWidth: number | null = parsePaneWidth(initial.paneWidth) ?? null;
  let appliedWidth: number | null = preferredWidth;
  let lastExpandedWidth: number | null = preferredWidth && preferredWidth > 0 ? preferredWidth : null;
  let lastSplitCustomWidth: number | null = isSplit && preferredWidth && preferredWidth > 0 ? preferredWidth : null;
  let wasTwoPane = false;
  let destroyed = false;

  // Bind aria-controls to the controlled pane cell if it has no id yet.
  const controlledCell = controlled ? cells.get(controlled) ?? null : null;
  if (controlledCell) {
    if (!controlledCell.id) controlledCell.id = `${PREFIX}-scaffold-pane-${++handleIdCounter}`;
    handle.setAttribute("aria-controls", controlledCell.id);
  }

  const isRtl = (): boolean => getComputedStyle(root).direction === "rtl";
  const isTrailingControlled = (): boolean => {
    const side = root.getAttribute("data-supporting") === "leading" ? "leading" : "trailing";
    return controlled !== null && paneOrder(geometry, side)[1] === controlled;
  };

  const twoPaneActive = (): boolean => {
    if (!controlled || !state.getClientRects().length) return false;
    const style = getComputedStyle(state);
    return readFit(style) || readExtra(style);
  };

  // The extra pane and its spacer are outside the boundary this separator moves.
  const extraCell = () => grid.querySelector<HTMLElement>(`:scope > .${PREFIX}-scaffold__pane--extra`);

  const bounds = (): { min: number; max: number; panesWidth: number } => {
    const panesWidth = panes.getBoundingClientRect().width;
    const extraWidth = extraCell()?.getBoundingClientRect().width ?? 0;
    const minOther = !isSplit || extraWidth > 0 ? FIXED_FLEX_MIN : SPLIT_MIN_PANE;
    const min = isSplit ? minOther : 0;
    const extraSpace = extraWidth > 0 ? extraWidth + PANE_GAP : 0;
    const max = Math.max(min, Math.floor(panesWidth - PANE_GAP - extraSpace - minOther));
    return { min, max, panesWidth };
  };

  const centerAnchorWidth = (): number => {
    const { max } = bounds();
    const frameRect = root.getBoundingClientRect();
    const panesRect = panes.getBoundingClientRect();
    const rtl = isRtl();
    let target: number;
    if (isTrailingControlled()) {
      const trailInset = rtl ? (panesRect.left - frameRect.left) : (frameRect.right - panesRect.right);
      target = Math.round(frameRect.width / 2 - 12 - trailInset);
    } else {
      const leadInset = rtl ? (frameRect.right - panesRect.right) : (panesRect.left - frameRect.left);
      target = Math.round(frameRect.width / 2 - 12 - leadInset);
    }
    const floor = isSplit ? SPLIT_MIN_PANE : COLLAPSE_THRESHOLD;
    return Math.max(floor, Math.min(max, target));
  };

  const defaultWidth = (): number => {
    if (isSplit) return centerAnchorWidth();
    const width = geometry.fixedWidths[geometry.resize?.controlled ?? 0];
    if (!width) return 0;
    return frameLayoutWidth(root) >= getBreakpoints().large ? width.large : width.standard;
  };

  const currentMeasuredWidth = (): number => {
    if (appliedWidth !== null) return appliedWidth;
    if (!controlledCell) return 0;
    const w = Math.round(controlledCell.getBoundingClientRect().width);
    return w > 0 ? w : defaultWidth();
  };

  const syncAria = (width: number): void => {
    const { min, max } = bounds();
    handle.setAttribute("aria-label", resolvedLabel());
    handle.setAttribute("aria-valuemin", String(min));
    handle.setAttribute("aria-valuemax", String(max));
    handle.setAttribute("aria-valuenow", String(width));
    handle.setAttribute("aria-valuetext", width === 0 ? "Collapsed" : `${width} pixels`);
  };

  const focusInsideControlledPane = (): boolean => {
    if (!controlledCell) return false;
    const rootNode = root.getRootNode() as Document | ShadowRoot;
    const shadowActive = rootNode.activeElement;
    if (shadowActive && controlledCell.contains(shadowActive)) return true;
    const docActive = root.ownerDocument.activeElement;
    if (!docActive) return false;
    if (controlledCell.contains(docActive)) return true;
    const slot = controlledCell.querySelector("slot");
    if (slot) {
      for (const node of slot.assignedElements({ flatten: true })) {
        if (node === docActive || node.contains(docActive)) return true;
      }
    }
    return false;
  };

  const writeWidth = (width: number | null): void => {
    if (width === null) root.style.removeProperty(userWidthProp());
    else root.style.setProperty(userWidthProp(), `${width}px`);
    root.toggleAttribute("data-user-width", width !== null);
    if (!isSplit && width === 0) root.setAttribute("data-collapsed", "true");
    else root.removeAttribute("data-collapsed");
  };

  const applyWidth = (next: number | null, preservePreferred = false): void => {
    if (!preservePreferred) preferredWidth = next;
    if (next === null) {
      appliedWidth = null;
      writeWidth(null);
      syncAria(currentMeasuredWidth());
      return;
    }
    const { min, max } = bounds();
    const clamped = !isSplit && next === 0 ? 0 : Math.max(min, Math.min(max, Math.round(next)));
    appliedWidth = clamped;
    if (!preservePreferred && clamped > 0) lastExpandedWidth = clamped;
    const collapsing = !isSplit && clamped === 0;
    const shouldMoveFocus = collapsing && focusInsideControlledPane();
    writeWidth(clamped);
    if (shouldMoveFocus) handle.focus({ preventScroll: true });
    syncAria(clamped);
  };

  const resolveAnchors = (): Array<{ anchor: ScaffoldSnapAnchor; width: number }> => {
    if (!anchors) return [];
    const { max } = bounds();
    const floor = isSplit ? SPLIT_MIN_PANE : COLLAPSE_THRESHOLD;
    const resolved: Array<{ anchor: ScaffoldSnapAnchor; width: number }> = [];
    for (const anchor of anchors) {
      const w = anchor === "center" ? centerAnchorWidth() : anchor;
      if (w >= floor && w <= max) resolved.push({ anchor, width: w });
    }
    resolved.sort((a, b) => a.width - b.width);
    return resolved;
  };

  const snapWidth = (raw: number): { width: number; anchor: ScaffoldSnapAnchor | null } => {
    if (!isSplit && raw < COLLAPSE_THRESHOLD) return { width: 0, anchor: null };
    const { min, max } = bounds();
    const clamped = Math.max(isSplit ? SPLIT_MIN_PANE : Math.max(min, COLLAPSE_THRESHOLD), Math.min(max, Math.round(raw)));
    const list = resolveAnchors();
    if (list.length === 0) return { width: clamped, anchor: null };
    let best = list[0]!;
    let bestDist = Math.abs(clamped - best.width);
    for (let i = 1; i < list.length; i++) {
      const dist = Math.abs(clamped - list[i]!.width);
      if (dist < bestDist) {
        best = list[i]!;
        bestDist = dist;
      }
    }
    return { width: best.width, anchor: best.anchor };
  };

  const emit = (phase: "drag" | "commit", anchor: ScaffoldSnapAnchor | null): void => {
    const width = appliedWidth ?? currentMeasuredWidth();
    onResize({ width, collapsed: !isSplit && width === 0, anchor, mode, phase });
  };

  // APG Window Splitter Enter behavior: collapses fixed pane to 0 and restores
  // the exact width before collapse; in split-pane cycles center <-> last width.
  const performKeyboardEnter = (): void => {
    if (!enabled || !twoPaneActive()) return;
    const current = currentMeasuredWidth();
    if (!isSplit) {
      if (current === 0) {
        const target = lastExpandedWidth ?? defaultWidth();
        applyWidth(target);
        emit("commit", null);
      } else {
        lastExpandedWidth = current;
        applyWidth(0);
        emit("commit", null);
      }
      return;
    }
    const center = centerAnchorWidth();
    if (Math.abs(current - center) <= 2) {
      if (lastSplitCustomWidth !== null && Math.abs(lastSplitCustomWidth - center) > 2) {
        applyWidth(lastSplitCustomWidth);
        emit("commit", null);
      }
    } else {
      lastSplitCustomWidth = current;
      applyWidth(center);
      emit("commit", "center");
    }
  };

  // Pointer-only tap / double-tap / long-press toggle.
  const performToggle = (): void => {
    if (!enabled || !twoPaneActive()) return;
    const current = currentMeasuredWidth();
    const list = resolveAnchors();
    if (list.length > 0) {
      // Cycle to the next anchor strictly wider than current, else wrap to the first.
      const next = list.find((item) => item.width > current + 2) ?? list[0]!;
      applyWidth(next.width);
      emit("commit", next.anchor);
      return;
    }
    if (!isSplit) {
      if (current === 0) {
        const target = lastExpandedWidth ?? defaultWidth();
        applyWidth(target);
        emit("commit", null);
      } else {
        lastExpandedWidth = current;
        applyWidth(0);
        emit("commit", null);
      }
      return;
    }
    // split-pane with no snapAnchors: cycle between window-centered split and last non-centered width.
    const center = centerAnchorWidth();
    if (Math.abs(current - center) <= 2) {
      if (lastSplitCustomWidth !== null && Math.abs(lastSplitCustomWidth - center) > 2) {
        applyWidth(lastSplitCustomWidth);
        emit("commit", null);
      }
    } else {
      lastSplitCustomWidth = current;
      applyWidth(center);
      emit("commit", "center");
    }
  };

  // Pointer interaction state
  let activePointer: number | null = null;
  let startX = 0;
  let startWidth = 0;
  let dragged = false;
  let latestRawWidth = 0;
  let dragRaf: number | null = null;
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  let longPressed = false;
  let lastTapTime = 0;

  const clearTimers = (): void => {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
    if (dragRaf !== null) {
      cancelAnimationFrame(dragRaf);
      dragRaf = null;
    }
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (!enabled || !twoPaneActive()) return;
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.preventDefault();
    handle.focus({ preventScroll: true });
    activePointer = event.pointerId;
    startX = event.clientX;
    startWidth = currentMeasuredWidth();
    latestRawWidth = startWidth;
    dragged = false;
    longPressed = false;
    handle.setAttribute("data-dragging", "");
    try { handle.setPointerCapture(event.pointerId); } catch { /* synthetic events may not have capture */ }
    if (toggleMode === "long-press") {
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        if (activePointer !== null && !dragged) {
          longPressed = true;
          performToggle();
        }
      }, LONG_PRESS_MS);
    }
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (activePointer === null || event.pointerId !== activePointer || longPressed) return;
    const dx = event.clientX - startX;
    if (!dragged && Math.abs(dx) < DRAG_THRESHOLD) return;
    if (!dragged) {
      dragged = true;
      if (longPressTimer !== null) { clearTimeout(longPressTimer); longPressTimer = null; }
    }
    const rtl = isRtl();
    let sign = isTrailingControlled() ? -1 : 1;
    if (rtl) sign = -sign;
    const { min, max } = bounds();
    latestRawWidth = Math.max(min, Math.min(max, Math.round(startWidth + dx * sign)));
    if (dragRaf === null) {
      dragRaf = requestAnimationFrame(() => {
        dragRaf = null;
        if (destroyed || activePointer === null) return;
        applyWidth(latestRawWidth);
        emit("drag", null);
      });
    }
  };

  const finishPointer = (event: PointerEvent, cancelled: boolean): void => {
    if (activePointer === null || event.pointerId !== activePointer) return;
    activePointer = null;
    clearTimers();
    handle.removeAttribute("data-dragging");
    try { handle.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    if (cancelled || longPressed) return;
    if (dragged) {
      const snapped = snapWidth(latestRawWidth);
      if (isSplit && snapped.anchor !== "center") lastSplitCustomWidth = snapped.width;
      applyWidth(snapped.width);
      emit("commit", snapped.anchor);
      return;
    }
    // Non-drag tap / double-tap toggle
    if (toggleMode === "tap") {
      performToggle();
    } else if (toggleMode === "double-tap") {
      const now = Date.now();
      if (now - lastTapTime <= DOUBLE_TAP_MS) {
        lastTapTime = 0;
        performToggle();
      } else {
        lastTapTime = now;
      }
    }
  };

  const onPointerUp = (event: PointerEvent): void => finishPointer(event, false);
  const onPointerCancel = (event: PointerEvent): void => finishPointer(event, true);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!enabled || !twoPaneActive()) return;
    const { min, max } = bounds();
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    const rtl = isRtl();
    let sign = isTrailingControlled() ? -1 : 1;
    if (rtl) sign = -sign;

    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const delta = (event.key === "ArrowRight" ? 1 : -1) * sign * step;
      const cur = currentMeasuredWidth();
      const raw = cur + delta;
      let next: number;
      if (!isSplit && cur > 0 && raw < COLLAPSE_THRESHOLD) next = 0;
      else if (!isSplit && cur === 0 && delta > 0) next = Math.min(max, Math.max(COLLAPSE_THRESHOLD, delta));
      else next = Math.max(min, Math.min(max, raw));
      if (isSplit) lastSplitCustomWidth = next;
      applyWidth(next);
      emit("commit", null);
    } else if (event.key === "Home") {
      event.preventDefault();
      const cur = currentMeasuredWidth();
      if (!isSplit && cur > 0) lastExpandedWidth = cur;
      if (isSplit) lastSplitCustomWidth = min;
      applyWidth(min);
      emit("commit", null);
    } else if (event.key === "End") {
      event.preventDefault();
      if (isSplit) lastSplitCustomWidth = max;
      applyWidth(max);
      emit("commit", null);
    } else if (event.key === "Enter") {
      event.preventDefault();
      performKeyboardEnter();
    }
  };

  handle.addEventListener("pointerdown", onPointerDown);
  handle.addEventListener("pointermove", onPointerMove);
  handle.addEventListener("pointerup", onPointerUp);
  handle.addEventListener("pointercancel", onPointerCancel);
  handle.addEventListener("keydown", onKeyDown);

  const syncEnabled = (): void => {
    if (enabled) root.setAttribute("data-resizable", "");
    else {
      root.removeAttribute("data-resizable");
      writeWidth(null);
    }
    handle.setAttribute("aria-label", resolvedLabel());
  };

  let observedExtra: HTMLElement | null = null;
  const syncLayout = (): void => {
    if (destroyed) return;
    const extra = extraCell();
    if (extra !== observedExtra) {
      if (observedExtra) observer?.unobserve(observedExtra);
      if (extra) observer?.observe(extra);
      observedExtra = extra;
    }
    const active = twoPaneActive();
    if (!enabled) {
      wasTwoPane = active;
      return;
    }
    if (wasTwoPane && !active) {
      // Transitioned below two panes: hide handle via CSS; keep or reset width per resizeMode.
      if (mode === "temporary") {
        preferredWidth = null;
        appliedWidth = null;
        writeWidth(null);
      } else if (geometry.preset) {
        root.removeAttribute("data-collapsed");
      }
      // Custom collapse rules only apply where both panes fit. Keep the
      // persistent flag so the first fitted layout already reflects it.
    } else if (active && preferredWidth !== null) {
      // Two panes active (or returned to two panes): clamp preferredWidth without overwriting it.
      applyWidth(preferredWidth, true);
    } else if (active) {
      syncAria(currentMeasuredWidth());
    }
    wasTwoPane = active;
  };

  syncEnabled();
  // A reused tree may still carry the previous handle's width and collapse.
  if (enabled) writeWidth(preferredWidth);
  syncAria(preferredWidth ?? defaultWidth());

  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => syncLayout()) : null;
  observer?.observe(state);
  observer?.observe(panes);
  syncLayout();

  return {
    getPaneWidth: () => appliedWidth,
    setPaneWidth(width: number | null) {
      if (destroyed) return;
      if (width === null) {
        applyWidth(null);
        return;
      }
      const parsed = parsePaneWidth(width);
      if (parsed === undefined) return;
      if (!isSplit && parsed === 0) {
        const cur = currentMeasuredWidth();
        if (cur > 0) lastExpandedWidth = cur;
      }
      if (isSplit) lastSplitCustomWidth = parsed;
      applyWidth(parsed);
    },
    update(options: DragHandleOptions) {
      if (destroyed) return;
      if (options.resizable !== undefined) enabled = !!options.resizable && controlled !== null;
      if (options.resizeMode !== undefined) mode = parseResizeMode(options.resizeMode);
      if (options.resizeToggle !== undefined) toggleMode = parseResizeToggle(options.resizeToggle);
      if ("snapAnchors" in options) anchors = parseSnapAnchors(options.snapAnchors);
      if ("controlledPaneLabel" in options) paneDisplayName = options.controlledPaneLabel ?? null;
      if ("handleLabel" in options) customLabel = options.handleLabel?.trim() || null;
      if ("breakpoints" in options && options.breakpoints) getBreakpoints = options.breakpoints;
      syncEnabled();
      if ("paneWidth" in options) {
        const parsed = parsePaneWidth(options.paneWidth);
        if (options.paneWidth === null || options.paneWidth === undefined) applyWidth(null);
        else if (parsed !== undefined) applyWidth(parsed);
      } else if (enabled && preferredWidth !== null && twoPaneActive()) {
        applyWidth(preferredWidth, true);
      } else if (enabled) {
        syncAria(currentMeasuredWidth());
      }
    },
    syncLayout,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearTimers();
      observer?.disconnect();
      handle.removeEventListener("pointerdown", onPointerDown);
      handle.removeEventListener("pointermove", onPointerMove);
      handle.removeEventListener("pointerup", onPointerUp);
      handle.removeEventListener("pointercancel", onPointerCancel);
      handle.removeEventListener("keydown", onKeyDown);
    },
  };
};
