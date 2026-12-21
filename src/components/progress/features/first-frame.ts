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

/** The theme's roles, with the canvas's fallbacks (features/colors.ts); read at paint time so the active prefix applies. */
const colors = () => ({
  indicator: varColor("sys-color-primary", "#6750A4"),
  track: varColor("sys-color-secondary-container", "#E8DEF8"),
  stop: varColor("sys-color-primary", "#6750A4"),
  // The same 17% on-surface tint the canvas mixes over the track
  buffer: `color-mix(in srgb, ${varColor("sys-color-on-surface", "#1D1B20")} 17%, ${varColor(
    "sys-color-secondary-container",
    "#E8DEF8"
  )})`,
});

const setStyle = (element: Element, declarations: string): void =>
  element.setAttribute("style", declarations);

const pct = (fraction: number): string => `${Math.round(fraction * 10000) / 100}%`;

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * A round cap or a dot as an SVG circle: the canvas draws these as arcs, and
 * the same rasterizer draws both, which a CSS border-radius would not match
 * at the antialiased edge.
 */
const circleElement = (
  doc: Document,
  options: { top: number; size: number; fill: string; start?: string; end?: string }
): SVGSVGElement => {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(options.size));
  svg.setAttribute("height", String(options.size));
  svg.setAttribute("viewBox", `0 0 ${options.size} ${options.size}`);
  svg.setAttribute("aria-hidden", "true");
  const side =
    options.start !== undefined
      ? `inset-inline-start:${options.start}`
      : `inset-inline-end:${options.end}`;
  setStyle(svg, `position:absolute;inset-block-start:${options.top}px;${side};pointer-events:none`);
  const circle = doc.createElementNS(SVG_NS, "circle");
  const radius = options.size / 2;
  circle.setAttribute("cx", String(radius));
  circle.setAttribute("cy", String(radius));
  circle.setAttribute("r", String(radius));
  circle.setAttribute("fill", options.fill);
  svg.appendChild(circle);
  return svg;
};

/**
 * Where a round cap sits, measured from the bar's inline start: the stroke's
 * end point clamped inside the box, less half a stroke. Subtracting the
 * clamped end from 100% is not the same expression in every engine, so the
 * caps are placed from the start edge.
 */
const capAt = (to: number, cap: number): string =>
  `clamp(0px, calc(${pct(to)} - ${cap}px), calc(100% - ${2 * cap}px))`;

/** A flat bar: the stroke's straight body and its two round caps */
const appendFlatBar = (
  doc: Document,
  root: Element,
  bar: { top: number; height: number; left: string; to: number; background: string }
): void => {
  const cap = bar.height / 2;
  const end = capAt(bar.to, cap);
  const body = doc.createElement("div");
  setStyle(
    body,
    `position:absolute;inset-block-start:${bar.top}px;inset-inline-start:calc(${bar.left} + ${cap}px);` +
      `width:calc(${end} - ${bar.left} - ${cap}px);height:${bar.height}px;background:${bar.background}`
  );
  root.appendChild(body);
  root.appendChild(circleElement(doc, { top: bar.top, size: bar.height, fill: bar.background, start: bar.left }));
  root.appendChild(circleElement(doc, { top: bar.top, size: bar.height, fill: bar.background, start: end }));
};

/** The wave's bar: one tiled wavelength, the cap added separately */
const appendWaveBar = (
  doc: Document,
  root: Element,
  bar: { top: number; height: number; left: string; to: number; cap: number; ltr: string; rtl: string }
): void => {
  const end = `clamp(${2 * bar.cap}px, calc(${pct(bar.to)} + ${bar.cap}px), 100%)`;
  const element = doc.createElement("div");
  setStyle(
    element,
    `position:absolute;inset-block-start:${bar.top}px;inset-inline-start:${bar.left};` +
      `width:calc(${end} - ${bar.left});height:${bar.height}px;background-color:${colors().indicator};` +
      `--${PREFIX}-first-frame-wave-ltr:url("${bar.ltr}");--${PREFIX}-first-frame-wave-rtl:url("${bar.rtl}")`
  );
  element.setAttribute("data-mtrl-first-frame-wave", "");
  root.appendChild(element);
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
  // The tile is a mask, not a painting: an SVG in a background-image is its
  // own document and cannot resolve the theme's custom properties, so the
  // colour comes from the element's background-color instead.
  const path =
    `<path d="${points.join("")}" fill="none" stroke="#fff" stroke-width="${strokeWidth}"` +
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
  const palette = colors();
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
  const trackLeft = `clamp(0px, calc(${pct(progress)} + min(${pct(progress)}, ${gapPx}px) - ${cap}px), calc(100% - ${2 * cap}px))`;

  if (frame.indeterminate) {
    // At t = 0 every keyframe is at 0: the frame is the whole track
    appendFlatBar(doc, root, { left: trackLeft, to: 1, background: palette.track, top, height: frame.strokeWidth });
    return root;
  }

  // The drawing skips the track once its start is past the end (progress 1)
  if (progress < 1) {
    appendFlatBar(doc, root, { left: trackLeft, to: 1, background: palette.track, top, height: frame.strokeWidth });
  }

  if (frame.buffer > progress) {
    appendFlatBar(doc, root, {
      left: trackLeft,
      to: Math.min(1, frame.buffer),
      background: palette.buffer,
      top,
      height: frame.strokeWidth,
    });
  }

  // The active indicator; nothing is drawn at exactly 0
  if (progress > 0) {
    const amplitude = frame.wavy ? PROGRESS_WAVE.LINEAR.AMPLITUDE * waveAmplitudeTarget(progress) : 0;
    if (amplitude > 0) {
      appendWaveBar(doc, root, {
        left: "0px",
        to: progress,
        cap,
        top: 0,
        height: frame.height,
        ltr: waveTile(frame.strokeWidth, frame.height, amplitude, PROGRESS_WAVE.LINEAR.WAVELENGTH, false),
        rtl: waveTile(frame.strokeWidth, frame.height, amplitude, PROGRESS_WAVE.LINEAR.WAVELENGTH, true),
      });
      // The drawing starts its path half a stroke in and puts a round cap
      // there; the tile runs to the bar's edge, so the cap is its own circle.
      const y =
        frame.height / 2 +
        amplitude *
          shapeWave((Math.sin((2 * Math.PI * cap) / PROGRESS_WAVE.LINEAR.WAVELENGTH)), PROGRESS_WAVE.LINEAR.POWER);
      root.appendChild(circleElement(doc, { top: y - cap, size: frame.strokeWidth, fill: palette.indicator, start: "0px" }));
    } else {
      appendFlatBar(doc, root, { left: "0px", to: progress, background: palette.indicator, top, height: frame.strokeWidth });
    }
  }

  if (frame.showStop) {
    const size = Math.min(PROGRESS_MEASUREMENTS.LINEAR.STOP_INDICATOR, frame.strokeWidth);
    const offset = Math.min((frame.strokeWidth - size) / 2, PROGRESS_MEASUREMENTS.LINEAR.STOP_TRAILING_SPACE);
    root.appendChild(
      circleElement(doc, { top: (frame.height - size) / 2, size, fill: palette.stop, end: `${offset}px` })
    );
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
const flatArc = (cx: number, cy: number, radius: number, from: number, sweep: number): string => {
  const x2 = cx + Math.cos(from + sweep) * radius;
  const y2 = cy + Math.sin(from + sweep) * radius;
  const large = sweep > Math.PI ? 1 : 0;
  return `A${radius} ${radius} 0 ${large} 1 ${x2.toFixed(3)} ${y2.toFixed(3)}`;
};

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
    // A single A command from a point to itself is no arc: a full circle is
    // two half arcs, or the track at 0 and the indicator at 100% vanish.
    if (sweep >= TWO_PI - 1e-6) {
      const x1 = cx + Math.cos(from) * radius;
      const y1 = cy + Math.sin(from) * radius;
      return `M${x1.toFixed(3)} ${y1.toFixed(3)}` +
        flatArc(cx, cy, radius, from, Math.PI) +
        flatArc(cx, cy, radius, from + Math.PI, Math.PI);
    }
    const x1 = cx + Math.cos(from) * radius;
    const y1 = cy + Math.sin(from) * radius;
    return `M${x1.toFixed(3)} ${y1.toFixed(3)}` + flatArc(cx, cy, radius, from, sweep);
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
  const palette = colors();
  const { size, strokeWidth } = frame;
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("data-mtrl-first-frame", "");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  setStyle(svg, "position:absolute;inset-block-start:0;inset-inline-start:0;pointer-events:none");

  const scale = size / PROGRESS_MEASUREMENTS.CIRCULAR.WAVE_SIZE;
  const progress = Math.min(1, Math.max(0, frame.progress));
  const waveAmplitude = frame.wavy
    ? PROGRESS_WAVE.CIRCULAR.AMPLITUDE * scale * (frame.indeterminate ? 1 : waveAmplitudeTarget(progress))
    : 0;
  const radius = size / 2 - strokeWidth / 2 - waveAmplitude;
  const gapSweep = radius > 0 ? (PROGRESS_MEASUREMENTS.CIRCULAR.GAP + strokeWidth) / radius : 0;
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
    path(arcPath(centre, centre, radius, start + arcSweep + gap, TWO_PI - arcSweep - gap * 2), palette.track);
    path(arcPath(centre, centre, radius, start, arcSweep, wave), palette.indicator);
    return svg;
  }

  const sweep = progress * TWO_PI;
  const gap = Math.min(sweep, gapSweep);
  path(arcPath(centre, centre, radius, START_ANGLE + sweep + gap, TWO_PI - sweep - gap * 2), palette.track);
  path(arcPath(centre, centre, radius, START_ANGLE, sweep, wave), palette.indicator);
  return svg;
};
