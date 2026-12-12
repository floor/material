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
    "year.state-layer": "year.state-layer",
    "pressed.year.state-layer": "year.state-layer",
    "date.in-range.state-layer": "date.in-range.state-layer",
    "pressed.date.in-range.state-layer": "date.in-range.state-layer",
    "menu.list-item.state-layer": "menu.list-item.state-layer",
    "pressed.menu.list-item.state-layer": "menu.list-item.state-layer",
    "month.subhead": "subhead",
    "label-text": "monthSelector",
    icon: "monthSelectorIcon",
    "state-layer": "menuButtonLayer",
    "pressed.state-layer": "menuButtonLayer",
  },
  propertyAliases: {
    "menu-button.label-text.size": "label-text.size",
    "menu-button.label-text.weight": "label-text.weight",
    "menu-button.label-text.line-height": "label-text.line-height",
    "menu-button.label-text.tracking": "label-text.tracking",
    "menu-button.label-text.color": "label-text.color",
    "menu-button.label-text.opacity": "label-text.opacity",
    "menu-button.icon.color": "icon.color",
    "menu-button.icon.opacity": "icon.opacity",
    "menu-button.state-layer.color": "state-layer.color",
    "menu-button.state-layer.opacity": "state-layer.opacity",
  },
  cases: [
    {
      match: { variant: "modal", scope: "range-selection" },
      properties: ["weight", "size", "line-height", "tracking", "color"].map(p => `month.subhead.${p}`),
      fixtureCase: "fullscreen/range/day/light",
    },
    ...dayStates.map(([state, fixture]) => ({
      match: { variant: "modal" as const, scope: "range-selection" as const, state },
      fixtureCase: `modal/in-range/day/${fixture}`,
    })),
    ...dayStates.map(([state, fixture]) => ({
      match: { variant: "modal" as const, scope: "year-selection" as const, state },
      fixtureCase: `modal/year-unselected/year/${fixture}`,
    })),
    ...(["modal", "docked"] as const).map(variant => ({
      match: { variant, state: "focus-visible" as const },
      properties: ["date.state-layer.opacity"],
      fixtureCase: `${variant}/focus`,
    })),
    ...dayStates.map(([state, fixture]) => ({
      match: { variant: "docked" as const, state },
      properties: ["menu.list-item.state-layer.opacity"],
      fixtureCase: `docked/menu/month/${fixture}`,
    })),
    ...dayStates.map(([state, fixture]) => ({
      match: { variant: "docked" as const, state },
      properties: ["menu-button.icon.color", "menu-button.label-text.color", "menu-button.state-layer.color", "menu-button.state-layer.opacity"],
      fixtureCase: `docked/menu-button/${fixture}`,
    })),
    {
      match: { variant: "docked", state: "disabled" },
      properties: ["menu-button.label-text.color", "menu-button.label-text.opacity"],
      fixtureCase: "docked/single/year/light",
    },
    ...variants.flatMap(variant => [
      { match: { variant }, fixtureCase: `${variant}/single/day/light` },
      ...toggles.map(toggle => ({ match: { variant, toggle }, fixtureCase: `${variant}/single/day/light` })),
      { match: { variant, scope: "range-selection" as const }, fixtureCase: `${variant}/range/day/light` },
    ]),
    ...(["modal", "docked"] as const).flatMap(variant => [
      ...dayStates.map(([state, fixture]) => ({ match: { variant, state, toggle: "unselected" as const }, fixtureCase: `${variant}/${fixture}` })),
      // The year fixture is the selected or unselected year. A token with no toggle does not use it.
      ...toggles.map(toggle => ({
        match: { variant, scope: "year-selection" as const, toggle }, fixtureCase: `${variant}/single/year/light`,
      })),
    ]),
  ],
  manual: [
    { suffix: "type", reason: "The pinned composite type has no comparison value. Its individual typography metrics remain distinct tokens." },
    { suffix: "surface-tint-layer.color", reason: "The rendered surface does not expose a separate elevation tint layer." },
    { suffix: "state-layer.opcaity", reason: "M3 spec spelling typo duplicating md.comp.date-picker.modal.range-selection.date.in-range.{hover,focus,pressed}.state-layer.opacity (counted once)." },
    { suffix: "menu-button.disabled.icon.color", reason: "A disabled docked menu button drops its dropdown icon (_datepicker.scss), so no icon element is rendered." },
    { suffix: "menu-button.disabled.icon.opacity", reason: "A disabled docked menu button drops its dropdown icon (_datepicker.scss), so no icon element is rendered." },
  ],
};

export default tables;
