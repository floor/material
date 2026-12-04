// src/components/progress/features/first-frame.ts
//
// The first frame, for a server render. A canvas cannot paint without a 2D
// context, so a page whose scripts are blocked would show an empty box until
// the script runs. Here the same geometry is markup instead: the linear
// indicator as boxes whose widths are the drawing's fractions in percent and
// whose caps, gap and stop dot are the drawing's pixels (calc keeps them
// fixed at any width), the circular one as an SVG path sampled from the same
// arc maths. On upgrade attachShadow discards the declarative root, so the
// canvas replaces this frame in the same box; the canvas already carries its
// token size in the server markup, so nothing moves.
//
// Colours are the theme's custom properties with the drawing's fallbacks, so
// the frame follows the page's theme without the script. The wave is one
// wavelength of the same sine, sampled as drawBar samples it and tiled from
// the bar's inline start; the stylesheet swaps the mirrored tile under
// :dir(rtl). Wave tokens set in CSS are not read here: the first frame uses
// the defaults.
import { PREFIX } from "../../../core/config";
import { PROGRESS_MEASUREMENTS, PROGRESS_WAVE } from "../constants";
import { circularIndeterminateFrame, shapeWave, waveAmplitudeTarget } from "./motion";

const varColor = (name: string, fallback: string): string => `var(--${PREFIX}-${name}, ${fallback})`;

/** The theme's roles, with the canvas's fallbacks (features/colors.ts) */
const COLORS = {
  indicator: varColor("sys-color-primary", "#6750A4"),
  track: varColor("sys-color-secondary-container", "#E8DEF8"),
  stop: varColor("sys-color-primary", "#6750A4"),
  // The same 17% on-surface tint the canvas mixes over the track
  buffer: `color-mix(in srgb, ${varColor("sys-color-on-surface", "#1D1B20")} 17%, ${varColor(
    "sys-color-secondary-container",
    "#E8DEF8"
  )})`,
} as const;

const setStyle = (element: Element, declarations: string): void =>
  element.setAttribute("style", declarations);

const pct = (fraction: number): string => `${Math.round(fraction * 10000) / 100}%`;

/** A bar spans from a left expression to a right fraction of the width */
const extent = (left: string, to: number, cap: number): { left: string; width: string } => {
  const right = `clamp(calc(${pct(to)} + ${cap}px), ${2 * cap}px, 100%)`;
  return { left, width: `calc(${right} - ${left})` };
};

interface Bar {
  top: number;
  height: number;
  left: string;
  width: string;
  background?: string;
  wave?: { ltr: string; rtl: string };
}

const barElement = (doc: Document, bar: Bar): HTMLDivElement => {
  const element = doc.createElement("div");
  setStyle(
    element,
    `position:absolute;inset-block-start:${bar.top}px;inset-inline-start:${bar.left};` +
      `width:${bar.width};height:${bar.height}px;` +
      (bar.wave
        ? `--mtrl-first-frame-wave-ltr:url("${bar.wave.ltr}");--mtrl-first-frame-wave-rtl:url("${bar.wave.rtl}")`
        : `background:${bar.background};border-radius:${bar.height}px;`)
  );
  if (bar.wave) element.setAttribute("data-mtrl-first-frame-wave", "");
  return element;
};

const container = (doc: Document, declarations: string): HTMLDivElement => {
  const element = doc.createElement("div");
  element.setAttribute("data-mtrl-first-frame", "");
  element.setAttribute("aria-hidden", "true");
  setStyle(element, declarations);
  return element;
};

/** A wavelength of the wave as an SVG tile: the same points drawBar samples */
const waveTile = (strokeWidth: number, height: number, amplitude: number, wavelength: number, mirrored: boolean): string => {
  const step = wavelength / Math.max(24, 4 * Math.ceil(wavelength / 4));
  const points: string[] = [];
  // Sample past both tile edges: the end caps land outside the viewport and
  // are clipped, so the stroke runs on through a tile boundary as one line,
  // the way the drawing's single path does.
  const overshoot = Math.max(2, Math.ceil(strokeWidth));
  for (let along = -overshoot; along <= wavelength + overshoot + 1e-9; along += step) {
    const x = mirrored ? wavelength - along : along;
    const y = height / 2 + amplitude * shapeWave(Math.sin((2 * Math.PI * along) / wavelength), PROGRESS_WAVE.LINEAR.POWER);
    points.push(`${points.length === 0 ? "M" : "L"}${x.toFixed(3)} ${y.toFixed(3)}`);
  }
  const path =
    `<path d="${points.join("")}" fill="none" stroke="${COLORS.indicator}" stroke-width="${strokeWidth}"` +
    ` stroke-linecap="round" stroke-linejoin="round"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${wavelength}" height="${height}" viewBox="0 0 ${wavelength} ${height}">${path}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};

export interface LinearFirstFrame {
  strokeWidth: number;
  height: number;
  progress: number;
  buffer: number;
  indeterminate: boolean;
  wavy: boolean;
  showStop: boolean;
}

/**
 * The linear indicator's first frame. Its container sits inside the
 * stylesheet's 4dp inset, the same content box the canvas fills.
 */
export const linearFirstFrame = (doc: Document, frame: LinearFirstFrame): HTMLDivElement => {
  const root = container(
    doc,
    `position:absolute;inset-block-start:0;inset-inline:${PROGRESS_MEASUREMENTS.LINEAR.EDGE_INSET}px;` +
      `height:${frame.height}px;pointer-events:none`
  );
  const cap = frame.strokeWidth / 2;
  const top = (frame.height - frame.strokeWidth) / 2;
  const gapPx = PROGRESS_MEASUREMENTS.LINEAR.GAP + frame.strokeWidth;
  const progress = Math.min(1, Math.max(0, frame.progress));

  // TrackActiveSpace: the track starts after the bar's round cap plus its gap
  const trackLeft = `clamp(calc(${pct(progress)} + min(${pct(progress)}, ${gapPx}px) - ${cap}px), 0px, calc(100% - ${2 * cap}px))`;
  const track = extent(trackLeft, 1, cap);

  if (frame.indeterminate) {
    // At t = 0 every keyframe is at 0: the frame is the whole track
    root.appendChild(barElement(doc, { ...track, background: COLORS.track, top, height: frame.strokeWidth }));
    return root;
  }

  root.appendChild(barElement(doc, { ...track, background: COLORS.track, top, height: frame.strokeWidth }));

  if (frame.buffer > progress) {
    root.appendChild(
      barElement(doc, {
        ...extent(trackLeft, Math.min(1, frame.buffer), cap),
        background: COLORS.buffer,
        top,
        height: frame.strokeWidth,
      })
    );
  }

  // The active indicator; nothing is drawn at exactly 0
  if (progress > 0) {
    const amplitude = frame.wavy ? PROGRESS_WAVE.LINEAR.AMPLITUDE * waveAmplitudeTarget(progress) : 0;
    const wave = amplitude > 0
      ? {
          ltr: waveTile(frame.strokeWidth, frame.height, amplitude, PROGRESS_WAVE.LINEAR.WAVELENGTH, false),
          rtl: waveTile(frame.strokeWidth, frame.height, amplitude, PROGRESS_WAVE.LINEAR.WAVELENGTH, true),
        }
      : undefined;
    root.appendChild(
      barElement(doc, {
        ...extent("0px", progress, cap),
        background: COLORS.indicator,
        // The tile carries the stroke inside the wave's full height
        top: wave ? 0 : top,
        height: wave ? frame.height : frame.strokeWidth,
        wave,
      })
    );
    if (wave) {
      // The drawing starts its path half a stroke in and puts a round cap
      // there; the tile runs to the bar's edge, so the cap is its own disc.
      const along = cap;
      const y =
        frame.height / 2 +
        amplitude *
          shapeWave(Math.sin((2 * Math.PI * along) / PROGRESS_WAVE.LINEAR.WAVELENGTH), PROGRESS_WAVE.LINEAR.POWER);
      const capDot = doc.createElement("div");
      setStyle(
        capDot,
        `position:absolute;inset-block-start:${y - cap}px;inset-inline-start:0;` +
          `width:${frame.strokeWidth}px;height:${frame.strokeWidth}px;border-radius:50%;background:${COLORS.indicator}`
      );
      root.appendChild(capDot);
    }
  }

  if (frame.showStop) {
    const size = Math.min(PROGRESS_MEASUREMENTS.LINEAR.STOP_INDICATOR, frame.height);
    const offset = Math.min((frame.height - size) / 2, PROGRESS_MEASUREMENTS.LINEAR.STOP_TRAILING_SPACE);
    const dot = doc.createElement("div");
    setStyle(
      dot,
      `position:absolute;inset-block-start:${(frame.height - size) / 2}px;inset-inline-end:${offset}px;` +
        `width:${size}px;height:${size}px;border-radius:50%;background:${COLORS.stop}`
    );
    root.appendChild(dot);
  }

  return root;
};

export { waveTile };

export interface CircularFirstFrame {
  size: number;
  strokeWidth: number;
  progress: number;
  indeterminate: boolean;
  wavy: boolean;
}

const TWO_PI = Math.PI * 2;
const START_ANGLE = -Math.PI / 2;

/** An arc as one path: the SVG A command when flat, the canvas's sampling when waved */
const arcPath = (
  cx: number,
  cy: number,
  radius: number,
  from: number,
  sweep: number,
  wave?: { amplitude: number; wavelength: number; power: number }
): string => {
  if (sweep <= 0 || radius <= 0) return "";
  if (!wave || wave.amplitude <= 0) {
    const x1 = cx + Math.cos(from) * radius;
    const y1 = cy + Math.sin(from) * radius;
    const x2 = cx + Math.cos(from + sweep) * radius;
    const y2 = cy + Math.sin(from + sweep) * radius;
    const large = sweep > Math.PI ? 1 : 0;
    return `M${x1.toFixed(3)} ${y1.toFixed(3)}A${radius} ${radius} 0 ${large} 1 ${x2.toFixed(3)} ${y2.toFixed(3)}`;
  }
  const arcLength = sweep * radius;
  const steps = Math.max(8, Math.ceil(arcLength / Math.max(1, wave.wavelength / 24)));
  const points: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = from + sweep * t;
    const along = t * arcLength;
    const r = radius + wave.amplitude * shapeWave(Math.sin((TWO_PI * along) / wave.wavelength), wave.power);
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    points.push(`${points.length === 0 ? "M" : "L"}${x.toFixed(3)} ${y.toFixed(3)}`);
  }
  return points.join("");
};

/** The circular indicator's first frame, at the size the canvas is given */
export const circularFirstFrame = (doc: Document, frame: CircularFirstFrame): SVGSVGElement => {
  const { size, strokeWidth } = frame;
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("data-mtrl-first-frame", "");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  setStyle(svg, "position:absolute;inset-block-start:0;inset-inline-start:0;pointer-events:none");

  const scale = size / PROGRESS_MEASUREMENTS.CIRCULAR.SIZE;
  const progress = Math.min(1, Math.max(0, frame.progress));
  const waveAmplitude = frame.wavy
    ? PROGRESS_WAVE.CIRCULAR.AMPLITUDE * scale * (frame.indeterminate ? 1 : waveAmplitudeTarget(progress))
    : 0;
  const radius = size / 2 - strokeWidth / 2 - waveAmplitude;
  const gapSweep = ((PROGRESS_MEASUREMENTS.CIRCULAR.GAP + strokeWidth) / (Math.PI * size)) * TWO_PI;
  const wave =
    waveAmplitude > 0
      ? { amplitude: waveAmplitude, wavelength: PROGRESS_WAVE.CIRCULAR.WAVELENGTH * scale, power: PROGRESS_WAVE.CIRCULAR.POWER }
      : undefined;
  const centre = size / 2;

  const path = (d: string, color: string): void => {
    if (!d) return;
    const element = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    element.setAttribute("d", d);
    element.setAttribute("fill", "none");
    element.setAttribute("stroke", color);
    element.setAttribute("stroke-width", String(strokeWidth));
    element.setAttribute("stroke-linecap", "round");
    element.setAttribute("stroke-linejoin", "round");
    svg.appendChild(element);
  };

  if (frame.indeterminate) {
    const { rotation, sweep } = circularIndeterminateFrame(0);
    const start = (rotation * Math.PI) / 180;
    const arcSweep = sweep * TWO_PI;
    const gap = Math.min(arcSweep, gapSweep);
    path(arcPath(centre, centre, radius, start + arcSweep + gap, TWO_PI - arcSweep - gap * 2), COLORS.track);
    path(arcPath(centre, centre, radius, start, arcSweep, wave), COLORS.indicator);
    return svg;
  }

  const sweep = progress * TWO_PI;
  const gap = Math.min(sweep, gapSweep);
  path(arcPath(centre, centre, radius, START_ANGLE + sweep + gap, TWO_PI - sweep - gap * 2), COLORS.track);
  path(arcPath(centre, centre, radius, START_ANGLE, sweep, wave), COLORS.indicator);
  return svg;
};
