import { PREFIX } from "../../../core/config.js";
import { PROGRESS_WAVE } from "../constants.js";
export const NO_WAVE_TOKENS = Object.freeze({
    wavelength: null,
    indeterminateWavelength: null,
    amplitude: null,
    speed: null,
    power: null,
    rampStart: null,
    rampEnd: null,
});
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const number = (value) => {
    const text = value.trim();
    const n = NUMBER.test(text) ? Number(text) : NaN;
    return Number.isFinite(n) ? n : null;
};
const length = (value) => {
    const text = value.trim();
    return number(/px$/i.test(text) ? text.slice(0, -2) : text);
};
const positive = (value) => value !== null && value > 0 ? value : null;
const fraction = (value) => value !== null && value >= 0 && value <= 1 ? value : null;
const nonNegative = (value) => value !== null && value >= 0 ? value : null;
export const readWaveTokens = (element) => {
    const style = element.ownerDocument?.defaultView?.getComputedStyle?.(element);
    if (!style)
        return NO_WAVE_TOKENS;
    const get = (token) => style.getPropertyValue(`--${PREFIX}-progress-wave-${token}`);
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
export const waveTokensDiffer = (a, b) => a.wavelength !== b.wavelength ||
    a.indeterminateWavelength !== b.indeterminateWavelength ||
    a.amplitude !== b.amplitude ||
    a.speed !== b.speed ||
    a.power !== b.power ||
    a.rampStart !== b.rampStart ||
    a.rampEnd !== b.rampEnd;
