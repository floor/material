import { startDragSession } from "../../core/scroll/input.js";
import { padZero } from "./utils.js";
const ROWS = 5;
const REST = 110;
const CLICK_REST = 160;
const OMEGA = 0.02;
const THROW = 150;
const MIN_THROW_SPAN = 4;
const MAX_THROW_SPEED = 8;
const FOLLOW = 40;
const mod = (value, by) => ((value % by) + by) % by;
const clicks = (event) => {
    const { wheelDeltaY = 0 } = event;
    const way = Math.sign(event.deltaY);
    if (event.deltaMode === 1)
        return way * Math.max(1, Math.round(Math.abs(event.deltaY) / 3));
    if (wheelDeltaY && wheelDeltaY % 120 === 0 && Math.abs(wheelDeltaY + 3 * event.deltaY) > 1) {
        return way * Math.max(Math.abs(wheelDeltaY) / 120, Math.round(Math.abs(event.deltaY) / 120));
    }
    return 0;
};
export const createScrollField = (options) => {
    const { prefix, values, text, allowed, onSelect } = options;
    const cls = (name) => `${prefix}-time-picker__${name}`;
    const count = values.length;
    const element = document.createElement("div");
    element.className = `${cls("scroll-field")} ${cls(options.unit === "hour" ? "hours" : `${options.unit}s`)}`;
    element.setAttribute("role", "spinbutton");
    element.setAttribute("aria-label", options.label);
    element.setAttribute("data-type", options.unit);
    element.tabIndex = 0;
    const syncBounds = () => {
        const reachable = values.filter(allowed);
        const range = reachable.length ? reachable : values;
        element.setAttribute("aria-valuemin", String(Math.min(...range)));
        element.setAttribute("aria-valuemax", String(Math.max(...range)));
    };
    syncBounds();
    const list = document.createElement("div");
    list.className = cls("scroll-list");
    list.setAttribute("aria-hidden", "true");
    element.append(list);
    const pool = Array.from({ length: ROWS }, () => {
        const row = document.createElement("div");
        row.className = cls("scroll-item");
        const label = document.createElement("span");
        label.className = cls("scroll-label");
        row.append(label);
        list.append(row);
        return { element: row, label, row: NaN };
    });
    let current = Math.max(0, values.indexOf(options.value));
    let at = current;
    let centre = current;
    let pressed = false;
    let kind = "";
    let dragging = false;
    let frame = 0;
    let speed = 0;
    let clock = 0;
    let goal = null;
    let wheel = null;
    let turned = 0;
    let coarse = false;
    let rest;
    let release;
    const view = () => element.ownerDocument.defaultView;
    const disabled = () => element.getAttribute("aria-disabled") === "true";
    const valueAt = (row) => values[mod(row, count)];
    const pitch = () => pool[0].element.getBoundingClientRect().height;
    const moving = () => pressed || frame !== 0 || wheel !== null;
    const draw = () => {
        centre = Math.round(at);
        for (let row = centre - 2; row <= centre + 2; row++) {
            const item = pool[mod(row, ROWS)];
            if (item.row !== row) {
                item.row = row;
                item.label.textContent = padZero(valueAt(row));
                item.element.toggleAttribute("data-disabled", !allowed(valueAt(row)));
            }
            item.element.toggleAttribute("data-selected", row === centre);
            item.element.style.setProperty(`--${prefix}-time-picker-offset`, String(Number((row - at).toFixed(4))));
        }
        const index = mod(centre, count);
        if (index === current && element.hasAttribute("aria-valuenow"))
            return;
        current = index;
        element.setAttribute("aria-valuenow", String(values[index]));
        element.setAttribute("aria-valuetext", text(values[index]));
    };
    const halt = () => {
        view()?.cancelAnimationFrame(frame);
        clearTimeout(rest);
        frame = 0;
        speed = 0;
        clock = 0;
        goal = null;
        wheel = null;
        coarse = false;
    };
    const jump = (index) => {
        halt();
        at = index;
        draw();
    };
    const track = (to) => {
        const before = current;
        at = to;
        draw();
        if (before !== current && allowed(values[current]))
            onSelect(values[current], false);
    };
    const nearest = (from) => {
        for (let step = 0; step <= count; step++) {
            for (const target of [from + step, from - step]) {
                if (allowed(valueAt(target)))
                    return target;
            }
        }
        return from;
    };
    const here = () => {
        if (element.isConnected)
            return true;
        stop(false);
        options.onLost?.();
        return false;
    };
    const stop = (finish) => {
        if (!moving())
            return;
        const row = goal ?? nearest(Math.round(wheel ?? at));
        release?.();
        halt();
        pressed = dragging = false;
        if (finish)
            settle(row);
    };
    const settle = (row) => {
        halt();
        at = row;
        draw();
        onSelect(values[current], true);
    };
    const elapsed = (now) => {
        const time = Math.max(0, Math.min(64, now - clock));
        clock = Math.max(clock, now);
        return time;
    };
    const spring = (to, time) => {
        const left = at - to;
        const push = speed + OMEGA * left;
        const fade = Math.exp(-OMEGA * time);
        at = to + (left + push * time) * fade;
        speed = (push - OMEGA * (left + push * time)) * fade;
    };
    const take = () => {
        const [carried, time] = [speed, clock];
        halt();
        speed = carried;
        clock = time || (view()?.performance.now() ?? 0);
    };
    const glide = (row, decay) => {
        const window = view();
        take();
        if (!window || !pitch() || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
            settle(row);
            return;
        }
        goal = row;
        const tick = (now) => {
            if (!here())
                return;
            const time = elapsed(now);
            if (decay && Math.abs(at - row) > 0.3) {
                at = row + (at - row) * Math.exp(-time / decay);
                speed = (row - at) / decay;
            }
            else {
                spring(row, time);
            }
            if (Math.abs(at - row) < 0.006 && Math.abs(speed) < 0.0004) {
                settle(row);
                return;
            }
            draw();
            frame = window.requestAnimationFrame(tick);
        };
        frame = window.requestAnimationFrame(tick);
    };
    const step = (by) => {
        const way = Math.sign(by);
        let target = (goal ?? centre) + by;
        for (let i = 0; i < count && !allowed(valueAt(target)); i++)
            target += way;
        if (allowed(valueAt(target)))
            glide(target);
    };
    const follow = () => {
        const window = view();
        if (!window || frame)
            return;
        let last = 0;
        const tick = (now) => {
            frame = 0;
            if (wheel === null || !here())
                return;
            if (coarse) {
                const before = at;
                spring(wheel, elapsed(now));
                track(Math.abs(wheel - at) < 0.003 && Math.abs(speed) < 0.0004 ? wheel : at);
                if (at !== wheel || before !== at)
                    frame = window.requestAnimationFrame(tick);
                else
                    clock = speed = 0;
                return;
            }
            const gap = wheel - at;
            const near = Math.abs(gap) < 0.5 && !last;
            const part = near ? 1 : 1 - Math.exp(-Math.min(50, last ? now - last : 16) / FOLLOW);
            last = now;
            track(Math.abs(gap) < 0.02 ? wheel : at + gap * part);
            if (at !== wheel)
                frame = window.requestAnimationFrame(tick);
        };
        frame = window.requestAnimationFrame(tick);
    };
    list.addEventListener("wheel", (event) => {
        if (disabled() || event.ctrlKey || !event.cancelable || Math.abs(event.deltaX) > Math.abs(event.deltaY))
            return;
        event.preventDefault();
        const size = pitch();
        if (dragging || !size || !event.deltaY)
            return;
        const notches = clicks(event);
        const counted = notches !== 0 || !Number.isInteger(event.deltaY);
        if (wheel === null) {
            const from = counted && goal !== null ? goal : at;
            take();
            wheel = from;
            turned = Math.round(from);
        }
        coarse ||= counted;
        if (coarse && !frame)
            clock = view()?.performance.now() ?? 0;
        wheel += notches || event.deltaY / size;
        follow();
        clearTimeout(rest);
        rest = setTimeout(() => {
            if (!here())
                return;
            const way = Math.sign((wheel ?? at) - turned);
            let end = Math.round(wheel ?? at);
            if (coarse && end === turned)
                end += way;
            if (!coarse)
                speed = 0;
            glide(nearest(end));
        }, coarse ? CLICK_REST : REST);
    }, { passive: false });
    let swallow = false;
    list.addEventListener("pointerdown", (down) => {
        if ((pressed && down.pointerType !== kind) || !down.isPrimary || down.button !== 0 || disabled())
            return;
        const stopped = moving();
        release?.();
        halt();
        pressed = true;
        dragging = false;
        kind = down.pointerType;
        swallow = stopped;
        const origin = at;
        const size = pitch() || 1;
        const slop = down.pointerType === "mouse" ? 4 : 8;
        let from = down.clientY;
        const trail = [[down.timeStamp, down.clientY]];
        let movedAt = down.timeStamp;
        const pushSample = (when, y) => {
            const last = trail[trail.length - 1];
            if (last[0] === when && last[1] === y)
                return;
            if (last[1] !== y)
                movedAt = when;
            trail.push([when, y]);
        };
        const onMove = (event) => {
            if (!here())
                return;
            if (!dragging) {
                const by = event.clientY - down.clientY;
                if (Math.abs(by) < slop)
                    return;
                dragging = swallow = true;
                from += Math.sign(by) * slop;
                try {
                    list.setPointerCapture?.(down.pointerId);
                }
                catch { }
                element.setAttribute("data-dragging", "");
            }
            for (const sample of event.getCoalescedEvents?.() ?? []) {
                pushSample(sample.timeStamp, sample.clientY);
            }
            pushSample(event.timeStamp, event.clientY);
            track(origin - (event.clientY - from) / size);
        };
        const onEnd = (event, throwable) => {
            if (!here())
                return;
            release?.();
            const dragged = dragging;
            pressed = dragging = false;
            if (!dragged) {
                if (stopped)
                    glide(nearest(Math.round(at)));
                return;
            }
            let hand = 0;
            if (throwable) {
                const { timeStamp } = event;
                if (event.type === "pointerup") {
                    const { clientY } = event;
                    if (clientY !== trail[trail.length - 1][1])
                        pushSample(timeStamp, clientY);
                }
                const [lastTime, lastY] = trail[trail.length - 1];
                if (timeStamp - movedAt > 100) {
                    hand = 0;
                }
                else {
                    const recent = trail.filter(([when]) => timeStamp - when <= 100);
                    let start = recent[0];
                    if (recent.length < 2 || start[0] >= lastTime) {
                        start = undefined;
                        for (let i = trail.length - 2; i >= 0; i--) {
                            const sample = trail[i];
                            if (timeStamp - sample[0] > 150)
                                break;
                            if (sample[0] < lastTime && sample[1] !== lastY) {
                                start = sample;
                                break;
                            }
                        }
                    }
                    if (start) {
                        const velocity = (start[1] - lastY) / Math.max(MIN_THROW_SPAN, lastTime - start[0]);
                        hand = Math.max(-MAX_THROW_SPEED, Math.min(MAX_THROW_SPEED, velocity)) / size;
                    }
                }
            }
            const target = nearest(Math.round(at + hand * THROW));
            const decay = hand ? (target - at) / hand : 0;
            speed = hand;
            glide(target, decay > 60 && decay < 190 ? decay : undefined);
        };
        const session = startDragSession({
            target: list,
            pointerId: down.pointerId,
            pointerType: down.pointerType,
            capture: false,
            allowTouchWithoutButtons: true,
            view: element.ownerDocument.defaultView ?? window,
            onMove,
            shouldFollowLeave: (event) => event.type === "pointermove" && dragging && event.timeStamp - movedAt <= 100 && event.clientY !== trail[trail.length - 1][1],
            onLift: (event) => onEnd(event, true),
            onCancel: (event) => onEnd(event, false),
        });
        release = () => {
            release = undefined;
            session.end();
            element.removeAttribute("data-dragging");
        };
    });
    list.addEventListener("click", (event) => {
        if (swallow) {
            swallow = false;
            return;
        }
        const size = pitch();
        if (disabled() || !size)
            return;
        const box = list.getBoundingClientRect();
        const target = Math.round(at + (event.clientY - box.top - box.height / 2) / size);
        if (target !== centre && allowed(valueAt(target)))
            glide(target);
    });
    const seek = (index) => {
        const ahead = mod(index - mod(centre, count), count);
        glide(centre + (ahead > count / 2 ? ahead - count : ahead));
    };
    let typed = "";
    let typing;
    const type = (digit) => {
        clearTimeout(typing);
        const find = (spelled) => values.findIndex(value => value === Number(spelled) && allowed(value));
        typed = find(typed + digit) >= 0 || (typed + digit).length < 2 ? typed + digit : digit;
        const index = find(typed);
        if (index >= 0)
            seek(index);
        const more = typed.length < 2 && values.some(value => value >= 10 && String(value).startsWith(typed));
        if (index >= 0 && !more) {
            typed = "";
            options.onTyped?.();
        }
        else {
            typing = setTimeout(() => { typed = ""; }, 1000);
        }
    };
    element.addEventListener("keydown", (event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || disabled())
            return;
        if (/^\d$/.test(event.key)) {
            event.preventDefault();
            type(event.key);
            return;
        }
        const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[event.key];
        if (by !== undefined) {
            event.preventDefault();
            step(Math.abs(by) === 1 ? by : Math.sign(by) * Math.min(Math.abs(by), count - 1));
        }
        else if (event.key === "Home" || event.key === "End") {
            event.preventDefault();
            const order = values.map((_, i) => i).filter(i => allowed(values[i]));
            const to = event.key === "Home" ? order[0] : order[order.length - 1];
            if (to !== undefined)
                glide(centre - mod(centre, count) + to);
        }
    });
    draw();
    return {
        element,
        update(value) {
            for (const item of pool)
                item.element.toggleAttribute("data-disabled", !allowed(valueAt(item.row)));
            syncBounds();
            if (moving())
                return;
            const next = values.indexOf(value);
            if (next >= 0 && (next !== current || at !== Math.round(at)))
                jump(next);
        },
        moving,
        stop,
    };
};
