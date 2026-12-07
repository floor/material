import type { ComponentTables } from "../token-tables";

const variants = ["docked", "modal", "modal-input"] as const;
const dayStates = [["focus-visible", "focus"], ["hover", "hover"], ["pressed", "pressed"]] as const;
const toggles = ["selected", "unselected"] as const;

const tables: ComponentTables = {
  parts: {
    container: "surface", header: "header", "header.headline": "headline",
    "header.supporting-text": "support", "weekdays.label-text": "weekday",
    "date.label-text": "day", "date.state-layer": "dayLayer", "date": "dayLayer",
    "focus-visible.date.state-layer": "dayFocusLayer",
    "selected.date.label-text": "selected", "selected.date": "selectedInk",
    "hover.date.state-layer": "dayLayer", "pressed.date.state-layer": "dayLayer",
    "date.today.label-text": "today", "date.today": "todayInk",
    "date.outside-month.label-text": "outside", "date.in-range.label-text": "rangeLabel",
    "year.label-text": "year", "selected.year.label-text": "selectedYear",
    year: "yearLayer", "selected.year": "selectedYearInk", "year.leading-icon": "yearLeadingIcon",
    "year.state-layer": "yearLayer",
  },
  cases: [
    ...variants.flatMap(variant => [
      { match: { variant }, fixtureCase: `${variant}/single/day/light` },
      ...toggles.map(toggle => ({ match: { variant, toggle }, fixtureCase: `${variant}/single/day/light` })),
      { match: { variant, scope: "range-selection" as const }, fixtureCase: `${variant}/range/day/light` },
    ]),
    ...(["modal", "docked"] as const).flatMap(variant => [
      ...dayStates.map(([state, fixture]) => ({ match: { variant, state }, fixtureCase: `${variant}/${fixture}` })),
      ...dayStates.map(([state, fixture]) => ({ match: { variant, state, toggle: "unselected" as const }, fixtureCase: `${variant}/${fixture}` })),
      ...[{}, ...toggles.map(toggle => ({ toggle }))].map(selection => ({
        match: { variant, scope: "year-selection" as const, ...selection }, fixtureCase: `${variant}/single/year/light`,
      })),
    ]),
  ],
  manual: [
    { suffix: "type", reason: "The pinned composite type has no comparison value. Its individual typography metrics remain distinct tokens." },
    { suffix: "surface-tint-layer.color", reason: "The rendered surface does not expose a separate elevation tint layer." },
  ],
};

export default tables;
