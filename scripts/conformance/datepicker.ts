import type { DatePickerComponent, DatePickerConfig } from "../../src/components/datepicker/types";
import type { Case } from "./measure";
import { fieldProperties, interaction, part, runFieldFixture, type ReadState } from "./field-fixture";

type Config = {
  variant: "docked" | "modal" | "modal-input" | "fullscreen";
  mountVariant?: "docked" | "modal" | "modal-input" | "fullscreen";
  mode: "single" | "range";
  view: "day" | "month" | "year";
  direction: "ltr" | "rtl";
  animate?: boolean;
  scope?: string;
  toggle?: boolean;
  selected?: boolean;
  rovingTarget?: string;
};

const mount: Case["mount"] = (mtrl, host, data) => {
  const config = data as Config;
  const page = window as Window & { measuredDatepicker?: DatePickerComponent };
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
    variant: config.mountVariant ?? config.variant,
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
  if (config.rovingTarget) {
    const targetEl = document.querySelector<HTMLElement>(config.rovingTarget);
    if (targetEl) {
      const container = targetEl.closest(".mtrl-datepicker__days, .mtrl-datepicker__years, .mtrl-datepicker__months");
      container?.querySelectorAll<HTMLElement>("[tabindex='0']").forEach(el => { el.tabIndex = -1; });
      targetEl.tabIndex = 0;
    }
  }
};

const calendar = ".mtrl-datepicker__calendar[open]";
const within = (suffix: string) => `${calendar} .mtrl-datepicker__${suffix}`;
const grid = within("days:not([inert])");
const unselected = `${grid} [data-date]:not([disabled],[aria-current],.mtrl-datepicker__day--selected,.mtrl-datepicker__day--outside)`;
const day = `${grid} [data-date]`;
const selectedDay = `${day}.mtrl-datepicker__day--selected`;
const todayDay = `${day}[aria-current='date']`;
const rangeMiddle = `${grid} .mtrl-datepicker__cell--range:not(.mtrl-datepicker__cell--range-start,.mtrl-datepicker__cell--range-end)`;
const rangeMiddleButton = `${rangeMiddle} button`;
const unselectedYear = within("year[aria-pressed='false']");
const selectedYear = within("year[aria-pressed='true']");
const parts = [
  part("surface", calendar), part("scrim", calendar, "::backdrop"),
  part("externalInput", ".mtrl-datepicker__input:not([data-entry])"),
  part("header", within("modal-header")), part("headline", within("headline")), part("support", within("title")),
  part("header.headline", within("headline")), part("header.supporting-text", within("title")),
  part("navigation", within("header")), part("yearList", within("years")), part("monthList", within("months")),
  part("track", within("track")), part("prevIcon", within("prev svg")), part("nextIcon", within("next svg")),
  part("toggle", within("mode-toggle")), part("toggleIcon", within("mode-toggle svg")),
  part("previous", within("prev")), part("next", within("next")), part("week", within("weekdays")),
  part("weekday", within("weekday")), part("weekdays.label-text", within("weekday")),
  part("grid", grid), part("day", unselected), part("date.label-text", unselected),
  part("dayLayer", unselected, "::after"), part("selected", selectedDay),
  part("selectedInk", selectedDay, "::before"), part("date.state-layer", selectedDay, "::after"),
  part("today", todayDay), part("todayInk", todayDay, "::before"),
  part("date.today.state-layer", todayDay, "::after"),
  part("outside", `${day}.mtrl-datepicker__day--outside`), part("dayFocusLayer", `${day}:focus-visible`, "::after"),
  part("disabled", `${day}[disabled]`), part("rangeContinuation", `${rangeMiddle}:last-child`, "::before"),
  part("rangeCell", rangeMiddle), part("rangeLabel", rangeMiddleButton),
  part("date.in-range.state-layer", rangeMiddleButton, "::after"),
  part("rangeStart", `${grid} .mtrl-datepicker__cell--range-start`, "::before"),
  part("year", unselectedYear), part("year.label-text", unselectedYear),
  part("yearLayer", unselectedYear, "::before"),
  part("yearLeadingIcon", unselectedYear, "::after"),
  part("menu.list-item.label-text", unselectedYear),
  part("menu.list-item.state-layer", unselectedYear, "::before"),
  part("menu.list-item.leading-icon", `${selectedYear} svg`),
  part("monthItem", within("month[aria-pressed='false']")),
  part("monthSelector", within("month-selector")), part("monthSelectorIcon", within("month-selector svg")),
  part("selectedYear", selectedYear), part("selectedYearInk", selectedYear, "::before"),
  part("selectedMonth", within("month[aria-pressed='true']")),
  part("dateInput", `${calendar} input[data-entry='start']`), part("endInput", `${calendar} input[data-entry='end']`),
  part("fieldLabel", within("fields label")), part("fieldHelp", within("fields .mtrl-datepicker__help")),
  part("confirm", within("confirm")), part("cancel", within("cancel")), part("close", within("close")),
  part("save", within("save")), part("subhead", within("subhead")), part("month.subhead", within("subhead")),
  part("list", within("list")),
];

const tintGap = [{
  part: "surface-tint-layer",
  reason: "The date picker paints its container fill directly without a separate surface tint layer.",
  disposition: "literal" as const,
}];

const restTargetFor = (variant: Config["variant"], view: Config["view"]): string => {
  if (variant === "modal-input") return `${calendar} input[data-entry='start']`;
  if (view === "year") return selectedYear;
  if (view === "month") return within("month[aria-pressed='true']");
  return unselected;
};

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
    extra?: Partial<Config> & { target?: string; extraParts?: ReturnType<typeof part>[] },
  ) => {
    const target = extra?.target ?? (state === "rest" ? restTargetFor(variant, view) : unselected);
    const markers = state === "rest" ? [] : interaction("verifiedState", target, state);
    const { target: _t, extraParts, ...configExtra } = extra ?? {};
    const config: Config = {
      variant, mode, view, direction, ...configExtra,
      ...(state === "focus" ? { rovingTarget: target } : {}),
    };
    cases.push({
      id: `${variant}/${id}`, config, mount,
      parts: [part("stateTarget", target), ...(extraParts ?? []), ...parts, ...markers], scheme, density, properties,
      state,
      ...(state === "focus" ? { focusTarget: target } : {}),
      ...(state === "rest" && variant !== "fullscreen" ? { declaredGaps: tintGap } : {}),
      before: 280,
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
    for (const state of ["hover", "focus", "pressed"] as const) {
      add(state, "single", "day", "light", "ltr", 0, state);
      add(`today/${state}`, "single", "day", "light", "ltr", 0, state, { target: todayDay });
      add(`selected/${state}`, "single", "day", "light", "ltr", 0, state, {
        target: selectedDay, toggle: true, selected: true,
      });
    }
  }
  if (variant === "docked") {
    for (const state of ["hover", "focus", "pressed"] as const) {
      add(`menu-item/${state}`, "single", "year", "light", "ltr", 0, state, { target: unselectedYear });
      add(`menu-item-selected/${state}`, "single", "year", "light", "ltr", 0, state, {
        target: selectedYear, toggle: true, selected: true,
      });
    }
  }
  if (variant === "modal") {
    add("range-selection/rest", "range", "day", "light", "ltr", 0, "rest", {
      scope: "range-selection", mountVariant: "fullscreen", target: rangeMiddleButton,
    });
    add("year-selection/rest", "single", "year", "light", "ltr", 0, "rest", {
      scope: "year-selection", target: selectedYear,
    });
    for (const state of ["hover", "focus", "pressed"] as const) {
      add(`range-selection/${state}`, "range", "day", "light", "ltr", 0, state, {
        scope: "range-selection", target: rangeMiddleButton,
      });
      add(`year-selection/unselected/${state}`, "single", "year", "light", "ltr", 0, state, {
        scope: "year-selection", toggle: true, selected: false, target: unselectedYear,
        extraParts: [part("year.state-layer", unselectedYear, "::before")],
      });
      add(`year-selection/selected/${state}`, "single", "year", "light", "ltr", 0, state, {
        scope: "year-selection", toggle: true, selected: true, target: selectedYear,
        extraParts: [part("year.state-layer", selectedYear, "::before")],
      });
    }
  }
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
  if (id.includes("/year/") || id.includes("/year-selection/") || id.includes("/menu-item")) {
    return [...needed, "year", "selectedYear", "selectedYearInk", ...(id.startsWith("docked") ? ["yearLeadingIcon"] : [])];
  }
  if (id.includes("/month/")) return [...needed, "selectedMonth", ...(id.startsWith("docked") ? ["monthItem"] : [])];
  if (id.startsWith("fullscreen") || id === "modal/range-selection/rest") return [...needed, "header", "close", "save", "list", "subhead"];
  if (id.startsWith("docked")) return [...needed, "weekday", "selected", "selectedInk", "day", "previous", "next", "monthSelector"];
  return [...needed, "weekday", "selected", "selectedInk", "day", "previous", "next"];
});
