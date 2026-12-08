/*! @license Adapted from vlist, Copyright (c) 2026 Floor IO | MIT (see NOTICE) */
import { REST_DISTANCE, REST_SPEED, SETTLE_RATE } from "./release.js";
const SLOP = 6;
const LOCK = 1.2;
const MAX_VELOCITY = 8000;
const SAMPLE = 100;
const LATE = 250;
const WHEEL_GAP = 100;
export const WHEEL_NOTCH = 30;
export const createCore = (options) => {
    let position = 0;
    let velocity = 0;
    let phase = "idle";
    let pointer = null;
    let locked = false;
    let startAlong = 0;
    let startAcross = 0;
    let lastAlong = 0;
    let trail = [];
    let frame = 0;
    let clock = null;
    let wheelTime = null;
    let notch = 0;
    let lone = null;
    let releaseSpeed = null;
    let shift = 0;
    let target = 0;
    const clamp = (value) => {
        const bounds = options.bounds();
        return bounds ? Math.max(bounds[0], Math.min(bounds[1], value)) : value;
    };
    const cancel = () => {
        if (frame)
            window.cancelAnimationFrame(frame);
        frame = 0;
        velocity = 0;
        clock = null;
        releaseSpeed = null;
        shift = 0;
        pointer = null;
        phase = "idle";
    };
    const rest = () => {
        if (phase === "idle")
            options.onRest();
    };
    const jump = (value) => {
        cancel();
        position = target = clamp(value);
        options.onFrame();
        rest();
    };
    const run = (step) => {
        const tick = (now) => {
            frame = 0;
            if (!options.connected()) {
                cancel();
                options.onRest();
                return;
            }
            const over = step(now);
            if (over) {
                cancel();
                position = clamp(target);
            }
            else {
                frame = window.requestAnimationFrame(tick);
            }
            options.onFrame();
            if (over)
                rest();
        };
        frame = window.requestAnimationFrame(tick);
    };
    const moveTo = (to, rate = SETTLE_RATE) => {
        const [speed, since] = [velocity, clock];
        cancel();
        target = clamp(to);
        if (options.reducedMotion() || target === position) {
            jump(target);
            return;
        }
        velocity = speed;
        clock = since;
        phase = "moving";
        run((now) => {
            const time = clock === null ? 0 : Math.max(0, Math.min(0.05, (now - clock) / 1000));
            clock = now;
            const offset = position - target;
            const carry = velocity + rate * offset;
            const decay = Math.exp(-rate * time);
            position = target + (offset + carry * time) * decay;
            velocity = (velocity - rate * carry * time) * decay;
            if (clamp(position) !== position) {
                position = clamp(position);
                velocity = 0;
            }
            return Math.abs(position - target) < REST_DISTANCE && Math.abs(velocity) < REST_SPEED;
        });
    };
    const letGo = (motion, landing) => {
        cancel();
        target = clamp(landing ?? motion.at(motion.duration));
        if (options.reducedMotion()) {
            jump(landing ?? position);
            return;
        }
        phase = "moving";
        const releasedAt = window.performance.now();
        const elapsed = () => Math.max(0, (window.performance.now() - releasedAt) / 1000);
        releaseSpeed = () => (motion.at(elapsed() + 1e-3) - motion.at(elapsed())) / 1e-3;
        const step = () => {
            const t = elapsed();
            if (t >= motion.duration)
                return true;
            const at = motion.at(t) + shift;
            position = clamp(at);
            return position !== at && position === target;
        };
        run(step);
    };
    const fresh = (now, within = SAMPLE) => now - (trail[trail.length - 1]?.[0] ?? -Infinity) <= within;
    const handSpeed = (now) => {
        if (!fresh(now))
            return 0;
        const latest = trail[trail.length - 1];
        let from = trail.find(([time]) => now - time <= SAMPLE);
        if (latest[0] - from[0] < 20)
            from = trail[Math.max(0, trail.length - 8)];
        const span = latest[0] - from[0];
        const speed = span > 0 ? ((from[1] - latest[1]) / span) * 1000 : 0;
        return Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, speed));
    };
    return {
        position() { return position; },
        destination() { return phase === "moving" ? target : position; },
        moving() { return phase === "moving"; },
        releaseSpeed() { return releaseSpeed && releaseSpeed(); },
        pressed() { return pointer !== null; },
        tracking() { return phase === "tracking"; },
        moves: (now, along) => fresh(now) || (fresh(now, LATE) && phase === "tracking" && Math.abs(along - lastAlong) >= SLOP),
        cancel,
        jump,
        moveTo,
        letGo,
        rebase(value) {
            const by = clamp(value) - position;
            position += by;
            if (!releaseSpeed)
                return;
            shift += by;
            target += by;
        },
        press(id, along, across, time, lock) {
            cancel();
            pointer = id;
            locked = lock;
            startAlong = lastAlong = along;
            startAcross = across;
            trail = [[time, along]];
            phase = "pending";
        },
        move(id, along, across, time) {
            if (id !== pointer)
                return false;
            trail.push([time, along]);
            if (trail.length > 80)
                trail.shift();
            if (phase === "pending") {
                const forward = Math.abs(along - startAlong);
                const sideways = Math.abs(across - startAcross);
                if ((locked ? Math.max(forward, sideways) : forward) < SLOP)
                    return false;
                if (locked && sideways > forward * LOCK) {
                    phase = "idle";
                    pointer = null;
                    return false;
                }
                phase = "tracking";
            }
            position = clamp(position + lastAlong - along);
            lastAlong = along;
            options.onFrame();
            return true;
        },
        lift(time) {
            const dragged = phase === "tracking";
            pointer = null;
            phase = "idle";
            return dragged ? handSpeed(time) : null;
        },
        notched() { return notch > 0; },
        lone() { return lone; },
        wheel(delta, mode, time) {
            lone = null;
            if (wheelTime === null || time - wheelTime > WHEEL_GAP) {
                if (phase === "idle")
                    lone = position;
                if (wheelTime !== null)
                    cancel();
                notch = mode || Math.abs(delta) < WHEEL_NOTCH ? 0 : Math.abs(delta);
            }
            wheelTime = time;
            if (mode === 0) {
                const notches = Math.abs(delta) / notch;
                if (!(notches > 0.5 && Math.abs(notches - Math.round(notches)) <= 0.02))
                    notch = 0;
                cancel();
                position = clamp(position + delta);
                options.onFrame();
                return null;
            }
            const step = mode === 2 ? 320 : 40;
            return step * Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / step));
        },
    };
};
