// src/components/progress/features/canvas.ts
//
// The canvas, its size, and the clock. Sizes follow the Material 3 tokens: a
// linear indicator is as tall as its track, or 10dp at the default thickness
// when it waves; a circular one is 40dp, or 48dp when it waves, and can be
// set anywhere from 24dp to 240dp. The button supplies a private lower floor
// for its existing 20px icon slot.

import { ProgressConfig, ProgressThickness, ProgressShape } from "../types";
import {
  PROGRESS_CLASSES,
  PROGRESS_VARIANTS,
  PROGRESS_SHAPES,
  PROGRESS_MEASUREMENTS,
  PROGRESS_MOTION,
  PROGRESS_THICKNESS,
  PROGRESS_WAVE,
} from "../constants";
import { fractionOf } from "../config";
import { observeCanvasResize } from "../../../core/canvas/resize";
import { shadowHost } from "../../../core/dom/shadow-host";
import { createColors } from "./colors";
import { NO_WAVE_TOKENS, readWaveTokens, waveTokensDiffer, WaveTokens } from "./wave";
import { drawCircularProgress } from "./circular";
import { drawLinearProgress } from "./linear";
import { waveAmplitudeTarget } from "./motion";
import type { CircularFirstFrame, LinearFirstFrame } from "./first-frame";

// The first frame is server-only markup, and its builders are installed on the
// SSR entry's bridge; the browser bundle does not carry them. A browser whose
// canvas has no context has nothing to fall back to, as before the frame
// existed.
interface FirstFrameBridge {
  linear: (doc: Document, frame: LinearFirstFrame) => Element;
  circular: (doc: Document, frame: CircularFirstFrame) => Element;
}
const firstFrameBridge = (): FirstFrameBridge | undefined =>
  (globalThis as unknown as Record<symbol, { firstFrame?: FirstFrameBridge } | undefined>)[Symbol.for("mtrl.ssr")]
    ?.firstFrame;

/** Internal host sizing; absent from the public ProgressConfig. */
interface CanvasConfig extends ProgressConfig {
  minSize?: number;
}

export interface CanvasContext {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
}

interface BaseComponent {
  emit?: (event: string, data?: unknown) => unknown;
  element: HTMLElement;
  getClass: (name: string) => string;
  lifecycle?: {
    init?: () => void;
    destroy?: () => void;
  };
  state?: {
    value?: number;
    max?: number;
    buffer?: number;
    indeterminate?: boolean;
    shape?: ProgressShape;
  };
  // Set by withCanvas; the API checks for each before delegating to it
  ctx?: CanvasRenderingContext2D;
  setValue?: (value: number, animate?: boolean) => void;
  setIndeterminate?: (indeterminate: boolean) => void;
  setThickness?: (thickness: ProgressThickness) => void;
  setShape?: (shape: ProgressShape) => void;
  currentShape?: ProgressShape;
  setSize?: (size: number) => void;
  getSize?: () => number | undefined;
  hide?: () => BaseComponent;
  show?: () => BaseComponent;
  isVisible?: () => boolean;
}

export interface CanvasComponent extends BaseComponent {
  canvas: HTMLCanvasElement;
  draw: () => void;
  getStopIndicator: () => boolean;
  setStopIndicator: (show: boolean) => void;
  resize: () => void;
}

/**
 * Resolves a thickness preset or a number of pixels
 */
export const getStrokeWidth = (thickness: ProgressThickness = "thin"): number => {
  if (typeof thickness === "number") return thickness;
  return thickness === "thick" ? PROGRESS_THICKNESS.THICK : PROGRESS_THICKNESS.THIN;
};

/**
 * How tall the wave is, in pixels. The linear wave is the token's 3dp at
 * every thickness: Compose draws (container height - stroke) / 2, a 4dp
 * stroke in the 10dp container and an 8dp one in the 14dp container of its
 * thick sample. The circular wave scales with the indicator's size, as the
 * guidelines ask.
 */
export const getWaveAmplitude = (
  isCircular: boolean,
  _strokeWidth: number,
  size: number
): number =>
  isCircular
    ? PROGRESS_WAVE.CIRCULAR.AMPLITUDE * (size / PROGRESS_MEASUREMENTS.CIRCULAR.WAVE_SIZE)
    : PROGRESS_WAVE.LINEAR.AMPLITUDE;

/** The container size of a circular indicator: 40dp flat, 48dp wavy */
export const getCircularSize = (config: CanvasConfig, size = config.size): number => {
  return Math.max(
    config.minSize ?? PROGRESS_MEASUREMENTS.CIRCULAR.MIN_SIZE,
    Math.min(size ?? (config.shape === PROGRESS_SHAPES.WAVY
      ? PROGRESS_MEASUREMENTS.CIRCULAR.WAVE_SIZE
      : PROGRESS_MEASUREMENTS.CIRCULAR.SIZE), PROGRESS_MEASUREMENTS.CIRCULAR.MAX_SIZE)
  );
};

/** The height of a linear indicator: the track, plus the wave on both sides */
export const getLinearHeight = (
  strokeWidth: number,
  isWavy: boolean,
  amplitude: number = getWaveAmplitude(false, strokeWidth, 0)
): number => (isWavy ? strokeWidth + 2 * amplitude : strokeWidth);

// Two-phase Read-Then-Write microtask batch for initial canvas sizing.
// Creating or upgrading many progress indicators in one task would otherwise
// interleave getBoundingClientRect()/getComputedStyle() reads with canvas
// style/attribute writes and force one layout per instance (#1098).
type PendingMeasure = () => (() => void) | null;
const pendingMeasures = new Set<PendingMeasure>();
let measureBatchScheduled = false;

const flushInitialMeasures = (): void => {
  measureBatchScheduled = false;
  const tasks = Array.from(pendingMeasures);
  pendingMeasures.clear();
  const writes: Array<() => void> = [];
  for (const readTask of tasks) {
    const writeTask = readTask();
    if (writeTask) writes.push(writeTask);
  }
  for (const writeTask of writes) {
    writeTask();
  }
};

const scheduleInitialMeasure = (task: PendingMeasure): (() => void) => {
  pendingMeasures.add(task);
  if (!measureBatchScheduled) {
    measureBatchScheduled = true;
    queueMicrotask(flushInitialMeasures);
  }
  return () => {
    pendingMeasures.delete(task);
  };
};

/**
 * Whether a linear indicator draws right-to-left: a right-to-left computed
 * direction, except Hebrew, whose linear indicators keep left-to-right
 * (m3.material.io/foundations/layout/bidirectionality-rtl). The language is
 * the nearest `lang` on the flat-tree ancestors, across shadow roots.
 */
const HEBREW_LANGUAGE = /^(?:he|iw)(?:[-_]|$)/i;

const elementLanguage = (element: Element): string | null => {
  let node: Element | null = element;
  while (node) {
    const lang = node.getAttribute("lang");
    if (lang !== null && lang.trim() !== "") return lang.trim();
    const parent: Element | null = node.parentElement;
    if (parent) {
      node = parent;
      continue;
    }
    node = shadowHost(node.getRootNode?.() ?? null);
  }
  return null;
};

const linearDirectionIsRtl = (element: Element, view: Window | null): boolean => {
  if (view?.getComputedStyle?.(element)?.direction !== "rtl") return false;
  const language = elementLanguage(element);
  return !(language !== null && HEBREW_LANGUAGE.test(language));
};

/**
 * Adds the canvas, the drawing routine and the animation loop
 */
export const withCanvas =
  (config: CanvasConfig) =>
  <C extends BaseComponent>(component: C): C & CanvasComponent => {
    const isCircular = config.variant === PROGRESS_VARIANTS.CIRCULAR;
    const view = component.element.ownerDocument?.defaultView ?? null;

    const canvas = document.createElement("canvas");
    canvas.className = `${component.getClass(PROGRESS_CLASSES.CONTAINER)}__canvas`;
    canvas.setAttribute("aria-hidden", "true");
    // A host-sized drawing must not be squeezed by app canvas width resets.
    if (config.minSize) canvas.style.maxWidth = "none";
    component.element.appendChild(canvas);

    let context: CanvasContext | null = null;
    let currentThickness: ProgressThickness = config.thickness ?? "thin";
    let currentShape: ProgressShape = config.shape ?? PROGRESS_SHAPES.FLAT;
    let currentSize = getCircularSize(config);
    let showStopIndicator = config.showStopIndicator !== false;

    // The value the indicator is drawn at, which follows the state's value
    let animatedValue = config.value ?? 0;
    let targetValue = animatedValue;
    let valueAnimationId: number | null = null;
    let lastSetValueTime = 0;

    let animationId: number | null = null;
    let animationTime = 0;
    let animationStart = 0;

    const reducedMotion = view?.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
    const isWavy = (): boolean => currentShape === PROGRESS_SHAPES.WAVY;
    const strokeWidth = (): number => getStrokeWidth(currentThickness);
    const max = (): number => (component.state?.max as number) ?? config.max ?? 100;
    const isIndeterminate = (): boolean =>
      (component.state?.indeterminate as boolean) ?? config.indeterminate ?? false;

    // The wave's custom properties, read with the colours: once the element
    // is in a document, then on a theme change or a move, never per frame
    let waveTokens: WaveTokens = NO_WAVE_TOKENS;
    let waveTokensRead = false;
    /** Reads them again; true when they changed */
    const refreshWaveTokens = (): boolean => {
      if (!component.element.isConnected) return false;
      let next: WaveTokens;
      try {
        next = readWaveTokens(component.element);
      } catch {
        return false; // No document to read from: the defaults stand
      }
      waveTokensRead = true;
      const changed = waveTokensDiffer(next, waveTokens);
      waveTokens = next;
      return changed;
    };
    /** The wave's full height in pixels: the token as set, or the default for this size */
    const fullAmplitude = (): number =>
      waveTokens.amplitude ?? getWaveAmplitude(isCircular, strokeWidth(), currentSize);

    const colors = createColors(component.element, () => {
      if (refreshWaveTokens()) measure();
      draw(animationTime);
    });

    // Linear bitmap width in CSS pixels before the box is measured. The layout
    // width is the container's, unknown until layout and on a server, so the
    // first paint stays fixed — the same attributes either side — and measure()
    // replaces it with the box's own width once one is known. A bitmap much
    // wider than its box is shrunk by the compositor, which iOS samples without
    // mipmaps and shows as blocky edges.
    const LINEAR_BITMAP = 2048;
    const ratioOf = (): number => view?.devicePixelRatio || 1;
    const boxHeight = (): number =>
      isCircular ? currentSize : getLinearHeight(strokeWidth(), isWavy(), fullAmplitude());

    /**
     * Token box, with no layout read: a server canvas has no context to size
     * it. A measured width makes a linear bitmap the box's own pixels.
     */
    const paintBox = (width = 0): void => {
      const ratio = ratioOf();
      const height = boxHeight();
      const bitmapW = Math.round((isCircular ? currentSize : width > 0 ? width : LINEAR_BITMAP) * ratio);
      const bitmapH = Math.round(height * ratio);
      const cssW = isCircular ? `${currentSize}px` : "100%";
      const cssH = `${height}px`;
      if (canvas.style.width !== cssW) canvas.style.width = cssW;
      if (canvas.style.height !== cssH) canvas.style.height = cssH;
      // Assigning width or height clears the bitmap even when unchanged.
      if (canvas.width !== bitmapW) canvas.width = bitmapW;
      if (canvas.height !== bitmapH) canvas.height = bitmapH;
    };

    const readBoxWidth = (): number =>
      isCircular
        ? currentSize
        : Math.max(
            canvas.getBoundingClientRect?.().width ||
              canvas.clientWidth ||
              component.element.getBoundingClientRect?.().width ||
              0,
            0
          );

    const applyMeasure = (width: number): void => {
      const height = boxHeight();
      paintBox(isCircular ? 0 : width);
      if (!context) return;
      context.width = width;
      context.height = height;
      if (width <= 0 || height <= 0) return;
      // Border-box CSS pixels onto the bitmap. Display is the content box
      // (width 100%), the squash a border-box pixel width got from max-width.
      context.ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    };

    /** Points the drawing at the element's box and the device's pixel ratio */
    const measure = (): void => {
      if (!waveTokensRead) refreshWaveTokens();
      applyMeasure(readBoxWidth());
    };

    const initialize = (deferMeasure = false): boolean => {
      if (typeof canvas.getContext !== "function") return false;
      const ctx = canvas.getContext("2d");
      if (!ctx) return false;
      context = { canvas, ctx, width: 0, height: 0 };
      if (!deferMeasure) measure();
      return true;
    };

    /** The wave's height right now, in pixels: the fraction follows the
     * (tweened) value through its ramps, so a jump eases with the value and
     * the amplitude has no fade of its own. */
    const currentAmplitude = (): number => {
      if (!isWavy()) return 0;
      const full = fullAmplitude();
      if (isIndeterminate()) return full;
      const fraction = waveAmplitudeTarget(
        fractionOf(animatedValue, max()),
        waveTokens.rampStart ?? undefined,
        waveTokens.rampEnd ?? undefined
      );
      return full * fraction;
    };

    const draw = (time: number = animationTime, precomputedRtl?: boolean): void => {
      if (!context || context.width <= 0 || context.height <= 0) return;
      // First drawn in a document: a set amplitude can change the height
      if (!waveTokensRead && refreshWaveTokens()) measure();
      if (!context || context.width <= 0 || context.height <= 0) return;
      const indeterminate = isIndeterminate();
      const value = indeterminate ? 0 : fractionOf(animatedValue, max());

      if (isCircular) {
        drawCircularProgress(context, {
          progress: value,
          indeterminate,
          strokeWidth: strokeWidth(),
          time,
          waveAmplitude: currentAmplitude(),
          waveTokens,
          colors: colors.get(),
        });
      } else {
        const rtl = precomputedRtl ?? linearDirectionIsRtl(component.element, view);
        drawLinearProgress(context, {
          progress: value,
          buffer: fractionOf((component.state?.buffer as number) ?? config.buffer ?? 0, max()),
          indeterminate,
          strokeWidth: strokeWidth(),
          time,
          waveAmplitude: currentAmplitude(),
          waveTokens,
          rtl,
          colors: colors.get(),
          showStopIndicator: !indeterminate && showStopIndicator,
        });
      }
    };

    /**
     * The frame loop. It runs while the indicator is indeterminate or waving,
     * and not at all under prefers-reduced-motion, where a still frame stands
     * in for the animation.
     */
    const needsAnimation = (): boolean =>
      !reducedMotion?.matches && (isIndeterminate() || isWavy());

    const startAnimation = (offset = 0): void => {
      stopAnimation();
      if (!needsAnimation()) {
        draw(0);
        return;
      }
      animationStart = 0;
      const step = (timestamp: number): void => {
        if (animationStart === 0) animationStart = timestamp - offset;
        animationTime = timestamp - animationStart;
        draw(animationTime);
        animationId = needsAnimation() ? requestAnimationFrame(step) : null;
      };
      animationId = requestAnimationFrame(step);
    };

    const stopAnimation = (): void => {
      if (animationId !== null) {
        cancelAnimationFrame(animationId);
        animationId = null;
      }
    };

    const stopValueAnimation = (): void => {
      if (valueAnimationId !== null) {
        cancelAnimationFrame(valueAnimationId);
        valueAnimationId = null;
      }
    };

    const complete = (value: number): void => {
      // The emitter's `complete`, with `{ value, max }`.
      component.emit?.("complete", { value, max: max() });
    };

    // ---------------------------------------------------------------------
    // Methods the API delegates to
    // ---------------------------------------------------------------------

    component.setValue = (value: number, animate = true): void => {
      targetValue = Math.max(0, Math.min(max(), value));

      if (valueAnimationId !== null && animate) return; // the running animation picks it up
      stopValueAnimation();

      if (!animate || reducedMotion?.matches) {
        animatedValue = targetValue;
        draw();
        if (targetValue >= max()) complete(targetValue);
        return;
      }

      const startValue = animatedValue;
      const startTime = (view?.performance ?? performance).now();
      // A value that changes faster than the animation would always lag, so
      // the animation shortens to the interval between updates
      const sinceLast = startTime - lastSetValueTime;
      const duration =
        lastSetValueTime > 0 && sinceLast < PROGRESS_MOTION.VALUE_DURATION
          ? Math.max(100, sinceLast * 0.9)
          : PROGRESS_MOTION.VALUE_DURATION;
      lastSetValueTime = startTime;

      const step = (now: number): void => {
        // The value tween is linear (ProgressIndicatorDefaults.ProgressAnimationSpec)
        const fraction = Math.min((now - startTime) / duration, 1);
        animatedValue = startValue + (targetValue - startValue) * fraction;
        if (animationId === null) draw();
        if (fraction < 1) {
          valueAnimationId = requestAnimationFrame(step);
        } else {
          valueAnimationId = null;
          animatedValue = targetValue;
          if (animationId === null) draw();
          if (targetValue >= max()) complete(targetValue);
        }
      };
      valueAnimationId = requestAnimationFrame(step);
    };

    component.setIndeterminate = (indeterminate: boolean): void => {
      if (component.state) component.state.indeterminate = indeterminate;
      stopValueAnimation();
      animatedValue = (component.state?.value as number) ?? animatedValue;
      startAnimation();
    };

    component.setThickness = (thickness: ProgressThickness): void => {
      currentThickness = thickness;
      measure();
      draw();
    };

    component.setShape = (shape: ProgressShape): void => {
      if (currentShape === shape) return;
      currentShape = shape;
      component.currentShape = shape;
      if (component.state) component.state.shape = shape;
      if (isCircular && config.size === undefined) currentSize = getCircularSize({ ...config, shape });
      // A wave that has just appeared starts at the height its value calls
      // for: the ramps carry small values in and large values out.
      measure();
      startAnimation(animationTime);
    };

    component.setSize = (size: number): void => {
      if (!isCircular) return;
      currentSize = getCircularSize(config, size);
      measure();
      draw();
    };

    component.getSize = (): number | undefined => (isCircular ? currentSize : undefined);

    component.hide = (): BaseComponent => {
      component.element.classList.add(component.getClass(PROGRESS_CLASSES.TRANSITION));
      component.element.setAttribute("hidden", "");
      stopAnimation();
      stopValueAnimation();
      return component;
    };

    component.show = (): BaseComponent => {
      component.element.classList.add(component.getClass(PROGRESS_CLASSES.TRANSITION));
      component.element.removeAttribute("hidden");
      measure();
      startAnimation(animationTime);
      return component;
    };

    component.isVisible = (): boolean => !component.element.hasAttribute("hidden");

    const resize = (): void => {
      measure();
      draw();
    };

    // ---------------------------------------------------------------------
    // Wiring
    // ---------------------------------------------------------------------

    // Before a context exists. A server canvas has none, and the box is known
    // from the tokens either way.
    paintBox();

    // Defer layout reads when already connected (e.g. <m-progress> upgrade) so
    // upgrading many bars in one task does not flush layout once per instance.
    const deferInitialMeasure = component.element.isConnected && typeof queueMicrotask === "function";
    const painted = initialize(deferInitialMeasure);
    if (!painted) {
      // No 2D context: nothing can paint, so the first frame is markup in the
      // same box. The builders are the server's; a client that has no context
      // yet has no frame to show and retries below like it always has.
      const builders = firstFrameBridge();
      let firstFrame: Element | null = null;
      if (builders) {
        const doc = component.element.ownerDocument;
        const value = isIndeterminate() ? 0 : fractionOf(animatedValue, max());
        firstFrame = isCircular
          ? builders.circular(doc, {
              size: currentSize,
              strokeWidth: strokeWidth(),
              progress: value,
              indeterminate: isIndeterminate(),
              wavy: isWavy(),
            })
          : builders.linear(doc, {
              strokeWidth: strokeWidth(),
              height: boxHeight(),
              progress: value,
              buffer: fractionOf((component.state?.buffer as number) ?? config.buffer ?? 0, max()),
              indeterminate: isIndeterminate(),
              wavy: isWavy(),
              showStop: !isIndeterminate() && showStopIndicator,
            });
        component.element.appendChild(firstFrame);
      }
      // A context that arrives late replaces the frame with the canvas.
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => {
          if (initialize()) {
            firstFrame?.remove();
            startAnimation();
            draw();
          }
        });
      }
    }

    // Batch the initial measure/draw across all progress instances created in
    // the same task: Phase 1 reads every connected box, direction, wave token,
    // and colour before Phase 2 applies bitmap sizing and paints.
    const cancelInitialMeasure =
      typeof queueMicrotask === "function"
        ? scheduleInitialMeasure(() => {
            if (!component.element.isConnected || !context || context.width > 0) return null;
            if (!waveTokensRead) refreshWaveTokens();
            const width = readBoxWidth();
            if (width <= 0) return null;
            const rtl = !isCircular && linearDirectionIsRtl(component.element, view);
            colors.get();
            return () => {
              if (!component.element.isConnected || !context) return;
              applyMeasure(width);
              draw(animationTime, rtl);
            };
          })
        : () => {};

    const resizeCleanup = observeCanvasResize(component.element, canvas, resize);

    // A first frame now, and the loop if it is called for
    draw();
    startAnimation();

    const originalDestroy = component.lifecycle?.destroy;
    component.lifecycle = {
      ...(component.lifecycle ?? {}),
      destroy: () => {
        cancelInitialMeasure();
        resizeCleanup();
        colors.destroy();
        stopAnimation();
        stopValueAnimation();
        originalDestroy?.();
      },
    };

    // No `ctx` here. It was a snapshot taken at return time, so it was
    // undefined for good whenever initialize() had to defer to the next frame
    // — and the retry's `component.ctx = ctx` wrote to the object this spread
    // had already copied, which nothing holds. Nothing read it either, in this
    // repo or in mtrl-app, so it is gone rather than repaired. The context
    // lives in the `context` closure, which draw() and resize() use.
    return {
      ...component,
      canvas,
      draw,
      getStopIndicator: () => showStopIndicator,
      setStopIndicator(show) {
        if (show === showStopIndicator) return;
        showStopIndicator = show;
        draw();
      },
      resize,
    };
  };
