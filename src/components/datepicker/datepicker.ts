import { pickerText } from "../../core/utils/picker-text";
import { pipe } from "../../core/compose/pipe";
import { createBase, withElement } from "../../core/compose/component";
import { withEvents } from "../../core/compose/features/events";
import { withDisabled } from "../../core/compose/features/disabled";
import { withLifecycle } from "../../core/compose/features/lifecycle";
import { addIdRef, removeIdRef } from "../../core/dom/attributes";
import { isImeComposing } from "../../core/dom/ime";
import { createElement } from "../../core/dom/create";
import { createLiveRegion, type LiveRegion } from "../../core/dom/live";
import { setHTML } from "../../core/dom/html";
import { activeElementOf, createFocusTrap } from "../../core/dom/focus";
import { eventsFrom, onModalEscape, type EventsFrom } from "../../core/dom/layer";
import { DATEPICKER_ICONS } from "./constants";
import { PREFIX } from "../../core/config";
import { createBaseConfig, getContainerConfig } from "./config";
import { resolveDatePickerLabels } from "./labels";
import { withAPI } from "./api";
import { createRipple } from "../../core/compose/features/ripple";
import { updateCalendar } from "./render";
import { addDays, addMonths, civilDate, formatDate, getDaysInMonth, getFirstDayOfWeek, getLocaleDateFormat, isSameDay, parseDate, parseInputDate, resolveLocale, toIsoValue } from "./utils";
import type { DatePickerComponent, DatePickerConfig, DatePickerInput, DatePickerState, DatePickerValue, DatePickerValueOf, DatePickerView } from "./types";

const isRangeObject = (value: DatePickerInput): value is { start: Date | string; end: Date | string } =>
  typeof value === "object" && value !== null && !(value instanceof Date) && !Array.isArray(value);

let nextId = 0;
const scrollLocks = new WeakMap<Document, { count: number; overflow: string }>();
function lockScroll(doc: Document): () => void {
  const lock = scrollLocks.get(doc) ?? { count: 0, overflow: doc.body.style.overflow };
  lock.count++; scrollLocks.set(doc, lock); doc.body.style.overflow = "hidden";
  return () => { if (--lock.count === 0) { doc.body.style.overflow = lock.overflow; scrollLocks.delete(doc); } };
}

const mountOpeners = new WeakMap<DatePickerComponent, () => void>();

/** Opens the calendar for an element whose initial markup includes open. */
export const openDatePickerOnMount = (picker: DatePickerComponent): void => {
  mountOpeners.get(picker)?.();
};

/**
 * M3 calendar/input modes share a draft; modal acceptance is the commit boundary.
 *
 * Accepted deviation (#1069): the modal calendar keeps a 568dp height rather
 * than M3's 524dp container-height token so every calendar day preserves M3's
 * 48×48dp minimum interactive target across six week rows (120dp header + 56dp
 * navigation + 48dp weekdays + 6×48dp weeks + 56dp footer = 568dp).
 */
/**
 * The value's type follows a literal selectionMode: `'range'` makes
 * it a pair, the default a date.
 */
const createDatePicker = <M extends string = "single">(
  config: DatePickerConfig & { selectionMode?: M } = {},
): DatePickerComponent<DatePickerValueOf<M>> => {
  const settings = createBaseConfig(config);
  const base = pipe(createBase, withEvents(), withElement(getContainerConfig(settings)), withDisabled(settings), withLifecycle())(settings);
  const doc = base.element.ownerDocument;
  const view = doc.defaultView ?? window;
  const id = `${PREFIX}-datepicker-${++nextId}`;
  const cls = (name: string) => base.getClass(`datepicker__${name}`);
  const today = parseDate(new Date())!;
  const locale = resolveLocale(settings.locale);
  const state: DatePickerState = {
    id, prefix: PREFIX, label: settings.label || "Select date", words: settings, labels: resolveDatePickerLabels(settings), selectedDate: null, rangeEndDate: null,
    // The full-screen list has no month or year views.
    currentView: settings.variant !== "fullscreen" && ["month", "year"].includes(settings.initialView ?? "") ? settings.initialView as DatePickerView : "day",
    currentMonth: today.getMonth(), currentYear: today.getFullYear(), focusedDate: today,
    minDate: parseDate(settings.minDate ?? null), maxDate: parseDate(settings.maxDate ?? null),
    locale, firstDayOfWeek: getFirstDayOfWeek(locale),
    dateFormat: settings.dateFormat || getLocaleDateFormat(locale), variant: settings.variant === "modal" || settings.variant === "modal-input" || settings.variant === "fullscreen" ? settings.variant : "docked",
    selectionMode: settings.selectionMode === "range" ? "range" : "single", inputMode: settings.variant === "modal-input",
    specialDates: (settings.specialDates ?? []).map(item => ({ ...item })),
    hasFocusedEdit: () => !modal && activeElementOf(input) === input && pendingEdit(),
    isAllowed: date => (!state.minDate || date >= state.minDate) && (!state.maxDate || date <= state.maxDate) && !state.specialDates.some(item => { const special = parseDate(item.date); return item.disabled && special && isSameDay(date, special); }),
  };
  const modal = state.variant !== "docked";
  let opened = false, destroyed = false, navigationRequested = false, readOnly = false, escapeHeld = false, rendered = false;
  // While it is open: a modal picker's place among the open modals (Escape is
  // a key press handled there, for the topmost one), and for a docked one the
  // marker that tells the click that opened it from every later one
  let guard: Partial<EventsFrom> | undefined;
  let restoreOpeningFocus = false;
  const release = () => { guard?.stop?.(); guard = undefined; };
  let committed: Date | null = null, committedEnd: Date | null = null;
  let unlock: (() => void) | undefined;
  const make = (tag: string, name: string, text?: string, attributes?: Record<string, string | boolean>) =>
    createElement({ tag, className: cls(name), text, attributes });
  const label = make("label", "label", state.label, { for: `${id}-input` });
  const field = make("div", "anchor");
  const input = make("input", "input", undefined, {
    id: `${id}-input`, type: "text", placeholder: settings.placeholder || state.dateFormat, autocomplete: "off",
    "aria-describedby": `${id}-help`, ...(settings.name ? { name: settings.name } : {}),
  }) as HTMLInputElement;
  input.readOnly = modal;
  const trigger = make("button", "trigger", undefined, {
    type: "button", "data-action": "open", "aria-label": settings.chooseDateLabel || "Choose date", "aria-haspopup": "dialog", "aria-controls": `${id}-dialog`, "aria-expanded": "false",
  }) as HTMLButtonElement;
  setHTML(trigger, DATEPICKER_ICONS.calendar);
  // The supporting text, the date format unless given.
  const help = make("div", "help", settings.supportingText || state.dateFormat, { id: `${id}-help` });
  const error = make("div", "error", undefined, { id: `${id}-error`, "aria-live": "polite" });
  const dialog = doc.createElement("dialog"); dialog.id = `${id}-dialog`; dialog.className = cls("calendar");
  let ripple: ReturnType<typeof createRipple> | undefined;
  let rippleControls: HTMLButtonElement[] = [];
  const clearRipples = () => {
    if (!ripple) return;
    for (const control of rippleControls) ripple.unmount(control);
    rippleControls = [];
  };
  dialog.classList.add(base.getClass(`datepicker--${modal ? "modal" : "docked"}`));
  if (state.variant === "fullscreen") dialog.classList.add(base.getClass("datepicker--fullscreen"));
  if (state.inputMode) dialog.classList.add(base.getClass("datepicker--input"));
  dialog.setAttribute("aria-modal", String(modal));
  const focusTrap = createFocusTrap(dialog, { initialFocus: false, fallbackReturn: () => trigger, wrap: modal });
  if (settings.animate) dialog.classList.add(base.getClass("datepicker--animate"));
  if (state.selectionMode === "range") dialog.classList.add(base.getClass("datepicker--range"));
  const nameDialog = () => {
    const name = settings.ariaLabel?.trim();
    if (name || !modal || !rendered) {
      dialog.removeAttribute("aria-labelledby");
      dialog.setAttribute("aria-label", name || state.label);
    } else {
      dialog.removeAttribute("aria-label");
      dialog.setAttribute("aria-labelledby", `${id}-title`);
    }
  };
  nameDialog();
  let announcement: LiveRegion | undefined;
  let initialInputDates: { start: Date; end: Date | null } | undefined;
  field.append(input, trigger); base.element.append(label, field, help, error, dialog);
  const formatted = (date: Date | null, end: Date | null) => formatDate(date, state.dateFormat, state.locale) + (date && end ? ` - ${formatDate(end, state.dateFormat, state.locale)}` : "");
  const getValue = (): DatePickerValue => committed ? committedEnd ? [new Date(committed), new Date(committedEnd)] : new Date(committed) : null;
  const setFieldError = (target: HTMLInputElement, targetError: HTMLElement, message: string) => {
    targetError.textContent = message;
    if (message) {
      target.setAttribute("aria-invalid", "true");
      targetError.setAttribute("role", "alert");
      addIdRef(target, "aria-describedby", targetError.id);
    } else {
      target.removeAttribute("aria-invalid");
      targetError.removeAttribute("role");
      removeIdRef(target, "aria-describedby", targetError.id);
    }
  };
  let syncedText = "";
  const syncInput = () => {
    syncedText = formatted(committed, committedEnd);
    input.value = syncedText; setFieldError(input, error, "");
    trigger.setAttribute("aria-label", committed ? pickerText(settings.changeDateLabel || "Change date, {date}", "date", input.value) : settings.chooseDateLabel || "Choose date");
  };
  const resetDraft = () => { state.selectedDate = committed && new Date(committed); state.rangeEndDate = committedEnd && new Date(committedEnd); };
  const setDisplayDate = (date: Date) => { state.focusedDate = new Date(date); state.currentMonth = date.getMonth(); state.currentYear = date.getFullYear(); };
  const focusCurrent = () => {
    const selector = state.inputMode ? '[data-entry="start"]' : '[data-date][tabindex="0"], [data-month][tabindex="0"], [data-year][tabindex="0"]';
    (dialog.querySelector<HTMLElement>(selector) ?? dialog.querySelector<HTMLElement>('button:not(:disabled)'))?.focus({ preventScroll: true });
  };
  const track = () => dialog.querySelector<HTMLElement>(`.${cls("track")}`);
  const rtl = (element: HTMLElement) => view.getComputedStyle(element).direction === "rtl";
  // The current month is the middle page; re-centred without motion after each render.
  // The year or month list opens with the selected item in its middle.
  const centre = () => {
    dialog.style.maxWidth = "";
    const b = dialog.getBoundingClientRect(), z = dialog.offsetWidth ? b.width / dialog.offsetWidth : 1;
    const avail = modal ? view.innerWidth - 24 : rtl(dialog) ? b.right - 8 : view.innerWidth - b.left - 8;
    if (state.variant !== "fullscreen" && b.width > avail && avail > 0) dialog.style.maxWidth = `${avail / z}px`;
    const element = track();
    if (element?.clientWidth) element.scrollLeft = (rtl(element) ? -1 : 1) * element.clientWidth;
    const pickerList = dialog.querySelector<HTMLElement>(`.${cls("years")}, .${cls("months")}`);
    const chosen = pickerList?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (pickerList && chosen) pickerList.scrollTop = chosen.offsetTop - (pickerList.clientHeight - chosen.offsetHeight) / 2;
  };
  // Full screen: the rendered months are a window around the focused month, clamped
  // to minDate and maxDate, and extended by a year as the list nears either end. The
  // list keeps its scroll position across renders; months added above shift it by
  // their height.
  const monthIndex = (date: Date) => date.getFullYear() * 12 + date.getMonth();
  const fromIndex = (index: number) => civilDate(Math.floor(index / 12), index % 12, 1);
  const list = () => dialog.querySelector<HTMLElement>(`.${cls("list")}`);
  const limits = () => [state.minDate ? monthIndex(state.minDate) : -Infinity, state.maxDate ? monthIndex(state.maxDate) : Infinity];
  let shiftBy: number | null = null;
  const ensureWindow = () => {
    if (state.variant !== "fullscreen") return;
    const focus = state.currentYear * 12 + state.currentMonth;
    const start = state.listStart ? monthIndex(state.listStart) : NaN;
    if (start <= focus && focus < start + (state.listLength ?? 0)) return;
    const [min, max] = limits();
    const first = Math.max(min, focus - 12), last = Math.min(max, focus + 12);
    state.listStart = fromIndex(first); state.listLength = last - first + 1;
  };
  const extend = (element: HTMLElement) => {
    const [min, max] = limits();
    const start = monthIndex(state.listStart!), end = start + state.listLength! - 1;
    const margin = element.clientHeight;
    if (element.scrollTop < margin && start > min) {
      const first = Math.max(min, start - 12);
      state.listStart = fromIndex(first); state.listLength = end - first + 1; shiftBy = element.scrollHeight;
    } else if (element.scrollHeight - element.scrollTop - element.clientHeight < margin && end < max) {
      state.listLength = Math.min(max, end + 12) - start + 1;
    } else return;
    // Focus is read from the picker's own root: inside a shadow root the
    // document only sees the host.
    const focused = activeElementOf(dialog);
    const active = focused instanceof HTMLElement ? focused.dataset.date : undefined;
    render();
    if (active) dialog.querySelector<HTMLElement>(`[data-date="${active}"]`)?.focus({ preventScroll: true });
  };
  // Opening shows the focused month at the top of the list.
  const reveal = () => {
    const element = list();
    const section = element?.querySelector<HTMLElement>(`[data-month-key="${state.currentYear}-${state.currentMonth}"]`);
    if (element && section) element.scrollTop = section.offsetTop;
  };
  const render = (focus = false, action?: string) => {
    if (!opened || destroyed) return;
    ensureWindow();
    const previous = list();
    const kept = previous && { top: previous.scrollTop, height: previous.scrollHeight };
    clearRipples();
    ripple ??= createRipple();
    announcement ??= createLiveRegion(undefined, { className: cls("sr-only") });
    dialog.classList.toggle(base.getClass("datepicker--input"), state.inputMode);
    updateCalendar(state, dialog, announcement);
    if (!rendered) {
      rendered = true;
      initialInputDates = undefined;
      nameDialog();
    }
    rippleControls = Array.from(dialog.querySelectorAll<HTMLButtonElement>(
      "button[data-action]:not(:disabled), button[data-month]:not(:disabled), button[data-year]:not(:disabled)",
    ));
    for (const control of rippleControls) ripple.mount(control);
    const current = list();
    if (current && kept) current.scrollTop = kept.top + (shiftBy === null ? 0 : current.scrollHeight - kept.height);
    shiftBy = null;
    centre();
    // Navigation repaints the calendar without blurring an unfinished edit.
    if ((action || focus) && state.hasFocusedEdit()) return;
    if (action) (dialog.querySelector<HTMLElement>(`[data-action="${action}"]:not(:disabled)`) ?? dialog.querySelector<HTMLElement>(`[data-action="${modal || action.endsWith("year") ? "year" : "month"}"]`))?.focus({ preventScroll: true });
    else if (focus) focusCurrent();
  };
  // One shape, whatever committed it: a range's value is the pair, and
  // rangeEndDate its end, kept for compatibility. The docked calendar sent the
  // start as the value and the end apart; the dialog's Save, the pair.
  // `iso`: the value as the <m-datepicker> element's `value` carries it.
  const emitChange = () => {
    const rangeEndDate = committedEnd && new Date(committedEnd);
    base.emit("change", { value: getValue(), rangeEndDate, formattedValue: formatted(committed, committedEnd), iso: toIsoValue(getValue(), rangeEndDate) });
  };
  const commitDraft = () => {
    committed = state.selectedDate && new Date(state.selectedDate); committedEnd = state.rangeEndDate && new Date(state.rangeEndDate); syncInput();
    emitChange();
  };
  const close = (restoreFocus = true) => {
    if (!opened) return;
    // Without an opener, return to the trigger only if closing hides the focused control.
    const returnFocus = restoreFocus && (restoreOpeningFocus || dialog.contains(activeElementOf(dialog)));
    opened = false; escapeHeld = false; release(); clearRipples();
    dialog.removeAttribute("data-pointer");
    if (typeof dialog.close === "function") dialog.close(); else dialog.removeAttribute("open");
    unlock?.(); unlock = undefined; resetDraft();
    trigger.setAttribute("aria-expanded", "false");
    focusTrap.deactivate(returnFocus);
    if (!destroyed) base.emit("close", { value: getValue() });
  };
  const escapeOrClose = () => {
    if (escapeHeld) return;
    if (!state.inputMode && state.variant !== "fullscreen" && state.currentView !== "day") {
      escapeHeld = true;
      const action = modal || state.currentView === "year" ? "year" : "month";
      state.currentView = "day";
      render(false, action);
    } else close();
  };
  // Enter always restores the draft and display month. A later native
  // change for that same text must not replace the day receiving focus.
  const pendingEdit = () => input.value !== syncedText || input.hasAttribute("aria-invalid");
  const canOpen = () => !destroyed && !opened && !base.disabled.isDisabled() && !readOnly;
  const open = (pointer = false, fromMarkup = false) => {
    if (!canOpen()) return;
    if (state.hasFocusedEdit()) {
      onInputChange();
      // A change listener may move focus, disable or destroy the picker.
      if (activeElementOf(input) !== input || !canOpen()) return;
    }
    opened = true; escapeHeld = false; release();
    dialog.toggleAttribute("data-pointer", pointer);
    guard = modal ? onModalEscape(dialog, escapeOrClose) : eventsFrom(dialog);
    resetDraft();
    state.inputMode = state.variant === "modal-input";
    state.listStart = undefined;
    let initial = committed ?? today;
    if (state.minDate && initial < state.minDate) initial = state.minDate;
    if (state.maxDate && initial > state.maxDate) initial = state.maxDate;
    if (!navigationRequested) setDisplayDate(initial);
    navigationRequested = false;
    // A docked calendar already open in markup has no opener to return to.
    restoreOpeningFocus = modal || !fromMarkup;
    if (restoreOpeningFocus) focusTrap.capture();
    render();
    // The native top layer supplies the scrim and makes the background inert.
    // The open attribute exposes the docked calendar without native show() focus.
    // It also supports DOM-only environments without dialog methods.
    if (modal && typeof dialog.showModal === "function" && dialog.isConnected) dialog.showModal();
    else if (!modal && !fromMarkup && typeof dialog.show === "function" && dialog.isConnected) dialog.show();
    else dialog.setAttribute("open", "");
    if (modal) unlock = lockScroll(doc);
    if (restoreOpeningFocus) focusTrap.activate();
    centre(); reveal();
    trigger.setAttribute("aria-expanded", "true");
    if (restoreOpeningFocus) focusCurrent();
    base.emit("open", { value: getValue() });
  };
  // Both entry and clearing restore the draft, even when the value is
  // unchanged. Only a user edit that changes the value emits an event.
  const applyDates = (start: Date | null, end: Date | null, emit: boolean) => {
    const changed = committed?.getTime() !== start?.getTime() || committedEnd?.getTime() !== end?.getTime();
    committed = start;
    committedEnd = end;
    resetDraft();
    if (start) setDisplayDate(start);
    syncInput();
    render();
    if (emit && changed) emitChange();
  };
  const assignValue = (input: DatePickerInput, emit: boolean) => {
    // A range as { start, end } too, besides the pair.
    const given = isRangeObject(input) ? [input.start, input.end] as [Date | string, Date | string] : input;
    // In range mode a lone date is a one-day range, so a range's value is
    // always a pair: it was the start alone.
    const value = state.selectionMode === "range" && !Array.isArray(given) ? [given, given] as [Date | string, Date | string] : given;
    if (destroyed || Array.isArray(value) && state.selectionMode !== "range") return;
    const start = parseDate(Array.isArray(value) ? value[0] : value);
    const end = Array.isArray(value) ? parseDate(value[1]) : null;
    if (!start || !state.isAllowed(start) || Array.isArray(value) && (!end || !state.isAllowed(end))) return;
    if (end && end < start) applyDates(end, start, emit);
    else applyDates(start, end, emit);
  };
  const validateEntries = (): boolean => {
    const fields = Array.from(dialog.querySelectorAll<HTMLInputElement>('[data-entry]'));
    if (!fields.length) return !!state.selectedDate && state.isAllowed(state.selectedDate) && (state.selectionMode !== "range" || !!state.rangeEndDate && state.isAllowed(state.rangeEndDate));
    const values = fields.map(field => parseInputDate(field.value, state.dateFormat, state.locale));
    let valid = true;
    fields.forEach((field, index) => {
      const date = values[index];
      const message = !date ? pickerText(state.labels.invalidDate, "format", state.dateFormat) : !state.isAllowed(date) ? state.labels.unselectableDate : index === 1 && values[0] && date < values[0] ? state.labels.rangeOrder : "";
      if (message) valid = false;
      setFieldError(field, dialog.querySelector<HTMLElement>(`#${field.id}-error`)!, message);
    });
    const confirm = dialog.querySelector<HTMLButtonElement>('[data-action="confirm"]'); if (confirm) confirm.disabled = !valid;
    if (valid) {
      state.selectedDate = values[0]; state.rangeEndDate = values[1] ?? null; setDisplayDate(values[0]!);
      const headline = dialog.querySelector<HTMLElement>(`.${cls("headline")}`);
      if (headline) headline.textContent = formatDate(state.selectedDate, "MMM D, YYYY", state.locale) + (state.rangeEndDate ? ` – ${formatDate(state.rangeEndDate, "MMM D, YYYY", state.locale)}` : "");
    }
    return valid;
  };
  const onEntry = () => { validateEntries(); };
  const onInputChange = (event?: Event) => {
    if (modal || destroyed || base.disabled.isDisabled() || (event && !pendingEdit())) return;
    if (!input.value.trim()) { applyDates(null, null, true); return; }
    const pieces = state.selectionMode === "range" ? input.value.split(' - ') : [input.value];
    const dates = pieces.map(value => parseInputDate(value, state.dateFormat, state.locale));
    if (dates.length !== (state.selectionMode === 'range' ? 2 : 1) || dates.some(date => !date || !state.isAllowed(date)) || dates[1] && dates[0] && dates[1] < dates[0]) {
      setFieldError(input, error, pickerText((state.selectionMode === "range" ? state.labels.selectableRange : state.labels.selectableDate), "format", state.dateFormat)); return;
    }
    assignValue(dates.length === 2 ? [dates[0]!, dates[1]!] : dates[0]!, true);
  };
  const select = (date: Date, accept = settings.closeOnSelect) => {
    if (!state.isAllowed(date)) return;
    if (state.selectionMode === "range" && state.selectedDate && !state.rangeEndDate) {
      state.rangeEndDate = date < state.selectedDate ? state.selectedDate : date;
      state.selectedDate = date < state.selectedDate ? date : state.selectedDate;
    } else { state.selectedDate = date; state.rangeEndDate = null; }
    setDisplayDate(date);
    // A docked range commits once it is whole: its start alone is not a value.
    const whole = state.selectionMode !== "range" || !!state.rangeEndDate;
    if ((!modal || accept) && whole) commitDraft();
    if (accept && whole) close(); else render(true);
  };
  const clampDisplayDate = (year: number, month: number) => {
    let next = civilDate(year, month, Math.min(state.focusedDate.getDate(), getDaysInMonth(year, month)));
    if (state.minDate && next < state.minDate) next = new Date(state.minDate);
    if (state.maxDate && next > state.maxDate) next = new Date(state.maxDate);
    setDisplayDate(next);
  };
  const navigate = (amount: number) => clampDisplayDate(state.currentYear, state.currentMonth + (state.currentView === "day" ? amount : amount * 12));
  const onClick = (event: MouseEvent) => {
    if (destroyed || base.disabled.isDisabled()) return;
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>('button') : null;
    if (!target || !base.element.contains(target) || target.hasAttribute('disabled')) return;
    const action = target.dataset.action;
    if (action === "open") { opened ? close() : open(event.detail > 0); return; }
    if (!opened) return;
    if (target.dataset.date) { select(parseDate(target.dataset.date)!); return; }
    if (target.dataset.month) { clampDisplayDate(state.currentYear, Number(target.dataset.month)); state.currentView = "day"; render(false, modal ? "year" : "month"); return; }
    if (target.dataset.year) { clampDisplayDate(Number(target.dataset.year), state.currentMonth); state.currentView = "day"; render(false, "year"); return; }
    if (action === "cancel") close();
    else if (action === "confirm") { if (validateEntries()) { commitDraft(); close(); } }
    else if (action === "toggle-mode") { if (state.inputMode && !validateEntries()) return; state.inputMode = !state.inputMode; render(true); }
    else if (action === "month" || action === "year") {
      const closing = state.currentView !== "day";
      state.currentView = closing ? "day" : action;
      render(!closing, closing ? action : undefined);
    } else if (action === "prev-year" || action === "next-year") {
      clampDisplayDate(state.currentYear + (action === "prev-year" ? -1 : 1), state.currentMonth);
      render(false, action);
    } else if (action === "prev" || action === "next") {
      // In the day view the arrows slide the track as a swipe would; the month
      // changes when it settles. Reduced motion, or no layout, changes it at once.
      const element = state.currentView === "day" ? track() : null;
      if (element?.clientWidth && !view.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        element.scrollBy({ left: (action === "prev" ? -1 : 1) * (rtl(element) ? -1 : 1) * element.clientWidth, behavior: "smooth" });
      } else { navigate(action === "prev" ? -1 : 1); render(false, action); }
    }
  };
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key === "Escape") escapeHeld = false;
  };
  const onKey = (event: KeyboardEvent) => {
    if (isImeComposing(event)) return;
    if (event.key === "Enter" && event.target === input && !modal) { event.preventDefault(); onInputChange(); return; }
    if (event.key === "Enter" && opened && state.inputMode && event.target instanceof HTMLElement && event.target.hasAttribute("data-entry")) {
      event.preventDefault(); if (validateEntries()) { commitDraft(); close(); } return;
    }
    if (!opened) { if (event.key === "ArrowDown" && event.target === input) { event.preventDefault(); open(); } return; }
    dialog.removeAttribute("data-pointer");
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (!event.repeat && !escapeHeld) escapeOrClose(); return; }
    if (event.key === "Tab" && modal) return;
    if (!state.inputMode && state.variant !== "fullscreen" && !isImeComposing(event) && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && (event.composedPath?.()[0] as Element | undefined)?.localName !== "input") {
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
      const date = parseDate(target.dataset.date)!;
      // Enter accepts a single date (M3 keyboard navigation). Prevent the
      // button's native click from selecting or committing the date again.
      if (event.key === "Enter" && state.selectionMode === "single") {
        event.preventDefault(); select(date, true); return;
      }
      let next: Date;
      // Left and right follow the reading direction.
      const ahead = rtl(dialog) ? -1 : 1;
      if (event.key === "ArrowLeft") next = addDays(date, -ahead);
      else if (event.key === "ArrowRight") next = addDays(date, ahead);
      else if (event.key === "ArrowUp") next = addDays(date, -7);
      else if (event.key === "ArrowDown") next = addDays(date, 7);
      else if (event.key === "Home") next = addDays(date, -((date.getDay() - state.firstDayOfWeek + 7) % 7));
      else if (event.key === "End") next = addDays(date, 6 - ((date.getDay() - state.firstDayOfWeek + 7) % 7));
      else if (event.key === "PageUp" || event.key === "PageDown") next = addMonths(date, (event.key === "PageUp" ? -1 : 1) * (event.shiftKey ? 12 : 1));
      else return;
      event.preventDefault();
      if (state.minDate && next < state.minDate) next = new Date(state.minDate);
      if (state.maxDate && next > state.maxDate) next = new Date(state.maxDate);
      const direction = next < date ? -1 : 1;
      // Only explicitly disabled special dates require skipping; bounds are clamped.
      for (let n = 0; !state.isAllowed(next) && n <= state.specialDates.length; n++) next = addDays(next, direction);
      if (state.isAllowed(next)) { setDisplayDate(next); render(true); }
    } else if (target?.hasAttribute('data-month') || target?.hasAttribute('data-year')) {
      const buttons = Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled)[data-month], button:not(:disabled)[data-year]'));
      let index = buttons.indexOf(target!);
      if (index < 0) return;
      const ahead = rtl(dialog) ? -1 : 1;
      const step = modal ? 3 : 1;
      const delta = ({ ArrowLeft: -ahead, ArrowRight: ahead, ArrowUp: -step, ArrowDown: step } as Record<string, number>)[event.key];
      if (event.key === "Home") index = 0; else if (event.key === "End") index = buttons.length - 1; else if (delta) index = Math.min(buttons.length - 1, Math.max(0, index + delta)); else return;
      event.preventDefault(); buttons.forEach(button => button.tabIndex = -1);
      const chosen = buttons[index]!; chosen.tabIndex = 0; chosen.focus({ preventScroll: true });
      const box = chosen.parentElement;
      if (box?.clientHeight) {
        if (chosen.offsetTop < box.scrollTop) box.scrollTop = chosen.offsetTop;
        else if (chosen.offsetTop + chosen.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = chosen.offsetTop + chosen.offsetHeight - box.clientHeight;
      }
    }
  };
  const onFocus = (event: FocusEvent) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.dataset.date) { state.focusedDate = parseDate(target.dataset.date)!; dialog.querySelectorAll<HTMLElement>('[data-date]').forEach(el => el.tabIndex = el === target ? 0 : -1); }
  };
  // A settled swipe, or an arrow's slide: the page it rests on becomes the month.
  // scrollend where there is one; otherwise the scroll going quiet.
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    const element = track();
    if (!opened || !element?.clientWidth) return;
    const page = Math.round(Math.abs(element.scrollLeft) / element.clientWidth) - 1;
    if (!page) return;
    const focused = activeElementOf(dialog);
    const active = focused instanceof HTMLElement && dialog.contains(focused) ? focused : null;
    navigate(page);
    render(!!active?.dataset.date, active?.dataset.action);
  };
  const onScroll = (event: Event) => {
    if (event.type === "scroll" && event.target instanceof HTMLElement && event.target === list()) { extend(event.target); return; }
    if (!(event.target instanceof HTMLElement) || event.target !== track()) return;
    if (event.type === "scrollend") { settle(); return; }
    if ("onscrollend" in view) return;
    clearTimeout(quiet); quiet = setTimeout(settle, 150);
  };
  const onOutside = (event: MouseEvent) => {
    // The click that called open() reaches the document after it: the event
    // that opened the picker never dismisses it, and only that one
    if (!opened || (guard?.after && !guard.after(event))) return;
    if (!modal && event.target instanceof Node && !event.composedPath().includes(base.element)) close(false);
    if (modal && event.target === dialog) { const bounds = dialog.getBoundingClientRect(); if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close(); }
  };
  // Do not blur and redraw under the pointer. Only a completed day click
  // supersedes the pending edit, even if it just starts a range.
  const onDialogMouse = (event: MouseEvent) => {
    const down = event.type === "mousedown";
    if (event.button === 0 && state.hasFocusedEdit() && event.target instanceof Element) {
      const button = event.target.closest("button:enabled");
      if (down && button) event.preventDefault();
      else if (button?.hasAttribute("data-date")) syncInput();
    }
    if (down) return;
    onClick(event); onOutside(event); event.stopPropagation();
  };
  const onInputClick = (event: MouseEvent) => { if (modal) open(event.detail > 0); };
  const onFocusOut = (event: FocusEvent) => {
    // Native focus changes can run microtasks before activeElement has settled.
    // Use the destination so moving between days cannot close the popup mid-click.
    if (!destroyed && opened && !modal && event.relatedTarget instanceof Node && !base.element.contains(event.relatedTarget)) close(false);
  };
  const listeners: [EventTarget, string, EventListener, boolean?][] = [
    [base.element, "click", onClick as EventListener],
    [base.element, "keydown", onKey as EventListener],
    [base.element, "focusout", onFocusOut as EventListener],
    [dialog, "focusin", onFocus as EventListener],
    [dialog, "mousedown", onDialogMouse as EventListener],
    [dialog, "click", onDialogMouse as EventListener],
    [dialog, "input", onEntry],
    [dialog, "scroll", onScroll, true],
    [dialog, "scrollend", onScroll, true],
    [input, "change", onInputChange],
    [input, "click", onInputClick as EventListener],
    [doc, "keyup", onKeyUp as EventListener, true],
    [doc, "click", onOutside as EventListener],
  ];
  for (const [el, ev, fn, cap] of listeners) el.addEventListener(ev, fn, cap);
  const setDisabled = (disabled: boolean) => {
    if (destroyed) return;
    if (disabled) { close(); base.disabled.disable(); } else base.disabled.enable();
    input.disabled = disabled; trigger.disabled = disabled || readOnly;
  };
  // Read-only: the value shows and cannot change; the field takes
  // no typing and the calendar does not open.
  const setReadOnly = (value: boolean) => {
    if (destroyed) return;
    readOnly = value;
    if (value) close();
    input.readOnly = value || modal;
    trigger.disabled = value || base.disabled.isDisabled();
    base.element.classList.toggle(base.getClass("datepicker--readonly"), value);
  };
  // Required: on the input for forms, where the docked field is
  // typed in; a dialog variant's input is read-only, which forms do not
  // validate. checkValidity() says whether a required date is missing, and
  // reportValidity() shows it on the field as well, as native inputs do.
  const checkValidity = (): boolean => !(input.required && !committed);
  const reportValidity = (): boolean => {
    const valid = checkValidity();
    if (!valid) setFieldError(input, error, state.selectionMode === "range" ? state.labels.requiredRange : state.labels.requiredDate);
    return valid;
  };
  const destroy = () => {
    if (destroyed) return;
    destroyed = true; close();
    for (const [el, ev, fn, cap] of listeners) el.removeEventListener(ev, fn, cap);
    clearTimeout(quiet);
    base.lifecycle.destroy();
  };
  const showView = (v: DatePickerView) => () => { state.currentView = v; state.inputMode = false; render(); };
  const nav = (fn: () => void) => () => { navigationRequested = !opened; fn(); render(); };
  const setBound = (key: "minDate" | "maxDate") => (value: Date | string) => {
    const date = parseDate(value);
    if (!date || destroyed) return api;
    state[key] = date;
    render();
    if (state.inputMode) {
      if (rendered) validateEntries();
      else if (initialInputDates) {
        // Before first open, the eager input validated its initial field values.
        // Preserve the display date that produced without creating the fields.
        const parseEntry = (date: Date | null) => parseInputDate(
          formatDate(date, state.dateFormat, state.locale), state.dateFormat, state.locale,
        );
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
  const stepMonth = (d: number) => nav(() => setDisplayDate(civilDate(state.currentYear, state.currentMonth + d, 1)));
  const api = withAPI({
    element: base.element, input, getClass: base.getClass,
    disabled: { enable: () => setDisabled(false), disable: () => setDisabled(true), isDisabled: () => base.disabled.isDisabled() }, lifecycle: { destroy }, destroy,
    open() { open(); return api; }, close() { close(); return api; }, isOpen: () => opened, getValue,
    getFormattedValue: () => formatted(committed, committedEnd),
    setValue(value) { assignValue(value, false); return api; },
    setReadOnly(value) { setReadOnly(value); return api; }, isReadOnly: () => readOnly,
    setRequired(value) { input.required = value; if (!value) syncInput(); return api; }, checkValidity, reportValidity,
    setSupportingText(text) { help.textContent = text || state.dateFormat; return api; },
    setAriaLabel(label) { settings.ariaLabel = label; nameDialog(); return api; },
    clear() { if (!destroyed) applyDates(null, null, false); return api; },
    enable() { setDisabled(false); return api; }, disable() { setDisabled(true); return api; },
    setMinDate: setBound("minDate"),
    setMaxDate: setBound("maxDate"),
    calendar: {
      goToDate(value) { const date = parseDate(value); if (date) nav(() => setDisplayDate(date))(); },
      nextMonth: stepMonth(1),
      prevMonth: stepMonth(-1),
      nextYear: nav(() => state.currentYear++), prevYear: nav(() => state.currentYear--),
      showDayView: showView("day"), showMonthView: showView("month"), showYearView: showView("year"),
      getCurrentView: () => state.currentView,
    },
  }, base);
  if (settings.value) assignValue(settings.value, false); else syncInput();
  if (state.inputMode && committed) initialInputDates = { start: committed, end: committedEnd };
  setDisabled(!!settings.disabled);
  if (settings.required) input.required = true;
  if (settings.readOnly) setReadOnly(true);
  mountOpeners.set(api, () => open(false, true));
  // The runtime value follows the same mode the type names.
  return api as unknown as DatePickerComponent<DatePickerValueOf<M>>;
};
export default createDatePicker;
