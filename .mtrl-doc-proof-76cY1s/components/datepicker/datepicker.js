import { pipe } from "../../core/compose/pipe.js";
import { createBase, withElement } from "../../core/compose/component.js";
import { withEvents } from "../../core/compose/features/events.js";
import { withDisabled } from "../../core/compose/features/disabled.js";
import { withLifecycle } from "../../core/compose/features/lifecycle.js";
import { createElement } from "../../core/dom/create.js";
import { setHTML } from "../../core/dom/html.js";
import { activeElementOf, deepActiveElement } from "../../core/dom/focus.js";
import { eventsFrom, onModalEscape } from "../../core/dom/layer.js";
import { DATEPICKER_ICONS } from "./constants.js";
import { PREFIX } from "../../core/config.js";
import { createBaseConfig, getContainerConfig } from "./config.js";
import { withAPI } from "./api.js";
import { createRipple } from "../../core/compose/features/ripple.js";
import { renderCalendar } from "./render.js";
import { addDays, addMonths, civilDate, dtf, formatDate, getDaysInMonth, getFirstDayOfWeek, getLocaleDateFormat, isSameDay, parseDate, parseInputDate, resolveLocale, toIsoValue } from "./utils.js";
const isRangeObject = (value) => typeof value === "object" && value !== null && !(value instanceof Date) && !Array.isArray(value);
let nextId = 0;
const scrollLocks = new WeakMap();
function lockScroll(doc) {
    const lock = scrollLocks.get(doc) ?? { count: 0, overflow: doc.body.style.overflow };
    lock.count++;
    scrollLocks.set(doc, lock);
    doc.body.style.overflow = "hidden";
    return () => {
        if (--lock.count === 0) {
            doc.body.style.overflow = lock.overflow;
            scrollLocks.delete(doc);
        }
    };
}
const createDatePicker = (config = {}) => {
    const settings = createBaseConfig(config);
    const base = pipe(createBase, withEvents(), withElement(getContainerConfig(settings)), withDisabled(settings), withLifecycle())(settings);
    const doc = base.element.ownerDocument;
    const view = doc.defaultView ?? window;
    const id = `${PREFIX}-datepicker-${++nextId}`;
    const cls = (name) => base.getClass(`datepicker__${name}`);
    const today = parseDate(new Date());
    const locale = resolveLocale(settings.locale);
    const state = {
        id, prefix: PREFIX, label: settings.label || "Select date", selectedDate: null, rangeEndDate: null,
        currentView: settings.variant !== "fullscreen" && ["month", "year"].includes(settings.initialView ?? "") ? settings.initialView : "day",
        currentMonth: today.getMonth(), currentYear: today.getFullYear(), focusedDate: today,
        minDate: parseDate(settings.minDate ?? null), maxDate: parseDate(settings.maxDate ?? null),
        locale, firstDayOfWeek: getFirstDayOfWeek(locale),
        dateFormat: settings.dateFormat || getLocaleDateFormat(locale), variant: settings.variant === "modal" || settings.variant === "modal-input" || settings.variant === "fullscreen" ? settings.variant : "docked",
        selectionMode: settings.selectionMode === "range" ? "range" : "single", inputMode: settings.variant === "modal-input",
        specialDates: (settings.specialDates ?? []).map(item => ({ ...item })),
        isAllowed: date => (!state.minDate || date >= state.minDate) && (!state.maxDate || date <= state.maxDate) && !state.specialDates.some(item => { const special = parseDate(item.date); return item.disabled && special && isSameDay(date, special); }),
    };
    const modal = state.variant !== "docked";
    let opened = false, destroyed = false, navigationRequested = false, readOnly = false, escapeHeld = false, rendered = false;
    let guard;
    const release = () => { guard?.stop?.(); guard = undefined; };
    let committed = null, committedEnd = null;
    let returnFocus = null;
    let unlock;
    const make = (tag, name, text, attributes) => createElement({ tag, className: cls(name), text, attributes });
    const label = make("label", "label", state.label, { for: `${id}-input` });
    const field = make("div", "anchor");
    const input = make("input", "input", undefined, {
        id: `${id}-input`, type: "text", placeholder: settings.placeholder || state.dateFormat, autocomplete: "off",
        "aria-describedby": `${id}-help ${id}-error`, ...(settings.name ? { name: settings.name } : {}),
    });
    input.readOnly = modal;
    const trigger = make("button", "trigger", undefined, {
        type: "button", "data-action": "open", "aria-label": "Choose date", "aria-haspopup": "dialog", "aria-controls": `${id}-dialog`, "aria-expanded": "false",
    });
    setHTML(trigger, DATEPICKER_ICONS.calendar);
    const help = make("div", "help", settings.supportingText || state.dateFormat, { id: `${id}-help` });
    const error = make("div", "error", undefined, { id: `${id}-error`, "aria-live": "polite" });
    const dialog = doc.createElement("dialog");
    dialog.id = `${id}-dialog`;
    dialog.className = cls("calendar");
    let ripple;
    let rippleControls = [];
    const clearRipples = () => {
        if (!ripple)
            return;
        for (const control of rippleControls)
            ripple.unmount(control);
        rippleControls = [];
    };
    dialog.classList.add(base.getClass(`datepicker--${modal ? "modal" : "docked"}`));
    if (state.variant === "fullscreen")
        dialog.classList.add(base.getClass("datepicker--fullscreen"));
    dialog.setAttribute("aria-modal", String(modal));
    if (settings.animate)
        dialog.classList.add(base.getClass("datepicker--animate"));
    if (state.selectionMode === "range")
        dialog.classList.add(base.getClass("datepicker--range"));
    const nameDialog = () => {
        const name = settings.ariaLabel?.trim();
        if (name || !modal || !rendered) {
            dialog.removeAttribute("aria-labelledby");
            dialog.setAttribute("aria-label", name || state.label);
        }
        else {
            dialog.removeAttribute("aria-label");
            dialog.setAttribute("aria-labelledby", `${id}-title`);
        }
    };
    nameDialog();
    let announcement;
    let initialInputDates;
    field.append(input, trigger);
    base.element.append(label, field, help, error, dialog);
    const formatted = (date, end) => formatDate(date, state.dateFormat, state.locale) + (date && end ? ` - ${formatDate(end, state.dateFormat, state.locale)}` : "");
    const getValue = () => committed ? committedEnd ? [new Date(committed), new Date(committedEnd)] : new Date(committed) : null;
    const syncInput = () => {
        input.value = formatted(committed, committedEnd);
        input.removeAttribute("aria-invalid");
        error.textContent = "";
        trigger.setAttribute("aria-label", committed ? `Change date, ${input.value}` : "Choose date");
    };
    const resetDraft = () => { state.selectedDate = committed && new Date(committed); state.rangeEndDate = committedEnd && new Date(committedEnd); };
    const setDisplayDate = (date) => { state.focusedDate = new Date(date); state.currentMonth = date.getMonth(); state.currentYear = date.getFullYear(); };
    const focusCurrent = () => {
        const selector = state.inputMode ? '[data-entry="start"]' : '[data-date][tabindex="0"], [data-month][tabindex="0"], [data-year][tabindex="0"]';
        (dialog.querySelector(selector) ?? dialog.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
    };
    const track = () => dialog.querySelector(`.${cls("track")}`);
    const rtl = (element) => view.getComputedStyle(element).direction === "rtl";
    const centre = () => {
        dialog.style.maxWidth = "";
        const b = dialog.getBoundingClientRect(), z = dialog.offsetWidth ? b.width / dialog.offsetWidth : 1;
        const avail = modal ? view.innerWidth - 24 : rtl(dialog) ? b.right - 8 : view.innerWidth - b.left - 8;
        if (state.variant !== "fullscreen" && b.width > avail && avail > 0)
            dialog.style.maxWidth = `${avail / z}px`;
        const element = track();
        if (element?.clientWidth)
            element.scrollLeft = (rtl(element) ? -1 : 1) * element.clientWidth;
        const pickerList = dialog.querySelector(`.${cls("years")}, .${cls("months")}`);
        const chosen = pickerList?.querySelector('[aria-pressed="true"]');
        if (pickerList && chosen)
            pickerList.scrollTop = chosen.offsetTop - (pickerList.clientHeight - chosen.offsetHeight) / 2;
    };
    const monthIndex = (date) => date.getFullYear() * 12 + date.getMonth();
    const fromIndex = (index) => civilDate(Math.floor(index / 12), index % 12, 1);
    const list = () => dialog.querySelector(`.${cls("list")}`);
    const limits = () => [state.minDate ? monthIndex(state.minDate) : -Infinity, state.maxDate ? monthIndex(state.maxDate) : Infinity];
    let shiftBy = null;
    const ensureWindow = () => {
        if (state.variant !== "fullscreen")
            return;
        const focus = state.currentYear * 12 + state.currentMonth;
        const start = state.listStart ? monthIndex(state.listStart) : NaN;
        if (start <= focus && focus < start + (state.listLength ?? 0))
            return;
        const [min, max] = limits();
        const first = Math.max(min, focus - 12), last = Math.min(max, focus + 12);
        state.listStart = fromIndex(first);
        state.listLength = last - first + 1;
    };
    const extend = (element) => {
        const [min, max] = limits();
        const start = monthIndex(state.listStart), end = start + state.listLength - 1;
        const margin = element.clientHeight;
        if (element.scrollTop < margin && start > min) {
            const first = Math.max(min, start - 12);
            state.listStart = fromIndex(first);
            state.listLength = end - first + 1;
            shiftBy = element.scrollHeight;
        }
        else if (element.scrollHeight - element.scrollTop - element.clientHeight < margin && end < max) {
            state.listLength = Math.min(max, end + 12) - start + 1;
        }
        else
            return;
        const focused = activeElementOf(dialog);
        const active = focused instanceof HTMLElement ? focused.dataset.date : undefined;
        render();
        if (active)
            dialog.querySelector(`[data-date="${active}"]`)?.focus({ preventScroll: true });
    };
    const reveal = () => {
        const element = list();
        const section = element?.querySelector(`[data-month-key="${state.currentYear}-${state.currentMonth}"]`);
        if (element && section)
            element.scrollTop = section.offsetTop;
    };
    const render = (focus = false, action) => {
        if (!opened || destroyed)
            return;
        ensureWindow();
        const previous = list();
        const kept = previous && { top: previous.scrollTop, height: previous.scrollHeight };
        clearRipples();
        ripple ??= createRipple();
        announcement ??= make("div", "sr-only", undefined, { "aria-live": "polite", "aria-atomic": "true" });
        dialog.replaceChildren(renderCalendar(state), announcement);
        if (!rendered) {
            rendered = true;
            initialInputDates = undefined;
            nameDialog();
        }
        rippleControls = Array.from(dialog.querySelectorAll("button[data-action]:not(:disabled), button[data-month]:not(:disabled), button[data-year]:not(:disabled)"));
        for (const control of rippleControls)
            ripple.mount(control);
        const current = list();
        if (current && kept)
            current.scrollTop = kept.top + (shiftBy === null ? 0 : current.scrollHeight - kept.height);
        shiftBy = null;
        centre();
        announcement.textContent = dtf(state.locale, { month: "long", year: "numeric" }).format(civilDate(state.currentYear, state.currentMonth, 1));
        if (action)
            (dialog.querySelector(`[data-action="${action}"]:not(:disabled)`) ?? dialog.querySelector(`[data-action="${modal || action.endsWith("year") ? "year" : "month"}"]`))?.focus({ preventScroll: true });
        else if (focus)
            focusCurrent();
    };
    const emitChange = () => {
        const rangeEndDate = committedEnd && new Date(committedEnd);
        base.emit("change", { value: getValue(), rangeEndDate, formattedValue: formatted(committed, committedEnd), iso: toIsoValue(getValue(), rangeEndDate) });
    };
    const commitDraft = () => {
        committed = state.selectedDate && new Date(state.selectedDate);
        committedEnd = state.rangeEndDate && new Date(state.rangeEndDate);
        syncInput();
        emitChange();
    };
    const close = (restoreFocus = true) => {
        if (!opened)
            return;
        opened = false;
        escapeHeld = false;
        release();
        clearRipples();
        if (typeof dialog.close === "function")
            dialog.close();
        else
            dialog.removeAttribute("open");
        unlock?.();
        unlock = undefined;
        resetDraft();
        trigger.setAttribute("aria-expanded", "false");
        if (restoreFocus && returnFocus?.isConnected)
            returnFocus.focus();
        if (!destroyed)
            base.emit("close", { value: getValue() });
    };
    const escapeOrClose = () => {
        if (escapeHeld)
            return;
        if (!state.inputMode && state.variant !== "fullscreen" && state.currentView !== "day") {
            escapeHeld = true;
            const action = modal || state.currentView === "year" ? "year" : "month";
            state.currentView = "day";
            render(false, action);
        }
        else
            close();
    };
    const open = () => {
        if (destroyed || opened || base.disabled.isDisabled() || readOnly)
            return;
        opened = true;
        escapeHeld = false;
        release();
        guard = modal ? onModalEscape(dialog, escapeOrClose) : eventsFrom(dialog);
        resetDraft();
        state.inputMode = state.variant === "modal-input";
        state.listStart = undefined;
        let initial = committed ?? today;
        if (state.minDate && initial < state.minDate)
            initial = state.minDate;
        if (state.maxDate && initial > state.maxDate)
            initial = state.maxDate;
        if (!navigationRequested)
            setDisplayDate(initial);
        navigationRequested = false;
        const opener = deepActiveElement();
        returnFocus = opener instanceof HTMLElement && opener !== doc.body ? opener : trigger;
        render();
        if (modal && typeof dialog.showModal === "function" && dialog.isConnected)
            dialog.showModal();
        else if (!modal && typeof dialog.show === "function")
            dialog.show();
        else
            dialog.setAttribute("open", "");
        if (modal)
            unlock = lockScroll(doc);
        centre();
        reveal();
        trigger.setAttribute("aria-expanded", "true");
        focusCurrent();
        base.emit("open", { value: getValue() });
    };
    const assignValue = (input, emit) => {
        const given = isRangeObject(input) ? [input.start, input.end] : input;
        const value = state.selectionMode === "range" && !Array.isArray(given) ? [given, given] : given;
        if (destroyed || Array.isArray(value) && state.selectionMode !== "range")
            return;
        const start = parseDate(Array.isArray(value) ? value[0] : value);
        const end = Array.isArray(value) ? parseDate(value[1]) : null;
        if (!start || !state.isAllowed(start) || Array.isArray(value) && (!end || !state.isAllowed(end)))
            return;
        committed = end && end < start ? end : start;
        committedEnd = end && end < start ? start : end;
        resetDraft();
        setDisplayDate(committed);
        syncInput();
        render();
        if (emit)
            emitChange();
    };
    const clearValue = (emit) => {
        if (destroyed)
            return;
        committed = null;
        committedEnd = null;
        resetDraft();
        syncInput();
        render();
        if (emit)
            emitChange();
    };
    const validateEntries = () => {
        const fields = Array.from(dialog.querySelectorAll('[data-entry]'));
        if (!fields.length)
            return !!state.selectedDate && state.isAllowed(state.selectedDate) && (state.selectionMode !== "range" || !!state.rangeEndDate && state.isAllowed(state.rangeEndDate));
        const values = fields.map(field => parseInputDate(field.value, state.dateFormat, state.locale));
        let valid = true;
        fields.forEach((field, index) => {
            const date = values[index];
            const message = !date ? `Enter a valid date (${state.dateFormat}).` : !state.isAllowed(date) ? "Date is not selectable." : index === 1 && values[0] && date < values[0] ? "End date must be on or after start date." : "";
            if (message) {
                field.setAttribute("aria-invalid", "true");
                valid = false;
            }
            else
                field.removeAttribute("aria-invalid");
            dialog.querySelector(`#${field.id}-error`).textContent = message;
        });
        const confirm = dialog.querySelector('[data-action="confirm"]');
        if (confirm)
            confirm.disabled = !valid;
        if (valid) {
            state.selectedDate = values[0];
            state.rangeEndDate = values[1] ?? null;
            setDisplayDate(values[0]);
            const headline = dialog.querySelector(`.${cls("headline")}`);
            if (headline)
                headline.textContent = formatDate(state.selectedDate, "MMM D, YYYY", state.locale) + (state.rangeEndDate ? ` – ${formatDate(state.rangeEndDate, "MMM D, YYYY", state.locale)}` : "");
        }
        return valid;
    };
    const onEntry = () => { validateEntries(); };
    const onInputChange = () => {
        if (modal || destroyed || base.disabled.isDisabled())
            return;
        if (!input.value.trim()) {
            clearValue(true);
            return;
        }
        const pieces = state.selectionMode === "range" ? input.value.split(' - ') : [input.value];
        const dates = pieces.map(value => parseInputDate(value, state.dateFormat, state.locale));
        if (dates.length !== (state.selectionMode === 'range' ? 2 : 1) || dates.some(date => !date || !state.isAllowed(date)) || dates[1] && dates[0] && dates[1] < dates[0]) {
            input.setAttribute("aria-invalid", "true");
            error.textContent = `Enter a selectable ${state.selectionMode === "range" ? "date range" : "date"} (${state.dateFormat}).`;
            return;
        }
        assignValue(dates.length === 2 ? [dates[0], dates[1]] : dates[0], true);
    };
    const select = (date, accept = settings.closeOnSelect) => {
        if (!state.isAllowed(date))
            return;
        if (state.selectionMode === "range" && state.selectedDate && !state.rangeEndDate) {
            state.rangeEndDate = date < state.selectedDate ? state.selectedDate : date;
            state.selectedDate = date < state.selectedDate ? date : state.selectedDate;
        }
        else {
            state.selectedDate = date;
            state.rangeEndDate = null;
        }
        setDisplayDate(date);
        const whole = state.selectionMode !== "range" || !!state.rangeEndDate;
        if ((!modal || accept) && whole)
            commitDraft();
        if (accept && whole)
            close();
        else
            render(true);
    };
    const clampDisplayDate = (year, month) => {
        let next = civilDate(year, month, Math.min(state.focusedDate.getDate(), getDaysInMonth(year, month)));
        if (state.minDate && next < state.minDate)
            next = new Date(state.minDate);
        if (state.maxDate && next > state.maxDate)
            next = new Date(state.maxDate);
        setDisplayDate(next);
    };
    const navigate = (amount) => clampDisplayDate(state.currentYear, state.currentMonth + (state.currentView === "day" ? amount : amount * 12));
    const onClick = (event) => {
        if (destroyed || base.disabled.isDisabled())
            return;
        const target = event.target instanceof Element ? event.target.closest('button') : null;
        if (!target || !base.element.contains(target) || target.hasAttribute('disabled'))
            return;
        const action = target.dataset.action;
        if (action === "open") {
            opened ? close() : open();
            return;
        }
        if (!opened)
            return;
        if (target.dataset.date) {
            select(parseDate(target.dataset.date));
            return;
        }
        if (target.dataset.month) {
            clampDisplayDate(state.currentYear, Number(target.dataset.month));
            state.currentView = "day";
            render(false, modal ? "year" : "month");
            return;
        }
        if (target.dataset.year) {
            clampDisplayDate(Number(target.dataset.year), state.currentMonth);
            state.currentView = "day";
            render(false, "year");
            return;
        }
        if (action === "cancel")
            close();
        else if (action === "confirm") {
            if (validateEntries()) {
                commitDraft();
                close();
            }
        }
        else if (action === "toggle-mode") {
            if (state.inputMode && !validateEntries())
                return;
            state.inputMode = !state.inputMode;
            render(true);
        }
        else if (action === "month" || action === "year") {
            const closing = state.currentView !== "day";
            state.currentView = closing ? "day" : action;
            render(!closing, closing ? action : undefined);
        }
        else if (action === "prev-year" || action === "next-year") {
            clampDisplayDate(state.currentYear + (action === "prev-year" ? -1 : 1), state.currentMonth);
            render(false, action);
        }
        else if (action === "prev" || action === "next") {
            const element = state.currentView === "day" ? track() : null;
            if (element?.clientWidth && !view.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
                element.scrollBy({ left: (action === "prev" ? -1 : 1) * (rtl(element) ? -1 : 1) * element.clientWidth, behavior: "smooth" });
            }
            else {
                navigate(action === "prev" ? -1 : 1);
                render(false, action);
            }
        }
    };
    const onKeyUp = (event) => {
        if (event.key === "Escape")
            escapeHeld = false;
    };
    const onKey = (event) => {
        if (event.key === "Enter" && event.target === input && !modal) {
            event.preventDefault();
            onInputChange();
            return;
        }
        if (event.key === "Enter" && opened && state.inputMode && event.target instanceof HTMLElement && event.target.hasAttribute("data-entry")) {
            event.preventDefault();
            if (validateEntries()) {
                commitDraft();
                close();
            }
            return;
        }
        if (!opened) {
            if (event.key === "ArrowDown" && event.target === input) {
                event.preventDefault();
                open();
            }
            return;
        }
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat && !escapeHeld)
                escapeOrClose();
            return;
        }
        if (event.key === "Tab" && modal) {
            const elements = Array.from(dialog.querySelectorAll('button:not(:disabled):not([tabindex="-1"]), input:not(:disabled)'));
            const focused = activeElementOf(dialog);
            const target = event.shiftKey ? focused === elements[0] && elements.at(-1) : focused === elements.at(-1) && elements[0];
            if (target) {
                event.preventDefault();
                target.focus();
            }
            return;
        }
        if (!state.inputMode && state.variant !== "fullscreen" && !event.isComposing && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && event.composedPath?.()[0]?.localName !== "input") {
            const k = event.key.toLowerCase();
            if (k === "y" || (!modal && k === "m")) {
                event.preventDefault();
                const nextView = k === "m" ? "month" : "year";
                const closing = state.currentView === nextView;
                state.currentView = closing ? "day" : nextView;
                render(!closing, closing ? (modal ? "year" : nextView) : undefined);
                return;
            }
        }
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target?.dataset.date) {
            const date = parseDate(target.dataset.date);
            if (event.key === "Enter" && state.selectionMode === "single") {
                event.preventDefault();
                select(date, true);
                return;
            }
            let next;
            const ahead = rtl(dialog) ? -1 : 1;
            if (event.key === "ArrowLeft")
                next = addDays(date, -ahead);
            else if (event.key === "ArrowRight")
                next = addDays(date, ahead);
            else if (event.key === "ArrowUp")
                next = addDays(date, -7);
            else if (event.key === "ArrowDown")
                next = addDays(date, 7);
            else if (event.key === "Home")
                next = addDays(date, -((date.getDay() - state.firstDayOfWeek + 7) % 7));
            else if (event.key === "End")
                next = addDays(date, 6 - ((date.getDay() - state.firstDayOfWeek + 7) % 7));
            else if (event.key === "PageUp" || event.key === "PageDown")
                next = addMonths(date, (event.key === "PageUp" ? -1 : 1) * (event.shiftKey ? 12 : 1));
            else
                return;
            event.preventDefault();
            if (state.minDate && next < state.minDate)
                next = new Date(state.minDate);
            if (state.maxDate && next > state.maxDate)
                next = new Date(state.maxDate);
            const direction = next < date ? -1 : 1;
            for (let n = 0; !state.isAllowed(next) && n <= state.specialDates.length; n++)
                next = addDays(next, direction);
            if (state.isAllowed(next)) {
                setDisplayDate(next);
                render(true);
            }
        }
        else if (target?.hasAttribute('data-month') || target?.hasAttribute('data-year')) {
            const buttons = Array.from(dialog.querySelectorAll('button:not(:disabled)[data-month], button:not(:disabled)[data-year]'));
            let index = buttons.indexOf(target);
            if (index < 0)
                return;
            const ahead = rtl(dialog) ? -1 : 1;
            const step = modal ? 3 : 1;
            const delta = { ArrowLeft: -ahead, ArrowRight: ahead, ArrowUp: -step, ArrowDown: step }[event.key];
            if (event.key === "Home")
                index = 0;
            else if (event.key === "End")
                index = buttons.length - 1;
            else if (delta)
                index = Math.min(buttons.length - 1, Math.max(0, index + delta));
            else
                return;
            event.preventDefault();
            buttons.forEach(button => button.tabIndex = -1);
            const chosen = buttons[index];
            chosen.tabIndex = 0;
            chosen.focus({ preventScroll: true });
            const box = chosen.parentElement;
            if (box?.clientHeight) {
                if (chosen.offsetTop < box.scrollTop)
                    box.scrollTop = chosen.offsetTop;
                else if (chosen.offsetTop + chosen.offsetHeight > box.scrollTop + box.clientHeight)
                    box.scrollTop = chosen.offsetTop + chosen.offsetHeight - box.clientHeight;
            }
        }
    };
    const onFocus = (event) => {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target?.dataset.date) {
            state.focusedDate = parseDate(target.dataset.date);
            dialog.querySelectorAll('[data-date]').forEach(el => el.tabIndex = el === target ? 0 : -1);
        }
    };
    let quiet;
    const settle = () => {
        const element = track();
        if (!opened || !element?.clientWidth)
            return;
        const page = Math.round(Math.abs(element.scrollLeft) / element.clientWidth) - 1;
        if (!page)
            return;
        const focused = activeElementOf(dialog);
        const active = focused instanceof HTMLElement && dialog.contains(focused) ? focused : null;
        navigate(page);
        render(!!active?.dataset.date, active?.dataset.action);
    };
    const onScroll = (event) => {
        if (event.type === "scroll" && event.target instanceof HTMLElement && event.target === list()) {
            extend(event.target);
            return;
        }
        if (!(event.target instanceof HTMLElement) || event.target !== track())
            return;
        if (event.type === "scrollend") {
            settle();
            return;
        }
        if ("onscrollend" in view)
            return;
        clearTimeout(quiet);
        quiet = setTimeout(settle, 150);
    };
    const onOutside = (event) => {
        if (!opened || (guard?.after && !guard.after(event)))
            return;
        if (!modal && event.target instanceof Node && !event.composedPath().includes(base.element))
            close(false);
        if (modal && event.target === dialog) {
            const bounds = dialog.getBoundingClientRect();
            if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)
                close();
        }
    };
    const onDialogClick = (event) => { onClick(event); onOutside(event); event.stopPropagation(); };
    const onInputClick = () => {
        if (modal)
            open();
    };
    const onFocusOut = (event) => {
        if (!destroyed && opened && !modal && event.relatedTarget instanceof Node && !base.element.contains(event.relatedTarget))
            close(false);
    };
    const listeners = [
        [base.element, "click", onClick],
        [base.element, "keydown", onKey],
        [base.element, "focusout", onFocusOut],
        [dialog, "focusin", onFocus],
        [dialog, "click", onDialogClick],
        [dialog, "input", onEntry],
        [dialog, "scroll", onScroll, true],
        [dialog, "scrollend", onScroll, true],
        [input, "change", onInputChange],
        [input, "click", onInputClick],
        [doc, "keyup", onKeyUp, true],
        [doc, "click", onOutside],
    ];
    for (const [el, ev, fn, cap] of listeners)
        el.addEventListener(ev, fn, cap);
    const setDisabled = (disabled) => {
        if (destroyed)
            return;
        if (disabled) {
            close();
            base.disabled.disable();
        }
        else
            base.disabled.enable();
        input.disabled = disabled;
        trigger.disabled = disabled || readOnly;
    };
    const setReadOnly = (value) => {
        if (destroyed)
            return;
        readOnly = value;
        if (value)
            close();
        input.readOnly = value || modal;
        trigger.disabled = value || base.disabled.isDisabled();
        base.element.classList.toggle(base.getClass("datepicker--readonly"), value);
    };
    const checkValidity = () => !(input.required && !committed);
    const reportValidity = () => {
        const valid = checkValidity();
        if (!valid) {
            input.setAttribute("aria-invalid", "true");
            error.textContent = `Select a ${state.selectionMode === "range" ? "date range" : "date"}.`;
        }
        return valid;
    };
    const destroy = () => {
        if (destroyed)
            return;
        destroyed = true;
        close();
        for (const [el, ev, fn, cap] of listeners)
            el.removeEventListener(ev, fn, cap);
        clearTimeout(quiet);
        base.lifecycle.destroy();
    };
    const showView = (v) => () => { state.currentView = v; state.inputMode = false; render(); };
    const nav = (fn) => () => { navigationRequested = !opened; fn(); render(); };
    const setBound = (key) => (value) => {
        const date = parseDate(value);
        if (!date || destroyed)
            return api;
        state[key] = date;
        render();
        if (state.inputMode) {
            if (rendered)
                validateEntries();
            else if (initialInputDates) {
                const parseEntry = (date) => parseInputDate(formatDate(date, state.dateFormat, state.locale), state.dateFormat, state.locale);
                const start = parseEntry(initialInputDates.start);
                const end = state.selectionMode === "range" ? parseEntry(initialInputDates.end) : null;
                if (start && state.isAllowed(start) &&
                    (state.selectionMode !== "range" || end && end >= start && state.isAllowed(end))) {
                    setDisplayDate(start);
                }
            }
        }
        return api;
    };
    const stepMonth = (d) => nav(() => setDisplayDate(civilDate(state.currentYear, state.currentMonth + d, 1)));
    const api = withAPI({
        element: base.element, input, getClass: base.getClass,
        disabled: { enable: () => setDisabled(false), disable: () => setDisabled(true), isDisabled: () => base.disabled.isDisabled() }, lifecycle: { destroy }, destroy,
        open() { open(); return api; }, close() { close(); return api; }, isOpen: () => opened, getValue,
        getFormattedValue: () => formatted(committed, committedEnd),
        setValue(value) { assignValue(value, false); return api; },
        setReadOnly(value) { setReadOnly(value); return api; }, isReadOnly: () => readOnly,
        setRequired(value) {
            input.required = value;
            if (!value)
                syncInput();
            return api;
        }, checkValidity, reportValidity,
        setSupportingText(text) { help.textContent = text || state.dateFormat; return api; },
        setAriaLabel(label) { settings.ariaLabel = label; nameDialog(); return api; },
        clear() { clearValue(false); return api; },
        enable() { setDisabled(false); return api; }, disable() { setDisabled(true); return api; },
        setMinDate: setBound("minDate"),
        setMaxDate: setBound("maxDate"),
        calendar: {
            goToDate(value) {
                const date = parseDate(value);
                if (date)
                    nav(() => setDisplayDate(date))();
            },
            nextMonth: stepMonth(1),
            prevMonth: stepMonth(-1),
            nextYear: nav(() => state.currentYear++), prevYear: nav(() => state.currentYear--),
            showDayView: showView("day"), showMonthView: showView("month"), showYearView: showView("year"),
            getCurrentView: () => state.currentView,
        },
    }, base);
    if (settings.value)
        assignValue(settings.value, false);
    else
        syncInput();
    if (state.inputMode && committed)
        initialInputDates = { start: committed, end: committedEnd };
    setDisabled(!!settings.disabled);
    if (settings.required)
        input.required = true;
    if (settings.readOnly)
        setReadOnly(true);
    return api;
};
export default createDatePicker;
