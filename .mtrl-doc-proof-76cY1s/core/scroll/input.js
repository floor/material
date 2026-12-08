export const startDragSession = (options) => {
    const { target, pointerId, pointerType, capture = true, allowTouchWithoutButtons = false } = options;
    const doc = target.ownerDocument;
    const win = options.view ?? doc.defaultView ?? window;
    let active = true;
    let lastEvent;
    const unlisten = [];
    const matches = (event) => event.pointerId === pointerId && (pointerType === undefined || event.pointerType === pointerType);
    const claim = (event) => {
        if (!active || event === lastEvent)
            return false;
        lastEvent = event;
        return true;
    };
    const end = () => {
        if (!active)
            return;
        active = false;
        for (const off of unlisten)
            off();
        unlisten.length = 0;
        options.onEnd?.();
        if (target.hasPointerCapture?.(pointerId))
            target.releasePointerCapture(pointerId);
    };
    const leave = (event) => {
        if (!active)
            return;
        const { clientX, clientY } = event;
        if ((clientX || clientY) && options.shouldFollowLeave?.(event)) {
            options.onMove(event);
        }
        if (!active)
            return;
        options.onLift(event);
    };
    const handleMove = (event) => {
        if (!matches(event) || !claim(event))
            return;
        const held = (event.buttons & 1) !== 0 || (allowTouchWithoutButtons && event.pointerType === "touch");
        (held ? options.onMove : leave)(event);
    };
    const handleUp = (event) => {
        if (!matches(event) || !claim(event))
            return;
        options.onLift(event);
    };
    const handleCancel = (event) => {
        if (!matches(event) || !claim(event))
            return;
        options.onCancel(event);
    };
    const handleLost = (event) => {
        if (!matches(event) || event.target !== target || !claim(event))
            return;
        leave(event);
    };
    const on = (host, type, handler, useCapture) => {
        host.addEventListener(type, handler, useCapture);
        unlisten.push(() => host.removeEventListener(type, handler, useCapture));
    };
    if (capture) {
        on(win, "pointermove", handleMove, true);
        on(win, "pointerup", handleUp, true);
        on(win, "pointercancel", handleCancel, true);
        on(target, "lostpointercapture", handleLost, true);
    }
    else {
        on(target, "pointermove", handleMove, false);
        on(target, "pointerup", handleUp, false);
        on(target, "pointercancel", handleCancel, false);
        on(target, "lostpointercapture", handleLost, false);
        on(win, "pointermove", handleMove, false);
        on(win, "pointerup", handleUp, false);
        on(win, "pointercancel", handleCancel, false);
    }
    on(win, "blur", (event) => {
        if (event.target === win && claim(event))
            leave(event);
    }, true);
    on(doc, "visibilitychange", (event) => {
        if (doc.visibilityState === "hidden" && claim(event))
            leave(event);
    }, true);
    return { end };
};
