import type { ComponentTables, TokenMatch, TokenState } from "../token-tables";

const colours = ["primary", "secondary", "tertiary"] as const;
const layerStates: ReadonlyArray<readonly [TokenState, string]> = [["hover", "hover"], ["focus-visible", "focus"], ["pressed", "pressed"]];

/** The expressive list presentation, with the original fixture's case IDs. */
const tables: ComponentTables = {
  parts: {
    "close-button": "fab",
    "close-button.container": "fab",
    "close-button.icon": "close icon",
    "close-button.state-layer": "fab layer",
    "close-button.pressed.state-layer": "fab layer",
    "menu-item": "item 1",
    "menu-item.container": "item 1",
    "menu-item.icon": "item icon",
    "menu-item.label-text": "item text",
    "menu-item.leading-space": "item content",
    "menu-item.trailing-space": "item content",
    "menu-item.icon-label-space": "item content",
    "menu-item.between-space": "list",
    "menu-item.state-layer": "item layer",
    "menu-item.pressed.state-layer": "item layer",
  },
  cases: [
    ...colours.flatMap(colour => [
      { match: { variant: colour, group: "close-button" }, fixtureCase: `${colour}/close rest` },
      { match: { variant: `${colour}-container`, group: "menu-item" }, fixtureCase: `${colour}/item rest` },
      // Rest is level 0. Hover paints level 4, so the state-free shadow colour is read there.
      { match: { variant: `${colour}-container`, group: "menu-item", state: "rest" as TokenState }, fixtureCase: `${colour}/item hover`, properties: ["container.shadow-color"] },
      ...layerStates.flatMap(([state, name]): Array<{ match: TokenMatch; fixtureCase: string }> => [
        { match: { variant: colour, group: "close-button", state: state as TokenState }, fixtureCase: `${colour}/close ${name}` },
        { match: { variant: `${colour}-container`, group: "menu-item", state: state as TokenState }, fixtureCase: `${colour}/item ${name}` },
      ]),
    ]),
    { match: { group: "close-button" }, fixtureCase: "primary/open" },
    { match: { group: "menu-item" }, fixtureCase: "primary/open" },
  ],
  approved: {
    "md.comp.fab-menu.close-button.container.height": "fab-menu/button-height",
    "md.comp.fab-menu.close-button.icon.size": "fab-menu/button-icon",
    "md.comp.fab-menu.menu-item.container.height": "fab-menu/item-height",
    "md.comp.fab-menu.menu-item.icon.size": "fab-menu/item-icon",
    "md.comp.fab-menu.menu-item.label-text": "fab-menu/item-tracking",
  },
  manual: [
    { suffix: "close-button.between-space", reason: "The gap is between the list and the close button and depends on whether the list opens above or below the button." },
  ],
};

export default tables;
