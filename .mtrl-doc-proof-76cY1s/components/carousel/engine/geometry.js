import { CAROUSEL_DEFAULTS, CAROUSEL_VARIANTS } from "../constants.js";
import { multiBrowseKeylines, heroKeylines, cappedKeylines, fullScreenKeylines, } from "../keylines.js";
import { createStrategy, keylinesForScrollOffset, snapPositionOffset, maxScrollOffset, placeItemInto, } from "../strategy.js";
const OVERSCAN = 4;
const keylinesFor = ({ config, variant, gap, size, count, reduced }, capPreview = false) => {
    const rules = {
        minSmallSize: config.minSmallItemWidth ?? CAROUSEL_DEFAULTS.MIN_SMALL_ITEM_WIDTH,
        maxSmallSize: config.maxSmallItemWidth ?? CAROUSEL_DEFAULTS.MAX_SMALL_ITEM_WIDTH,
        anchorSize: CAROUSEL_DEFAULTS.ANCHOR_SIZE,
        mediumLargeThreshold: CAROUSEL_DEFAULTS.MEDIUM_LARGE_THRESHOLD,
    };
    if (variant === CAROUSEL_VARIANTS.FULL_SCREEN)
        return fullScreenKeylines(size, gap, rules);
    const hero = variant.startsWith("hero");
    const preferred = config.itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH;
    if (reduced)
        return cappedKeylines(size, hero ? Math.min(config.itemWidth ?? size, size) : preferred, gap, rules, capPreview);
    return hero
        ? heroKeylines(size, config.itemWidth ?? null, gap, count, variant === CAROUSEL_VARIANTS.HERO_CENTER, rules)
        : multiBrowseKeylines(size, preferred, gap, count, rules);
};
export const stopBefore = (stops, position) => {
    let low = 0;
    let high = stops.length - 1;
    while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (stops[middle] <= position)
            low = middle;
        else
            high = middle - 1;
    }
    return low;
};
export const finiteStops = (snaps, end, pitch) => {
    const stops = [...new Set(snaps)].sort((a, b) => a - b);
    return {
        bounds: [0, end],
        of: (index) => snaps[index],
        indexAt: (stop, index) => {
            if (snaps[index] === stop)
                return index;
            if (Number.isNaN(stop)) {
                for (let at = snaps.length - 1; at >= 0; at--) {
                    if (Number.isNaN(snaps[at]))
                        return at;
                }
                return index;
            }
            const last = snaps.lastIndexOf(stop);
            return last < 0 ? index : last;
        },
        nearest: (position) => {
            const at = stopBefore(stops, position);
            const after = stops[at + 1];
            return after !== undefined && after - position <= position - stops[at] ? after : stops[at];
        },
        before: (position) => stops[stopBefore(stops, position)],
        next: (stop, way) => stops[stopBefore(stops, stop) + way],
        ahead: (position, way, travel) => {
            const page = stopBefore(stops, position);
            const steps = Math.max(1, Math.trunc(travel / pitch));
            return stops[Math.min(stops.length - 1, Math.max(0, way > 0 ? page + steps : page + 1 - steps))];
        },
    };
};
const modulo = (value, by) => ((value % by) + by) % by;
export const endlessStops = (count, pitch) => {
    const page = (position) => {
        const pages = position / pitch;
        return Math.abs(pages - Math.round(pages)) < 1e-6 ? Math.round(pages) : Math.floor(pages);
    };
    return {
        bounds: null,
        of: (index, near) => (index + count * Math.round((near / pitch - index) / count)) * pitch,
        indexAt: (stop) => modulo(Math.round(stop / pitch), count),
        nearest: (position) => Math.round(position / pitch) * pitch,
        before: (position) => page(position) * pitch,
        next: (stop, way) => (Math.round(stop / pitch) + way) * pitch,
        ahead: (position, way, travel) => {
            const steps = Math.max(1, Math.trunc(travel / pitch));
            return (way > 0 ? page(position) + steps : page(position) + 1 - steps) * pitch;
        },
    };
};
const between = (low, high, count) => {
    const [first, last] = [Math.floor(low + 1e-6) + 1, Math.ceil(high - 1e-6) - 1];
    const more = Math.max(0, Math.min(OVERSCAN, Math.floor((count - (last - first + 1)) / 2)));
    return [first - more, last + more];
};
const uncontained = ({ config, gap, padding, size, count, loop }) => {
    const itemSize = config.itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH;
    const pitch = itemSize + gap;
    const endless = !!loop && count * pitch >= size + itemSize;
    const end = Math.max(0, padding + count * pitch + (config.padding ?? 0) - gap - size);
    const snaps = () => Array.from({ length: count }, (_, i) => i === count - 1 ? end : Math.min(i * pitch, end));
    return {
        itemSize,
        stops: endless ? endlessStops(count, pitch) : finiteStops(snaps(), end, pitch),
        range: (position) => endless
            ? between((position - padding - itemSize) / pitch, (position - padding + size) / pitch, count)
            : [Math.floor((position - padding) / pitch) - OVERSCAN, Math.floor((position - padding + size) / pitch) + OVERSCAN],
        place: (position) => (occurrence, out) => {
            out.start = padding + occurrence * pitch - position;
            out.inset = 0;
            out.fade = 1;
            out.offscreen = false;
        },
    };
};
const extent = (keylines, size) => {
    const first = keylines[0];
    const last = keylines[keylines.length - 1];
    const drift = (room, by) => by > 0 ? Math.max(0, room) * by : 0;
    return [
        first.unadjustedOffset - drift(first.offset + first.size / 2, first.size),
        last.unadjustedOffset + drift(size - last.offset + last.size / 2, last.size),
    ];
};
const contained = (options, keylines) => {
    const { variant, gap, padding, size, count, loop } = options;
    const strategy = createStrategy(keylines, size, gap, padding, padding);
    if (!strategy.valid)
        return null;
    const { itemSize, defaultKeylines } = strategy;
    const pitch = itemSize + strategy.gap;
    const [from, to] = extent(defaultKeylines, size);
    const endless = !!loop && count >= Math.ceil((to - from) / pitch - 1e-6);
    const snapOffset = (index) => snapPositionOffset(strategy, index, count);
    const atStart = endless ? -Math.round(defaultKeylines.find((k) => k.isFocal).unadjustedOffset - itemSize / 2) : -snapOffset(0);
    const finite = () => {
        const raw = Array.from({ length: count }, (_, i) => i * pitch - snapOffset(i) - atStart);
        const end = Math.max(0, raw[count - 1] ?? 0);
        let previous = 0;
        return finiteStops(raw.map((snap) => {
            if (variant !== CAROUSEL_VARIANTS.MULTI_BROWSE)
                return Math.min(end, snap);
            previous = Math.min(end, Math.max(previous, snap));
            return previous;
        }), end, pitch);
    };
    const maxOffset = maxScrollOffset(strategy, count);
    const fadeRange = strategy.maxItemSize - strategy.minItemSize;
    const scratch = [];
    const keylinesAt = (offset) => endless ? defaultKeylines : keylinesForScrollOffset(strategy, offset, maxOffset, false, scratch);
    const out = { size: 0, center: 0 };
    return {
        itemSize,
        stops: endless ? endlessStops(count, pitch) : finite(),
        range: (position) => {
            const [lead, trail] = extent(keylinesAt(position + atStart), size);
            const offset = position + atStart - itemSize / 2;
            return endless
                ? between((offset + lead) / pitch, (offset + trail) / pitch, count)
                : [Math.floor((offset + lead) / pitch) - OVERSCAN, Math.ceil((offset + trail) / pitch) + OVERSCAN];
        },
        place: (position) => {
            const offset = position + atStart;
            const keylines = keylinesAt(offset);
            return (occurrence, placement) => {
                placeItemInto(strategy, keylines, occurrence, offset, out);
                const visible = Math.max(0, Math.min(itemSize, out.size));
                placement.start = out.center - itemSize / 2;
                placement.inset = Math.max(0, (itemSize - visible) / 2);
                placement.fade = fadeRange > 0 ? Math.min(1, Math.max(0, (visible - strategy.minItemSize) / fadeRange)) : 1;
                placement.offscreen = out.center + visible / 2 < -itemSize || out.center - visible / 2 > size + itemSize;
            };
        },
    };
};
const landsAtTrailingInset = (layout, { size, count, padding }) => {
    const end = layout?.stops.bounds?.[1];
    if (!layout || !end || end <= 0)
        return false;
    const last = { start: 0, inset: 0, fade: 1, offscreen: false };
    layout.place(end)(count - 1, last);
    const trail = size - (last.start + layout.itemSize - last.inset);
    return !last.offscreen && Math.abs(trail - padding) <= 0.5;
};
export const createLayout = (options) => {
    if (options.size <= 0 || options.count === 0)
        return null;
    if (options.variant === CAROUSEL_VARIANTS.UNCONTAINED)
        return uncontained(options);
    const keylines = keylinesFor(options);
    const legacy = contained(options, keylines);
    if (!options.reduced || options.allowReducedPreviewCap === false || options.variant !== CAROUSEL_VARIANTS.MULTI_BROWSE)
        return legacy;
    const fullItem = Math.min(options.config.itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH, options.size);
    const oversizedPreview = keylines.some(keyline => !keyline.isAnchor && keyline.size > fullItem);
    if (!oversizedPreview || !legacy?.stops.bounds?.[1] || landsAtTrailingInset(legacy, options))
        return legacy;
    const capped = contained(options, keylinesFor(options, true));
    return landsAtTrailingInset(capped, options) ? capped : legacy;
};
