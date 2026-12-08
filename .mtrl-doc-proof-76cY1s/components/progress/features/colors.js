import { getThemeColor, trackElementTheme } from "../../../core/utils/theme.js";
import { PROGRESS_COLORS } from "../constants.js";
const BUFFER_TINT = 0.17;
const parseHex = (color) => {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
    if (!hex)
        return null;
    const digits = hex[1].length === 3 ? hex[1].split("").map((c) => c + c).join("") : hex[1];
    return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16));
};
const mix = (over, under, tint) => {
    const a = parseHex(over);
    const b = parseHex(under);
    if (!a || !b)
        return over;
    const channel = (i) => Math.round(a[i] * tint + b[i] * (1 - tint)).toString(16).padStart(2, "0");
    return `#${channel(0)}${channel(1)}${channel(2)}`;
};
const FALLBACKS = {
    indicator: "#6750A4",
    track: "#E8DEF8",
    stop: "#6750A4",
    buffer: mix("#1D1B20", "#E8DEF8", BUFFER_TINT),
};
const read = (element) => {
    const track = getThemeColor(PROGRESS_COLORS.TRACK, { element, fallback: FALLBACKS.track });
    return {
        indicator: getThemeColor(PROGRESS_COLORS.INDICATOR, { element, fallback: FALLBACKS.indicator }),
        track,
        stop: getThemeColor(PROGRESS_COLORS.STOP, { element, fallback: FALLBACKS.stop }),
        buffer: mix(getThemeColor(PROGRESS_COLORS.BUFFER, { element, fallback: "#1D1B20" }), track, BUFFER_TINT),
    };
};
export const createColors = (element, onChange) => {
    let colors = FALLBACKS;
    let read_ = false;
    const refresh = () => {
        if (!element.isConnected)
            return;
        try {
            colors = read(element);
            read_ = true;
        }
        catch {
        }
    };
    const update = () => {
        refresh();
        onChange();
    };
    const theme = trackElementTheme(element, update);
    const observer = typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => { theme.sync(); update(); })
        : null;
    observer?.observe(element);
    return {
        get: () => {
            if (!read_)
                refresh();
            return colors;
        },
        refresh,
        destroy: () => {
            observer?.disconnect();
            theme.destroy();
        },
    };
};
