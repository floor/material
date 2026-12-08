import { TIME_FORMAT } from "./types.js";
import { activeElementOf } from "../../core/dom/focus.js";
const OUTER = 101;
const INNER = 69;
const itemsFor = (selector, format) => {
    if (selector !== "hour") {
        return Array.from({ length: 12 }, (_, i) => ({ value: i * 5, text: String(i * 5).padStart(2, "0"), angle: i * 30, radius: OUTER }));
    }
    if (format === TIME_FORMAT.MILITARY) {
        return Array.from({ length: 24 }, (_, h) => ({ value: h, text: h === 0 ? "00" : String(h), angle: (h % 12) * 30, radius: h < 12 ? OUTER : INNER }));
    }
    return Array.from({ length: 12 }, (_, i) => ({ value: i || 12, text: String(i || 12), angle: i * 30, radius: OUTER }));
};
const dialValue = (time, selector, format) => selector === "minute" ? time.minutes
    : selector === "second" ? time.seconds ?? 0
        : format === TIME_FORMAT.MILITARY ? time.hours : time.hours % 12 || 12;
export const nameFor = (selector, format, value) => selector === "minute" ? `${value} minutes`
    : selector === "second" ? `${value} seconds`
        : format === TIME_FORMAT.MILITARY ? `${value} hours` : `${value} o'clock`;
const optionName = (selector, format, value) => {
    if (selector === "minute")
        return `Minute ${value} of 60`;
    if (selector === "hour")
        return `Hour ${value}${format === TIME_FORMAT.MILITARY ? "" : " of 12"}`;
    return nameFor(selector, format, value);
};
let dials = 0;
export const createDial = (options) => {
    const { prefix, format } = options;
    const cls = (name) => `${prefix}-time-picker__${name}`;
    const id = `${prefix}-time-picker-dial-${++dials}`;
    const element = document.createElement("div");
    element.className = cls("dial-face");
    element.setAttribute("role", "listbox");
    const numbers = document.createElement("div");
    numbers.className = cls("dial-numbers");
    const track = document.createElement("div");
    track.className = cls("dial-track");
    const centre = document.createElement("div");
    centre.className = cls("dial-centre");
    const handle = document.createElement("div");
    handle.className = cls("dial-handle");
    const selected = document.createElement("div");
    selected.className = `${cls("dial-numbers")} ${cls("dial-numbers--selected")}`;
    for (const part of [track, centre, handle, selected])
        part.setAttribute("aria-hidden", "true");
    element.append(numbers, track, centre, handle, selected);
    let selector = null;
    let items = [];
    let angle = 0;
    let current = 0;
    let fine = null;
    let fineValue = null;
    const clearFine = () => {
        fine?.remove();
        fine = null;
        fineValue = null;
    };
    const createFineOption = (unit, value) => {
        const option = document.createElement("span");
        option.id = `${id}-fine-${value}`;
        option.className = `${cls("dial-number")} ${cls("dial-number--fine")}`;
        option.setAttribute("role", "option");
        option.setAttribute("aria-label", optionName(unit, format, value));
        option.setAttribute("aria-selected", String(value === current));
        option.dataset.value = String(value);
        option.textContent = String(value).padStart(2, "0");
        option.tabIndex = 0;
        place(option, { value, text: option.textContent, angle: value * 6, radius: OUTER });
        return option;
    };
    const place = (el, item) => {
        const radians = (item.angle * Math.PI) / 180;
        el.style.setProperty(`--${prefix}-time-picker-x`, `${Math.round(Math.sin(radians) * item.radius * 100) / 100}px`);
        el.style.setProperty(`--${prefix}-time-picker-y`, `${Math.round(-Math.cos(radians) * item.radius * 100) / 100}px`);
    };
    const build = (next) => {
        element.querySelectorAll(`.${cls("dial-numbers--leaving")}`).forEach(el => el.remove());
        if (selector && element.ownerDocument.defaultView?.matchMedia?.("(prefers-reduced-motion: no-preference)").matches) {
            const leaving = selected.cloneNode(true);
            leaving.className = `${cls("dial-numbers")} ${cls("dial-numbers--leaving")}`;
            leaving.removeAttribute("aria-hidden");
            leaving.inert = true;
            Array.from(numbers.children).forEach((number, i) => {
                if (number.getAttribute("aria-disabled") === "true")
                    leaving.children[i].style.opacity = "0.38";
            });
            leaving.addEventListener("animationend", () => leaving.remove(), { once: true });
            leaving.addEventListener("animationcancel", () => leaving.remove(), { once: true });
            element.append(leaving);
        }
        selector = next;
        clearFine();
        items = itemsFor(next, format);
        element.setAttribute("aria-label", next === "hour" ? "Hour" : next === "minute" ? "Minute" : "Second");
        numbers.replaceChildren(...items.map((item, index) => {
            const option = document.createElement("span");
            option.className = cls("dial-number");
            if (item.radius === INNER)
                option.classList.add(cls("dial-number--inner"));
            option.id = `${id}-${index}`;
            option.setAttribute("role", "option");
            option.setAttribute("aria-label", optionName(next, format, item.value));
            option.dataset.value = String(item.value);
            option.textContent = item.text;
            place(option, item);
            return option;
        }));
        selected.replaceChildren(...items.map(item => {
            const copy = document.createElement("span");
            copy.className = cls("dial-number");
            if (item.radius === INNER)
                copy.classList.add(cls("dial-number--inner"));
            copy.textContent = item.text;
            place(copy, item);
            return copy;
        }));
        element.classList.remove(cls("dial-face--swap"));
        void element.offsetWidth;
        element.classList.add(cls("dial-face--swap"));
    };
    const nearest = (value) => {
        const exact = items.findIndex(item => item.value === value);
        if (exact >= 0)
            return exact;
        return Math.round(value / 5) % items.length;
    };
    const update = (time, next, animate = false) => {
        if (!animate)
            element.style.transition = "none";
        const focused = activeElementOf(element);
        const refocus = next !== selector && numbers.contains(focused);
        if (next !== selector)
            build(next);
        current = dialValue(time, next, format);
        const index = items.findIndex(item => item.value === current);
        const target = next === "hour" ? items[nearest(current)] : { angle: current * 6, radius: OUTER };
        if (animate)
            angle = parseFloat(getComputedStyle(element).getPropertyValue(`--${prefix}-time-picker-angle`)) || 0;
        const delta = ((target.angle - (angle % 360)) % 360 + 540) % 360 - 180;
        angle += delta;
        element.style.setProperty(`--${prefix}-time-picker-angle`, `${angle}deg`);
        element.style.setProperty(`--${prefix}-time-picker-radius`, `${target.radius}px`);
        handle.classList.toggle(cls("dial-handle--between"), index < 0);
        const available = items.map(item => options.allowed?.(next, item.value) !== false);
        const preferred = nearest(current);
        const stop = available[preferred] ? preferred : available.findIndex(value => value);
        let targetFine = null;
        if (next !== "hour") {
            if (fine !== null && fineValue !== null && activeElementOf(element) === fine
                && options.allowed?.(next, fineValue) !== false) {
                targetFine = fineValue;
            }
            else if (index < 0 && options.allowed?.(next, current) !== false) {
                targetFine = current;
            }
            else if (stop < 0) {
                for (let v = 0; v < 60; v++) {
                    if (options.allowed?.(next, v) !== false) {
                        targetFine = v;
                        break;
                    }
                }
            }
        }
        if (targetFine !== null) {
            if (fine && fineValue === targetFine) {
                fine.setAttribute("aria-selected", String(targetFine === current));
                fine.tabIndex = 0;
            }
            else {
                clearFine();
                fineValue = targetFine;
                fine = createFineOption(next, targetFine);
                element.append(fine);
            }
        }
        else {
            clearFine();
        }
        numbers.querySelectorAll("[role=option]").forEach((option, i) => {
            option.setAttribute("aria-selected", String(i === index));
            if (available[i])
                option.removeAttribute("aria-disabled");
            else
                option.setAttribute("aria-disabled", "true");
            option.tabIndex = targetFine === null && i === stop ? 0 : -1;
        });
        if (refocus)
            element.querySelector('[role=option][tabindex="0"]')?.focus({ preventScroll: true });
        if (!animate) {
            void element.offsetWidth;
            element.style.transition = "";
        }
    };
    const valueAt = (event) => {
        const box = element.getBoundingClientRect();
        const dx = event.clientX - (box.left + box.width / 2);
        const dy = event.clientY - (box.top + box.height / 2);
        const degrees = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
        if (selector !== "hour")
            return Math.round(degrees / 6) % 60;
        const step = Math.round(degrees / 30) % 12;
        if (format === TIME_FORMAT.MILITARY)
            return Math.hypot(dx, dy) < (OUTER + INNER) / 2 ? step + 12 : step;
        return step || 12;
    };
    const labelAt = (event) => {
        let value;
        let closest = Infinity;
        for (let i = 0; i < items.length; i++) {
            const box = numbers.children[i].getBoundingClientRect();
            const dx = event.clientX - (box.left + box.width / 2);
            const dy = event.clientY - (box.top + box.height / 2);
            if (Math.abs(dx) > box.width / 2 || Math.abs(dy) > box.height / 2)
                continue;
            const distance = Math.hypot(dx, dy);
            if (distance < closest) {
                value = items[i].value;
                closest = distance;
            }
        }
        return value;
    };
    let dragging = false;
    let pointerX = 0;
    let pointerY = 0;
    let pressedLabel;
    const moved = (event) => element.classList.contains(cls("dial-face--dragging")) || Math.hypot(event.clientX - pointerX, event.clientY - pointerY) > 4;
    element.addEventListener("pointerdown", event => {
        if (event.button !== 0)
            return;
        dragging = true;
        pointerX = event.clientX;
        pointerY = event.clientY;
        pressedLabel = labelAt(event);
        element.setPointerCapture?.(event.pointerId);
        options.onSelect(pressedLabel ?? valueAt(event), false, true);
    });
    element.addEventListener("pointermove", event => {
        if (dragging && moved(event)) {
            element.classList.add(cls("dial-face--dragging"));
            options.onSelect(valueAt(event), false, true);
        }
    });
    const release = (event) => {
        if (!dragging)
            return;
        const value = !moved(event) && pressedLabel !== undefined ? pressedLabel : valueAt(event);
        dragging = false;
        element.classList.remove(cls("dial-face--dragging"));
        options.onSelect(value, true, true);
    };
    element.addEventListener("pointerup", release);
    element.addEventListener("pointercancel", () => {
        dragging = false;
        element.classList.remove(cls("dial-face--dragging"));
    });
    element.addEventListener("keydown", event => {
        const options_ = Array.from(numbers.querySelectorAll("[role=option]"));
        const onFine = fine !== null && event.target === fine && fineValue !== null;
        const index = onFine ? -1 : options_.indexOf(event.target);
        if (!onFine && index < 0)
            return;
        const fromValue = onFine ? fineValue : items[index].value;
        const { key } = event;
        if (key === "Enter" || key === " ") {
            event.preventDefault();
            options.onSelect(fromValue, true, false);
            return;
        }
        const step = key === "ArrowRight" || key === "ArrowDown" || key === "Home" ? 1
            : key === "ArrowLeft" || key === "ArrowUp" || key === "End" ? -1 : 0;
        if (!step)
            return;
        event.preventDefault();
        if (selector && selector !== "hour") {
            let next = key === "Home" ? 59 : key === "End" ? 0 : fromValue;
            for (let count = 0; count < 60; count++) {
                next = (next + step + 60) % 60;
                if (options.allowed?.(selector, next) === false)
                    continue;
                const markIndex = items.findIndex(item => item.value === next);
                if (markIndex >= 0) {
                    options_.forEach((option, i) => { option.tabIndex = i === markIndex ? 0 : -1; });
                    options_[markIndex].focus();
                    clearFine();
                }
                else {
                    options_.forEach(option => { option.tabIndex = -1; });
                    fineValue = next;
                    const nextFine = createFineOption(selector, next);
                    element.append(nextFine);
                    nextFine.focus({ preventScroll: true });
                    fine?.remove();
                    fine = nextFine;
                }
                return;
            }
            return;
        }
        const length = options_.length;
        let next = key === "Home" ? length - 1 : key === "End" ? 0 : index;
        for (let count = 0; count < length; count++) {
            next = (next + step + length) % length;
            if (options_[next].getAttribute("aria-disabled") === "true")
                continue;
            options_.forEach((option, i) => { option.tabIndex = i === next ? 0 : -1; });
            options_[next].focus();
            return;
        }
    });
    return { element, update };
};
