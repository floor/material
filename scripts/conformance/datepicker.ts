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
  scope?: "range-selection" | "year-selection";
  toggle?: true;
  selected?: boolean;
  focusSelector?: string;
  blurOnRest?: true;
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
  if (config.blurOnRest) {
    (document.activeElement as HTMLElement | null)?.blur?.();
  } else if (config.focusSelector) {
    const dialog = host.querySelector(".mtrl-datepicker__calendar[open]");
    const target = dialog?.querySelector<HTMLElement>(config.focusSelector);
    if (dialog && target) {
      for (const cell of dialog.querySelectorAll<HTMLElement>("[data-date][tabindex='0'], [data-year][tabindex='0'], [data-month][tabindex='0']")) {
        cell.tabIndex = -1;
      }
      target.tabIndex = 0;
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
cases.push({
  id: "modal/animated",
  mount,
  config: { variant: "modal", mode: "single", view: "day", direction: "ltr", animate: true } satisfies Config,
  parts,
  properties,
  before: 280,
});

// Probe residual cases: verified focus/hover/pressed, selection toggles,
// range-selection/year-selection scopes, and surface-tint-layer no-paint gaps.
const surfaceTintGap = [{
  part: "surface-tint-layer",
  reason: "The date picker calendar paints surface-container-high directly on its dialog surface with no separate tint layer.",
  disposition: "fixture-gap" as const,
}];
for (const variant of ["docked", "modal", "modal-input"] as const) {
  cases.push({
    id: `probe-gap/${variant}/surface/rest`,
    mount,
    config: { variant, mode: "single", view: "day", direction: "ltr" } satisfies Config,
    parts: [part("container", calendar), ...parts],
    properties,
    before: 280,
    declaredGaps: surfaceTintGap,
  });
}

const probeStates = ["rest", "hover", "focus", "pressed"] as const;
const addProbeCase = (
  id: string,
  config: Config,
  state: typeof probeStates[number],
  targetSelector: string,
  extraParts: Case["parts"] = [],
) => {
  const relFocus = targetSelector.startsWith(`${calendar} `) ? targetSelector.slice(calendar.length + 1) : targetSelector;
  const fullConfig: Config = state === "focus"
    ? { ...config, focusSelector: relFocus }
    : state === "rest"
      ? { ...config, blurOnRest: true }
      : config;
  const markers = state === "rest" ? [] : interaction("verifiedState", targetSelector, state);
  cases.push({
    id,
    mount,
    config: fullConfig,
    state,
    parts: [part("stateTarget", targetSelector), ...parts, ...extraParts, ...markers],
    properties,
    before: 280,
    ...(state !== "rest" ? { stateProbe: { target: { selector: targetSelector } } } : {}),
  });
};

// 1. Modal range-selection scope (fullscreen range picker with month subhead + in-range days).
const rangeDay = `${rangeMiddle} button`;
for (const state of probeStates) {
  addProbeCase(
    `probe-gap/modal/range-selection/${state}`,
    { variant: "modal", mountVariant: "fullscreen", mode: "range", view: "day", direction: "ltr", scope: "range-selection" },
    state,
    rangeDay,
  );
}

// 2. Modal year-selection scope (unscoped + selected/unselected toggle).
const yearBtn = within("year[aria-pressed='false']");
const selectedYearBtn = within("year[aria-pressed='true']");
for (const state of probeStates) {
  addProbeCase(
    `probe-gap/modal/year-selection/${state}`,
    { variant: "modal", mode: "single", view: "year", direction: "ltr", scope: "year-selection" },
    state,
    yearBtn,
  );
  addProbeCase(
    `probe-gap/modal/year-selection/selected/${state}`,
    { variant: "modal", mode: "single", view: "year", direction: "ltr", scope: "year-selection", toggle: true, selected: true },
    state,
    selectedYearBtn,
  );
  addProbeCase(
    `probe-gap/modal/year-selection/unselected/${state}`,
    { variant: "modal", mode: "single", view: "year", direction: "ltr", scope: "year-selection", toggle: true, selected: false },
    state,
    yearBtn,
  );
}

// 3. Modal & Docked day states (verified focus + selected/unselected toggle).
const selectedDay = `${day}.mtrl-datepicker__day--selected`;
const todayDay = `${day}[aria-current='date']`;
for (const variant of ["modal", "docked"] as const) {
  addProbeCase(
    `probe-gap/${variant}/day/focus`,
    { variant, mode: "single", view: "day", direction: "ltr" },
    "focus",
    todayDay,
  );
  for (const state of probeStates) {
    addProbeCase(
      `probe-gap/${variant}/day/selected/${state}`,
      { variant, mode: "single", view: "day", direction: "ltr", toggle: true, selected: true },
      state,
      selectedDay,
    );
    addProbeCase(
      `probe-gap/${variant}/day/unselected/${state}`,
      { variant, mode: "single", view: "day", direction: "ltr", toggle: true, selected: false },
      state,
      unselected,
    );
  }
}

// 4. Docked menu list-item (year menu view: focus + selected toggle).
addProbeCase(
  "probe-gap/docked/menu/focus",
  { variant: "docked", mode: "single", view: "year", direction: "ltr" },
  "focus",
  yearBtn,
);
for (const state of probeStates) {
  addProbeCase(
    `probe-gap/docked/menu/selected/${state}`,
    { variant: "docked", mode: "single", view: "year", direction: "ltr", toggle: true, selected: true },
    state,
    selectedYearBtn,
  );
}

await runFieldFixture("datepicker", cases, id => {
  const needed = ["surface", "externalInput"];
  if (id.startsWith("probe-gap/")) {
    if (id.includes("/modal-input/")) return [...needed, "header", "dateInput", "fieldLabel", "confirm", "cancel"];
    if (id.includes("/range-selection/")) return [...needed, "header", "close", "save", "list", "subhead", "rangeCell", "rangeLabel"];
    if (id.includes("/year-selection/") || id.includes("/menu/")) {
      return [...needed, "year", "selectedYear", "selectedYearInk", ...(id.includes("/docked/") ? ["yearLeadingIcon"] : [])];
    }
    return [...needed, "weekday", "selected", "selectedInk", "day", "previous", "next"];
  }
  if (id.startsWith("modal-input")) return [...needed, "header", "dateInput", "fieldLabel", "confirm", "cancel"];
  if (id.includes("/year/")) return [...needed, "year", "selectedYear", "selectedYearInk", ...(id.startsWith("docked") ? ["yearLeadingIcon"] : [])];
  if (id.includes("/month/")) return [...needed, "selectedMonth", ...(id.startsWith("docked") ? ["monthItem"] : [])];
  if (id.startsWith("fullscreen")) return [...needed, "header", "close", "save", "list", "subhead"];
  if (id.startsWith("docked")) return [...needed, "weekday", "selected", "selectedInk", "day", "previous", "next", "monthSelector"];
  return [...needed, "weekday", "selected", "selectedInk", "day", "previous", "next"];
});
