import { pickerText } from "../../core/utils/picker-text";
import { DATEPICKER_ICONS } from "./constants";
import { setHTML } from "../../core/dom/html";
import { createElement } from "../../core/dom/create";
import { stylePickerButton } from "../../core/dom/picker-buttons";
import type { LiveRegion } from "../../core/dom/live";
import type { DatePickerState } from "./types";
import { civilDate, dtf, formatDate, generateCalendarDates, getMonthNames, getWeekdayNames, isSameDay, parseDate } from "./utils";

/** Replace the calendar without disconnecting the live region during navigation. */
export function updateCalendar(state: DatePickerState, dialog: HTMLElement, live: LiveRegion): void {
  const content = renderCalendar(state);
  const previous = live.element.previousElementSibling;
  if (previous) previous.replaceWith(content);
  else dialog.replaceChildren(content, live.element);

  // With focus in the edited input, the open menu cannot announce itself.
  const date = dtf(state.locale, { month: "long", year: "numeric" }).format(civilDate(state.currentYear, state.currentMonth, 1));
  const view = state.currentView;
  live.announce(view !== "day" && state.hasFocusedEdit() ? pickerText(view === "month" ? state.words.monthMenuAnnouncementText || "Choose month, {date}" : state.words.yearMenuAnnouncementText || "Choose year, {date}", "date", date) : date);
}

/** Rendering is passive: one delegated listener owns each picker, including rerenders. */
export function renderCalendar(state: DatePickerState): HTMLElement {
  const cls = (name: string) => `${state.prefix}-datepicker__${name}`;
  const monthsLong = getMonthNames(state.locale, "long");
  const weekdayNames = getWeekdayNames(state.locale);
  const make = (tag: string, name: string, text?: string, attributes?: Record<string, string | boolean>) =>
    createElement({ tag, className: cls(name), text, attributes });
  const button = (name: string, text: string, action: string, label = text, disabled = false) => {
    const element = make("button", name, undefined, { type: "button", "data-action": action, "aria-label": label, disabled });
    const icon = name === "close" ? DATEPICKER_ICONS.close : action === "toggle-mode" ? (state.inputMode ? DATEPICKER_ICONS.calendar : DATEPICKER_ICONS.edit) : action === "prev" || action === "prev-year" ? DATEPICKER_ICONS.previous : action === "next" || action === "next-year" ? DATEPICKER_ICONS.next : null;
    stylePickerButton(element as HTMLButtonElement, state.prefix, icon ? { icon } : { text });
    return element;
  };
  const menuButton = (name: string, text: string, action: "month" | "year", expanded: boolean, disabled = false, keepDisabledIcon = false) => {
    const element = make("button", name, undefined, {
      type: "button",
      "data-action": action,
      "aria-expanded": String(expanded),
      "aria-label": pickerText(action === "month" ? state.words.monthMenuButtonLabel || "{value}, Select month" : state.words.yearMenuButtonLabel || "{value}, Select year", "value", text),
      disabled,
    });
    stylePickerButton(element as HTMLButtonElement, state.prefix, {
      text,
      // The disabled month menu button keeps its 18px dropdown icon
      // (md.comp.date-picker.docked.menu-button.disabled.icon.*); the disabled
      // year selector drops its own icon and its pinned label width padding.
      icon: disabled && !keepDisabledIcon ? undefined : DATEPICKER_ICONS.dropdown,
    });
    return element;
  };
  /**
   * One month of days: a grid of 6 weeks. Only the current month takes the tab stop.
   * In the full-screen list a month shows its own days only, under a subhead, and its
   * weekday row is for assistive tech (one visible row heads the list).
   */
  const monthGrid = (year: number, month: number, current: boolean, list = false): HTMLElement => {
    const grid = make("div", "days", undefined, { role: "grid", "aria-label": `${monthsLong[month]} ${year}`, "aria-describedby": `${state.id}-keyboard` });
    const weekdays = make("div", "weekdays", undefined, { role: "row" });
    if (list) weekdays.classList.add(cls("sr-only"));
    for (const { narrow, long } of weekdayNames) weekdays.append(make("span", "weekday", narrow, { role: "columnheader", "aria-label": long }));
    grid.append(weekdays);
    const dates = generateCalendarDates(year, month, state.selectedDate, state.rangeEndDate, state.minDate, state.maxDate, state.firstDayOfWeek);
    const focus = dates.find(item => isSameDay(item.date, state.focusedDate) && state.isAllowed(item.date)) ?? dates.find(item => item.isCurrentMonth && state.isAllowed(item.date));
    for (let week = 0; week < 6; week++) {
      const row = make("div", "week", undefined, { role: "row" });
      for (const item of dates.slice(week * 7, week * 7 + 7)) {
        const selected = !!state.selectedDate && (isSameDay(item.date, state.selectedDate) || !!state.rangeEndDate && isSameDay(item.date, state.rangeEndDate));
        // Visible adjacent-month dates share the range band and its endpoint caps.
        const inRange = !!state.selectedDate && !!state.rangeEndDate && item.date >= state.selectedDate && item.date <= state.rangeEndDate;
        if (list && !item.isCurrentMonth) { row.append(make("div", "cell", undefined, { role: "gridcell" })); continue; }
        const cell = make("div", "cell");
        if (inRange) cell.classList.add(cls("cell--range"));
        if ((item.isCurrentMonth || inRange) && state.selectedDate && isSameDay(item.date, state.selectedDate)) cell.classList.add(cls("cell--range-start"));
        if ((item.isCurrentMonth || inRange) && state.rangeEndDate && isSameDay(item.date, state.rangeEndDate)) cell.classList.add(cls("cell--range-end"));
        const special = state.specialDates.find(special => { const date = parseDate(special.date); return date && isSameDay(date, item.date); });
        const day = make("button", "day", String(item.day), {
          type: "button", "data-date": formatDate(item.date, "YYYY-MM-DD"), "aria-label": dtf(state.locale, { weekday: "long", year: "numeric", month: "long", day: "numeric" }).format(item.date),
          role: "gridcell", "aria-selected": String(selected || inRange), disabled: !state.isAllowed(item.date), tabindex: current && item === focus ? "0" : "-1",
        });
        if (!state.isAllowed(item.date)) day.classList.add(cls("day--disabled"));
        if (item.isToday) { day.classList.add(cls("day--today")); day.setAttribute("aria-current", "date"); }
        if (!item.isCurrentMonth) day.classList.add(cls("day--outside"));
        if (selected) day.classList.add(cls("day--selected"));
        if (special?.highlight) day.classList.add(cls("day--highlight"));
        if (special?.tooltip) day.title = special.tooltip;
        cell.append(day); row.append(cell);
      }
      grid.append(row);
    }
    return grid;
  };
  const content = make("div", "content");
  const modal = state.variant !== "docked";
  const fullscreen = state.variant === "fullscreen";
  const confirmDisabled = !state.selectedDate || !state.isAllowed(state.selectedDate) || state.selectionMode === "range" && (!state.rangeEndDate || !state.isAllowed(state.rangeEndDate));
  if (modal) {
    const header = make("div", "modal-header");
    // Full screen: a close (x) icon button and a Save text button above the headline
    // (m3.material.io: "Mobile full-screen pickers also have an additional close
    // affordance (x) icon button and Save confirmation").
    if (fullscreen) {
      const save = button("save", state.labels.save, "confirm") as HTMLButtonElement;
      save.disabled = confirmDisabled;
      header.append(button("close", "", "cancel", state.words.closeLabel || "Close"), save);
    }
    header.append(make("div", "title", state.label, { id: `${state.id}-title` }));
    // The full-screen headline drops the year, as m3's does ("Aug 17 – Aug 23"), to fit
    // one line of Title Large.
    const pattern = fullscreen ? "MMM D" : "MMM D, YYYY";
    const headline = state.selectedDate ? formatDate(state.selectedDate, pattern, state.locale) : state.selectionMode === "range" ? state.labels.selectRange : state.labels.selectDate;
    header.append(make("div", "headline", state.selectionMode === "range" && state.rangeEndDate ? `${headline} – ${formatDate(state.rangeEndDate, pattern, state.locale)}` : headline));
    header.append(button("mode-toggle", "", "toggle-mode", state.inputMode ? state.words.switchToCalendarLabel || "Switch to calendar" : state.words.switchToDateInputLabel || "Switch to date input"));
    content.append(header);
  }
  if (state.inputMode) {
    const fields = make("div", "fields");
    for (const endpoint of state.selectionMode === "range" ? ["start", "end"] : ["start"]) {
      const wrapper = make("div", "field");
      const id = `${state.id}-${endpoint}`;
      wrapper.append(make("label", "label", state.selectionMode === "range" ? (endpoint === "start" ? state.labels.startDate : state.labels.endDate) : state.labels.date, { for: id }));
      const input = make("input", "input", undefined, { id, type: "text", autocomplete: "off", placeholder: state.dateFormat, "data-entry": endpoint, "aria-describedby": `${id}-help` }) as HTMLInputElement;
      input.value = formatDate(endpoint === "start" ? state.selectedDate : state.rangeEndDate, state.dateFormat, state.locale);
      wrapper.append(input, make("div", "help", state.dateFormat, { id: `${id}-help` }), make("div", "error", "", { id: `${id}-error`, "aria-live": "polite" }));
      fields.append(wrapper);
    }
    content.append(fields);
  } else if (fullscreen) {
    // Full screen: one weekday row over a vertically scrolling list of months
    // (m3.material.io: "To navigate across months, scroll vertically"). Only the months
    // of state.listStart/listLength are rendered; the picker extends them as the list
    // scrolls.
    const weekdays = make("div", "weekdays", undefined, { "aria-hidden": "true" });
    for (const { narrow } of weekdayNames) weekdays.append(make("span", "weekday", narrow));
    const list = make("div", "list");
    const start = state.listStart ?? civilDate(state.currentYear, state.currentMonth, 1);
    for (let index = 0; index < (state.listLength ?? 1); index++) {
      const first = civilDate(start.getFullYear(), start.getMonth() + index, 1);
      const section = make("section", "month-section", undefined, { "data-month-key": `${first.getFullYear()}-${first.getMonth()}` });
      section.append(make("div", "subhead", `${monthsLong[first.getMonth()]} ${first.getFullYear()}`, { "aria-hidden": "true" }));
      section.append(monthGrid(first.getFullYear(), first.getMonth(), first.getFullYear() === state.focusedDate.getFullYear() && first.getMonth() === state.focusedDate.getMonth(), true));
      list.append(section);
    }
    content.append(weekdays, list);
  } else {
    const monthsShort = getMonthNames(state.locale, "short");
    const openView = state.currentView !== "day";
    const outMonth = (m: number) => !!(state.minDate && civilDate(state.currentYear, m + 1, 0) < state.minDate || state.maxDate && civilDate(state.currentYear, m, 1) > state.maxDate);
    const outYear = (y: number) => y < 1 || !!(state.minDate && y < state.minDate.getFullYear() || state.maxDate && y > state.maxDate.getFullYear());
    const header = make("div", "header");
    const nav = make("div", "navigation");
    if (modal) {
      nav.append(menuButton("year-menu", `${monthsLong[state.currentMonth]} ${state.currentYear}`, "year", openView));
      header.append(nav);
      if (!openView) header.append(button("prev", "", "prev", state.words.previousMonthLabel || "Previous month", outMonth(state.currentMonth - 1)), button("next", "", "next", state.words.nextMonthLabel || "Next month", outMonth(state.currentMonth + 1)));
    } else {
      if (!openView) nav.append(button("prev", "", "prev", state.words.previousMonthLabel || "Previous month", outMonth(state.currentMonth - 1)));
      nav.append(menuButton("month-selector", monthsShort[state.currentMonth], "month", state.currentView === "month", state.currentView === "year", true));
      if (!openView) nav.append(button("next", "", "next", state.words.nextMonthLabel || "Next month", outMonth(state.currentMonth + 1)));
      const yearNav = make("div", "navigation");
      if (!openView) yearNav.append(button("prev", "", "prev-year", state.words.previousYearLabel || "Previous year", outYear(state.currentYear - 1)));
      yearNav.append(menuButton("year-selector", String(state.currentYear), "year", state.currentView === "year", state.currentView === "month"));
      if (!openView) yearNav.append(button("next", "", "next-year", state.words.nextYearLabel || "Next year", outYear(state.currentYear + 1)));
      header.append(nav, yearNav);
    }
    content.append(header);
    if (state.currentView === "day") {
      // The previous, current and next months side by side in a scroll-snapping track:
      // a horizontal swipe, trackpad or wheel pages the months natively (m3.material.io:
      // "To navigate across months, swipe horizontally"). Only the current month is
      // reachable; its neighbours are inert and hidden from assistive tech.
      const track = make("div", "track");
      for (const offset of [-1, 0, 1]) {
        const first = civilDate(state.currentYear, state.currentMonth + offset, 1);
        const grid = monthGrid(first.getFullYear(), first.getMonth(), offset === 0);
        // A neighbour is only seen while it slides in: it keeps no date hooks, so the
        // current month's buttons are the only [data-date] in the picker.
        if (offset) {
          grid.setAttribute("aria-hidden", "true"); grid.inert = true;
          grid.querySelectorAll("[data-date]").forEach(day => day.removeAttribute("data-date"));
        }
        track.append(grid);
      }
      content.append(track);
    } else {
      const months = state.currentView === "month";
      const monthLabels = months ? (modal ? monthsShort : monthsLong) : [];
      const grid = make("div", months ? "months" : "years", undefined, { role: "group", "aria-label": months ? state.words.monthMenuLabel || "Choose month" : state.words.yearMenuLabel || "Choose year" });
      // Every year from minDate to maxDate, or Compose's default 1900-2100, in a list
      // that scrolls vertically (m3.material.io: "To navigate across years, scroll
      // vertically"); it was ±10 years paged by the arrows.
      const [first, last] = months ? [0, 11] : [state.minDate?.getFullYear() ?? 1900, state.maxDate?.getFullYear() ?? 2100];
      const isItemDisabled = months ? outMonth : outYear;
      const currentVal = months ? state.currentMonth : state.currentYear;
      let focusVal = !isItemDisabled(currentVal) ? currentVal : -1;
      if (focusVal < 0) {
        for (let v = first; v <= last; v++) {
          if (!isItemDisabled(v)) { focusVal = v; break; }
        }
      }
      for (let value = first; value <= last; value++) {
        const selected = value === currentVal;
        const disabled = isItemDisabled(value);
        const text = months ? monthLabels[value] : String(value);
        const item = make("button", months ? "month" : "year", undefined, {
          type: "button",
          [months ? "data-month" : "data-year"]: String(value),
          "aria-pressed": String(selected),
          disabled,
          tabindex: value === focusVal ? "0" : "-1",
        });
        if (!modal && selected) {
          setHTML(item, DATEPICKER_ICONS.check);
          item.append(text);
        } else {
          item.textContent = text;
        }
        grid.append(item);
      }
      content.append(grid);
    }
  }
  if (!state.inputMode) {
    content.append(make("div", "sr-only", state.words.keyboardHelpText || "Use arrow keys for days, Home and End for the week, Page Up and Page Down for months, with Shift for years.", { id: `${state.id}-keyboard` }));
  }
  if (modal && !fullscreen) {
    const footer = make("div", "footer");
    const confirm = button("confirm", state.labels.confirm, "confirm") as HTMLButtonElement;
    confirm.disabled = confirmDisabled;
    footer.append(button("cancel", state.labels.cancel, "cancel"), confirm); content.append(footer);
  }
  return content;
}
