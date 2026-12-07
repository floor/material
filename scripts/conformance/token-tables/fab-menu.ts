import type { ComponentTables } from "../token-tables";

const colours = ["primary", "secondary", "tertiary"] as const;

/** The expressive list presentation, with the original fixture's case IDs. */
const tables: ComponentTables = {
  parts: {
    "close-button": "fab",
    "close-button.container": "fab",
    "close-button.icon": "close icon",
    "menu-item": "item 1",
    "menu-item.container": "item 1",
    "menu-item.icon": "item icon",
    "menu-item.label-text": "item text",
    "menu-item.leading-space": "item content",
    "menu-item.trailing-space": "item content",
    "menu-item.icon-label-space": "item content",
    "menu-item.between-space": "list",
    "menu-item.hover.state-layer": "item layer",
  },
  cases: [
    { match: { variant: "primary", group: "close-button", state: "hover" }, fixtureCase: "primary/close hover" },
    { match: { variant: "primary-container", group: "menu-item", state: "hover" }, fixtureCase: "primary/item hover" },
    { match: { variant: "primary-container", group: "menu-item", state: "pressed" }, fixtureCase: "primary/item pressed" },
    ...colours.flatMap(colour => [
      { match: { variant: colour, group: "close-button" }, fixtureCase: `${colour}/close rest` },
      { match: { variant: `${colour}-container`, group: "menu-item" }, fixtureCase: `${colour}/item rest` },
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
    { suffix: "container.shadow-color", reason: "The fixture reads the complete box shadow. A shadow paint probe is needed to compare its role independently of elevation." },
    { suffix: "close-button.between-space", reason: "The gap is between the list and the close button and depends on whether the list opens above or below the button." },
    { suffix: "primary.close-button.hovered.state-layer.color", reason: "The existing close hover case does not read the close button's state layer." },
    { suffix: "primary.close-button.hovered.state-layer.opacity", reason: "The existing close hover case does not read the close button's state layer." },
    { suffix: "primary-container.list-item.hovered.icon.color", reason: "The existing item hover case reads the state layer and container but does not measure icon colour." },
    { suffix: "primary-container.list-item.hovered.label-text.color", reason: "The existing item hover case reads the state layer and container but does not measure label colour." },
    { suffix: "primary-container.list-item.pressed.state-layer.color", reason: "The existing item press case does not measure the ripple paint." },
    { suffix: "primary-container.list-item.pressed.state-layer.opacity", reason: "The existing item press case does not measure the ripple opacity." },
    { suffix: "primary-container.list-item.pressed.icon.color", reason: "The existing item press case reads the container but does not measure icon colour." },
    { suffix: "primary-container.list-item.pressed.label-text.color", reason: "The existing item press case reads the container but does not measure label colour." },
  ],
};

export default tables;
