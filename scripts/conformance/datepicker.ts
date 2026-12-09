import type { DatePickerComponent, DatePickerConfig } from "../../src/components/datepicker/types";
import type { Case } from "./measure";
import { fieldProperties, interaction, part, runFieldFixture, type ReadState } from "./field-fixture";

type Config = {
  variant: "docked" | "modal" | "modal-input" | "fullscreen";
  mode: "single" | "range";
  view: "day" | "month" | "year";
  direction: "ltr" | "rtl";
  animate?: boolean;
  scope?: "year-selection" | "range-selection";
  toggle?: boolean;
  selected?: boolean;
  /** Selector that must keep keyboard focus. Every other tab stop is removed. */
  holdFocus?: string;
};

const mount: Case["mount"] = (mtrl, host, data) => {
  const config = data as Config;
  const page = window as Window & {
    measuredDatepicker?: DatePickerComponent;
    datepickerFocusHold?: { restore: () => void; listener: (event: KeyboardEvent) => void };
  };
  if (page.datepickerFocusHold) {
    document.removeEventListener("keydown", page.datepickerFocusHold.listener, true);
    page.datepickerFocusHold.restore();
    page.datepickerFocusHold = undefined;
  }
  page.measuredDatepicker?.destroy();
  document.documentElement.dir = config.direction;
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  // Anchor the range so a middle cell is always the last of its week row: the
  // continuation band paints only on row-edge cells, and a Monday-to-Friday
  // middle window contains none. The first Saturday from the 10th is one.
  const saturday = 10 + ((6 - new Date(year, month, 10).getDay() + 7) % 7);
  const start = new Date(year, month, saturday - 2);
  const end = new Date(year, month, saturday + 2);
  const create = mtrl.createDatePicker as unknown as (settings: DatePickerConfig) => DatePickerComponent;
  const picker = create({
    variant: config.variant,
    selectionMode: config.mode,
    initialView: config.view,
    value: config.mode === "range" ? [start, end] : start,
    minDate: new Date(year - 1, 1, 1),
    maxDate: new Date(year, month, 27),
    locale: "en-US",
    label: "Select date",
    animate: config.animate ?? false,
  });
  host.append(picker.element);
  page.measuredDatepicker = picker;
  picker.open();
  if (config.holdFocus) {
    const target = document.querySelector(config.holdFocus);
    if (target instanceof HTMLElement) {
      for (const el of document.querySelectorAll<HTMLElement>("button, input, a, select, textarea, [tabindex]")) {
        if (el !== target) el.tabIndex = -1;
      }
      target.tabIndex = 0;
      const nativeFocus = HTMLElement.prototype.focus;
      HTMLElement.prototype.focus = function (options?: FocusOptions) {
        nativeFocus.call(this, { ...options, focusVisible: true });
      };
      const listener = (event: KeyboardEvent) => {
        if (event.key !== "Tab") return;
        event.preventDefault();
        event.stopImmediatePropagation();
        target.focus();
      };
      document.addEventListener("keydown", listener, true);
      page.datepickerFocusHold = { restore: () => { HTMLElement.prototype.focus = nativeFocus; }, listener };
      target.focus();
    }
  }
};

const calendar = ".mtrl-datepicker__calendar[open]";
const within = (suffix: string) => `${calendar} .mtrl-datepicker__${suffix}`;
const grid = within("days:not([inert])");
const unselected = `${grid} [data-date]:not([disabled],[aria-current],.mtrl-datepicker__day--selected,.mtrl-datepicker__day--outside)`;
const day = `${grid} [data-date]`;
const rangeMiddle = `${grid} .mtrl-datepicker__cell--range:not(.mtrl-datepicker__cell--range-start,.mtrl-datepicker__cell--range-end)`;
const parts = [
  part("surface", calendar), part("scrim", calendar, "::backdrop"),
  part("externalInput", ".mtrl-datepicker__input:not([data-entry])"),
  part("header", within("modal-header")), part("headline", within("headline")), part("support", within("title")),
  part("navigation", within("header")), part("yearList", within("years")), part("monthList", within("months")),
  part("track", within("track")), part("prevIcon", within("prev svg")), part("nextIcon", within("next svg")),
  part("toggle", within("mode-toggle")), part("toggleIcon", within("mode-toggle svg")),
  part("previous", within("prev")), part("next", within("next")), part("week", within("weekdays")),
  part("weekday", within("weekday")), part("grid", grid), part("day", unselected),
  part("dayLayer", unselected, "::after"), part("selected", `${day}.mtrl-datepicker__day--selected`),
  part("selectedInk", `${day}.mtrl-datepicker__day--selected`, "::before"),
  part("today", `${day}[aria-current='date']`), part("todayInk", `${day}[aria-current='date']`, "::before"),
  part("outside", `${day}.mtrl-datepicker__day--outside`), part("dayFocusLayer", `${day}:focus-visible`, "::after"),
  part("disabled", `${day}[disabled]`), part("rangeContinuation", `${rangeMiddle}:last-child`, "::before"),
  part("rangeCell", rangeMiddle), part("rangeLabel", `${rangeMiddle} button`),
  part("rangeStart", `${grid} .mtrl-datepicker__cell--range-start`, "::before"),
  part("year", within("year[aria-pressed='false']")), part("yearLayer", within("year[aria-pressed='false']"), "::before"),
  part("yearLeadingIcon", within("year[aria-pressed='false']"), "::after"),
  part("monthItem", within("month[aria-pressed='false']")),
  part("monthSelector", within("month-selector")), part("monthSelectorIcon", within("month-selector svg")),
  part("selectedYear", within("year[aria-pressed='true']")), part("selectedYearInk", within("year[aria-pressed='true']"), "::before"),
  part("selectedMonth", within("month[aria-pressed='true']")),
  part("dateInput", `${calendar} input[data-entry='start']`), part("endInput", `${calendar} input[data-entry='end']`),
  part("fieldLabel", within("fields label")), part("fieldHelp", within("fields .mtrl-datepicker__help")),
  part("confirm", within("confirm")), part("cancel", within("cancel")), part("close", within("close")),
  part("save", within("save")), part("subhead", within("subhead")), part("list", within("list")),
  part("date.label-text", unselected), part("weekdays.label-text", within("weekday")),
  part("header.headline", within("headline")), part("header.supporting-text", within("title")),
  part("date.today.state-layer", `${day}[aria-current='date']`, "::after"),
  part("date.state-layer", `${day}.mtrl-datepicker__day--selected`, "::after"),
  part("date.in-range.state-layer", `${rangeMiddle} button`, "::after"),
  part("year.label-text", within("year")), part("month.subhead", within("subhead")),
];

const properties = [...fieldProperties, "borderBottomWidth", "animationDuration", "overflowX", "boxSizing",
  "backgroundImage", "backgroundSize", "backgroundPosition", "scrollSnapType",
];
const cases: Case[] = [];
for (const [variant, modes, views] of [
  ["docked", ["single", "range"], ["day", "month", "year"]],
  ["modal", ["single", "range"], ["day", "year"]],
  ["modal-input", ["single", "range"], ["day"]],
  ["fullscreen", ["single", "range"], ["day"]],
] as const) {
  const add = (
    id: string, mode: Config["mode"], view: Config["view"],
    scheme: "light" | "dark" = "light", direction: Config["direction"] = "ltr", density = 0,
    state: ReadState = "rest",
  ) => {
    const target = state === "focus" ? `${grid} [data-date][tabindex='0']` : unselected;
    const markers = state === "rest" ? [] : interaction("verifiedState", target, state);
    cases.push({
      id: `${variant}/${id}`, config: { variant, mode, view, direction }, mount,
      parts: [part("stateTarget", target), ...parts, ...markers], scheme, density, properties,
      state: state === "focus" ? "rest" : state, keys: state === "focus" ? ["ArrowDown"] : undefined, before: 280,
    });
  };
  for (const mode of modes) {
    for (const view of views) {
      for (const scheme of ["light", "dark"] as const) add(`${mode}/${view}/${scheme}`, mode, view, scheme);
    }
  }
  add("range/rtl", "range", "day", "light", "rtl");
  for (const density of [-1, -2, -3]) add(`density/${density}`, "single", "day", "light", "ltr", density);
  if (variant === "docked" || variant === "modal") {
    for (const state of ["hover", "focus", "pressed"] as const) add(state, "single", "day", "light", "ltr", 0, state);
  }
}
const yearSelected = within("year[aria-pressed='true']");
const yearUnselected = `${calendar} .mtrl-datepicker__year:has(+ .mtrl-datepicker__year[aria-pressed='true'])`;
const monthSelected = within("month[aria-pressed='true']");
const monthUnselected = `${calendar} .mtrl-datepicker__month:has(+ .mtrl-datepicker__month[aria-pressed='true'])`;
const todayCell = `${day}[aria-current='date']`;
const selectedCell = `${day}.mtrl-datepicker__day--selected`;
const rangeCell = `${rangeMiddle} button`;
const addRead = (
  id: string, config: Config, state: ReadState, target: string,
  grammar: Array<ReturnType<typeof part>> = [],
  declaredGaps?: Case["declaredGaps"],
) => {
  const markers = state === "rest" ? [] : interaction("verifiedState", target, state);
  cases.push({
    id, config, mount, scheme: "light", density: 0, properties, before: 280,
    parts: [part("stateTarget", target), ...parts, ...grammar, ...markers],
    state, ...(declaredGaps ? { declaredGaps } : {}),
  });
};
addRead("modal-input/header/day/light", {
  variant: "modal-input", mode: "single", view: "day", direction: "ltr",
}, "rest", calendar);
addRead("modal/year-selection/year/light", {
  variant: "modal", mode: "single", view: "year", direction: "ltr", scope: "year-selection",
}, "rest", yearUnselected);
addRead("docked/menu/month/light", {
  variant: "docked", mode: "single", view: "month", direction: "ltr",
}, "rest", monthUnselected, [part("menu.list-item.label-text", monthUnselected)]);
addRead("modal/range-selection/day/light", {
  variant: "modal", mode: "range", view: "day", direction: "ltr", scope: "range-selection",
}, "rest", unselected, [], [{
  part: "month.subhead",
  reason: "The modal range calendar paints its month in the header headline and the day grid, and does not render a separate month subhead.",
  disposition: "literal",
}]);
for (const state of ["hover", "focus", "pressed"] as const) {
  const layer = (target: string) => part(
    "menu.list-item.state-layer",
    state === "pressed" ? `${target} .mtrl-ripple-wave` : target,
    state === "pressed" ? undefined : "::before",
  );
  const yearLayer = (target: string) => part(
    "year.state-layer",
    state === "pressed" ? `${target} .mtrl-ripple-wave` : target,
    state === "pressed" ? undefined : "::before",
  );
  const hold = (target: string) => state === "focus" ? { holdFocus: target } : {};
  for (const variant of ["modal", "docked"] as const) {
    addRead(`${variant}/today/day/${state}`, {
      variant, mode: "single", view: "day", direction: "ltr", ...hold(todayCell),
    }, state, todayCell);
    addRead(`${variant}/selected/day/${state}`, {
      variant, mode: "single", view: "day", direction: "ltr", toggle: true, selected: true, ...hold(selectedCell),
    }, state, selectedCell);
  }
  addRead(`modal/in-range/day/${state}`, {
    variant: "modal", mode: "range", view: "day", direction: "ltr", scope: "range-selection", ...hold(rangeCell),
  }, state, rangeCell);
  addRead(`modal/year-selected/year/${state}`, {
    variant: "modal", mode: "single", view: "year", direction: "ltr", scope: "year-selection",
    toggle: true, selected: true, ...hold(yearSelected),
  }, state, yearSelected, [yearLayer(yearSelected)]);
  addRead(`modal/year-unselected/year/${state}`, {
    variant: "modal", mode: "single", view: "year", direction: "ltr", scope: "year-selection",
    toggle: true, selected: false, ...hold(yearUnselected),
  }, state, yearUnselected, [yearLayer(yearUnselected)]);
  addRead(`docked/menu/month/${state}`, {
    variant: "docked", mode: "single", view: "month", direction: "ltr", ...hold(monthUnselected),
  }, state, monthUnselected, [
    part("menu.list-item.label-text", monthUnselected), layer(monthUnselected),
  ]);
  addRead(`docked/menu-selected/month/${state}`, {
    variant: "docked", mode: "single", view: "month", direction: "ltr",
    toggle: true, selected: true, ...hold(monthSelected),
  }, state, monthSelected, [
    part("menu.list-item.label-text", monthSelected),
    part("menu.list-item.leading-icon", `${monthSelected} svg`),
    layer(monthSelected),
  ]);
  const menuButton = within("month-selector");
  const buttonLayer = part(
    "menuButtonLayer",
    state === "pressed" ? `${menuButton} .mtrl-ripple-wave` : menuButton,
    state === "pressed" ? undefined : "::before",
  );
  addRead(`docked/menu-button/${state}`, {
    variant: "docked", mode: "single", view: "day", direction: "ltr", ...hold(menuButton),
  }, state, menuButton, [buttonLayer]);
}
cases.push({
  id: "modal/animated",
  mount,
  config: { variant: "modal", mode: "single", view: "day", direction: "ltr", animate: true } satisfies Config,
  parts,
  properties,
  before: 280,
});

await runFieldFixture("datepicker", cases, id => {
  const needed = ["surface", "externalInput"];
  if (id.startsWith("modal-input")) return [...needed, "header", "dateInput", "fieldLabel", "confirm", "cancel"];
  if (id.includes("/year/")) return [...needed, "year", "selectedYear", "selectedYearInk", ...(id.startsWith("docked") ? ["yearLeadingIcon"] : [])];
  if (id.includes("/month/")) return [...needed, "selectedMonth", ...(id.startsWith("docked") ? ["monthItem"] : [])];
  if (id.startsWith("fullscreen")) return [...needed, "header", "close", "save", "list", "subhead"];
  if (id.startsWith("docked")) return [...needed, "weekday", "selected", "selectedInk", "day", "previous", "next", "monthSelector"];
  return [...needed, "weekday", "selected", "selectedInk", "day", "previous", "next"];
});
