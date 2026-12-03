// src/components/progress/features/wave.ts
//
// The wave's custom properties. They are read the way the colours are: on
// the indicator's own element, once it is in a document, and again when the
// theme changes or the element lands somewhere else, never per frame. The
// stylesheet does not declare them: unset, or set to a value this does not
// read, each keeps its default, and the wave is drawn as it would be without
// them.

import { PREFIX } from "../../../core/config";
import { PROGRESS_WAVE } from "../constants";

/** The wave as set by custom properties; null keeps the default */
export interface WaveTokens {
  /** Determinate wavelength in px (`--mtrl-progress-wave-wavelength`) */
  wavelength: number | null;
  /** Linear indeterminate wavelength in px (`--mtrl-progress-wave-indeterminate-wavelength`) */
  indeterminateWavelength: number | null;
  /** Crest height in px at full amplitude (`--mtrl-progress-wave-amplitude`) */
  amplitude: number | null;
  /** Wavelengths per second (`--mtrl-progress-wave-speed`) */
  speed: number | null;
  /** Shape power (`--mtrl-progress-wave-power`) */
  power: number | null;
  /** Where the amplitude ramp starts, as a fraction of the value (`--mtrl-progress-wave-ramp-start`) */
  rampStart: number | null;
  /** Where the amplitude ramp ends, as a fraction of the value (`--mtrl-progress-wave-ramp-end`) */
  rampEnd: number | null;
}

export const NO_WAVE_TOKENS: WaveTokens = Object.freeze({
  wavelength: null,
  indeterminateWavelength: null,
  amplitude: null,
  speed: null,
  power: null,
  rampStart: null,
  rampEnd: null,
});

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/** A plain finite number, or null */
const number = (value: string): number | null => {
  const text = value.trim();
  const n = NUMBER.test(text) ? Number(text) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** A length in px, written `20px` or as a bare number, or null */
const length = (value: string): number | null => {
  const text = value.trim();
  return number(/px$/i.test(text) ? text.slice(0, -2) : text);
};

const positive = (value: number | null): number | null =>
  value !== null && value > 0 ? value : null;

/** A fraction of the value, between 0 and 1 */
const fraction = (value: number | null): number | null =>
  value !== null && value >= 0 && value <= 1 ? value : null;
const nonNegative = (value: number | null): number | null =>
  value !== null && value >= 0 ? value : null;

/**
 * Reads the wave's custom properties on an element.
 * @param element - the indicator's element
 */
export const readWaveTokens = (element: Element): WaveTokens => {
  const style = element.ownerDocument?.defaultView?.getComputedStyle?.(element);
  if (!style) return NO_WAVE_TOKENS;
  const get = (token: string): string => style.getPropertyValue(`--${PREFIX}-progress-wave-${token}`);
  const rampStart = fraction(number(get("ramp-start")));
  const rampEnd = fraction(number(get("ramp-end")));
  const orderedRamps = (rampStart ?? PROGRESS_WAVE.RAMP_START) <= (rampEnd ?? PROGRESS_WAVE.RAMP_END);
  return {
    wavelength: positive(length(get("wavelength"))),
    indeterminateWavelength: positive(length(get("indeterminate-wavelength"))),
    amplitude: nonNegative(length(get("amplitude"))),
    speed: nonNegative(number(get("speed"))),
    power: positive(number(get("power"))),
    rampStart: orderedRamps ? rampStart : null,
    rampEnd: orderedRamps ? rampEnd : null,
  };
};

/** Whether two readings differ */
export const waveTokensDiffer = (a: WaveTokens, b: WaveTokens): boolean =>
  a.wavelength !== b.wavelength ||
  a.indeterminateWavelength !== b.indeterminateWavelength ||
  a.amplitude !== b.amplitude ||
  a.speed !== b.speed ||
  a.power !== b.power ||
  a.rampStart !== b.rampStart ||
  a.rampEnd !== b.rampEnd;
