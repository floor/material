// src/components/progress/features/linear.ts
//
// The linear indicator, after Compose ProgressIndicator.kt and
// WavyProgressIndicator.kt: an active indicator from the leading edge, a
// track after it with a gap between the two, a stop indicator at the trailing
// end, and, when indeterminate, two bars running the track on keyframes.
// Everything is measured in fractions of the width, as Compose does, so the
// port stays close to the source.

import { CanvasContext } from "./canvas";
import { ProgressColors } from "./colors";
import { linearIndeterminateFrame, shapeWave } from "./motion";
import { PROGRESS_MEASUREMENTS, PROGRESS_WAVE } from "../constants";
import { NO_WAVE_TOKENS, WaveTokens } from "./wave";

/** What a frame of the linear indicator needs */
export interface LinearFrame {
  /** Progress from 0 to 1; ignored when indeterminate */
  progress: number;
  /** Buffer from 0 to 1, this library's own extension; 0 for none */
  buffer: number;
  indeterminate: boolean;
  /** Track and indicator thickness in pixels */
  strokeWidth: number;
  /** Milliseconds since the animation started */
  time: number;
  /** Wave height in pixels; 0 draws a flat indicator */
  waveAmplitude: number;
  /** The wave's custom properties, where set */
  waveTokens?: WaveTokens;
  /** Right to left, in which case the indicator runs from the right */
  rtl: boolean;
  colors: ProgressColors;
  /** Whether to mark the end of the track with a dot */
  showStopIndicator: boolean;
}

/** The wave along the active indicator */
interface Wave {
  /** Height of a crest, in pixels */
  amplitude: number;
  wavelength: number;
  /** How far the wave has travelled toward the start, from 0 to a wavelength */
  shift: number;
  /** Shape power: below 1 rounds the crests, 1 is a plain sine */
  power: number;
}

/**
 * A bar between two fractions of the width. Round caps are kept inside the
 * canvas, as Compose does, so the ends are not clipped.
 *
 * The wave is laid out from the start of the track and moves toward it, as
 * Compose moves its wave (LinearWavyProgressModifiers.kt, updateDrawPaths).
 * Right to left, the bar is the left-to-right one mirrored.
 */
const drawBar = (
  ctx: CanvasRenderingContext2D,
  width: number,
  centerY: number,
  strokeWidth: number,
  from: number,
  to: number,
  color: string,
  rtl: boolean,
  wave?: Wave
): void => {
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  if (end - start <= 0) return;

  // The ends, measured from the start of the track
  const cap = strokeWidth / 2;
  const toX = (fraction: number): number => Math.min(Math.max(fraction * width, cap), width - cap);
  const startAt = toX(start);
  const endAt = toX(end);
  if (Math.abs(endAt - startAt) < 1e-6 && start !== end) return;
  const x = (along: number): number => (rtl ? width - along : along);

  ctx.strokeStyle = color;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();

  if (!wave || wave.amplitude <= 0 || wave.wavelength <= 0) {
    ctx.moveTo(x(startAt), centerY);
    ctx.lineTo(x(endAt), centerY);
    ctx.stroke();
    return;
  }

  const y = (along: number): number =>
    centerY +
    wave.amplitude *
      shapeWave(Math.sin((2 * Math.PI * (along + wave.shift)) / wave.wavelength), wave.power);
  // Points on a grid that moves with the wave, so crests and crossings are
  // always sampled and the line does not shimmer as it travels
  const step = wave.wavelength / Math.max(24, 4 * Math.ceil(wave.wavelength / 4));
  ctx.moveTo(x(startAt), y(startAt));
  const first = (Math.floor((startAt + wave.shift) / step) + 1) * step - wave.shift;
  for (let along = first; along < endAt; along += step) {
    ctx.lineTo(x(along), y(along));
  }
  ctx.lineTo(x(endAt), y(endAt));
  ctx.stroke();
};

/**
 * The dot that marks the end of the track. It is required whenever the track
 * has less than 3:1 contrast with its surroundings, so it is drawn by
 * default (M3 progress indicator accessibility).
 */
const drawStopIndicator = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strokeWidth: number,
  color: string,
  rtl: boolean
): void => {
  // Compose LinearProgressIndicatorTokens.StopTrailingSpace (0dp) and
  // LinearWavyProgressModifiers.kt:649-659 derive the trailing inset from the
  // track stroke width, not the wavy container height.
  const size = Math.min(PROGRESS_MEASUREMENTS.LINEAR.STOP_INDICATOR, strokeWidth);
  const offset = Math.min((strokeWidth - size) / 2, PROGRESS_MEASUREMENTS.LINEAR.STOP_TRAILING_SPACE);
  const x = rtl ? size / 2 + offset : width - size / 2 - offset;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, height / 2, size / 2, 0, 2 * Math.PI);
  ctx.fill();
};

/**
 * Draws one frame of the linear indicator.
 */
export const drawLinearProgress = (
  context: CanvasContext,
  frame: LinearFrame
): void => {
  const { ctx, width, height } = context;
  const { strokeWidth, colors, rtl, indeterminate, waveAmplitude } = frame;
  if (width <= 0 || height <= 0) return;

  const centerY = height / 2;
  ctx.clearRect(0, 0, width, height);

  // Round caps put half a stroke beyond each end, so the gap has to clear it
  const gapPx = PROGRESS_MEASUREMENTS.LINEAR.GAP + strokeWidth;
  const gap = width > 0 ? gapPx / width : 0;

  const tokens = frame.waveTokens ?? NO_WAVE_TOKENS;
  const wavelength = indeterminate
    ? tokens.indeterminateWavelength ?? PROGRESS_WAVE.LINEAR.INDETERMINATE_WAVELENGTH
    : tokens.wavelength ?? PROGRESS_WAVE.LINEAR.WAVELENGTH;
  const speed = tokens.speed ?? PROGRESS_WAVE.SPEED;
  const wave: Wave | undefined =
    waveAmplitude > 0
      ? {
          amplitude: waveAmplitude,
          wavelength,
          shift: ((frame.time / 1000) * speed * wavelength) % wavelength,
          power: tokens.power ?? PROGRESS_WAVE.LINEAR.POWER,
        }
      : undefined;

  const bar = (from: number, to: number, color: string, wavy = false): void =>
    drawBar(ctx, width, centerY, strokeWidth, from, to, color, rtl, wavy ? wave : undefined);

  if (indeterminate) {
    const { firstHead, firstTail, secondHead, secondTail } = linearIndeterminateFrame(frame.time);

    // Track ahead of the leading bar
    if (firstHead < 1 - gap) {
      bar(firstHead > 0 ? firstHead + gap : 0, 1, colors.track);
    }
    // Leading bar
    if (firstHead - firstTail > 0) {
      bar(firstTail, firstHead, colors.indicator, true);
    }
    // Track between the two bars
    if (firstTail > gap) {
      bar(
        secondHead > 0 ? secondHead + gap : 0,
        firstTail < 1 ? firstTail - gap : 1,
        colors.track
      );
    }
    // Trailing bar
    if (secondHead - secondTail > 0) {
      bar(secondTail, secondHead, colors.indicator, true);
    }
    // Track behind the trailing bar
    if (secondTail > gap) {
      bar(0, secondTail - gap, colors.track);
    }
    return;
  }

  const progress = Math.min(1, Math.max(0, frame.progress));

  // Track after the active indicator, with the gap taken out of it
  const trackStart = progress + Math.min(progress, gap);
  if (trackStart <= 1) {
    bar(trackStart, 1, colors.track);
  }

  // The buffer, this library's extension, sits over the track
  if (frame.buffer > progress) {
    const bufferEnd = Math.min(1, frame.buffer);
    if (bufferEnd > trackStart) bar(trackStart, bufferEnd, colors.buffer);
  }

  // The active indicator. At 0 the round cap alone shows as the dot the
  // guidelines ask for at low percentages.
  bar(0, progress, colors.indicator, true);

  if (frame.showStopIndicator) {
    drawStopIndicator(ctx, width, height, strokeWidth, colors.stop, rtl);
  }
};
