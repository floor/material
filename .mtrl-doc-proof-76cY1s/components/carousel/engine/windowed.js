import { CAROUSEL_DEFAULTS, CAROUSEL_EVENTS, CAROUSEL_VARIANTS } from "../constants.js";
import { resolveLayoutDefaults } from "../config.js";
import { cornerToken } from "../../../core/theme/shape.js";
import { getCleanup } from "../../../core/compose/cleanup.js";
import { withLifecycle } from "../../../core/compose/features/lifecycle.js";
import { isTextEditable } from "../../../core/dom/roving.js";
import { createAnnouncer } from "./announce.js";
import { WHEEL_NOTCH, createCore } from "./core.js";
import { tabNeighbor } from "./focus.js";
import { createLayout } from "./geometry.js";
import { WHEEL_QUIET, createInput, keepsArrows } from "./input.js";
import { ahead as landingAhead } from "./landing.js";
import { FLING_SPEED, flingDistance, release } from "./release.js";
import { createSlides } from "./slides.js";
const WHEEL_REACH = 1;
const NOTCH_REACH = WHEEL_NOTCH;
const NOTCH_GLIDE = 0.3;
const WHEEL_RATE = 12;
const SERVER_WINDOW = 18;
export const windowed = (config, initial) => (host) => {
    const { size: previewSize } = initial ?? {};
    const { variant, gap, padding, snap } = resolveLayoutDefaults(config);
    const vertical = variant === CAROUSEL_VARIANTS.FULL_SCREEN;
    const single = variant !== CAROUSEL_VARIANTS.MULTI_BROWSE && variant !== CAROUSEL_VARIANTS.UNCONTAINED;
    const cornerRadius = config.cornerRadius ?? CAROUSEL_DEFAULTS.CORNER_RADIUS;
    const corner = cornerRadius === CAROUSEL_DEFAULTS.CORNER_RADIUS
        ? cornerToken("extra-large", cornerRadius, config.prefix)
        : `${cornerRadius}px`;
    const reduceMotion = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    const reduced = () => reduceMotion?.matches === true;
    const { element } = host;
    const prefix = host.getClass("carousel");
    const slides = createSlides(host, { config, vertical, corner, onChange: () => rebuild() }, initial?.elements);
    const { scroller, layer } = slides;
    let previewStyle = initial?.style;
    if (previewStyle)
        element.append(previewStyle);
    element.classList.toggle(`${prefix}--snap`, snap);
    element.style.setProperty(`--${config.prefix}-carousel-corner`, corner);
    scroller.style.overflow = "hidden";
    scroller.style.overflow = "clip";
    scroller.style.touchAction = vertical ? "pan-x pinch-zoom" : "pan-y pinch-zoom";
    Object.assign(layer.style, { position: "relative", width: "100%", height: "100%" });
    const activeElement = () => scroller.getRootNode?.()?.activeElement ?? null;
    const readRtl = () => !vertical && previewSize === undefined && window.getComputedStyle?.(scroller).direction === "rtl";
    let rtl = readRtl();
    let size = 0;
    let layout = null;
    let index = Math.max(0, config.initialSlide ?? CAROUSEL_DEFAULTS.INITIAL_SLIDE);
    let selected = null;
    let rows = [];
    let pending = false;
    let anchor = null;
    let keyTarget = null;
    let epoch = 0;
    let told = true;
    let caught = false;
    const sign = () => rtl ? -1 : 1;
    const select = (next) => {
        const changed = next !== index;
        index = next;
        selected = slides.records[index] ?? null;
        if (changed)
            host.emit(CAROUSEL_EVENTS.CHANGE, { value: index });
    };
    const indexAt = (stop) => layout.stops.indexAt(stop, index);
    const draw = () => {
        if (!layout)
            return;
        const focused = slides.recordOf(activeElement());
        const beside = (way) => {
            const { records } = slides;
            if (!focused)
                return undefined;
            return records[layout.stops.bounds ? focused.index + way : (focused.index + way + records.length) % records.length];
        };
        const changed = slides.draw(layout, core.position(), sign(), [focused, beside(-1), beside(1), keyTarget], previewSize === undefined ? undefined : { limit: SERVER_WINDOW, index });
        if (changed && !focused?.element.matches(":focus-visible") && (core.moving() || core.tracking()))
            layer.setAttribute("aria-busy", "true");
    };
    const handOver = () => {
        const focused = slides.recordOf(activeElement());
        const target = selected?.element;
        if (!layout || !focused || !target || focused === selected)
            return false;
        draw();
        const at = focused.told;
        if (at && !at[3] && Math.min(at[0] + layout.itemSize - at[1], size) - Math.max(at[0] + at[1], 0) >= 1)
            return false;
        const previous = keyTarget;
        keyTarget = selected;
        ignorePointerFocus = false;
        try {
            target.focus({ preventScroll: true });
        }
        finally {
            keyTarget = previous;
        }
        draw();
        return target.contains(activeElement());
    };
    const settled = () => {
        pending = false;
        layer.removeAttribute("aria-busy");
        if (caught) {
            caught = false;
            if (handOver())
                told = true;
        }
        if (told || previewSize !== undefined)
            return;
        told = true;
        queueMicrotask(() => {
            if (selected)
                announce(slides.nameOf(selected));
        });
    };
    const core = createCore({
        bounds: () => layout ? layout.stops.bounds : [0, 0],
        reducedMotion: reduced,
        connected: () => scroller.isConnected,
        onFrame: () => {
            draw();
            if (layout && !pending)
                select(indexAt(layout.stops.nearest(core.position())));
        },
        onRest: settled,
    });
    const announce = createAnnouncer(element);
    const hold = () => {
        if (!layout)
            return;
        const { stops } = layout;
        const position = core.position();
        if (selected && rows[index] && Math.abs(stops.of(index, position) - position) < 1) {
            anchor = { record: selected, share: 0 };
            return;
        }
        const stop = stops.before(position);
        const record = rows[stops.indexAt(stop, -1)];
        if (record)
            anchor = { record, share: (position - stop) / ((stops.next(stop, 1) ?? Infinity) - stop) };
    };
    const rebuild = () => {
        hold();
        const moving = core.moving();
        const releaseSpeed = core.releaseSpeed();
        const prevRtl = rtl;
        rtl = readRtl();
        if (previewStyle && !vertical)
            slides.anchor(rtl);
        size = previewSize ?? (vertical ? scroller.clientHeight : scroller.clientWidth);
        const { records } = slides;
        const count = records.length;
        layout = createLayout({ config, variant, gap, padding, size, count, reduced: reduced(),
            allowReducedPreviewCap: !initial || initial.authoredSize === size, loop: config.loop });
        rows = records.slice();
        const before = index;
        index = selected && selected.index >= 0 ? selected.index : Math.min(index, Math.max(0, count - 1));
        selected = records[index] ?? null;
        slides.invalidate(!previewStyle && rtl !== prevRtl);
        if (!count)
            slides.clear();
        if (layout) {
            const { stops } = layout;
            const held = anchor && anchor.record.index >= 0 ? anchor : null;
            const at = stops.of(held ? held.record.index : index, 0);
            const position = at + (held ? held.share : 0) * ((stops.next(at, 1) ?? at) - at);
            const landing = pending ? stops.of(index, position) : null;
            if (core.tracking() || (moving && position !== landing)) {
                core.rebase(position);
                draw();
                if (moving && releaseSpeed === null)
                    core.moveTo(landing ?? core.destination());
                else if (moving && landing !== null)
                    throwTo(landing, releaseSpeed);
            }
            else {
                pending = true;
                core.jump(position);
            }
        }
        if (layout && previewStyle) {
            previewStyle.remove();
            previewStyle = undefined;
        }
        if (index !== before)
            host.emit(CAROUSEL_EVENTS.CHANGE, { value: index });
    };
    const resize = () => {
        if ((vertical ? scroller.clientHeight : scroller.clientWidth) !== size || readRtl() !== rtl)
            rebuild();
    };
    const travel = (stop, rate) => {
        pending = true;
        core.moveTo(stop, rate);
    };
    const travelTo = (stop, rate) => {
        travel(stop, rate);
        select(indexAt(stop));
    };
    const ahead = (from, way, distance) => landingAhead(layout.stops, from, way, single ? 0 : distance);
    const throwTo = (landing, velocity) => {
        const [start, end] = layout.stops.bounds ?? [-Infinity, Infinity];
        core.letGo(release({ position: core.position(), velocity, landing, start, end }), landing);
    };
    const letGo = (speed) => {
        if (!layout)
            return;
        const position = core.position();
        if (!snap) {
            pending = false;
            if (speed)
                throwTo(null, speed);
            else
                settled();
            return;
        }
        const stop = Math.abs(speed) < FLING_SPEED ? layout.stops.nearest(position) : ahead(position, speed, flingDistance(speed));
        pending = true;
        if (stop !== position)
            throwTo(stop, speed);
        select(indexAt(stop));
        if (stop === position)
            settled();
    };
    const go = (to, way = 0) => {
        epoch++;
        turn.time = -Infinity;
        input?.end();
        const count = slides.records.length;
        if (!count)
            return;
        resize();
        const endless = layout ? !layout.stops.bounds : !!config.loop;
        const target = endless && way ? (to + way + count) % count : Math.min(Math.max(to + way, 0), count - 1);
        if (layout) {
            const { stops } = layout;
            const near = core.destination();
            travel(endless && way ? stops.next(stops.of(to, near), way) : stops.of(target, near));
        }
        else
            anchor = null;
        select(target);
    };
    const goTo = (to) => {
        told = window.navigator?.userActivation?.isActive !== true;
        go(to);
    };
    const goBy = (way) => {
        told = window.navigator?.userActivation?.isActive !== true;
        go(index, way);
    };
    let ignorePointerFocus = false;
    const focusOn = (record, way = 0, from = record.index) => {
        const previousFocus = activeElement();
        const previousTarget = keyTarget;
        const before = epoch;
        let received = false;
        const mark = () => { received = true; };
        keyTarget = record;
        draw();
        const slide = record.element;
        slide?.addEventListener("focus", mark, { capture: true, once: true });
        try {
            slide?.focus({ preventScroll: true });
        }
        finally {
            keyTarget = previousTarget;
            slide?.removeEventListener("focus", mark, true);
        }
        const focused = activeElement();
        if (record.index >= 0 && epoch === before &&
            (!slide || slide.contains(focused) || (!received && focused === previousFocus))) {
            told = true;
            if (way)
                go(from, way);
            else
                go(record.index);
        }
        draw();
    };
    const handleKeyDown = (e) => {
        ignorePointerFocus = false;
        const origin = (e.composedPath?.()[0] ?? e.target);
        if (e.defaultPrevented || isTextEditable(origin) || keepsArrows(origin))
            return;
        const from = slides.recordOf(e.target);
        if (!from)
            return;
        if (from.element && origin === from.element && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            from.element.click();
            return;
        }
        if (!vertical && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
            const target = tabNeighbor(element, e.key === "ArrowUp" ? -1 : 1);
            if (!target)
                return;
            e.preventDefault();
            target.focus();
            return;
        }
        resize();
        const forward = vertical ? "ArrowDown" : rtl ? "ArrowLeft" : "ArrowRight";
        const backward = vertical ? "ArrowUp" : rtl ? "ArrowRight" : "ArrowLeft";
        const { records } = slides;
        const count = records.length;
        const way = e.key === forward ? 1 : e.key === backward ? -1 : 0;
        const at = way ? from.index + way : e.key === "Home" ? 0 : e.key === "End" ? count - 1 : -1;
        const record = records[way && layout && !layout.stops.bounds ? (at + count) % count : at];
        if (!record)
            return;
        e.preventDefault();
        focusOn(record, way, from.index);
    };
    const handleFocusIn = (e) => {
        const record = slides.recordOf(e.target);
        if (core.pressed() || (record && record === keyTarget))
            return;
        if (ignorePointerFocus) {
            ignorePointerFocus = false;
            return;
        }
        if (record && record.index !== index) {
            told = true;
            go(record.index);
        }
        draw();
    };
    const handleFocusOut = (e) => {
        if (!slides.recordOf(e.relatedTarget))
            draw();
    };
    const handleClick = (e) => {
        const record = slides.recordOf(e.target);
        if (record && record.index !== index)
            go(record.index);
    };
    let wheel = !!config.wheel;
    let turn = { time: -Infinity, way: 0, start: 0, delta: 0, target: 0 };
    const turnWheel = (e) => {
        if (!wheel || vertical || !layout || !e.deltaY)
            return;
        resize();
        const { stops } = layout;
        const position = core.position();
        const way = Math.sign(e.deltaY);
        if (stops.bounds && (way < 0 ? position <= stops.bounds[0] + 1 : position >= stops.bounds[1] - 1))
            return;
        e.preventDefault();
        input?.end();
        const fresh = e.timeStamp - turn.time >= WHEEL_QUIET || way !== turn.way;
        if (way !== turn.way)
            core.cancel();
        if (fresh)
            turn = { time: 0, way, start: position, delta: 0, target: position };
        turn.time = e.timeStamp;
        const unit = e.deltaMode === 1
            ? parseFloat(window.getComputedStyle(scroller).lineHeight) || 16
            : e.deltaMode === 2 ? size : 1;
        turn.delta += e.deltaY * unit;
        const wanted = turn.start + turn.delta;
        const destination = stops.bounds ? Math.max(stops.bounds[0], Math.min(stops.bounds[1], wanted)) : wanted;
        const reach = fresh ? WHEEL_REACH : 0;
        let stop = stops.before(turn.start);
        while (way * (stop - destination) < -reach || way * (stop - turn.start) <= 0) {
            const next = stops.next(stop, way);
            if (next === undefined)
                break;
            stop = next;
        }
        if (way * (stop - turn.target) > 0) {
            turn.target = stop;
            told = false;
            travelTo(stop, WHEEL_RATE);
        }
    };
    const input = previewSize === undefined ? createInput({
        viewport: scroller,
        core,
        axis: vertical ? "y" : "x",
        sign,
        takes: (target) => !!layout && !isTextEditable(target) && !keepsArrows(target),
        onPress: (_, primary) => {
            ignorePointerFocus = !primary;
            if (!primary)
                return;
            turn.time = -Infinity;
            pending = false;
            resize();
        },
        onCatch: (e) => {
            caught = true;
            if (e.pointerType !== "mouse") {
                ignorePointerFocus = true;
                told = false;
            }
        },
        onDrag: (dragging) => {
            if (dragging) {
                element.dataset.dragging = "true";
                told = false;
            }
            else {
                delete element.dataset.dragging;
                ignorePointerFocus = true;
            }
        },
        onRelease: letGo,
        onWheel: () => {
            if (!layout)
                return false;
            resize();
            turn.time = -Infinity;
            pending = false;
            told = false;
            return true;
        },
        fine: !snap,
        onTurn: (travelled) => {
            if (snap)
                travelTo(ahead(core.position() + Math.sign(travelled) * WHEEL_REACH, travelled, Math.abs(travelled)));
            else
                core.moveTo(core.destination() + travelled);
        },
        onClicks: (way) => {
            if (!layout)
                return;
            const { stops } = layout;
            const position = core.position();
            const lone = core.lone();
            const reach = lone !== null && Math.abs(stops.nearest(lone) - lone) < WHEEL_REACH ? NOTCH_REACH : WHEEL_REACH;
            let stop = stops.before(position);
            if (way < 0 && stop < position)
                stop = stops.next(stop, 1) ?? stop;
            for (let next = stop; next !== undefined && way * (position - stop) >= reach; next = stops.next(stop, way))
                stop = next;
            const gap = stop - position;
            pending = true;
            if (gap)
                throwTo(stop, Math.sign(gap) * Math.max(FLING_SPEED, (3 * Math.abs(gap)) / NOTCH_GLIDE));
            select(indexAt(stop));
            if (!gap)
                settled();
        },
        onCross: turnWheel,
    }) : undefined;
    const component = withLifecycle()(host);
    const resources = getCleanup(component);
    const clickOptions = { capture: true };
    const keyOptions = { capture: true };
    if (input) {
        scroller.addEventListener("keydown", handleKeyDown);
        scroller.addEventListener("focusin", handleFocusIn);
        scroller.addEventListener("focusout", handleFocusOut);
        scroller.addEventListener("click", handleClick, clickOptions);
        const keyboardWindow = window;
        const resetPointerFocus = () => { ignorePointerFocus = false; };
        keyboardWindow.addEventListener("keydown", resetPointerFocus, keyOptions);
        const motionTarget = reduceMotion?.addEventListener ? reduceMotion : null;
        motionTarget?.addEventListener("change", rebuild);
        resources.add(() => {
            scroller.removeEventListener("keydown", handleKeyDown);
            scroller.removeEventListener("focusin", handleFocusIn);
            scroller.removeEventListener("focusout", handleFocusOut);
            scroller.removeEventListener("click", handleClick, clickOptions);
            keyboardWindow.removeEventListener("keydown", resetPointerFocus, keyOptions);
            motionTarget?.removeEventListener("change", rebuild);
        });
        const resizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
        resizeObserver?.observe(scroller);
        const directionObserver = typeof MutationObserver === "function" ? new MutationObserver(resize) : null;
        directionObserver?.observe(document.documentElement, { attributeFilter: ["dir"], subtree: true });
        resources.add(() => {
            resizeObserver?.disconnect();
            directionObserver?.disconnect();
            input.destroy();
            core.cancel();
        });
    }
    rebuild();
    if (previewSize !== undefined && layout) {
        const alternate = variant === CAROUSEL_VARIANTS.UNCONTAINED ? null
            : createLayout({ config, variant, gap, padding, size: previewSize,
                count: slides.records.length, reduced: true, allowReducedPreviewCap: initial?.authoredSize === previewSize, loop: config.loop });
        const preview = globalThis[Symbol.for("mtrl.ssr")]
            ?.carousel?.preview?.(alternate, slides.records, index, vertical, config.prefix, initial?.authoredSize);
        if (preview)
            element.append(preview);
    }
    return Object.assign(component, {
        slides: slides.api,
        getCurrentSlide: () => index,
        getVariant: () => variant,
        next: () => goBy(1),
        prev: () => goBy(-1),
        goTo,
        setWheel: (on) => { wheel = on; },
    });
};
