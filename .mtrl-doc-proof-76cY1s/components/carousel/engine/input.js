import { effectiveZoom } from "../../../core/dom/zoom.js";
import { startDragSession } from "../../../core/scroll/input.js";
export const keepsArrows = (element) => {
    const name = element?.localName;
    if (name === "select")
        return true;
    if (name === "input") {
        const type = element.type;
        return type === "range" || type === "radio";
    }
    return (name === "video" || name === "audio") && element.hasAttribute("controls");
};
export const WHEEL_QUIET = 120;
const NOTCH_QUIET = 48;
const handleDragStart = (e) => e.preventDefault();
export const createInput = (options) => {
    const { viewport, core, axis, sign } = options;
    let origin = 0;
    let zoom = 1;
    let held = null;
    let session;
    let dragging = false;
    let swallow = false;
    let wheelTimer = 0;
    const along = (e) => {
        const at = axis === "x" ? e.clientX : e.clientY;
        return sign() * (origin + (at - origin) / zoom);
    };
    const across = (e) => axis === "x" ? e.clientY : e.clientX;
    const endWheel = () => window.clearTimeout(wheelTimer);
    const end = () => {
        if (held === null)
            return;
        held = null;
        session?.end();
        session = undefined;
    };
    const drop = () => {
        if (held === null)
            return;
        core.lift(0);
        swallow = false;
        end();
        options.onRelease(0);
    };
    const handleDown = (e) => {
        if (!e.isPrimary)
            return;
        const primary = e.button === 0 && !(e.ctrlKey && e.pointerType === "mouse");
        swallow = false;
        if (primary) {
            end();
            endWheel();
        }
        const moving = core.moving();
        options.onPress(e, primary);
        if (!primary || !options.takes((e.composedPath?.()[0] ?? e.target)))
            return;
        swallow = moving;
        if (moving)
            options.onCatch(e);
        origin = axis === "x" ? e.clientX : e.clientY;
        zoom = effectiveZoom(viewport) || 1;
        held = e.pointerId;
        core.press(held, along(e), across(e), e.timeStamp, e.pointerType !== "mouse");
        session = startDragSession({
            target: viewport,
            pointerId: held,
            onMove: follow,
            shouldFollowLeave: (event) => core.moves(event.timeStamp, along(event)),
            onLift: (event) => lift(event.timeStamp),
            onCancel: () => drop(),
            onEnd: () => {
                if (core.pressed())
                    core.lift(0);
                if (dragging)
                    options.onDrag((dragging = false));
            },
        });
    };
    const follow = (e) => {
        if (held === null)
            return;
        if (!core.move(held, along(e), across(e), e.timeStamp)) {
            if (!core.pressed())
                drop();
            return;
        }
        if (!dragging) {
            swallow = true;
            options.onDrag((dragging = true));
            try {
                viewport.setPointerCapture(held);
            }
            catch { }
        }
        e.preventDefault();
    };
    const lift = (time) => {
        if (held === null)
            return;
        const speed = core.lift(time) ?? 0;
        end();
        options.onRelease(speed);
    };
    const handleClick = (e) => {
        if (!swallow)
            return;
        swallow = false;
        e.preventDefault();
        e.stopImmediatePropagation();
    };
    const handleKey = () => { swallow = false; };
    const handleWheel = (e) => {
        if (e.ctrlKey || core.pressed())
            return;
        const [delta, cross] = axis === "x" ? [e.deltaX, e.deltaY] : [e.deltaY, e.deltaX];
        if (Math.abs(delta) < Math.abs(cross)) {
            options.onCross(e);
            return;
        }
        if (!delta || !options.onWheel())
            return;
        e.preventDefault();
        endWheel();
        const way = sign() * Math.sign(delta);
        const travel = core.wheel(sign() * delta, e.deltaMode, e.timeStamp);
        if (travel !== null)
            options.onTurn(travel);
        else {
            const goesOn = core.notched() && !options.fine;
            wheelTimer = window.setTimeout(() => {
                if (core.pressed() || core.moving())
                    return;
                if (goesOn)
                    options.onClicks(way);
                else
                    options.onRelease(0);
            }, goesOn ? NOTCH_QUIET : WHEEL_QUIET);
        }
    };
    const clickOptions = { capture: true };
    const wheelOptions = { passive: false };
    const keyOptions = { capture: true };
    viewport.addEventListener("pointerdown", handleDown);
    viewport.addEventListener("click", handleClick, clickOptions);
    viewport.addEventListener("dragstart", handleDragStart);
    viewport.addEventListener("wheel", handleWheel, wheelOptions);
    const keyboardWindow = window;
    keyboardWindow.addEventListener("keydown", handleKey, keyOptions);
    let destroyed = false;
    return {
        end() {
            endWheel();
            end();
        },
        destroy() {
            if (destroyed)
                return;
            destroyed = true;
            endWheel();
            end();
            viewport.removeEventListener("pointerdown", handleDown);
            viewport.removeEventListener("click", handleClick, clickOptions);
            viewport.removeEventListener("dragstart", handleDragStart);
            viewport.removeEventListener("wheel", handleWheel, wheelOptions);
            keyboardWindow.removeEventListener("keydown", handleKey, keyOptions);
        },
    };
};
