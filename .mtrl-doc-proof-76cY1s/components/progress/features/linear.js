import { linearIndeterminateFrame, shapeWave } from "./motion.js";
import { PROGRESS_MEASUREMENTS, PROGRESS_WAVE } from "../constants.js";
import { NO_WAVE_TOKENS } from "./wave.js";
const drawBar = (ctx, width, centerY, strokeWidth, from, to, color, rtl, wave) => {
    const start = Math.min(from, to);
    const end = Math.max(from, to);
    if (end - start <= 0)
        return;
    const cap = strokeWidth / 2;
    const toX = (fraction) => Math.min(Math.max(fraction * width, cap), width - cap);
    const startAt = toX(start);
    const endAt = toX(end);
    if (Math.abs(endAt - startAt) < 1e-6 && start !== end)
        return;
    const x = (along) => (rtl ? width - along : along);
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
    const y = (along) => centerY +
        wave.amplitude *
            shapeWave(Math.sin((2 * Math.PI * (along + wave.shift)) / wave.wavelength), wave.power);
    const step = wave.wavelength / Math.max(24, 4 * Math.ceil(wave.wavelength / 4));
    ctx.moveTo(x(startAt), y(startAt));
    const first = (Math.floor((startAt + wave.shift) / step) + 1) * step - wave.shift;
    for (let along = first; along < endAt; along += step) {
        ctx.lineTo(x(along), y(along));
    }
    ctx.lineTo(x(endAt), y(endAt));
    ctx.stroke();
};
const drawStopIndicator = (ctx, width, height, color, rtl) => {
    const size = Math.min(PROGRESS_MEASUREMENTS.LINEAR.STOP_INDICATOR, height);
    const offset = Math.min((height - size) / 2, PROGRESS_MEASUREMENTS.LINEAR.STOP_TRAILING_SPACE);
    const x = rtl ? size / 2 + offset : width - size / 2 - offset;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, height / 2, size / 2, 0, 2 * Math.PI);
    ctx.fill();
};
export const drawLinearProgress = (context, frame) => {
    const { ctx, width, height } = context;
    const { strokeWidth, colors, rtl, indeterminate, waveAmplitude } = frame;
    if (width <= 0 || height <= 0)
        return;
    const centerY = height / 2;
    ctx.clearRect(0, 0, width, height);
    const gapPx = PROGRESS_MEASUREMENTS.LINEAR.GAP + strokeWidth;
    const gap = width > 0 ? gapPx / width : 0;
    const tokens = frame.waveTokens ?? NO_WAVE_TOKENS;
    const wavelength = indeterminate
        ? tokens.indeterminateWavelength ?? PROGRESS_WAVE.LINEAR.INDETERMINATE_WAVELENGTH
        : tokens.wavelength ?? PROGRESS_WAVE.LINEAR.WAVELENGTH;
    const speed = tokens.speed ?? PROGRESS_WAVE.SPEED;
    const wave = waveAmplitude > 0
        ? {
            amplitude: waveAmplitude,
            wavelength,
            shift: ((frame.time / 1000) * speed * wavelength) % wavelength,
            power: tokens.power ?? PROGRESS_WAVE.LINEAR.POWER,
        }
        : undefined;
    const bar = (from, to, color, wavy = false) => drawBar(ctx, width, centerY, strokeWidth, from, to, color, rtl, wavy ? wave : undefined);
    if (indeterminate) {
        const { firstHead, firstTail, secondHead, secondTail } = linearIndeterminateFrame(frame.time);
        if (firstHead < 1 - gap) {
            bar(firstHead > 0 ? firstHead + gap : 0, 1, colors.track);
        }
        if (firstHead - firstTail > 0) {
            bar(firstTail, firstHead, colors.indicator, true);
        }
        if (firstTail > gap) {
            bar(secondHead > 0 ? secondHead + gap : 0, firstTail < 1 ? firstTail - gap : 1, colors.track);
        }
        if (secondHead - secondTail > 0) {
            bar(secondTail, secondHead, colors.indicator, true);
        }
        if (secondTail > gap) {
            bar(0, secondTail - gap, colors.track);
        }
        return;
    }
    const progress = Math.min(1, Math.max(0, frame.progress));
    const trackStart = progress + Math.min(progress, gap);
    if (trackStart <= 1) {
        bar(trackStart, 1, colors.track);
    }
    if (frame.buffer > progress) {
        const bufferEnd = Math.min(1, frame.buffer);
        if (bufferEnd > trackStart)
            bar(trackStart, bufferEnd, colors.buffer);
    }
    bar(0, progress, colors.indicator, true);
    if (frame.showStopIndicator) {
        drawStopIndicator(ctx, width, height, colors.stop, rtl);
    }
};
